import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FeatureCollection, Polygon, MultiPolygon } from 'geojson';
import { fetchJson } from '../lib/data';
import type { LayerConfig, TerrainMeta } from '../lib/types';
import { groundPx, latToPx, lonToPx, loadElevation, planDomain, pointInRing, pxToLat, pxToLon, rasterizeRing, ringAreaKm2, type Domain, type Ring } from './grid';
import type { SimStats } from './localInertial';
import { HAZARD } from '../storm/frames';
import type { WorkerMessage, WorkerRequest } from './floodWorker';

export type Losses = 'none' | 'cn85' | 'cn90';
export const LOSS_CN: Record<Losses, number | null> = { none: null, cn85: 85, cn90: 90 };

interface Snapshot {
  t: number;
  depth: Uint16Array;
  speed: Uint8Array;
  heading?: Uint8Array;
  stats: SimStats;
}

export interface Pond {
  rank: number;
  lng: number;
  lat: number;
  volume: number;
  maxDepth: number;
  areaKm2: number;
}

/* Blue ramp for the rain test: depth sets the colour, from 1 cm. Flowing water is
   blended towards light blue and ponded water stays deep blue, so the streams and
   the pools read apart at a glance. */
const RAMP: [number, number, number, number, number][] = [
  [1, 165, 243, 252, 0.45],
  [3, 122, 232, 247, 0.6],
  [10, 46, 197, 240, 0.72],
  [30, 79, 109, 240, 0.82],
  [60, 120, 70, 240, 0.88],
  [120, 154, 61, 240, 0.92],
  [300, 224, 63, 216, 0.95],
]
export const RAIN_TEST_RAMP = RAMP;
const LIGHT = [207, 250, 254];
const HAZ_RGB = HAZARD.map((h) => [1, 3, 5].map((i) => parseInt(h.color.slice(i, i + 2), 16)));

function lut(): Uint8ClampedArray {
  const max = 1000;
  const out = new Uint8ClampedArray((max + 1) * 4);
  for (let cm = 1; cm <= max; cm++) {
    let i = RAMP.findIndex((s) => s[0] > cm);
    if (i === -1) i = RAMP.length - 1;
    const a = RAMP[Math.max(0, i - 1)];
    const b = RAMP[i];
    const f = b[0] === a[0] ? 1 : Math.min(1, Math.max(0, (cm - a[0]) / (b[0] - a[0])));
    for (let c = 0; c < 3; c++) out[cm * 4 + c] = a[c + 1] + (b[c + 1] - a[c + 1]) * f;
    out[cm * 4 + 3] = 255 * (a[4] + (b[4] - a[4]) * f);
  }
  return out;
}

export function useRainTest(terrain: LayerConfig | undefined, districtPath: string) {
  const [ring, setRing] = useState<Ring>([]);
  const [drawing, setDrawing] = useState(false);
  const [rainMm, setRainMm] = useState(30);
  const [hours, setHours] = useState(2);
  const [afterHours, setAfterHours] = useState(1);
  const [losses, setLosses] = useState<Losses>('none');
  const [status, setStatus] = useState<'idle' | 'loading' | 'running' | 'done' | 'error'>('idle');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [minute, setMinuteState] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [loopSeconds, setLoopSeconds] = useState(60); // playback: the whole run in this many seconds
  const [ponds, setPonds] = useState<Pond[]>([]);
  const [runtime, setRuntime] = useState<number | null>(null);
  const [series, setSeries] = useState<{ minute: number; stored: number; out: number }[]>([]);
  const [domain, setDomain] = useState<Domain | null>(null);
  const [nSnaps, setNSnaps] = useState(0);
  const [terrainMeta, setTerrainMeta] = useState<TerrainMeta | null>(null);
  const [district, setDistrict] = useState<[number, number][][]>([]);

  // ---- bank-breach mode (riverine view): water enters through a breach in the Ravi bank ----
  const [mode, setMode] = useState<'rain' | 'breach'>('rain');
  const [breach, setBreachPt] = useState<[number, number] | null>(null);
  // the breach drawn as a rectangle along the bank: two opposite corners
  const [breachRect, setBreachRect] = useState<[[number, number], [number, number]] | null>(null);
  const [rectStart, setRectStart] = useState<[number, number] | null>(null);
  const [danger, setDanger] = useState(false); // show the dangerous zones (ARR hazard) instead of the water
  const [picking, setPicking] = useState(false);
  const [riverCusecs, setRiverCusecs] = useState(200000);
  const [sharePct, setSharePct] = useState(10);
  const [river, setRiver] = useState<{ line: [number, number][]; area: [number, number][] } | null>(null);
  useEffect(() => {
    void fetchJson<FeatureCollection>('data/river/ravi.geojson')
      .then((fc) => {
        const line = (fc.features[0].geometry as unknown as { coordinates: [number, number][] }).coordinates;
        const area = (fc.features[1].geometry as Polygon).coordinates[0] as [number, number][];
        setRiver({ line, area });
      })
      .catch(() => {});
  }, []);
  const breachQ = (riverCusecs / 35.315) * (sharePct / 100); // m³/s through the breach

  const snaps = useRef<Snapshot[]>([]);
  const worker = useRef<Worker | null>(null);
  const runId = useRef(0);
  const [refining, setRefining] = useState<number | null>(null); // progress of the 16 m pass, while it runs
  const minuteRef = useRef(0);
  const shown = useRef<Uint16Array | null>(null);
  const colours = useMemo(lut, []);
  const canvas = useMemo(() => (typeof document === 'undefined' ? null : document.createElement('canvas')), []);
  // seconds between stored snapshots: 2 min, longer for long runs so memory stays small (≤ ~360 snapshots)
  const snapRef = useRef(120);

  useEffect(() => {
    if (!terrain?.metaPath) return;
    void fetchJson<TerrainMeta>(terrain.metaPath).then(setTerrainMeta).catch(() => {});
  }, [terrain]);
  useEffect(() => {
    void fetchJson<FeatureCollection<Polygon | MultiPolygon>>(districtPath)
      .then((fc) => {
        const rings: [number, number][][] = [];
        fc.features.forEach((f) => {
          if (f.geometry.type === 'Polygon') rings.push(f.geometry.coordinates[0] as [number, number][]);
          else f.geometry.coordinates.forEach((p) => rings.push(p[0] as [number, number][]));
        });
        setDistrict(rings);
      })
      .catch(() => {});
  }, [districtPath]);
  useEffect(() => () => worker.current?.terminate(), []);

  const areaKm2 = ringAreaKm2(ring);
  const closed = !drawing && ring.length >= 3;

  const check = useMemo((): { ok: boolean; message: string | null; plan: Domain | null } => {
    if (!closed) return { ok: false, message: null, plan: null };
    if (!terrainMeta) return { ok: false, message: 'Terrain is still loading.', plan: null };
    if (mode === 'breach') {
      if (!breach) return { ok: false, message: null, plan: null };
      if (river) {
        const kmLat = 111.32, kmLon = 111.32 * Math.cos((breach[1] * Math.PI) / 180);
        const dmin = Math.min(...river.line.map(([x, y]) => Math.hypot((x - breach[0]) * kmLon, (y - breach[1]) * kmLat)));
        if (dmin > 2) return { ok: false, message: `This point is ${dmin.toFixed(1)} km from the Ravi. Click on or next to the river bank.`, plan: null };
      }
      // the full GEM-15 resolution (~16 m) for the breach, on a larger grid
      const p = planDomain(ring, terrainMeta.maxzoom, terrainMeta.bounds, 520, true);
      if ('error' in p) return { ok: false, message: p.error, plan: null };
      return { ok: true, message: null, plan: p };
    }
    const c: [number, number] = [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
    if (district.length && !district.some((r) => pointInRing(c[0], c[1], r)))
      return { ok: false, message: 'The area must lie inside Lahore District.', plan: null };
    if (areaKm2 < 0.005) return { ok: false, message: 'The area is too small — draw at least a few hundred metres across.', plan: null };
    if (areaKm2 > 25) return { ok: false, message: `The area is ${areaKm2.toFixed(1)} km². Keep it under 25 km² for a quick test.`, plan: null };
    const p = planDomain(ring, terrainMeta.maxzoom, terrainMeta.bounds);
    if ('error' in p) return { ok: false, message: p.error, plan: null };
    return { ok: true, message: null, plan: p };
  }, [closed, terrainMeta, ring, district, areaKm2, mode, breach, river]);

  /* ---- drawing ---- */
  const startDrawing = useCallback(() => {
    worker.current?.terminate();
    snapRef.current = Math.max(120, Math.ceil(((hours + afterHours) * 3600) / 360 / 60) * 60);
    snaps.current = [];
    setNSnaps(0);
    setStatus('idle');
    setPonds([]);
    setRing([]);
    setMode('rain');
    setPicking(false);
    setBreachPt(null);
    setRectDraw(false);
    setLeadMin(0);
    setDrawing(true);
  }, []);
  const startRect = useCallback(() => {
    worker.current?.terminate();
    snaps.current = [];
    setNSnaps(0);
    setStatus('idle');
    setPonds([]);
    setRing([]);
    setMode('rain');
    setPicking(false);
    setBreachPt(null);
    setLeadMin(0);
    setRectDraw(true);
    setDrawing(true);
  }, []);
  // rectangle drawing: two clicks, opposite corners
  const [rectDraw, setRectDraw] = useState(false);
  const addPoint = useCallback((lng: number, lat: number) => {
    if (rectDraw && ring.length === 1) {
      const [a0, a1] = ring[0];
      setRing([[a0, a1], [lng, a1], [lng, lat], [a0, lat]]);
      setDrawing(false);
      setRectDraw(false);
      return;
    }
    setRing((r) => [...r, [lng, lat]]);
  }, [rectDraw, ring]);
  /** PMD lead time shown with a rain test, minutes (0 = none) */
  const [leadMin, setLeadMin] = useState(0);
  const finishDrawing = useCallback((fromDoubleClick = false) => {
    // a double-click also fires two clicks; the second one added a duplicate corner
    if (fromDoubleClick) setRing((r) => r.slice(0, -1));
    setDrawing(false);
  }, []);
  const useOutline = useCallback((r: Ring) => {
    worker.current?.terminate();
    snaps.current = [];
    setNSnaps(0);
    setStatus('idle');
    setPonds([]);
    setDrawing(false);
    setMode('rain');
    setBreachPt(null);
    setRing(r);
  }, []);
  /** choose the breach point: the test area becomes a ~5 km square around it */
  /** a click while picking: first click = one corner of the breach rectangle, second = the opposite corner */
  const pickCorner = useCallback((lng: number, lat: number) => {
    if (!rectStart) { setRectStart([lng, lat]); return; }
    const a = rectStart;
    setRectStart(null);
    setBreachRect([a, [lng, lat]]);
    setBreachInner((a[0] + lng) / 2, (a[1] + lat) / 2);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rectStart]);
  const setBreach = useCallback((lng: number, lat: number) => { setBreachRect(null); setBreachInner(lng, lat); }, []);
  function setBreachInner(lng: number, lat: number) {
    worker.current?.terminate();
    setDanger(false);
    snaps.current = [];
    setNSnaps(0);
    setStatus('idle');
    setPonds([]);
    setPlaying(false);
    setDomain(null);
    setPicking(false);
    setDrawing(false);
    setMode('breach');
    setBreachPt([lng, lat]);
    // a compact area around the breach keeps the run to seconds; ~6 x 6 km at 16 m
    const dLat = 1.5 / 111.32, dLon = 1.5 / (111.32 * Math.cos((lat * Math.PI) / 180));
    setRing([[lng - dLon, lat - dLat], [lng + dLon, lat - dLat], [lng + dLon, lat + dLat], [lng - dLon, lat + dLat]]);
  }
  const startPicking = useCallback(() => {
    worker.current?.terminate();
    snaps.current = [];
    setNSnaps(0);
    setStatus('idle');
    setPonds([]);
    setRing([]);
    setBreachPt(null);
    setBreachRect(null);
    setRectStart(null);
    setDanger(false);
    setDomain(null);
    setMode('breach');
    // short defaults so the water spreads within seconds; longer runs can be typed in
    setHours(3);
    setAfterHours(1);
    setPicking(true);
  }, []);
  const clear = useCallback(() => {
    setPicking(false);
    setBreachPt(null);
    setBreachRect(null);
    setRectStart(null);
    setDanger(false);
    setMode('rain');
    worker.current?.terminate();
    snaps.current = [];
    setNSnaps(0);
    setRing([]);
    setDrawing(false);
    setStatus('idle');
    setPonds([]);
    setPlaying(false);
    setDomain(null);
  }, []);

  /* ---- dangerous zones: the worst ARR hazard class each cell reached (depth x speed) ---- */
  const hazard = useMemo(() => {
    if (status !== 'done' || !domain || snaps.current.length === 0) return null;
    const n = domain.nx * domain.ny;
    const cls = new Uint8Array(n);
    for (const sn of snaps.current)
      for (let k = 0; k < n; k++) {
        const dcm = sn.depth[k];
        if (dcm < 3) continue;
        const d = dcm / 100, v = sn.speed[k] / 100, dv = d * v;
        const h = dv <= 0.3 && v <= 2 && d <= 0.3 ? 1 : dv <= 0.6 && v <= 2 && d <= 0.5 ? 2 : dv <= 0.6 && v <= 2 && d <= 1.2 ? 3 : dv <= 1 && v <= 2 && d <= 2 ? 4 : dv <= 4 && v <= 4 && d <= 4 ? 5 : 6;
        if (h > cls[k]) cls[k] = h;
      }
    const area = [0, 0, 0, 0, 0, 0, 0];
    for (let k = 0; k < n; k++) area[cls[k]] += (domain.dx * domain.dx) / 1e6;
    return { cls, areaKm2: area };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, domain, nSnaps]);


  /* ---- drawing the water for a moment ---- */
  const draw = useCallback(
    (min: number) => {
      const s = snaps.current;
      if (!canvas || !domain || s.length === 0) return;
      const pos = Math.min(Math.max((min * 60) / snapRef.current, 0), s.length - 1);
      const i = Math.min(Math.floor(pos), Math.max(0, s.length - 2));
      const f = s.length > 1 ? pos - i : 0;
      const A = s[i];
      const B = s[Math.min(i + 1, s.length - 1)];
      const n = domain.nx * domain.ny;
      if (!shown.current || shown.current.length !== n) shown.current = new Uint16Array(n);
      const out = shown.current;
      if (canvas.width !== domain.nx) canvas.width = domain.nx;
      if (canvas.height !== domain.ny) canvas.height = domain.ny;
      const c2 = canvas.getContext('2d');
      if (!c2) return;
      const img = c2.createImageData(domain.nx, domain.ny);
      const px = img.data;
      if (danger && hazard) {
        for (let k = 0; k < n; k++) {
          const h = hazard.cls[k];
          out[k] = A.depth[k] + (B.depth[k] - A.depth[k]) * f;
          if (!h) continue;
          const o = k * 4, c = HAZ_RGB[h - 1];
          px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2]; px[o + 3] = 215;
        }
        c2.putImageData(img, 0, 0);
        return;
      }
      for (let k = 0; k < n; k++) {
        const d = A.depth[k] + (B.depth[k] - A.depth[k]) * f;
        out[k] = d;
        if (d < 1) continue;
        const c = (d > 1000 ? 1000 : d | 0) * 4;
        const sp = A.speed[k] + (B.speed[k] - A.speed[k]) * f;
        const mix = Math.min(1, sp / 35) * 0.6; // flowing water lightens
        const o = k * 4;
        px[o] = colours[c] + (LIGHT[0] - colours[c]) * mix;
        px[o + 1] = colours[c + 1] + (LIGHT[1] - colours[c + 1]) * mix;
        px[o + 2] = colours[c + 2] + (LIGHT[2] - colours[c + 2]) * mix;
        px[o + 3] = colours[c + 3];
        // Small moving highlights follow the solver velocity. Keep the depth
        // ramp and the edge of inundation intact, including on a time seek.
        if (A.heading && B.heading && sp > 6 && d >= 2) {
          const x = k % domain.nx, y = Math.floor(k / domain.nx);
          const a = A.heading[k] * Math.PI / 128, b = B.heading[k] * Math.PI / 128;
          const u = (1-f)*A.speed[k]*Math.cos(a) + f*B.speed[k]*Math.cos(b);
          const v = (1-f)*A.speed[k]*Math.sin(a) + f*B.speed[k]*Math.sin(b);
          const speed = Math.hypot(u,v);
          if (speed > 6) {
            const along = (x*u + y*v) / speed;
            const across = (y*u - x*v) / speed;
            const crest = Math.max(0, Math.cos(1.45*along - min*.38 + Math.sin(across*.83)));
            const foam = Math.min(.43, speed / 220) * crest ** 6;
            for (let j=0;j<3;j++) px[o+j] += (255-px[o+j])*foam;
          }
        }
      }
      c2.putImageData(img, 0, 0);
    },
    [canvas, domain, colours, danger, hazard],
  );

  const totalMin = (hours + afterHours) * 60;
  const lastMin = nSnaps > 0 ? ((nSnaps - 1) * snapRef.current) / 60 : 0;

  const setMinute = useCallback(
    (m: number) => {
      const v = Math.min(Math.max(m, 0), lastMin);
      minuteRef.current = v;
      setMinuteState(v);
      draw(v);
    },
    [draw, lastMin],
  );

  /* ---- run ---- */
  /** one model run on domain d. 'preview' shows the water as it comes (coarser grid, a few seconds);
   *  'full' runs on the 16 m grid in the background and replaces the preview when it is done. */
  const runOn = useCallback(async (d: Domain, level: 'preview' | 'full', id: number): Promise<boolean> => {
    if (!terrain) return false;
    const preview = level === 'preview';
    const local: Snapshot[] = [];
    if (preview) {
      worker.current?.terminate();
      snaps.current = [];
      setDanger(false);
      setNSnaps(0);
      setPonds([]);
      setError(null);
      setPlaying(false);
      setProgress(0);
      setDomain(d);
      setStatus('loading');
      snapRef.current = Math.max(120, Math.ceil(((hours + afterHours) * 3600) / 360 / 60) * 60);
    } else setRefining(0);
    try {
      const z = await loadElevation(d, terrain.path, terrain.metaPath!);
      let mask: Uint8Array;
      let inflow: { cells: Int32Array; tSec: number[]; q: number[] } | undefined;
      if (mode === 'breach' && breach) {
        mask = new Uint8Array(d.nx * d.ny); // no rain
        // the river itself is a wall: the model follows only the water that leaves through the breach
        const bx = lonToPx(breach[0], d.z) - d.px0, by = latToPx(breach[1], d.z) - d.py0;
        if (river) {
          const rm = rasterizeRing(river.area, d);
          for (let k = 0; k < rm.length; k++) if (rm[k]) z[k] = NaN;
          // only the bank that breaks: every cell on the other side of the river's centreline
          // is closed, so the water spreads from the chosen side only
          const P = river.line.map(([lo, la]) => [lonToPx(lo, d.z) - d.px0, latToPx(la, d.z) - d.py0] as [number, number]);
          const pad = 200;
          const segs: number[][] = [];
          for (let a = 0; a + 1 < P.length; a++) {
            const [x0, y0] = P[a], [x1, y1] = P[a + 1];
            if (Math.max(x0, x1) < -pad || Math.min(x0, x1) > d.nx + pad || Math.max(y0, y1) < -pad || Math.min(y0, y1) > d.ny + pad) continue;
            segs.push([x0, y0, x1, y1]);
          }
          const side = (x: number, y: number) => {
            let best = Infinity, sg = 0;
            for (const [x0, y0, x1, y1] of segs) {
              const vx = x1 - x0, vy = y1 - y0, L2 = vx * vx + vy * vy || 1;
              const t = Math.max(0, Math.min(1, ((x - x0) * vx + (y - y0) * vy) / L2));
              const ex = x - (x0 + t * vx), ey = y - (y0 + t * vy);
              const d2 = ex * ex + ey * ey;
              if (d2 < best) { best = d2; sg = Math.sign(vx * (y - y0) - vy * (x - x0)); }
            }
            return sg;
          };
          if (segs.length) {
            const mine = side(bx, by);
            for (let j = 0; j < d.ny; j++)
              for (let i = 0; i < d.nx; i++) {
                const k = j * d.nx + i;
                if (Number.isFinite(z[k]) && side(i + 0.5, j + 0.5) !== mine) z[k] = NaN;
              }
          }
        }
        const cell = groundPx(breach[1], d.z);
        const r = Math.max(3, 200 / cell);
        let best: number[] = [];
        // breach cells: dry land within 60 m of the click; if the click is in the river, the nearest land
        for (let rr = r; rr <= 600 / cell && best.length === 0; rr += 2)
          for (let j = Math.floor(by - rr); j <= Math.ceil(by + rr); j++)
            for (let i = Math.floor(bx - rr); i <= Math.ceil(bx + rr); i++) {
              if (i < 0 || j < 0 || i >= d.nx || j >= d.ny || (i + 0.5 - bx) ** 2 + (j + 0.5 - by) ** 2 > rr * rr) continue;
              if (Number.isFinite(z[j * d.nx + i]) && !best.includes(j * d.nx + i)) best.push(j * d.nx + i);
            }
        const dist = (k: number) => ((k % d.nx) + 0.5 - bx) ** 2 + (Math.floor(k / d.nx) + 0.5 - by) ** 2;
        best = best.sort((a, b) => dist(a) - dist(b)).slice(0, 120);
        if (breachRect) {
          // the drawn rectangle: every dry cell inside it on this bank is part of the breach
          const xs = breachRect.map(([lo]) => lonToPx(lo, d.z) - d.px0), ys = breachRect.map(([, la]) => latToPx(la, d.z) - d.py0);
          const inRect: number[] = [];
          for (let j = Math.max(0, Math.floor(Math.min(...ys))); j <= Math.min(d.ny - 1, Math.ceil(Math.max(...ys))); j++)
            for (let i = Math.max(0, Math.floor(Math.min(...xs))); i <= Math.min(d.nx - 1, Math.ceil(Math.max(...xs))); i++)
              if (Number.isFinite(z[j * d.nx + i])) inRect.push(j * d.nx + i);
          if (inRect.length) best = inRect.length > 1500 ? inRect.sort((a, b) => dist(a) - dist(b)).slice(0, 1500) : inRect;
        }
        if (!best.length) throw new Error('No dry land found next to this point. Click on the river bank.');
        const T = hours * 3600;
        inflow = { cells: Int32Array.from(best), tSec: [0, Math.min(900, T / 2), Math.max(T - 900, T / 2), T], q: [0, breachQ, breachQ, 0] };
      } else {
        mask = rasterizeRing(ring, d);
      }
      const req: WorkerRequest = {
        input: {
          nx: d.nx,
          ny: d.ny,
          dx: d.dx,
          z,
          rainMask: mask,
          rainMm: mode === 'breach' ? 0 : rainMm,
          inflow,
          rainSeconds: hours * 3600,
          cn: LOSS_CN[losses],
          manning: 0.06,
          totalSeconds: (hours + afterHours) * 3600,
        },
        snapshotSeconds: snapRef.current,
      };
      if (runId.current !== id) return false;
      const w = new Worker(new URL('./floodWorker.ts', import.meta.url), { type: 'module' });
      worker.current = w;
      if (preview) setStatus('running');
      return await new Promise<boolean>((resolve) => {
      w.onmessage = (ev: MessageEvent<WorkerMessage>) => {
        const m = ev.data;
        if (runId.current !== id) { w.terminate(); resolve(false); return; }
        if (m.kind === 'snapshot' && !preview) {
          local.push({ t: m.t, depth: m.depth, speed: m.speed, heading: m.heading, stats: m.stats });
          setRefining(m.progress);
        } else if (m.kind === 'snapshot') {
          snaps.current.push({ t: m.t, depth: m.depth, speed: m.speed, heading: m.heading, stats: m.stats });
          const count = snaps.current.length;
          setNSnaps(count);
          setProgress(m.progress);
          const live = ((count - 1) * snapRef.current) / 60;
          minuteRef.current = live;
          setMinuteState(live);
        } else if (m.kind === 'done') {
          if (!preview) {
            // swap in the sharp 16 m result, keeping the moment the user is looking at
            snaps.current = local;
            setDomain(d);
            setNSnaps(local.length);
            setRefining(null);
          }
          setRuntime(m.seconds);
          setSeries(snaps.current.map((x) => ({ minute: x.t / 60, stored: x.stats.storedVolume, out: x.stats.outflowVolume })));
          setPonds(
            m.ponds.map((p, i) => {
              // mark the deepest cell, not the centroid: an irregular pool's centroid can be dry
              const cj = Math.floor(p.maxCell / d.nx);
              const ci = p.maxCell - cj * d.nx;
              const gx = d.px0 + ci + 0.5;
              const gy = d.py0 + cj + 0.5;
              return { rank: i + 1, lng: pxToLon(gx, d.z), lat: pxToLat(gy, d.z), volume: p.volume, maxDepth: p.maxDepth, areaKm2: (p.cells * d.dx * d.dx) / 1e6 };
            }),
          );
          setStatus('done');
          w.terminate();
          resolve(true);
        } else {
          if (preview) { setError(m.message); setStatus('error'); } else setRefining(null);
          resolve(false);
        }
      };
      w.onerror = (ev) => {
        if (preview) { setError(ev.message || 'The simulation stopped unexpectedly.'); setStatus('error'); } else setRefining(null);
        resolve(false);
      };
      w.postMessage(req, [z.buffer, mask.buffer]);
      });
    } catch (e) {
      if (preview) { setError((e as Error).message); setStatus('error'); } else setRefining(null);
      return false;
    }
  }, [terrain, ring, rainMm, hours, afterHours, losses, mode, breach, breachRect, river, breachQ]);

  /** quick pass one zoom coarser (~33 m, the whole spread in a few seconds), then the 16 m run */
  const run = useCallback(async () => {
    if (!check.ok || !check.plan || !terrain || !terrainMeta) return;
    const fine = check.plan;
    const id = ++runId.current;
    setRefining(null);
    let coarse: Domain | null = null;
    if (fine.z === terrainMeta.maxzoom) {
      const p = planDomain(ring, fine.z - 1, terrainMeta.bounds, 520, true);
      if (!('error' in p)) coarse = p;
    }
    const ok = await runOn(coarse ?? fine, 'preview', id);
    if (ok && coarse && runId.current === id) void runOn(fine, 'full', id);
  }, [check, terrain, terrainMeta, ring, runOn]);

  /** stop the run now: the water so far stays, and can be played back */
  const stop = useCallback(() => {
    runId.current++;
    setRefining(null);
    worker.current?.terminate();
    worker.current = null;
    if (snaps.current.length > 1) {
      setSeries(snaps.current.map((x) => ({ minute: x.t / 60, stored: x.stats.storedVolume, out: x.stats.outflowVolume })));
      setStatus('done');
    } else {
      setStatus('idle');
      setDomain(null);
    }
  }, []);


  // redraw whenever a new snapshot arrives during the run, or the domain changes
  useEffect(() => {
    if (nSnaps > 0) draw(minuteRef.current);
  }, [nSnaps, draw]);

  /* ---- playback ---- */
  useEffect(() => {
    if (!playing || status !== 'done') return;
    let raf = 0;
    let last = performance.now();
    let ui = 0;
    if (minuteRef.current >= lastMin) minuteRef.current = 0;
    const tick = (now: number) => {
      if (now - last < 32) { raf = requestAnimationFrame(tick); return; }
      const dt = (now - last) / 1000;
      last = now;
      let m = minuteRef.current + (dt * lastMin) / loopSeconds;
      if (m >= lastMin) {
        m = lastMin;
        setPlaying(false);
      }
      minuteRef.current = m;
      draw(m);
      if (now - ui > 100 || m === lastMin) {
        ui = now;
        setMinuteState(m);
      }
      if (m < lastMin) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, status, lastMin, draw, loopSeconds]);

  const depthAt = useCallback(
    (lng: number, lat: number): number | null => {
      if (!domain || !shown.current || snaps.current.length === 0) return null;
      const x = Math.floor(((lng - domain.coordinates[0][0]) / (domain.coordinates[1][0] - domain.coordinates[0][0])) * domain.nx);
      // the grid is uniform in Mercator, not in latitude
      const toY = (la: number) => Math.log(Math.tan(Math.PI / 4 + (la * Math.PI) / 360));
      const y0 = toY(domain.coordinates[0][1]);
      const y1 = toY(domain.coordinates[2][1]);
      const y = Math.floor(((y0 - toY(lat)) / (y0 - y1)) * domain.ny);
      if (x < 0 || y < 0 || x >= domain.nx || y >= domain.ny) return null;
      return shown.current[y * domain.nx + x] / 100;
    },
    [domain],
  );

  const stats = useMemo(() => {
    const s = snaps.current;
    if (!s.length || !domain) return null;
    const i = Math.min(s.length - 1, Math.round((minute * 60) / snapRef.current));
    const st = s[i].stats;
    const cell = (domain.dx * domain.dx) / 1e6;
    return {
      rainVolume: st.rainVolume,
      runoffVolume: st.effectiveRainVolume,
      stored: st.storedVolume,
      out: st.outflowVolume,
      wet1: st.wetCells1cm * cell,
      wet3: st.wetCells3cm * cell,
      maxDepth: st.maxDepth,
      maxSpeed: st.maxSpeed,
      inflow: st.inflowVolume ?? 0,
    };
    // minute and nSnaps drive the recalculation
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [minute, nSnaps, domain]);

  const raining = mode === 'rain' && minute < hours * 60 && (status === 'running' || status === 'done');
  const rainRateMmH = raining ? rainMm / hours : 0;

  return {
    ring,
    drawing,
    closed,
    areaKm2,
    startDrawing,
    addPoint,
    finishDrawing,
    useOutline,
    startRect,
    rectDraw,
    leadMin,
    setLeadMin,
    clear,
    rainMm,
    setRainMm,
    hours,
    setHours,
    afterHours,
    setAfterHours,
    losses,
    setLosses,
    check,
    run,
    status,
    progress,
    error,
    minute,
    setMinute,
    lastMin,
    totalMin,
    playing,
    setPlaying,
    canvas,
    domain,
    depthAt,
    stats,
    ponds,
    runtime,
    series,
    rainRateMmH,
    raining,
    loopSeconds,
    setLoopSeconds,
    stop,
    refining,
    danger,
    setDanger,
    hazard,
    breachRect,
    rectStart,
    pickCorner,
    mode,
    breach,
    picking,
    setPicking,
    startPicking,
    setBreach,
    riverCusecs,
    setRiverCusecs,
    sharePct,
    setSharePct,
    breachQ,
    riverLine: river?.line ?? null,
  };
}

export type RainTest = ReturnType<typeof useRainTest>;

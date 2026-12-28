/**
 * Riverine (Ravi) flood simulation — DUMMY discharges.
 *
 *   npx tsx scripts/riversim/run.ts <scenarioId|all> [zoom=12]
 *
 * Same solver, grid (~33 m), terrain (GEM-15) and roughness (ESA WorldCover) as
 * the rain runs, but no rain: water enters as a river discharge Q(t) at the
 * upstream end of the Ravi (where it crosses into the model area from the
 * north-east, ~2-4 km downstream of the grid edge, spread over the river cells
 * there) and flows down the valley to leave across the south-west grid edge.
 * The hydrographs in scripts/citysim/storms.mjs are illustrative (dummy).
 *
 * Writes public/data/storms/<id>/ in the same format as the rain runs:
 * frames (R = depth code, G = speed), max.png, areas.json, stats.json, with
 * extra per-frame `inflow_m3s`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { LocalInertial } from '../../src/sim/localInertial';
import { STORMS } from '../citysim/storms.mjs';
import { modelGrid, rasterizeFile, loadTerrain, hazardClass, depthCode, writeRaw, writePng, useUnits as initialiseUnits, unitsLoc, writeAreas } from '../citysim/run';

const ROOT = path.resolve(import.meta.dirname, '../..');
const TILE = 256;
const worldPx = (z: number) => TILE * 2 ** z;
const lonToPx = (lon: number, z: number) => ((lon + 180) / 360) * worldPx(z);
const latToPx = (lat: number, z: number) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * worldPx(z);
};
const pxToLon = (x: number, z: number) => (x / worldPx(z)) * 360 - 180;
const pxToLat = (y: number, z: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / worldPx(z)))) * 180) / Math.PI;

const FRAME_MIN = 10; // statistics every 10 minutes
const IMAGE_MIN = 30; // map frames every 30 minutes (48 h run)

function main() {
  const which = process.argv[2] ?? 'ravi_mid';
  const z = Number(process.argv[3] ?? 12);
  const { g, mask: modelMask } = modelGrid(z);
  const N = g.nx * g.ny;
  const mask = rasterizeFile('public/data/boundary/lahore_district.geojson', g);
  const zt = loadTerrain(g);
  const lc = new Uint8Array(fs.readFileSync(path.join(ROOT, `scripts/citysim/cache/landcover_z${z}.bin`)));
  const runoff = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/real/runoff.json'), 'utf8'));
  const nOf = new Map<number, number>();
  for (const c of runoff.land_cover.classes) nOf.set(c.code, c.manning_n);
  const manningGrid = new Float32Array(N);
  for (let k = 0; k < N; k++) manningGrid[k] = lc[k] === 80 ? 0.035 : nOf.get(lc[k]) ?? 0.05;

  // ---- the Ravi: centreline (upstream first) and river area, on the grid ----
  const rv = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/river/ravi.geojson'), 'utf8'));
  const line: [number, number][] = rv.features[0].geometry.coordinates;
  const P = line.map(([lo, la]) => [lonToPx(lo, z) - g.px0, latToPx(la, z) - g.py0]);
  const channel = new Uint8Array(N);
  // cells within ~250 m of the centreline count as the river channel (for "out of bank")
  const rCh = 250 / g.dx;
  const stamp = (x: number, y: number, r: number, out: Set<number> | null) => {
    for (let j = Math.floor(y - r); j <= Math.ceil(y + r); j++)
      for (let i = Math.floor(x - r); i <= Math.ceil(x + r); i++) {
        if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) continue;
        if ((i + 0.5 - x) ** 2 + (j + 0.5 - y) ** 2 > r * r) continue;
        const k = j * g.nx + i;
        channel[k] = 1;
        out?.add(k);
      }
  };
  // dense samples of the centreline with chainage (grid cells)
  const S: { x: number; y: number; c: number; tx: number; ty: number }[] = [];
  {
    let along = 0;
    for (let a = 0; a + 1 < P.length; a++) {
      const [x0, y0] = P[a], [x1, y1] = P[a + 1];
      const L = Math.hypot(x1 - x0, y1 - y0);
      if (L === 0) continue;
      const n = Math.max(1, Math.ceil(L / 0.5));
      for (let s2 = 0; s2 < n; s2++)
        S.push({ x: x0 + ((x1 - x0) * s2) / n, y: y0 + ((y1 - y0) * s2) / n, c: along + (L * s2) / n, tx: (x1 - x0) / L, ty: (y1 - y0) / L });
      along += L;
    }
  }
  // the line wanders along the grid's north edge at first; the river "enters" after its
  // last approach to within 40 cells of the north or east edge
  let lastNear = -1;
  S.forEach((p, i) => { if (p.y < 150 || p.x > g.nx - 40) lastNear = i; });
  const c0 = S[lastNear + 1].c + 500 / g.dx; // wall here
  const inflow = new Set<number>();
  for (const p of S) {
    const inside = p.x > 1 && p.y > 1 && p.x < g.nx - 1 && p.y < g.ny - 1;
    if (!inside || p.c < c0) continue;
    const dm = (p.c - c0) * g.dx;
    stamp(p.x, p.y, rCh, dm >= 1000 && dm <= 2500 ? inflow : null);
  }
  if (!inflow.size) throw new Error('no inflow cells: the Ravi does not cross the model grid');
  // close the valley with a wall across it at c0 (perpendicular, ±6 km), and drop
  // everything upstream of it, so the inflow goes downstream only
  {
    const w = S.find((p) => p.c >= c0)!;
    const half = 6000 / g.dx;
    let n = 0;
    for (let t = -half; t <= half; t += 0.25) {
      const x = w.x - w.ty * t, y = w.y + w.tx * t;
      for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const i = Math.floor(x) + di, j = Math.floor(y) + dj;
        if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) continue;
        const k = j * g.nx + i;
        if (Number.isFinite(zt[k])) { zt[k] = NaN; n++; }
      }
    }
    console.log('valley wall', n, 'cells at', w.x.toFixed(0), w.y.toFixed(0));
  }
  // burn a continuous river bed: the 33 m DEM has bridges, embankment crossings and
  // noise across the channel that would dam the river. Along the centreline, take the
  // lowest ground near each point, force it to fall downstream (running minimum, at least
  // 0.1 m per km), and lower the channel core (within 150 m) to 2 m below that line.
  {
    const rCore = 200 / g.dx, rLook = 250 / g.dx;
    const pts: { x: number; y: number; zmin: number }[] = [];
    for (let si = 0; si < S.length; si += 2) {
      {
        const { x, y } = S[si];
        if (S[si].c < c0 + 2 || x < 1 || y < 1 || x >= g.nx - 1 || y >= g.ny - 1) continue;
        let zmin = Infinity;
        for (let j = Math.floor(y - rLook); j <= Math.ceil(y + rLook); j++)
          for (let i = Math.floor(x - rLook); i <= Math.ceil(x + rLook); i++) {
            if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) continue;
            const v = zt[j * g.nx + i];
            if (Number.isFinite(v) && v < zmin) zmin = v;
          }
        if (Number.isFinite(zmin)) pts.push({ x, y, zmin });
      }
    }
    const drop = 0.1e-3 * g.dx; // 0.1 m per km, per cell step
    let run = Infinity;
    const bedProfile: number[] = [];
    for (const p of pts) { run = Math.min(run - drop, p.zmin); bedProfile.push(run - 4); }
    let burned = 0;
    pts.forEach((p, idx) => {
      const bed = bedProfile[idx];
      for (let j = Math.floor(p.y - rCore); j <= Math.ceil(p.y + rCore); j++)
        for (let i = Math.floor(p.x - rCore); i <= Math.ceil(p.x + rCore); i++) {
          if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) continue;
          if ((i + 0.5 - p.x) ** 2 + (j + 0.5 - p.y) ** 2 > rCore * rCore) continue;
          const k = j * g.nx + i;
          if (Number.isFinite(zt[k]) && zt[k] > bed) { zt[k] = bed; burned++; }
        }
    });
    console.log('bed burned', burned, 'cell lowerings; bed', bedProfile[0]?.toFixed(1), '→', bedProfile[bedProfile.length - 1]?.toFixed(1), 'm');
  }
  const inflowCells = Int32Array.from(inflow);
  console.log('grid', g.nx, g.ny, 'channel cells', channel.reduce((a, b) => a + b, 0), 'inflow cells', inflowCells.length);

  initialiseUnits(z, N);
  const list = STORMS.filter((s) => s.group === 'river' && (which === 'all' || s.id === which));
  if (!list.length) throw new Error(`unknown river scenario ${which}`);
  const cellKm2 = (g.dx * g.dx) / 1e6;
  const testHours = Number(process.env.RIVER_TEST_HOURS || 0); // quick check: run only this many hours
  for (const sc0 of list) {
    const sc = testHours ? { ...sc0, sim_hours: testHours } : sc0;
    const t0 = Date.now();
    const out = path.join(ROOT, `public/data/storms/${sc.id}`);
    fs.rmSync(out, { recursive: true, force: true });
    fs.mkdirSync(out, { recursive: true });
    const sim = new LocalInertial({
      nx: g.nx, ny: g.ny, dx: g.dx, z: zt, rainMask: new Uint8Array(N),
      rainMm: 0, rainSeconds: 1, cn: null, manning: 0.05, manningGrid,
      totalSeconds: sc.sim_hours * 3600, maxDt: 10,
      inflow: { cells: inflowCells, tSec: sc.hydro.t_h.map((h: number) => h * 3600), q: sc.hydro.q_m3s },
    });
    const nFrames = (sc.sim_hours * 60) / FRAME_MIN + 1;
    const every = IMAGE_MIN / FRAME_MIN;
    const maxD = new Float32Array(N);
    const maxHaz = new Uint8Array(N);
    const first15 = new Uint16Array(N).fill(65535);
    const first50 = new Uint16Array(N).fill(65535);
    const frames: Record<string, number>[] = [];
    const perFrame: { b15: Map<number, number>; b50: Map<number, number> }[] = [];
    // the dry valley first fills with base flow; that water is the river, not a flood
    for (let f = 0; f < nFrames; f++) {
      const tMin = f * FRAME_MIN;
      sim.runTo(tMin * 60);
      const h = sim.h;
      let a15 = 0, a50 = 0, ob15 = 0, b15 = 0, deep = 0, deepK = -1, vol = 0;
      const haz = [0, 0, 0, 0, 0, 0, 0];
      const img = f % every === 0 ? Buffer.alloc(N * 4) : null;
      for (let k = 0; k < N; k++) {
        const o = k * 4;
        const hk = h[k];
        if (img) img[o + 3] = 255;
        if (hk < 0.01 || !modelMask[k]) continue;
        const [u, w] = sim.velocity(k);
        const sp = Math.hypot(u, w);
        if (img) { img[o] = depthCode(hk); img[o + 1] = Math.min(255, Math.round(sp * 50)); }
        if (hk > maxD[k]) maxD[k] = hk;
        if (!mask[k]) continue; // statistics: Lahore District only
        vol += hk;
        const hc = hazardClass(hk, sp);
        haz[hc]++;
        if (!channel[k] && hc > maxHaz[k]) maxHaz[k] = hc;
        if (hk >= 0.15) {
          a15++;
          if (!channel[k]) { ob15++; if (lc[k] === 50) b15++; if (first15[k] === 65535) first15[k] = tMin; }
        }
        if (hk >= 0.5) { a50++; if (!channel[k] && first50[k] === 65535) first50[k] = tMin; }
        if (hk > deep && !channel[k]) { deep = hk; deepK = k; }
      }
      if (img) writeRaw(path.join(out, `f${String(f / every).padStart(3, '0')}.png`), g.nx, g.ny, img);
      {
        const m15 = new Map<number, number>(), m50 = new Map<number, number>();
        const loc = unitsLoc();
        for (let k = 0; k < N; k++) {
          if (lc[k] !== 50 || !mask[k] || channel[k] || h[k] < 0.15) continue;
          const u = loc[k];
          if (u === 65535) continue;
          m15.set(u, (m15.get(u) ?? 0) + 1);
          if (h[k] >= 0.5) m50.set(u, (m50.get(u) ?? 0) + 1);
        }
        perFrame.push({ b15: m15, b50: m50 });
      }
      frames.push({
        t_min: tMin,
        rain_mm_h: 0,
        rain_so_far_mm: 0,
        inflow_m3s: Math.round(sim.inflowQ(tMin * 60)),
        flooded15_km2: Math.round(a15 * cellKm2 * 100) / 100,
        deep50_km2: Math.round(a50 * cellKm2 * 100) / 100,
        out_of_bank15_km2: Math.round(ob15 * cellKm2 * 100) / 100,
        built15_km2: Math.round(b15 * cellKm2 * 100) / 100,
        deepest_m: Math.round(deep * 100) / 100,
        deepest_lon: deepK >= 0 ? Math.round(pxToLon(g.px0 + (deepK % g.nx) + 0.5, z) * 1e5) / 1e5 : 0,
        deepest_lat: deepK >= 0 ? Math.round(pxToLat(g.py0 + Math.floor(deepK / g.nx) + 0.5, z) * 1e5) / 1e5 : 0,
        stored_m3: Math.round(vol * g.dx * g.dx),
        ...Object.fromEntries(haz.slice(1).map((c, i) => [`h${i + 1}_km2`, Math.round(c * cellKm2 * 100) / 100])),
      });
      process.stdout.write(`\r${sc.id} ${f + 1}/${nFrames} t=${(tMin / 60).toFixed(1)} h Q=${frames[f].inflow_m3s} m3/s out-of-bank ${frames[f].out_of_bank15_km2} km2   `);
    }
    writePng(path.join(out, 'max.png'), g.nx, g.ny, (o, k, d) => {
      d[o] = modelMask[k] ? depthCode(maxD[k]) : 0; d[o + 1] = mask[k] && !channel[k] ? maxHaz[k] : 0; d[o + 2] = 0; d[o + 3] = 255;
    });
    // warning areas count only water outside the river channel
    const maxOut = new Float32Array(N);
    for (let k = 0; k < N; k++) maxOut[k] = channel[k] || !mask[k] ? 0 : maxD[k];
    writeAreas(out, z, g, mask, lc, maxOut, first15, first50, frames.length, perFrame, FRAME_MIN,
      'A crossing counts as cut when the model water in its cell reaches 0.3 m (river flood, dummy discharges). Deck and bank heights are not known.');
    if (process.env.RIVER_DEBUG) {
      fs.writeFileSync('/tmp/zt.f32', Buffer.from(zt.buffer));
      fs.writeFileSync('/tmp/h.f32', Buffer.from(Float32Array.from(sim.h).buffer));
      fs.writeFileSync('/tmp/maxd.f32', Buffer.from(maxD.buffer));
    }
    const st = sim.stats();
    fs.writeFileSync(path.join(out, 'stats.json'), JSON.stringify({
      storm: { ...sc },
      grid: { z, nx: g.nx, ny: g.ny, dx_m: Math.round(g.dx * 100) / 100, coordinates: g.coordinates },
      frame_minutes: FRAME_MIN,
      image_minutes: IMAGE_MIN,
      depth_code: '1..200 = cm; 201..255 = 2 m + (code-200) x 10 cm; 0 = under 1 cm. Speed (G) in 2 cm/s steps.',
      river: { inflow_cells: inflowCells.length, channel_rule: 'cells within 250 m of the OSM Ravi centreline', note: sc.note },
      mass_balance: {
        rain_m3: 0, runoff_m3: Math.round(st.inflowVolume),
        inflow_m3: Math.round(st.inflowVolume), stored_m3: Math.round(st.storedVolume), outflow_m3: Math.round(st.outflowVolume),
        error_pct: Math.round(((st.inflowVolume - st.storedVolume - st.outflowVolume) / Math.max(1, st.inflowVolume)) * 1e6) / 1e4,
      },
      runtime_s: Math.round((Date.now() - t0) / 1000),
      frames,
    }));
    console.log(`\n${sc.id} done in ${Math.round((Date.now() - t0) / 1000)} s`);
  }
}

main();

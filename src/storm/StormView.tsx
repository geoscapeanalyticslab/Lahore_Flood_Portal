import {coverage} from '../fis/coverage';
import OrangeLine from './OrangeLine';
import { MethodCard, useSusceptibility } from '../fis/Susceptibility';
import ForecastRun, {clock as alertClock,footprint,type Alert} from '../fis/ForecastRun';
import RoutePanel from '../fis/RoutePanel';
import type {Point} from '../fis/routing';
import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchJson } from '../lib/data';
import StormMap, { type Camera, type MapLabel } from './StormMap';
import Timeline from './Timeline';
import RainSky from './RainSky';
import BreachPanel from '../components/BreachPanel';
import { Marker, type Map as MlMap } from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';
import { buildAgents, type AgentSummary } from './agents';
import { mapillaryToken } from '../config/mapillaryToken';
import InputsTab from './InputsTab';
import Raindrops, { type FlowSample } from './Raindrops';
import Traffic from './Traffic';
import { loadElevation, pointInRing } from '../sim/grid';
import RainTestPanel from '../components/RainTestPanel';
import { AreaRain } from '../components/WaterOverlays';
import { useRainTest } from '../sim/useRainTest';
import type { LayerConfig } from '../lib/types';
import CompareTab, { type CompareState } from './CompareTab';
import RoadmapSection from './RoadmapSection';
import DepthCard, { type DepthInfo, type PlaceKind } from './DepthCard';
import { km, hotspotDepth, planScenario, useFisData, useScenarioClock, ZONE_COLORS } from '../fis/data';
import FisLayers, { type LayerKey, type Selection } from '../fis/FisLayers';
import Legend from '../fis/Legend';
import CameraPanel from '../fis/CameraPanel';
import Landing from '../fis/Landing';
import { Alerts, CamerasPanel, Card, DepartmentsPanel, DetailCard, ForecastPanel, Kpis, OverviewPanel, ResponsePanel, TABS, VIEWS, type FisTab } from '../fis/Panels';

/** which FIS layers each tab shows when it opens */
function tabLayers(tab: FisTab): Record<LayerKey, boolean> {
  const o = { depth: false, hazard: false, collects: false, natural: true, forecast: false, hotspots: false, rescue: false, wasa: false, shelters: false, cameras: false, incidents: false, ucs: false, zones: false, scenario: true, avoid: true, traffic: false, people: false } as Record<LayerKey, boolean>;
  const on: Record<FisTab, LayerKey[]> = {
    gfsm: [],
    overview: ['forecast'],
    forecast: ['forecast'],
    urban: [],
    river: ['zones'],
    cameras: [],
    departments: ['rescue', 'wasa', 'shelters', 'incidents'],
    response: ['ucs', 'hotspots', 'rescue', 'wasa', 'shelters'],
  };
  for (const k of on[tab]) o[k] = true;
  return o;
}

const FlatStormMap = lazy(() => import('./FlatStormMap'));
const MLY = mapillaryToken();
import { HAZARD, hazardClass, loadFrame, loadMaxDepth, paintDifference, paint, type Frame, type PaintMode, type StormIndex, type StormStats } from './frames';

/* ---------- helpers ---------- */
const BUILD = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';
const fmtT = (m: number) => `T+${Math.floor(m / 60)}h ${String(Math.floor(m % 60)).padStart(2, '0')}m`;
const clock = (startH: number, m: number) => {
  const t = startH * 60 + m;
  return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
};
const rpLabel = (rp?: number) => (rp ? `1 in ${rp} years` : '');
const TILE = 256;
const lonToPx = (lon: number, z: number) => ((lon + 180) / 360) * TILE * 2 ** z;
const latToPx = (lat: number, z: number) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * TILE * 2 ** z;
};

interface AreaRow { name: string; parent?: string; lon?: number; lat?: number; level: 'severe' | 'warning' | 'watch'; first50_min?: number | null; first15_min?: number | null; people_flooded?: number | null; people_total?: number | null }
interface Crossing { kind: string; name: string | null; osm: string; lon: number; lat: number; peak_m: number; cut: boolean; cut_from_min: number | null }
interface AreasFile {
  unit_label: string; source: string; rule: string; areas: AreaRow[];
  tehsils: { name: string; people_total: number; people_flooded: number; people_deep: number; flooded15_km2: number }[];
  lead_time: { note: string; by_lead: { lead_min: number; people_at_risk: number; reach_safety: number[] }[] };
  crossings: { rule: string; source: string; items: Crossing[] };
}

type Chip = 'flow' | 'hazard' | 'natural' | 'people' | 'satellite' | 'ground' | 'realistic' | 'lightning' | 'photos' | 'zones' | 'depth' | 'drops' | 'traffic';

type Tab = 'example' | 'mine' | 'draw' | 'alerts' | 'data' | 'river';

const TERRAIN: LayerConfig = { id: 'gem15_terrain', name: 'GEM-15', group: 'Terrain', path: 'data/terrain/{z}/{x}/{y}.png', metaPath: 'data/terrain/terrain.json', type: 'raster-dem', units: 'm', source: 'GEM-15', data_date: null, status: 'verified', crs: 'EPSG:3857 tiles', defaultOn: true } as unknown as LayerConfig;
const DISTRICT_BOUNDS: [[number, number], [number, number]] = [[74.0, 31.2], [74.655, 31.715]];

export default function StormView() {
  const [index, setIndex] = useState<StormIndex | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [stormId, setStormId] = useState('d10_3h');
  const [stats, setStats] = useState<StormStats | null>(null);
  const [areas, setAreas] = useState<AreasFile | null>(null);
  const [tMin, setTMin] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(10); // simulated minutes per second
  const [startH, setStartH] = useState(10);
  const [tab, setTab] = useState<Tab>('example');
  // on a phone the panels start folded away so the whole district is visible
  const [dropCount] = useState(6000);
  const [floodType, setFloodTypeRaw] = useState<'flash' | 'river'>('flash');
  const lastPick = useRef<{ flash: string; river: string }>({ flash: 'd10_3h', river: 'ravi_mid' });
  const [cmp, setCmp] = useState<CompareState>({ a: 'S1', b: 'S2', showMap: false });
  const [diffCanvas, setDiffCanvas] = useState<HTMLCanvasElement | null>(null);
  // default look: plain light map, 3D terrain and buildings, tilted (the 'Realistic' view)
  const [options,setOptions]=useState(false);
  const [flat,setFlat] = useState(() => new URLSearchParams(window.location.search).get('map') === '2d');
  const [flatRoute,setFlatRoute] = useState<FeatureCollection|null>(null);
  const MapView = flat ? FlatStormMap : StormMap;
  const [metro,setMetro]=useState(false);
  const [fisTab, setFisTab] = useState<FisTab>('overview');
  const [landing, setLanding] = useState(true);
  const showModel = fisTab === 'urban' || fisTab === 'river';
  const test = useRainTest(TERRAIN, 'data/boundary/lahore_district.geojson');
  const testLive = (test.status === 'running' || test.status === 'done') && !!test.domain && !!test.canvas;
  const cityActive=showModel && !landing && test.status==='idle' && !test.picking && !test.drawing;
  const [chips, setChips] = useState<Record<Chip, boolean>>({ flow: true, hazard: false, natural: true, people: false, satellite: false, ground: true, realistic: true, lightning: true, photos: false, zones: false, depth: true, drops: false, traffic: false });
  const [basemap, setBasemap] = useState<'styled' | 'street' | 'satellite'>('styled');
  // slow device: fewer details and effects (decided at start, and again if the map runs slowly)
  const [lowPower, setLowPower] = useState(() => {
    if (typeof navigator === 'undefined') return false;
    const nav = navigator as Navigator & { deviceMemory?: number };
    return (nav.hardwareConcurrency ?? 8) <= 4 || (nav.deviceMemory ?? 8) <= 4;
  });
  const [camera, setCamera] = useState<Camera | null>(null);
  const [canvasVersion, setCanvasVersion] = useState(0);
  const [buffering, setBuffering] = useState(false);
  const [frameError, setFrameError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [frameAt,setFrameAt]=useState<string>('');
  const [alertSub, setAlertSub] = useState<'areas' | 'crossings' | 'lead'>('areas');
  const toggle = (c: Chip) => setChips((s) => ({ ...s, [c]: !s[c] }));
  const setFloodType = (t: 'flash' | 'river') => {
    if (t === floodType) return;
    lastPick.current[floodType] = stormId;
    test.clear();
    setFloodTypeRaw(t);
    setStormId(lastPick.current[t]);
    setPlaying(false);
    setTab(t === 'river' ? 'river' : 'example');
    setSpeed(t === 'river' ? 60 : 10);
    setPick(null);
  };

  /* ---- data ---- */
  useEffect(() => {
    fetchJson<StormIndex>(`data/storms/index.json?b=${BUILD}`).then(setIndex).catch((e) => setErr(String(e)));
  }, []);
  useEffect(() => {
    let stale=false;
    pair.current=null;setFrameAt('');setBuffering(false);setFrameError(false);
    setStats(null);
    setAreas(null);
    if(index) setErr(null);
    setTMin(0);
    const s = index?.storms.find((x) => x.id === stormId);
    if (!s?.has_results || !showModel || landing) return;
    fetchJson<StormStats>(`data/storms/${stormId}/stats.json?b=${BUILD}`).then(v=>{if(!stale)setStats(v);}).catch((e) => {if(!stale)setErr(String(e));});
    fetchJson<AreasFile>(`data/storms/${stormId}/areas.json?b=${BUILD}`).then(v=>{if(!stale)setAreas(v);}).catch(() => {});
    return ()=>{stale=true;};
  }, [stormId, index,showModel,landing]);

  const storm = index?.storms.find((s) => s.id === stormId) ?? null;
  const total = (storm?.sim_hours ?? 6) * 60;
  const fIdx = Math.min(Math.floor(tMin / (stats?.frame_minutes ?? 5)), (stats?.frames.length ?? 1) - 1);
  const fNow = stats?.frames[Math.max(0, fIdx)];
  const isRiver = floodType === 'river';
  const rainNow = isRiver ? 0 : storm ? (storm.hyeto[Math.floor(tMin / storm.block_min)] ?? 0) * (60 / storm.block_min) : 0;

  /* ---- playback clock ---- */
  useEffect(() => {
    if (!playing || !cityActive || !stats || buffering || frameError) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      if (document.hidden || !pair.current) last = now;
      if(now-last<45){raf=requestAnimationFrame(tick);return;}
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      setTMin((t) => {
        const n = t + dt * speed;
        if (n >= total) { setPlaying(false); return total; }
        return n;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, total, cityActive, stats, buffering, frameError]);

  /* ---- paint the water canvas ---- */
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastDraw = useRef(0);
  const imgRef = useRef<ImageData | null>(null);
  const pair = useRef<{ a: Frame; b: Frame; w: number; index: number; storm: string } | null>(null);
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  useEffect(() => {
    if (!stats || !cityActive) { setCanvas(null); return; }
    const c = document.createElement('canvas');
    c.width = stats.grid.nx;
    c.height = stats.grid.ny;
    const g = c.getContext('2d');
    if (!g) return; // no 2D canvas (e.g. a test environment)
    canvasRef.current = c;
    imgRef.current = g.createImageData(c.width, c.height);
    setCanvas(c);
    return () => {canvasRef.current=null; imgRef.current=null; pair.current=null;};
  }, [stats,cityActive]);

  // scenario comparison map (difference of maximum depth, B − A)
  useEffect(() => {
    if (!cmp.showMap || !stats) { setDiffCanvas(null); return; }
    let cancelled = false;
    Promise.all([loadMaxDepth(cmp.a), loadMaxDepth(cmp.b)]).then(([a, b]) => {
      if (cancelled || a.length !== b.length || a.length !== stats.grid.nx * stats.grid.ny) return;
      const c = document.createElement('canvas');
      c.width = stats.grid.nx;
      c.height = stats.grid.ny;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      const img = ctx.createImageData(c.width, c.height);
      paintDifference(img, a, b);
      ctx.putImageData(img, 0, 0);
      setDiffCanvas(c);
    }).catch((e) => setErr(String(e)));
    return () => { cancelled = true; };
  }, [cmp.showMap, cmp.a, cmp.b, stats]);

  const mode: PaintMode = chips.hazard ? 'hazard' : 'depth';
  const drawNow = useCallback((phase: number) => {
    const c = canvasRef.current, img = imgRef.current, pr = pair.current;
    if (!c || !img || !pr) return;
    const detail = !lowPower && !flat && (mapObjRef.current?.getZoom() ?? 0) >= 12.5;
    paint(img, pr.a, pr.b, pr.w, mode, chips.flow && mode === 'depth', phase, detail);
    c.getContext('2d')?.putImageData(img, 0, 0);
    if (!flat) setCanvasVersion((v) => v + 1);
  }, [mode, chips.flow, lowPower, flat]);

  const step = stats?.image_minutes ?? 10;
  const lastFrame = stats ? Math.floor((stats.frames.length-1)*stats.frame_minutes/step) : 0;
  const fa = Math.max(0, Math.min(lastFrame, Math.floor(tMin / step)));
  const [zoneCanvas, setZoneCanvas] = useState<HTMLCanvasElement | null>(null);
  const waterVisible = chips.depth && !diffCanvas && !zoneCanvas;

  useEffect(() => {
    if (!cityActive || !stats || !canvas || canvas !== canvasRef.current) return;
    const id = stats.storm.id;
    const fb = Math.min(lastFrame, fa+1);
    let cancelled = false;
    const current = pair.current;
    const draw = (a:Frame, b:Frame) => {
      if (cancelled) return;
      if ([a,b].some(f=>f.width!==canvas.width || f.height!==canvas.height))
        throw Error('Storm raster size differs from model grid');
      const w = fa===fb ? 0 : Math.max(0, Math.min(1, (tMin-fa*step)/step));
      pair.current = {a,b,w,index:fa,storm:id};
      if (!playing) setFrameAt(id+'-'+tMin);
      const now = performance.now();
      if (!waterVisible || (playing && current?.index===fa && now-lastDraw.current < (lowPower ? 118 : 75))) return;
      lastDraw.current = now;
      drawNow(now/1000);
    };
    if (current && current.index===fa && current.storm===id) {
      draw(current.a,current.b);
      return;
    }
    // Clear the stale overlay after a seek. A normal advance only needs
    // a new endpoint and keeps the previous blend until both are available.
    if (current && (Math.abs(current.index-fa)>1 || !playing)) {
      canvas.getContext('2d')?.clearRect(0,0,canvas.width,canvas.height);
      setCanvasVersion(v=>v+1);
    }
    // Wait for both endpoints before advancing. A slow connection must never
    // give a new clock time to an old depth reading or a rescue route.
    pair.current = null;
    setFrameAt('');
    setFrameError(false);
    const timer = window.setTimeout(()=>{
      setBuffering(true);
      canvas.getContext('2d')?.clearRect(0,0,canvas.width,canvas.height);
      setCanvasVersion(v=>v+1);
    },150);
    Promise.all([loadFrame(id,fa),loadFrame(id,fb)]).then(([a,b])=>{
      if (cancelled) return;
      window.clearTimeout(timer);
      setBuffering(false);
      draw(a,b);
    }).catch(()=>{
      if (cancelled) return;
      window.clearTimeout(timer);
      setBuffering(false);
      setPlaying(false);
      setFrameError(true);
      canvas.getContext('2d')?.clearRect(0,0,canvas.width,canvas.height);
      setCanvasVersion(v=>v+1);
    });
    return () => {cancelled=true; window.clearTimeout(timer);};
  }, [fa,lastFrame,step,tMin,stats,canvas,drawNow,cityActive,playing,waterVisible,lowPower,retry]);

  useEffect(() => {
    if (!stats || !cityActive || !playing) return;
    for (let k=fa+2; k<=Math.min(lastFrame,fa+4); k++)
      void loadFrame(stats.storm.id,k).catch(()=>{});
  }, [stats,cityActive,playing,fa,lastFrame]);

  // flowing-water shimmer keeps moving even when paused
  // (only when zoomed in enough to see it, and never while the map is being dragged)
  const moving = useRef(false);
  useEffect(() => {
    if (!cityActive || playing || !waterVisible || !chips.flow || lowPower || mode !== 'depth' || !stats || !mapObjRef.current) return;
    const m = mapObjRef.current;
    moving.current = false;
    const start = () => (moving.current = true);
    const stop = () => (moving.current = false);
    m.on('movestart', start);
    m.on('moveend', stop);
    let raf = 0, lastPaint = 0;
    const tick = (now: number) => {
      if (!moving.current && m.getZoom() >= 12.5 && now - lastPaint > 140) { lastPaint = now; drawNow(now / 1000); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); m.off('movestart', start); m.off('moveend', stop); };
  }, [chips.flow, lowPower, mode, stats, drawNow,cityActive,playing,waterVisible,flat]);

  /* ---- water at a point (current time) ---- */
  const depthAt = useCallback((lng: number, lat: number) => {
    const pr = pair.current;
    if (!stats || !pr || pr.storm!==stats.storm.id) return null;
    const { z, nx, ny } = stats.grid;
    const x0 = lonToPx(stats.grid.coordinates[0][0], z), y0 = latToPx(stats.grid.coordinates[0][1], z);
    const i = Math.floor(lonToPx(lng, z) - x0), j = Math.floor(latToPx(lat, z) - y0);
    if (i < 0 || j < 0 || i >= nx || j >= ny) return null;
    const k = j * nx + i;
    return {
      d: (pr.a.depthCm[k] + (pr.b.depthCm[k] - pr.a.depthCm[k]) * pr.w) / 100,
      v: (pr.a.speed[k] + (pr.b.speed[k] - pr.a.speed[k]) * pr.w) / 50,
    };
  }, [stats]);

  /* ---- ground height on the model grid, for the direction the raindrops move ---- */
  const elev = useRef<Float32Array | null>(null);
  useEffect(() => {
    elev.current = null;
    if (!stats || !cityActive || !chips.drops) return;
    const { z, nx, ny, dx_m, coordinates } = stats.grid;
    const px0 = Math.round(lonToPx(coordinates[0][0], z)), py0 = Math.round(latToPx(coordinates[0][1], z));
    let cancelled = false;
    loadElevation({ z, px0, py0, nx, ny, dx: dx_m, coordinates }, 'data/terrain/{z}/{x}/{y}.png', 'data/terrain/terrain.json')
      .then((e) => { if (!cancelled) elev.current = e; })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [stats,cityActive,chips.drops]);

  /** Water at a point now, and which way it moves: down the slope of the water surface (ground + depth). */
  const sampleFlow = useCallback((lng: number, lat: number): FlowSample | null => {
    const pr = pair.current, zg = elev.current;
    if (!stats || !pr || !zg) return null;
    const { z, nx, ny } = stats.grid;
    const x0 = lonToPx(stats.grid.coordinates[0][0], z), y0 = latToPx(stats.grid.coordinates[0][1], z);
    const i = Math.floor(lonToPx(lng, z) - x0), j = Math.floor(latToPx(lat, z) - y0);
    if (i < 1 || j < 1 || i >= nx - 1 || j >= ny - 1) return null;
    const dAt = (k: number) => (pr.a.depthCm[k] + (pr.b.depthCm[k] - pr.a.depthCm[k]) * pr.w) / 100;
    const k = j * nx + i;
    const d = dAt(k);
    const v = (pr.a.speed[k] + (pr.b.speed[k] - pr.a.speed[k]) * pr.w) / 50;
    const eta = (q: number) => (Number.isFinite(zg[q]) ? zg[q] : zg[k]) + dAt(q);
    const gx = (eta(k + 1) - eta(k - 1)) / 2, gy = (eta(k + nx) - eta(k - nx)) / 2; // per cell, +x east, +y south
    const g = Math.hypot(gx, gy);
    if (g < 1e-6) return { depth: d, east: 0, north: 0 };
    // move against the gradient (downhill); +y on the grid is south, so north = +gy
    return { depth: d, east: (-gx / g) * v, north: (gy / g) * v };
  }, [stats]);

  /* ---- click: depth, speed and hazard at a point ---- */
  const onProbe = useCallback((ll: [number, number]) => {
    if (!stats || !pair.current) return null;
    const w = depthAt(ll[0], ll[1]);
    if (!w) return '<b>Outside the model area</b>';
    const cm = w.d * 100, v = w.v;
    if (cm < 1) return `<b>Dry</b> at ${fmtT(tMin)}<br><span style="color:#64748b">less than 1 cm of water</span>`;
    const hc = hazardClass(cm / 100, v);
    const hz = HAZARD[hc - 1];
    return `<b>${(cm / 100).toFixed(2)} m deep</b>, moving ${v.toFixed(2)} m/s<br>at ${fmtT(tMin)} (${clock(startH, tMin)})<br><span style="display:inline-block;width:9px;height:9px;background:${hz.color};margin-right:4px"></span>${hz.label}: ${hz.who}<br><span style="color:#64748b;font-size:11px">Model cell ${stats.grid.dx_m.toFixed(0)} m — uncalibrated</span>`;
  }, [stats, tMin, startH, depthAt]);

  /* ---- click card: a person / car / house filled to the water depth at the clicked point ---- */
  const [pick, setPick] = useState<{ lng: number; lat: number; kind: PlaceKind } | null>(null);
  const peakArr = useRef<{ id: string; a: Uint16Array } | null>(null);
  useEffect(() => {
    if (!stats || !cityActive) return;
    const id = stats.storm.id;
    if (peakArr.current?.id === id) return;
    let stale = false;
    loadMaxDepth(id).then((a) => { if (!stale) peakArr.current = { id, a }; }).catch(() => {});
    return () => { stale=true; };
  }, [stats,cityActive]);

  /* ---- illustrative people & vehicles ---- */
  const [mapObj, setMapObjState] = useState<MlMap | null>(null);
  const views=TABS.find(([, , keys])=>keys.includes(fisTab))![2];
  const planning = fisTab === "gfsm";
  const gfsm = useSusceptibility(planning, mapObj);
  const mapObjRef = useRef<MlMap | null>(null);
  const setMapObj = useCallback((m: MlMap | null) => { mapObjRef.current = m; setMapObjState(m); }, []);
  const [agents, setAgents] = useState<FeatureCollection | null>(null);
  const [agentSum, setAgentSum] = useState<AgentSummary | null>(null);
  const depthAtRef = useRef(depthAt);
  depthAtRef.current = depthAt;
  useEffect(() => {
    if (!mapObj || !chips.people || !cityActive) { setAgents(null); setAgentSum(null); return; }
    let timer = 0;
    const rebuild = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const r = buildAgents(mapObj, depthAtRef.current);
        setAgents(r.fc);
        setAgentSum(r.sum);
      }, 250);
    };
    rebuild();
    mapObj.on('moveend', rebuild);
    mapObj.on('idle', rebuild);
    const iv = window.setInterval(rebuild, 1500); // follow the water as time moves
    return () => { mapObj.off('moveend', rebuild); mapObj.off('idle', rebuild); window.clearInterval(iv); window.clearTimeout(timer); };
  }, [mapObj, chips.people,cityActive]);

  /* ---- labels ---- */
  /* ---- slow device check: measured only while the map is idle (not while tiles load),
     and twice in a row before the detail is lowered; the user can switch it back ---- */
  const userDetail = useRef(false);
  useEffect(() => {
    if (lowPower || !mapObj || userDetail.current) return;
    let raf = 0, slow = 0, cancelled = false;
    const measure = () => {
      if (cancelled || document.hidden || !mapObj.loaded() || userDetail.current) return;
      cancelAnimationFrame(raf);
      let n = 0;
      const t0 = performance.now();
      const f = () => {
        n++;
        if (performance.now() - t0 < 2500) raf = requestAnimationFrame(f);
        else if (n / 2.5 < 20) { slow++; if (slow >= 2 && !userDetail.current) setLowPower(true); }
        else slow = 0;
      };
      raf = requestAnimationFrame(f);
    };
    let timer = 0;
    const onIdle = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(measure, 1500);
    };
    mapObj.on('idle', onIdle);
    return () => { cancelled = true; window.clearTimeout(timer); mapObj.off('idle', onIdle); cancelAnimationFrame(raf); };
  }, [mapObj, lowPower]);

  const labels = useMemo<MapLabel[]>(() => {
    const out: MapLabel[] = [];
    if (fNow && fNow.deepest_m >= 0.05) out.push({ id: 'deepest', lngLat: [fNow.deepest_lon, fNow.deepest_lat], text: `Deepest: ${fNow.deepest_m.toFixed(1)} m`, tone: 'red' });
    const w = agentSum?.worst;
    if (chips.people && w) out.push({ id: 'agent', lngLat: [w.lng, w.lat], text: `${w.kind === 'car' ? 'Car could be swept away' : 'Person unsafe'}: ${w.d.toFixed(1)} m deep, ${w.v.toFixed(1)} m/s`, tone: 'red' });
    return out;
  }, [fNow, agentSum, chips.people]);

  const padding = useMemo(() => ({ top: 8, bottom: 8, left: 8, right: 8 }), []);

  /* ---- whole district in view on first load, tilted ---- */
  const fitted = useRef(false);
  const fitDistrict = useCallback((pitch: number, duration = 1200) => {
    const m = mapObjRef.current;
    if (flat) {
      setCamera({center:[74.325,31.46], zoom:0, pitch:0,bearing:0});
      return;
    }
    if (!m) return;
    const bearing = pitch > 0 ? -12 : 0;
    // the map already keeps the panels' space as padding, so only a small margin here
    m.setPadding(padding);
    const cam = m.cameraForBounds(DISTRICT_BOUNDS, { padding: 24 });
    if (!cam?.center) return;
    const c = cam.center as unknown as { lng: number; lat: number };
    // A tilted view squeezes the north-south extent, so the height allows more zoom than a flat fit;
    // the east-west width still has to fit.
    const midLat = (DISTRICT_BOUNDS[0][1] + DISTRICT_BOUNDS[1][1]) / 2;
    const wOnly = m.cameraForBounds([[DISTRICT_BOUNDS[0][0], midLat - 0.001], [DISTRICT_BOUNDS[1][0], midLat + 0.001]], { padding: 24 });
    const flatZoom = cam.zoom ?? 10;
    const tiltGain = pitch > 0 ? Math.log2(1 / Math.cos((pitch * Math.PI) / 180)) * 0.85 : 0;
    const fitZoom = Math.min(wOnly?.zoom ?? flatZoom, flatZoom + tiltGain);
    // a tilted view shows less of the far side, so step back a little
    setCamera({ center: [c.lng, c.lat], zoom: fitZoom - (pitch > 0 ? 0.1 : 0), pitch, bearing, duration });
  }, [padding,flat]);
  useEffect(() => {
    if (!mapObj || fitted.current) return;
    fitted.current = true;
    if(!camera) fitDistrict(50, 0);
  }, [mapObj, fitDistrict, camera]);

  /* ---- Realistic on/off: switching off returns to the view you had before ---- */
  const switchToFlat = useCallback(() => {
    const m = mapObjRef.current;
    if (m) {
      const {lng,lat} = m.getCenter();
      setCamera(m.getZoom()<10.5 ? null : {center:[lng,lat],zoom:m.getZoom(),pitch:0,bearing:0});
    }
    setFlat(true);
    setMetro(false);
    setChips(c=>({...c,traffic:false,people:false,drops:false,photos:false}));
  }, []);
  const prevView = useRef<Camera | null>(null);
  const toggleRealistic = () => {
    const m = mapObjRef.current;
    const now: Camera | null = m ? { center: [m.getCenter().lng, m.getCenter().lat], zoom: m.getZoom(), pitch: m.getPitch(), bearing: m.getBearing(), duration: 1200 } : null;
    if (chips.realistic) {
      setChips((c) => ({ ...c, realistic: false }));
      if (prevView.current) setCamera({ ...prevView.current, duration: 1200 });
      else if (now) setCamera({ ...now, pitch: 0, bearing: 0 });
      prevView.current = now;
    } else {
      setChips((c) => ({ ...c, realistic: true }));
      if (prevView.current) setCamera({ ...prevView.current, duration: 1200 });
      else if (now) setCamera({ ...now, pitch: 55, bearing: now.bearing || -12 });
      prevView.current = now;
    }
  };

  const [damage,setDamage]=useState<Point[]>([]);
  const [report,setReport]=useState<Point|null>(null);
  const routePick=useRef<((p:Point)=>void)|null>(null);
  const gridSample=useCallback((x:number,y:number)=>depthAt(x,y)?.d??null,[depthAt]);
  const [forecast,setForecast]=useState<Alert|null>(null);
  const [pending,setPending]=useState(false);
  const submitted=useRef(false);
  const launch=test.run;
  useEffect(()=>{
    if(!pending || submitted.current || !test.check.ok || test.status!=='idle') return;
    submitted.current=true;
    setPending(false);
    void launch();
  },[pending,test.check.ok,test.status,launch]);
  const isForecast=forecast && test.rainMm===forecast.totalMm && test.hours===forecast.hours && test.mode==='rain' && test.closed &&
    test.ring.length===4 && test.ring.every(([x,y],i)=>x===footprint(forecast)[i][0]&&y===footprint(forecast)[i][1]);
  const when=isForecast ? alertClock(forecast.startPKT,test.minute) : fmtT(test.minute);
  const pickInfo: DepthInfo | null = (() => {
    if (!pick || (!testLive && test.status!=='idle')) return null;
    if (testLive) {
      return { kind: pick.kind, depthM: test.depthAt(pick.lng, pick.lat), speedMs: null, peakM: null,
        when, source: test.mode==='breach'?'Ravi breach':isForecast?'Demo forecast':'Local rain' };
    }
    if (!stats || !storm) return null;
    const w = depthAt(pick.lng, pick.lat);
    let peak: number | null = null;
    if (w && peakArr.current?.id === stats.storm.id) {
      const { z, nx } = stats.grid;
      const i = Math.floor(lonToPx(pick.lng, z) - lonToPx(stats.grid.coordinates[0][0], z));
      const j = Math.floor(latToPx(pick.lat, z) - latToPx(stats.grid.coordinates[0][1], z));
      peak = peakArr.current.a[j * nx + i] / 100;
    }
    return { kind: pick.kind, depthM: w ? w.d : null, speedMs: w ? w.v : null, peakM: peak, when: `${fmtT(tMin)} since the ${isRiver ? 'river began to rise' : 'rain began'}`, source: storm.name };
  })();
  // a small pin where the person clicked
  useEffect(() => {
    if (!mapObj || !pick) return;
    const el = document.createElement('div');
    el.style.cssText = 'width:14px;height:14px;border-radius:50%;background:#2f8fd8;border:2px solid #fff;box-shadow:0 0 0 4px rgba(47,143,216,.35),0 1px 4px rgba(0,0,0,.4)';
    const mk = new Marker({ element: el }).setLngLat([pick.lng, pick.lat]).addTo(mapObj);
    return () => { mk.remove(); };
  }, [mapObj, pick]);
  const shapes = useMemo<FeatureCollection | null>(() => {
    const f: FeatureCollection['features'] = [];
    const r = test.ring;
    if (r.length >= 3 && !test.drawing && test.mode === 'rain') f.push({ type: 'Feature', properties: { kind: 'area' }, geometry: { type: 'Polygon', coordinates: [[...r, r[0]]] } });
    if (test.mode === 'breach' && test.breachRect && !test.outlet) {
      const [[a0, a1], [b0, b1]] = test.breachRect;
      f.push({ type: 'Feature', properties: { kind: 'path' }, geometry: { type: 'LineString', coordinates: [[a0, a1], [b0, a1], [b0, b1], [a0, b1], [a0, a1]] } });
    }
    if (test.rectStart) f.push({ type: 'Feature', properties: { kind: 'vertex' }, geometry: { type: 'Point', coordinates: test.rectStart } });
    if (test.drawing && r.length >= 2) f.push({ type: 'Feature', properties: { kind: 'path' }, geometry: { type: 'LineString', coordinates: r } });
    if (test.drawing) r.forEach((pt) => f.push({ type: 'Feature', properties: { kind: 'vertex' }, geometry: { type: 'Point', coordinates: pt } }));
    if (test.mode === 'breach' && test.breach && !test.breachRect) f.push({ type: 'Feature', properties: { kind: 'vertex' }, geometry: { type: 'Point', coordinates: test.breach } });
    if (test.status === 'done') test.ponds.forEach((pd) => f.push({ type: 'Feature', properties: { kind: 'pond', rank: pd.rank }, geometry: { type: 'Point', coordinates: [pd.lng, pd.lat] } }));
    return f.length ? { type: 'FeatureCollection', features: f } : null;
  }, [test.ring, test.drawing, test.status, test.ponds, test.mode, test.breach, test.breachRect, test.rectStart,test.outlet]);
  const [testVersion, setTestVersion] = useState(0);
  useEffect(() => { if (testLive) setTestVersion((v) => v + 1); }, [testLive, test.minute, test.status, test.danger]);

  const inlet=test.outlet?.location??test.breach;
  /* ---- the bank breaking: an animated breach on the map while the water pours out ---- */
  useEffect(() => {
    const m = mapObj;
    if (!m || !showModel || test.mode !== 'breach' || !inlet) return;
    const el = document.createElement('div');
    el.className = 'fis-breach';
    const mk = new Marker({ element: el, anchor: 'center' }).setLngLat(inlet).addTo(m);
    return () => { mk.remove(); };
  }, [mapObj, test.mode, inlet,showModel]);
  useEffect(() => {
    const el = document.querySelector('.fis-breach');
    if (!el) return;
    const open = (test.status === 'running' || test.status === 'done') && test.minute < test.hours * 60;
    if (el.innerHTML && el.classList.contains('is-open') === open) return;
    el.classList.toggle('is-open', open);
    el.innerHTML = open ? '<span class="b-ring"></span><span class="b-ring b2"></span><span class="b-core"></span><span class="b-label">BANK BROKEN</span>' : '<span class="b-core idle"></span><span class="b-label">Breach</span>';
  }, [test.status, test.minute, test.hours, inlet,mapObj,showModel]);

  /* ---- where the water collects: maximum depth of the whole storm, deepest pools labelled ---- */
  const [pools, setPools] = useState<MapLabel[]>([]);
  useEffect(() => {
    if (!chips.zones || !stats) { setZoneCanvas(null); setPools([]); return; }
    let cancelled = false;
    loadMaxDepth(stats.storm.id).then((mx) => {
      if (cancelled) return;
      const { nx, ny, z } = stats.grid;
      const c = document.createElement('canvas');
      c.width = nx; c.height = ny;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      const img = ctx.createImageData(nx, ny);
      const d = img.data;
      for (let k = 0; k < mx.length; k++) {
        const cm = mx[k];
        if (cm < 15) continue;
        const o = k * 4;
        const t = Math.min(1, (cm - 15) / 150);
        d[o] = 30 + 90 * (1 - t); d[o + 1] = 20 + 40 * (1 - t); d[o + 2] = 160 + 60 * (1 - t); d[o + 3] = 150 + 90 * t;
      }
      ctx.putImageData(img, 0, 0);
      // deepest pools, at least ~1.5 km apart
      const x0 = lonToPx(stats.grid.coordinates[0][0], z), y0 = latToPx(stats.grid.coordinates[0][1], z);
      const idx = Array.from(mx.keys()).filter((k) => mx[k] >= 50).sort((a, b) => mx[b] - mx[a]);
      const picked: number[] = [];
      const sep = 1500 / stats.grid.dx_m;
      for (const k of idx) {
        const i = k % nx, j = Math.floor(k / nx);
        if (picked.every((q) => Math.hypot((q % nx) - i, Math.floor(q / nx) - j) > sep)) picked.push(k);
        if (picked.length >= 10) break;
      }
      const W = 256 * 2 ** z;
      setPools(picked.map((k, n) => {
        const px = x0 + (k % nx) + 0.5, py = y0 + Math.floor(k / nx) + 0.5;
        const lng = (px / W) * 360 - 180;
        const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * py) / W))) * 180) / Math.PI;
        return { id: `pool${n}`, lngLat: [lng, lat] as [number, number], text: `Pool ${n + 1}: up to ${(mx[k] / 100).toFixed(1)} m`, tone: 'red' as const };
      }));
      setZoneCanvas(c);
      setCanvasVersion((v) => v + 1);
    }).catch((e) => setErr(String(e)));
    return () => { cancelled = true; };
  }, [chips.zones, stats]);

  const examples = index?.storms.filter((s) => s.group === 'example') ?? [];
  const project = index?.storms.filter((s) => s.group === 'project') ?? [];
  const rivers = index?.storms.filter((s) => s.group === 'river') ?? [];

  /* ---------- Flood Intelligence System state ---------- */
  const { data: fis, err: fisErr } = useFisData();
  const plan = useMemo(() => (fis ? planScenario(fis) : null), [fis]);
  const scnClock = useScenarioClock();
  const [selected, setSelected] = useState<Selection>(null);
  const [fcHours, setFcHours] = useState(2);
  const [fisShow, setFisShow] = useState<Record<LayerKey, boolean>>(() => tabLayers('overview'));
  const [nowStr, setNowStr] = useState('');
  useEffect(() => {
    const f = () => setNowStr(new Date().toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }));
    f();
    const iv = window.setInterval(f, 20000);
    return () => window.clearInterval(iv);
  }, []);
  const CHIP_OF: Partial<Record<LayerKey, Chip>> = { depth: 'depth', hazard: 'hazard', collects: 'zones', natural: 'natural', people: 'people', traffic: 'traffic' };
  const layerShow = useMemo(() => {
    const o = { ...fisShow };
    (Object.keys(CHIP_OF) as LayerKey[]).forEach((k) => { o[k] = chips[CHIP_OF[k]!]; });
    if (o.hazard || o.collects) o.depth = false;
    if (o.collects) o.hazard = false;
    // a finished bank-breach test can show its dangerous zones in place of the water
    if (testLive && showModel) { o.hazard = test.danger; o.depth = !test.danger; }
    return o;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fisShow, chips, testLive, test.danger,showModel]);
  const toggleLayer = (k: LayerKey) => {
    if(k==='cameras')setReport(null);
    if(k==='cameras' && selected?.kind==='camera') setSelected(null);
    const c = CHIP_OF[k];
    if (c==='hazard') setChips(v=>({...v,hazard:v.zones || !v.hazard,depth:true,zones:false}));
    else if (c==='depth') setChips(v=>({...v,depth:v.hazard || v.zones || !v.depth,hazard:false,zones:false}));
    else if (c) toggle(c);
    else setFisShow((s) => ({ ...s, [k]: !s[k] }));
  };
  const MODEL_KEYS: LayerKey[] = testLive ? (test.danger?['hazard']:['depth']) : ['depth', 'hazard', 'collects', 'people'];
  const FIS_KEYS: LayerKey[] = ['scenario', 'avoid', 'forecast', 'hotspots', 'incidents', 'rescue', 'wasa', 'shelters', 'zones', 'ucs', 'natural', 'traffic'];
  const legendKeys = (showModel ? [...MODEL_KEYS, ...FIS_KEYS] : FIS_KEYS).filter((k) =>
    (!flat || (k!=='people' && k!=='traffic')) && (scnClock.t >= 0 || (k !== 'scenario' && k !== 'avoid')));

  const flyTo = useCallback((lon: number, lat: number, zoom = 14.6) => setCamera({ center: [lon, lat], zoom, pitch: 52, bearing: 0 }), []);
  const select = useCallback((s: Selection) => {
    setReport(null);setSelected(s);
    if(s?.kind==='camera')setPick(null);
    if (!s || !fis) return;
    const d = fis.demo;
    const find = (): { lon: number; lat: number } | undefined => {
      switch (s.kind) {
        case 'hotspot': return d.hotspots.find((x) => x.id === s.id);
        case 'pmd': return d.pmd.find((x) => x.id === s.id);
        case 'wasa': return d.wasa.find((x) => x.id === s.id);
        case 'rescue': return d.rescue.find((x) => x.id === s.id);
        case 'shelter': return d.shelters.find((x) => x.id === s.id);
        case 'camera': return d.cameras.find((x) => x.id === s.id);
        case 'incident': return d.incidents.find((x) => x.id === s.id);
        case 'uc': return fis.ucs.features.find((f) => f.properties.id === s.id)?.properties;
        default: return undefined;
      }
    };
    const p = find();
    if (s.kind === 'camera' && window.innerWidth < 1024) {
      document.querySelector('.fis-grid > div')?.scrollIntoView({block:'start'});
    }
    if (p) flyTo(p.lon, p.lat, s.kind === 'uc' ? 13.6 : s.kind === 'camera' ? 16.4 : 15.2);
    // make sure the clicked kind is visible on the map
    const LAY: Partial<Record<NonNullable<Selection>['kind'], LayerKey>> = { hotspot: 'hotspots', pmd: 'forecast', wasa: 'wasa', rescue: 'rescue', shelter: 'shelters', camera: 'cameras', incident: 'incidents', uc: 'ucs', zone: 'zones' };
    const lk = LAY[s.kind];
    if (lk) setFisShow((v) => (v[lk] ? v : { ...v, [lk]: true }));
  }, [fis, flyTo]);

  const goTab = (k: FisTab) => {
    setSelected(null);
    setPick(null);
    setPending(false);
    test.setPlaying(false);
    if(k!=='urban' && k!=='river' && (test.drawing||test.picking)) test.clear();
    setReport(null);setDamage([]);setOptions(false);setFisTab(k);
    setFisShow((v) => ({ ...tabLayers(k), cameras:v.cameras, traffic: v.traffic, natural: v.natural }));
    if (k === 'gfsm') fitDistrict(0);
    else if (k === 'river') { setFloodType('river');setTab('river'); setCamera({ center: [74.29, 31.585], zoom: 11.6, pitch: 45, bearing: 0 }); }
    else if (k === 'urban') { setFloodType('flash'); setTab(test.mode==='rain' && test.closed?'draw':'example'); }
    else if ((k === 'response' || k === 'forecast') && scnClock.t >= 0 && plan) flyTo(plan.hot.lon, plan.hot.lat, 13.2);
    else if (k === 'overview') fitDistrict(chips.realistic ? 50 : 0);
    else setCamera({ center: [74.325, 31.535], zoom: k === 'forecast' ? 12.3 : 12, pitch: 40, bearing: 0 });
    if (k !== 'urban' && k !== 'river') setPlaying(false);
  };
  const runForecast=(alert:Alert)=>{
    goTab('urban');
    setTab('draw');setPlaying(false);setErr(null);
    test.useOutline(footprint(alert));
    test.setRainMm(alert.totalMm); test.setHours(alert.hours); test.setAfterHours(1);
    test.setLosses('cn90');
    scnClock.reset();setForecast(alert); submitted.current=false;setPending(true);
    const [w,s,e,n]=alert.bounds;
    setCamera({center:[(w+e)/2,(s+n)/2],pitch:25,zoom:13.3,bearing:0});
    setFisShow(v=>({...v,hotspots:false,wasa:false}));
  };
  const runScenario = () => {
    if (!plan) return;
    setPick(null); test.setPlaying(false);
    scnClock.start();
    setFisTab('response');
    setFisShow({ ...tabLayers('response') });
    setSelected(null);
    flyTo(plan.hot.lon, plan.hot.lat, 13.2);
  };
  /** a click on the map: a river risk zone or a Union Council area (when shown) */
  const pickFisFeature = (lng: number, lat: number) => {
    const m = mapObjRef.current;
    if (flat && fis) {
      for (const key of ['ucs','zones'] as const) {
        if (!fisShow[key]) continue;
        const feature = fis[key].features.find(({geometry:g}) => {
          const polys = g.type==='Polygon' ? [g.coordinates] : g.coordinates;
          return polys.some(poly=>poly.every((ring,i)=>pointInRing(lng,lat,ring as Point[])===(i===0)));
        });
        if (feature) {
          setSelected({kind:key==='ucs'?'uc':'zone', id:feature.properties.id});
          return true;
        }
      }
      return false;
    }
    if (!m) return false;
    const pt = m.project([lng, lat]);
    const layers = [fisShow.zones && 'fis-zones-fill', fisShow.ucs && 'fis-uc-fill'].filter((x): x is string => !!x && !!m.getLayer(x));
    if (!layers.length) return false;
    const f = m.queryRenderedFeatures(pt, { layers })[0];
    if (!f) return false;
    const id = String(f.properties?.id ?? '');
    setSelected(f.layer.id === 'fis-zones-fill' ? { kind: 'zone', id } : { kind: 'uc', id });
    return true;
  };

  /* ================= Flood Intelligence System ================= */
  const urbanLike = fisTab === 'urban' || fisTab === 'river';
  const showTime = cityActive && !!storm;
  const mapLabels=useMemo(()=>showModel && !testLive ? [...labels,...(chips.zones?pools:[])]:[],
    [showModel,testLive,labels,chips.zones,pools]);
  const selCam = fisShow.cameras && selected?.kind === 'camera' && fis ? fis.demo.cameras.find((c) => c.id === selected.id) ?? null : null;
  useEffect(()=>{
    if(report && !damage.includes(report)) setReport(null);
  },[tMin,stormId,test.minute,damage]);
  const closeCamera = useCallback(() => {setSelected(null);setReport(null);}, []);
  const inspectReport=useCallback((p:Point|null)=>{
    setReport(p);
    if(p){
      setSelected(null);setPick(null);

      flyTo(p[0],p[1],17);
    }
  },[flyTo]);
  const incident=useMemo(()=>report?{id:'REPORT',name:damage.includes(report)?'Damage site · reconstruction':'Flood site · reconstruction',lon:report[0],lat:report[1],
    kind:'urban' as const,hotspot:null,uc:null,status:'Online' as const,stream_url:''}:null,[report,damage]);
  useEffect(()=>{
    if(!selCam || !mapObj || selCam.status!=='Online'||selCam.stream_url) return;
    const id='camera-sector';
    mapObj.addSource(id,{type:'geojson',data:{type:'Feature',properties:{},geometry:{type:'Polygon',coordinates:[coverage(selCam).sector]}}});
    mapObj.addLayer({id,source:id,type:'fill',paint:{'fill-color':'#00d3bd','fill-opacity':.36,'fill-outline-color':'#075e56'}});
    return ()=>{if(mapObj.getLayer(id))mapObj.removeLayer(id);if(mapObj.getSource(id))mapObj.removeSource(id);};
  },[mapObj,selCam]);
  const camHot = selCam && fis ? fis.demo.hotspots.find((h) => h.id === selCam.hotspot) ?? null : null;
  const seek = useCallback((t:number)=>{setPlaying(false);setTMin(t);},[]);
  const seekTable = useCallback((t:number)=>{seek(t);window.scrollTo({top:0,behavior:'smooth'});},[seek]);
  const ctx = fis && plan ? { d: fis, plan, t: scnClock.t, select, selected } : null;

  return (
    <div className="fis-app fis-dark min-h-screen">
      {landing && <Landing onOpen={(k, run) => { setLanding(false); if (run) runScenario(); else goTab(k); }} />}
      {/* ---------- header: title, Demo Data, tabs ---------- */}
      <header className="fis-header">
        <div className="flex items-center gap-2.5">
          <span className="fis-logo" aria-hidden>≋</span>
          <div className="leading-tight">
            <p className="text-[14px] font-semibold text-white">Flood Intelligence System</p>
            <p className="hidden text-[10px] text-slate-400 2xl:block">Lahore District · for government departments</p>
          </div>
          <span className="fis-demo" title="All department figures are invented for demonstration">Demo Data</span>
        </div>
        <nav role="tablist" aria-label="Sections" className="fis-tabs">
          {TABS.map(([k, l, keys]) => (
            <button key={k} role="tab" aria-selected={keys.includes(fisTab)} onClick={() => goTab(k)}>{l}</button>
          ))}
        </nav>
        <div className="hidden items-center gap-2 text-right xl:flex">
          {scnClock.t >= 0 && plan && <span className="fis-live">● Alert: {plan.hot.name}</span>}
          <span className="text-[11px] tabular-nums text-slate-400">{nowStr}</span>
        </div>
      </header>

      <div className="fis-grid">
        {/* ---------- left: the tab ---------- */}
        <aside key={fisTab} className="fis-panel fis-fade">
          {views.length>1 && <select className="view-picker" aria-label="Workspace view" value={fisTab} onChange={e=>goTab(e.target.value as FisTab)}>
            {views.map(k=><option key={k} value={k}>{VIEWS[k]}</option>)}
          </select>}
          {!ctx && <p className="text-[12px] text-slate-500">{fisErr ? `Could not load the demo data: ${fisErr}` : 'Loading…'}</p>}
          {planning && gfsm.panel}
          {fisTab === 'forecast' && <button className="route-btn" onClick={()=>goTab('gfsm')}>Review GFSM susceptibility →</button>}
          {ctx && fisTab === 'overview' && <OverviewPanel {...ctx} go={goTab} run={runScenario} />}
          {fisTab==='forecast' && <ForecastRun run={runForecast}/>}
          {ctx && fisTab === 'forecast' && <ForecastPanel {...ctx} hours={fcHours} setHours={setFcHours} />}
          {fisTab==='cameras' && <button className="route-btn" aria-pressed={fisShow.cameras} onClick={()=>toggleLayer('cameras')}>Flood cameras · {fisShow.cameras?'On':'Off'}</button>}
          {ctx && fisTab === 'cameras' && (fisShow.cameras ? <CamerasPanel {...ctx} /> :
            <p className="px-3 text-xs">Demo Feed · Turn cameras on to browse locations. Online and offline statuses are simulated.</p>)}
          {ctx && fisTab === 'departments' && <DepartmentsPanel {...ctx} />}
          {ctx && fisTab === 'response' && <ResponsePanel {...ctx} clock={scnClock} />}

          {fisTab === 'urban' && (
            <Card title="Urban flooding">
              <select aria-label="Rainfall tool" className="view-picker" value={tab} onChange={e=>{
                setPick(null);test.clear();setPending(false);setTab(e.target.value as Tab);
              }}>
                <option value="example">Storms</option><option value="mine">Compare</option><option value="draw">Your rain</option>
                <option value="alerts">Areas</option><option value="data">About data</option>
              </select>
              {err && <p className="mt-2 rounded bg-rose-50 p-2 text-xs text-rose-800">{err}</p>}
              {tab === 'example' && (
                <div className="mt-2 space-y-1.5">
                  {examples.map((s) => <StormCard key={s.id} s={s} active={s.id === stormId} onClick={() => { test.clear();setPick(null);setStormId(s.id); setPlaying(false); }} />)}
                  {storm && index && (
                    <details className="pt-1 text-[11px] leading-snug text-slate-500"><summary>Rainfall source</summary>
                      {storm.rp ? `A ${rpLabel(storm.rp)}, ${storm.duration_h}-hour storm: ${storm.total_mm} mm at the PMD Jail Road gauge. ` : ''}
                      Depths from {index.idf.station} ({index.idf.citation.split('(')[0].trim()} 2016, {index.idf.distribution}).
                    </details>
                  )}
                </div>
              )}
              {tab === 'mine' && (
                <div className="mt-2 space-y-1.5">
                  {project.map((s) => <StormCard key={s.id} s={s} active={s.id === stormId} onClick={() => { test.clear();setPick(null);setStormId(s.id); setPlaying(false); }} />)}
                  {index && <CompareTab storms={index.storms.filter((x) => x.group !== 'river')} build={BUILD} value={cmp} onChange={setCmp} />}
                </div>
              )}
              {tab === 'draw' && (
                <div className="mt-2 text-[12px]">
                  {isForecast && <div className="mb-2 rounded-lg bg-teal-950 p-3 text-teal-100">
                    <b>{forecast.agency} demo · {forecast.place}</b>
                    <p>Onset {forecast.startPKT} PKT · {forecast.totalMm} mm over {forecast.hours} h</p>
                    <p>{pending?'Preparing terrain…':testLive?'Simulation · '+when:'GEM-15 · forecast footprint'}</p>
                  </div>}
                  <RainTestPanel test={test} focus={flyTo} />
                </div>
              )}
              {tab === 'alerts' && <AlertsTab areas={areas} sub={alertSub} setSub={setAlertSub} onFocus={(lng, lat) => setCamera({ center: [lng, lat], zoom: 14.5, pitch: 55, bearing: 0 })} />}
              {tab === 'data' && <InputsTab />}
            </Card>
          )}

          {fisTab === 'river' && (
            <div className="space-y-3">
              {fis && (
                <Card title="Riverine risk zones (Ravi)">
                  <div className="grid grid-cols-2 gap-1.5">
                    {(['Very High', 'High', 'Moderate', 'Low'] as const).map((c) => {
                      const zs = fis.zones.features.filter((f) => f.properties.cls === c);
                      return (
                        <div key={c} className="fis-kpi">
                          <p className="flex items-center gap-1.5 text-[11px] font-semibold"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: ZONE_COLORS[c] }} />{c}</p>
                          <p className="text-[10px] text-slate-500">{zs.reduce((a, f) => a + f.properties.area_km2, 0).toFixed(1)} km² · {zs.reduce((a, f) => a + f.properties.pop, 0).toLocaleString('en-US')} people</p>
                        </div>
                      );
                    })}
                  </div>
                  <p className="mt-1.5 text-[10px] leading-snug text-slate-500">From the three dummy Ravi floods: Very High = river bed and the low flow, High = medium flow, Moderate = extreme flow, Low = 1.5 km beyond. Click a zone on the map for its details.</p>
                </Card>
              )}
              <Card title="Ravi flood scenarios">
                <div role="tablist" className="fis-seg fis-seg-full">
                  {([['river', 'Floods'], ['alerts', 'Areas'], ['data', 'About data']] as const).map(([k, l]) => (
                    <button key={k} role="tab" aria-pressed={tab === k} onClick={() => {if(k!==tab){setPick(null);test.clear();setPending(false);setTab(k);}}}>{l}</button>
                  ))}
                </div>
                {tab === 'river' && (
                  <div className="mt-2 space-y-1.5">
                    <p className="rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[10px] font-semibold text-amber-900">DUMMY river flows — illustrative, not measured or design floods</p>
                    {rivers.map((s) => (
                      <button key={s.id} onClick={() => { test.clear();setPick(null);setStormId(s.id); setPlaying(false); }} className={`block w-full rounded-md border px-2.5 py-1.5 text-left ${s.id === stormId ? 'border-amber-500 ring-1 ring-amber-400' : 'border-slate-200 hover:border-slate-300'}`}>
                        <span className="block text-[12px] text-slate-900">{s.name}</span>
                        <span className="block text-[10px] text-slate-500">Peak {(s.peak_cusecs ?? 0).toLocaleString('en-US')} cusecs ({(s.peak_m3s ?? 0).toLocaleString('en-US')} m³/s) · {s.sim_hours} h{!s.has_results && ' · not simulated yet'}</span>
                      </button>
                    ))}
                    <BreachPanel test={test} />
                  </div>
                )}
                {tab === 'alerts' && <AlertsTab areas={areas} sub={alertSub} setSub={setAlertSub} onFocus={(lng, lat) => setCamera({ center: [lng, lat], zoom: 14.5, pitch: 55, bearing: 0 })} />}
                {tab === 'data' && <InputsTab />}
              </Card>
            </div>
          )}
        </aside>

        {/* ---------- centre: the map ---------- */}
        <div className="flex min-h-[70vh] flex-col gap-2 lg:min-h-0">
          <div className="relative min-h-[60vh] flex-1 overflow-hidden rounded-lg border border-slate-200 lg:min-h-0">
            {!landing && <Suspense fallback={<div className="absolute inset-0 grid place-items-center" role="status">Loading Lahore map…</div>}>
            <MapView
              shower={showModel && test.mode==='rain' && test.raining ? {ring:test.ring, rate:test.rainRateMmH} : null}
              scene={{data:fis, show:fisShow, plan:planning?null:plan, t:scnClock.t, selected, onSelect:select, forecastHours:fcHours}}
              route={showModel?flatRoute:null} pin={showModel?pick:null}
              inlet={showModel && test.mode==='breach'?inlet:null} sector={selCam}
              onUnavailable={switchToFlat}
              canvas={!showModel ? null : testLive ? test.canvas : test.status!=='idle'||test.picking||test.drawing ? null : diffCanvas ?? zoneCanvas ?? (chips.depth ? canvas : null)}
              coordinates={testLive && test.domain ? test.domain.coordinates : stats?.grid.coordinates ?? null}
              canvasVersion={canvasVersion + testVersion}
              padding={padding}
              drawing={showModel&&(test.drawing || test.picking)}
              shapes={showModel?shapes:null}
              onMapClick={(lng, lat) => {
                if (planning) { gfsm.inspect(lng,lat); return true; }
                if (showModel && test.picking) {
                  if (!test.rectStart) { test.pickCorner(lng, lat); return true; }
                  test.pickCorner(lng, lat);
                  setCamera({ center: [(test.rectStart[0] + lng) / 2, (test.rectStart[1] + lat) / 2], zoom: 14.3, pitch: 55, bearing: 0 });
                  return true;
                }
                if (showModel && test.drawing) { test.addPoint(lng, lat); return true; }
                if(showModel&&routePick.current){setPick(null);routePick.current([lng,lat]);return true;}
                if(showModel && (testLive || (depthAt(lng,lat)?.d??0)>0)) return false;
                return pickFisFeature(lng, lat);
              }}
              onMapDblClick={() => { if (test.drawing && test.ring.length >= 4) test.finishDrawing(true); }}
              basemap={basemap}
              lowPower={lowPower}
              terrain3d={!planning && !metro && chips.realistic}
              ground={!metro && chips.ground}
              buildings={!planning}
              naturalWater={chips.natural}
              agents={chips.people && showModel ? agents : null}
              mapillaryToken={MLY}
              streetPhotos={chips.photos}
              onMap={setMapObj}
              camera={camera}
              labels={mapLabels}
              onPick={(ll, kind) => { if (!showModel) return false; setSelected(null); setPick({ lng: ll[0], lat: ll[1], kind }); return true; }}
              onProbe={(ll) => {
                if (!showModel) return null;
                if (testLive) {
                  const d = test.depthAt(ll[0], ll[1]);
                  if (d === null) return null;
                  return d < 0.01 ? '<b>Dry here</b> in your test' : `<b>${d.toFixed(2)} m deep</b> (${(d * 3.2808).toFixed(2)} ft) in your test at T+${Math.floor(test.minute / 60)}:${String(Math.round(test.minute % 60)).padStart(2, '0')}`;
                }
                return onProbe(ll);
              }}
            /></Suspense>}
            {planning && gfsm.fallback}
            {!flat && <FisLayers map={mapObj} data={fis} show={planning?{...fisShow, scenario:false, avoid:false}:fisShow} plan={plan} t={scnClock.t} selected={selected} onSelect={select} forecastHours={fcHours} />}
            {pickInfo && showModel && <DepthCard info={pickInfo} onClose={() => setPick(null)} />}
            <RainSky animate={playing && !buffering} rateMmH={!urbanLike || testLive || isRiver ? 0 : playing || tMin > 0 ? rainNow : 0} lightning={chips.lightning && !lowPower && urbanLike && playing} wetness={!urbanLike || testLive || !storm || isRiver ? 0 : wetness(storm, tMin)} lowPower={lowPower || flat} />
            <div className="pointer-events-none absolute left-2 right-2 top-2 z-10 flex flex-col items-start gap-1">
              <span className="rounded bg-rose-700/90 px-2 py-0.5 text-[10px] font-semibold text-white shadow">{planning?'GFSM v1 · planning only':'DEMO DATA · model uncalibrated · not for emergency use'}</span>
              {flat && !planning && <span className="rounded bg-slate-900/85 px-2 py-1 text-[10px] font-semibold text-teal-200">2D · Lahore</span>}
            </div>
            {cityActive && (buffering || frameError) && <div role="status" className="absolute bottom-10 left-1/2 z-20 -translate-x-1/2 rounded bg-slate-900/95 px-3 py-2 text-xs text-white">
              {frameError ? <button className="text-teal-200" onClick={()=>setRetry(v=>v+1)}>Water data unavailable · Retry</button> : 'Loading water depths…'}
            </div>}
            {showTime && storm && (
              <div className="pointer-events-none absolute right-2 top-10 z-10 rounded-lg bg-slate-900/85 px-3 py-1.5 text-white shadow-lg">
                <p className="text-[10px] uppercase tracking-wide text-slate-300">{isRiver ? 'Since the river began to rise' : 'Since the rain began'}</p>
                <p className="text-[20px] font-semibold leading-none tabular-nums">{Math.floor(tMin / 60)}:{String(Math.floor(tMin % 60)).padStart(2, '0')} <span className="text-[11px] font-normal text-slate-300">h:min · {clock(startH, tMin)}</span></p>
                <p className="mt-0.5 text-[10px] text-slate-300">{isRiver ? `Ravi ${fNow?.inflow_m3s != null ? Math.round(fNow.inflow_m3s * 35.315).toLocaleString('en-US') : '—'} cusecs (dummy)` : rainNow > 0 ? `Raining ${rainNow.toFixed(0)} mm/h` : tMin >= storm.duration_h * 60 ? 'Rain has stopped' : 'Not raining'}</p>
              </div>
            )}
            {!flat && test.ring.length >= 3 && !test.drawing && test.mode === 'rain' && urbanLike && (
              <div className="pointer-events-none absolute inset-0"><AreaRain map={mapObj} ring={test.ring} rateMmH={test.rainRateMmH} enabled={test.raining} /></div>
            )}
            {chips.drops && floodType === 'flash' && !testLive && showModel && (
              <Raindrops map={mapObj} sample={sampleFlow} rateMmH={rainNow} simSecPerSec={playing ? speed * 60 : 60} density={dropCount} />
            )}
            {metro && !planning && <OrangeLine map={mapObj} lowPower={lowPower}/>}
            <Traffic map={mapObj} on={chips.traffic && !planning} running={true} lowPower={lowPower} />
            {!planning && !(pickInfo && showModel) && <Legend keys={legendKeys} show={layerShow} local={showModel&&testLive} toggle={toggleLayer} />}
          </div>

          {/* ---------- map bar ---------- */}
          <div className="fis-bar">
            <ChipBtn on={fisShow.cameras} onClick={()=>toggleLayer('cameras')} title="Show or hide roadside cameras">Cameras {fisShow.cameras?'on':'off'}</ChipBtn>
            {urbanLike && testLive && <span className="text-teal-300">{test.mode==='breach'?'Bank breach':isForecast?'Forecast':'Rain'} · {when}</span>}
            {cityActive && (
              <>
                <button aria-label={playing ? 'Pause' : 'Play'} onClick={() => { if (tMin >= total) setTMin(0); setPlaying((p) => !p); }} className="flex h-7 w-7 items-center justify-center rounded-full bg-teal-400 text-slate-900 shadow disabled:opacity-40" disabled={!stats || frameError}>
                  {playing ? '❚❚' : '▶'}
                </button>
                <label className="flex items-center gap-1 rounded-full border border-slate-300 px-2 py-0.5" title="Playback speed: simulated minutes per second">
                  Speed
                  <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="bg-transparent text-[11px] outline-none">
                    {(isRiver ? [30, 60, 120] : [5, 10, 20]).map((s) => <option key={s} value={s}>{s} min/s</option>)}
                  </select>
                </label>
              </>
            )}
            {!planning && <button onClick={() => { fitDistrict(chips.realistic ? 50 : 0); }} className="rounded-full border border-slate-400 px-3 py-1 text-[11px] font-medium text-slate-800">⌂ Full Lahore</button>}
            {urbanLike && !testLive && test.status==='idle' && <a href="#details" className="rounded-full border border-slate-300 px-2 py-1 text-[11px] text-slate-700">↓ Chart</a>}
            <ChipBtn on={options} onClick={()=>setOptions(!options)} title="Map style, city details and time settings">Map options {options?'−':'+'}</ChipBtn>
            {options && <div className="flex w-full flex-wrap items-center gap-2 border-t border-slate-600 pt-2">
              {!flat && !planning && <><ChipBtn on={metro} title="Schematic train and viaduct" onClick={()=>{
                setMetro(!metro);
                if(!metro) setCamera({center:[74.268108,31.503332],zoom:17.2,bearing:-28,pitch:56});
              }}>Orange Line</ChipBtn>
              <ChipBtn on={chips.traffic && !planning} title="Illustrative vehicles at zoom 15+" onClick={()=>toggle('traffic')}>Traffic · 15+</ChipBtn></>}
              {cityActive && <>
                {!flat && !isRiver && <ChipBtn on={chips.drops} onClick={() => toggle('drops')} title="Live raindrops that move with the modelled water">Raindrops</ChipBtn>}
                {!isRiver && (
                  <label className="flex items-center gap-1 rounded-full border border-slate-300 px-2 py-0.5">
                    Starts
                    <select value={startH} onChange={(e) => setStartH(Number(e.target.value))} className="bg-transparent text-[11px] outline-none">
                      {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}
                    </select>
                  </label>
                )}
              </>}
            <span className="flex items-center overflow-hidden rounded-full border border-slate-300" role="group" aria-label="Map style">
              {([['styled', '3D city'], ['street', 'Street map'], ['satellite', 'Satellite']] as const).map(([k, l]) => (
                <button key={k} onClick={() => setBasemap(k)} aria-pressed={basemap === k} className={`px-2 py-0.5 ${basemap === k ? 'bg-blue-50 text-blue-800' : 'text-slate-600 hover:bg-slate-50'}`}>{(planning || flat) && k==='styled'?'City':l}</button>
              ))}
            </span>
            {flat ? <span className="text-xs text-slate-300">2D mode · 3D effects require WebGL 2</span> : <>
            <ChipBtn on={false} onClick={switchToFlat} title="Use the lightweight 2D map until reload">Switch to 2D</ChipBtn>
            {!planning && <ChipBtn on={chips.realistic} onClick={toggleRealistic} title="3D ground and buildings">3D</ChipBtn>}
            <ChipBtn on={chips.photos} disabled={!MLY} onClick={() => toggle('photos')} title="Mapillary street photos (taken on other days)">Street photos</ChipBtn>
            <span className="ml-auto" />
            <ChipBtn on={!lowPower} onClick={() => { userDetail.current = true; setLowPower((v) => !v); }} title="Full detail or a lighter view for slower computers and phones">{lowPower ? 'Detail: light' : 'Detail: full'}</ChipBtn></>}
            </div>}
          </div>
        </div>

        {/* ---------- right: situation ---------- */}
        <aside className="fis-panel">
          {planning && <MethodCard forecast={()=>goTab('forecast')}/>}
          {incident && urbanLike && <CameraPanel key={incident.name} cam={incident} damaged={!!report && damage.includes(report)}
            depth={testLive?test.depthAt(incident.lon,incident.lat):gridSample(incident.lon,incident.lat)}
            raining={testLive?test.raining:rainNow>0} source="Report point" onClose={closeCamera}/>}
          {selCam && ctx && (
            <CameraPanel damaged={damage.some(coverage(selCam).covers)} key={selCam.id} cam={selCam}
              source={urbanLike ? testLive ? 'Local test' : 'Model grid' : camHot?'Hotspot':'No sensor'}
              depth={urbanLike ? testLive ? test.depthAt(selCam.lon, selCam.lat) : depthAt(selCam.lon, selCam.lat)?.d ?? null
                : camHot ? hotspotDepth(camHot, plan, scnClock.t) : null}
              raining={urbanLike ? testLive ? test.raining && pointInRing(selCam.lon,selCam.lat,test.ring) : rainNow > 0
                : !!plan && km(selCam, plan.hot) <= plan.radiusKm && scnClock.t >= 15 && scnClock.t < plan.hours * 60}
              ucName={fis?.ucs.features.find((f) => f.properties.id === selCam.uc)?.properties.name} onClose={closeCamera} />
          )}
          {urbanLike && fis && <RoutePanel damage={damage} setDamage={setDamage} inspect={inspectReport} key={fisTab} map={mapObj} onFlatRoute={flat?setFlatRoute:undefined} cams={fis.demo.cameras}
            sample={testLive?test.depthAt:gridSample} pickRef={routePick}
            ready={testLive?test.status==='done'&&!test.playing&&test.refining==null&&!test.danger:cityActive&&!!stats&&frameAt===stormId+'-'+tMin&&!playing&&!diffCanvas&&!zoneCanvas&&test.status==='idle'}
            stamp={testLive?'local'+test.minute:stormId+'-'+tMin}
            checkCamera={id=>select({kind:'camera',id})}/>}
          {urbanLike && testLive && test.stats && <Card title={'Local simulation · '+when}>
            <p className="mb-2 text-xs text-slate-400">Click the map for a human-scale depth check.</p>
            {test.status==='done' && <div className="mb-2 flex items-center gap-2">
              <button className="route-btn" onClick={()=>{test.setDanger(false);test.setPlaying(!test.playing);}}>{test.playing?'Pause':'Replay'}</button>
              <input aria-label="Inspect simulation time" type="range" className="min-w-0 flex-1 accent-teal-400" min={0} max={test.lastMin} value={test.minute} onChange={e=>{test.setPlaying(false);test.setDanger(false);test.setMinute(+e.target.value);}}/>
            </div>}
            <Stat label="Inundated ≥ 3 cm" v={test.stats.wet3.toFixed(2)} u="km²"/>
            <Stat label="Maximum depth" v={test.stats.maxDepth.toFixed(2)} u="m"/>
            <Stat label="Water stored" v={Math.round(test.stats.stored).toLocaleString()} u="m³"/>
          </Card>}
          {!planning && ctx && !urbanLike && <Card title="Key figures"><Kpis {...ctx} /></Card>}
          {ctx && selected && selected.kind !== 'camera' && <DetailCard {...ctx} onClose={() => setSelected(null)} />}
          {urbanLike && !testLive && test.status==='idle' && (
            <Card title={`Model now · ${fmtT(tMin)}`}>
              {isRiver ? (
                <Stat label="Ravi flow now (dummy)" v={fNow?.inflow_m3s != null ? Math.round(fNow.inflow_m3s * 35.315).toLocaleString('en-US') : '—'} u="cusecs" />
              ) : (
                <><Stat label="Raining now" v={rainNow.toFixed(1)} u="mm/h" /><Stat label="Rain so far" v={storm ? cumRain(storm, tMin).toFixed(0) : '—'} u="mm" /></>
              )}
              <Stat label={isRiver ? 'Water ≥ 15 cm, with river' : 'Flooded ≥ 15 cm'} v={fNow ? fNow.flooded15_km2.toFixed(1) : '—'} u="km²" />
              <Stat label="Deep water ≥ 50 cm" v={fNow ? fNow.deep50_km2.toFixed(2) : '—'} u="km²" />
              <Stat label="Out of bank ≥ 15 cm" v={fNow ? fNow.out_of_bank15_km2.toFixed(1) : '—'} u="km²" />
            </Card>
          )}
          {!planning && ctx && <details className="fis-card p-3 text-xs" open={!urbanLike}>
            <summary>{urbanLike?'Key figures & active alerts':'Active alerts'}</summary>
            {urbanLike && <Kpis {...ctx}/>}<Alerts {...ctx} max={6} />
          </details>}
        </aside>
      </div>

      {/* ---------- below the map (urban / riverine): chart and details ---------- */}
      {urbanLike && !testLive && test.status==='idle' && (
        <section id="details" className="space-y-2 px-2 pb-6">
          <div className="fis-card p-3">
            <p className="mb-1 text-[13px] font-semibold text-slate-900">{isRiver ? 'Ravi flow (dummy) and flooded area over time' : 'Rain and flooded area over time'} <span className="text-[11px] font-normal text-slate-500">— click the chart to jump to that moment</span></p>
            {storm && stats ? (
              <Timeline storm={storm} frames={stats.frames} tMin={playing ? Math.floor(tMin / (speed/3))*(speed/3) : tMin} onSeek={seek} tall />
            ) : (
              <p className="py-6 text-center text-sm text-slate-500">{storm && !storm.has_results ? 'Not simulated yet — data not available.' : 'Loading…'}</p>
            )}
          </div>
          {storm && stats && <DetailsTable river={isRiver} stats={stats} startH={startH} onSeek={seekTable} />}
          <p className="px-1 text-[10px] leading-snug text-slate-500">
            Uncalibrated model on a {stats ? stats.grid.dx_m.toFixed(0) : '33'} m grid over GEM-15 terrain (Google, CC-BY 4.0); land cover ESA WorldCover 2021; buildings Overture Maps — storeys, windows, stair rooms and water tanks are illustrative; boundary: Lahore District. Department data on every tab is DEMO DATA.
            {stats && ` Mass balance error ${stats.mass_balance.error_pct}%.`}
          </p>
          <RoadmapSection />
        </section>
      )}
    </div>
  );
}

/** 0..1: how wet the ground looks — builds with rain, dries over ~1 h after it stops (display only) */
function wetness(s: { hyeto: number[]; block_min: number; duration_h: number }, t: number) {
  const fallen = cumRain(s, t);
  if (fallen <= 0) return 0;
  const end = s.duration_h * 60;
  const dry = t > end ? Math.max(0, 1 - (t - end) / 60) : 1;
  return Math.min(1, fallen / 20) * dry;
}

function cumRain(s: { hyeto: number[]; block_min: number }, t: number) {
  let acc = 0;
  for (let i = 0; i < s.hyeto.length; i++) {
    const a = i * s.block_min, b = a + s.block_min;
    if (t >= b) acc += s.hyeto[i];
    else if (t > a) { acc += (s.hyeto[i] * (t - a)) / s.block_min; break; }
    else break;
  }
  return acc;
}

function Stat({ label, v, u }: { label: string; v: string; u: string }) {
  return (
    <div className="mt-1.5">
      <p className="text-[10px] text-slate-500">{label}</p>
      <p className="text-[15px] font-semibold leading-none text-slate-900">{v} <span className="text-[10px] font-normal text-slate-500">{u}</span></p>
    </div>
  );
}

function ChipBtn({ on, onClick, children, disabled, title }: { on: boolean; onClick?: () => void; children: React.ReactNode; disabled?: boolean; title?: string }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} disabled={disabled} title={title}
      className={`rounded-full border px-2 py-0.5 transition ${on ? 'border-blue-500 bg-blue-50 text-blue-800' : 'border-slate-300 text-slate-600 hover:bg-slate-50'} disabled:cursor-not-allowed disabled:opacity-45`}>
      {children}
    </button>
  );
}

function StormCard({ s, active, onClick }: { s: { name: string; rp?: number; total_mm: number; duration_h: number; has_results: boolean }; active: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className={`block w-full rounded-md border px-2.5 py-1.5 text-left ${active ? 'border-blue-500 ring-1 ring-blue-400' : 'border-slate-200 hover:border-slate-300'}`}>
      <span className="block text-[12px] text-slate-900">{s.name}{s.rp ? ` (1 in ${s.rp} years)` : ''}</span>
      <span className="block text-[10px] text-slate-500">{s.total_mm} mm / {s.duration_h} h{!s.has_results && ' · not simulated yet'}</span>
    </button>
  );
}

function AlertsTab({ areas, onFocus, sub, setSub }: { areas: AreasFile | null; onFocus: (lng: number, lat: number) => void; sub: 'areas' | 'crossings' | 'lead'; setSub: (s: 'areas' | 'crossings' | 'lead') => void }) {
  const [lead, setLead] = useState(30);
  const [all, setAll] = useState(false);
  if (!areas) return <p className="mt-3 text-[12px] text-slate-500">Data not available: this storm has no area list yet.</p>;
  const order = { severe: 0, warning: 1, watch: 2 } as const;
  const rows = [...areas.areas].sort((a, b) => order[a.level] - order[b.level] || (a.first50_min ?? a.first15_min ?? 1e9) - (b.first50_min ?? b.first15_min ?? 1e9));
  const nSev = rows.filter((r) => r.level === 'severe').length, nWarn = rows.filter((r) => r.level === 'warning').length;
  const items = areas.crossings.items;
  const cut = items.filter((c) => c.cut).sort((a, b) => (a.cut_from_min ?? 1e9) - (b.cut_from_min ?? 1e9));
  const count = (k: string) => `${items.filter((c) => c.kind === k && c.cut).length} of ${items.filter((c) => c.kind === k).length}`;
  const L = areas.lead_time.by_lead.find((x) => x.lead_min === lead)!;
  const L0 = areas.lead_time.by_lead.find((x) => x.lead_min === 0)!;
  return (
    <div className="mt-2 text-[11px]">
      <div className="mb-2 flex gap-1">
        {([['areas', 'Areas to warn'], ['crossings', 'Crossings'], ['lead', 'Warning time']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setSub(k)} className={`rounded-full border px-2 py-0.5 ${sub === k ? 'border-blue-500 bg-blue-50 text-blue-800' : 'border-slate-300 text-slate-600'}`}>{l}</button>
        ))}
      </div>
      {sub === 'areas' && (
        <div className="space-y-1.5">
          <p className="text-slate-700"><b>{nSev}</b> localities reach severe and <b>{nWarn}</b> warning in this storm.</p>
          {(all ? rows : rows.slice(0, 12)).map((a) => (
            <button key={a.name + (a.parent ?? '') + a.level} onClick={() => a.lon != null && a.lat != null && onFocus(a.lon, a.lat)} className="block w-full rounded border border-slate-200 p-2 text-left hover:border-slate-300">
              <span className="flex items-center gap-2"><span className={`rounded border px-1 text-[10px] ${a.level === 'severe' ? 'border-red-400 text-red-700' : a.level === 'warning' ? 'border-amber-400 text-amber-700' : 'border-slate-300 text-slate-600'}`}>{a.level[0].toUpperCase() + a.level.slice(1)}</span><b className="text-slate-900">{a.name}</b></span>
              {a.parent && <span className="block text-slate-500">{a.parent}</span>}
              {a.first50_min != null ? <span className="block">over 50 cm by {fmtT(a.first50_min)}</span> : a.first15_min != null && <span className="block">over 15 cm by {fmtT(a.first15_min)}</span>}
              {a.people_flooded != null && a.people_total != null && <span className="block">≈ {a.people_flooded.toLocaleString()} of {a.people_total.toLocaleString()} people live where it floods</span>}
            </button>
          ))}
          <button onClick={() => setAll((v) => !v)} className="rounded-full border border-slate-300 px-2 py-0.5">{all ? 'Show fewer' : `All ${rows.length} localities`}</button>
          <div className="mt-2 rounded bg-slate-50 p-2">
            <p className="mb-1 font-medium text-slate-700">By tehsil</p>
            {areas.tehsils.map((t) => (
              <p key={t.name} className="flex justify-between gap-2"><span>{t.name.replace(' Tehsil', '')}</span><span className="text-slate-600">{t.people_flooded.toLocaleString()} people · {t.flooded15_km2} km²</span></p>
            ))}
          </div>
          <p className="text-[10px] leading-snug text-slate-500">{areas.rule} Units: {areas.unit_label}. Sources: {areas.source}.</p>
        </div>
      )}
      {sub === 'crossings' && (
        <div className="space-y-1.5">
          <p className="text-slate-700">Footbridges: <b>{count('footbridge')}</b> cut · Fords: <b>{count('ford')}</b> · Culvert crossings: <b>{count('culvert')}</b> in this run.</p>
          {cut.slice(0, 30).map((c) => (
            <button key={c.osm} onClick={() => onFocus(c.lon, c.lat)} className="block w-full rounded border border-slate-200 p-2 text-left hover:border-slate-300">
              <span className="flex items-center gap-2"><span className="rounded border border-red-400 px-1 text-[10px] text-red-700">{c.kind[0].toUpperCase() + c.kind.slice(1)}</span><b className="text-slate-900">{c.name ?? `Unnamed ${c.kind}`}</b></span>
              {c.cut_from_min != null && <span className="block">cut from {fmtT(c.cut_from_min)}</span>}
              <span className="block">water up to {c.peak_m.toFixed(1)} m at the crossing</span>
            </button>
          ))}
          {cut.length === 0 && <p className="text-slate-500">No crossing reaches 0.3 m in this storm.</p>}
          <p className="text-[10px] leading-snug text-slate-500">{areas.crossings.rule} Source: {areas.crossings.source}.</p>
        </div>
      )}
      {sub === 'lead' && (
        <div className="space-y-1.5">
          <div className="flex gap-1">
            {areas.lead_time.by_lead.map((x) => (
              <button key={x.lead_min} onClick={() => setLead(x.lead_min)} className={`flex-1 rounded border px-1 py-1 ${lead === x.lead_min ? 'border-blue-500 bg-blue-50 text-blue-800' : 'border-slate-300'}`}>{x.lead_min === 0 ? 'No lead' : `${x.lead_min} min`}</button>
            ))}
          </div>
          <p>Of <b>{L.people_at_risk.toLocaleString()}</b> people whose homes reach 50 cm:</p>
          <p>{lead === 0 ? 'With no warning' : `Warned ${lead} minutes before`}: <b>{L.reach_safety[1].toLocaleString()}</b> reach safety ({L.reach_safety[0].toLocaleString()}–{L.reach_safety[2].toLocaleString()}){lead > 0 && <>, <b>{(L.reach_safety[1] - L0.reach_safety[1]).toLocaleString()}</b> more than with no lead ({(L.reach_safety[0] - L0.reach_safety[0]).toLocaleString()}–{(L.reach_safety[2] - L0.reach_safety[2]).toLocaleString()})</>}.</p>
          <p className="text-[10px] leading-snug text-slate-500">{areas.lead_time.note}</p>
        </div>
      )}
    </div>
  );
}

/** Every 30 minutes of the run in one table; click a row to see that moment on the map. */
const DetailsTable = memo(function DetailsTable({ stats, startH, onSeek, river = false }: { stats: StormStats; startH: number; onSeek: (t: number) => void; river?: boolean }) {
  const rows = stats.frames.filter((f) => f.t_min % 30 === 0);
  return (
    <div className="overflow-x-auto rounded-lg bg-white p-3 shadow">
      <p className="mb-1 text-[13px] font-semibold text-slate-900">Details, every 30 minutes <span className="text-[11px] font-normal text-slate-500">— click a row to see it on the map</span></p>
      <table className="w-full min-w-[720px] text-[11px]">
        <thead>
          <tr className="border-b border-slate-200 text-left text-slate-500">
            <th className="py-1 font-normal">Time</th><th className="font-normal">Clock</th>{river ? <th className="text-right font-normal">Ravi flow, dummy (cusecs)</th> : <><th className="text-right font-normal">Rain (mm/h)</th><th className="text-right font-normal">Rain so far (mm)</th></>}
            <th className="text-right font-normal">Flooded ≥ 15 cm (km²)</th><th className="text-right font-normal">Built-up ≥ 15 cm (km²)</th><th className="text-right font-normal">Deep ≥ 50 cm (km²)</th>
            <th className="text-right font-normal">Deepest (m)</th><th className="text-right font-normal">Unsafe for people, H3+ (km²)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((f) => (
            <tr key={f.t_min} onClick={() => onSeek(f.t_min)} className="cursor-pointer border-b border-slate-100 hover:bg-sky-50">
              <td className="py-1">{fmtT(f.t_min)}</td><td>{clock(startH, f.t_min)}</td>
              {river ? <td className="text-right">{Math.round((f.inflow_m3s ?? 0) * 35.315).toLocaleString('en-US')}</td> : <><td className="text-right">{f.rain_mm_h.toFixed(1)}</td><td className="text-right">{f.rain_so_far_mm.toFixed(0)}</td></>}
              <td className="text-right">{f.flooded15_km2.toFixed(1)}</td><td className="text-right">{(f.built15_km2 ?? 0).toFixed(1)}</td>
              <td className="text-right">{f.deep50_km2.toFixed(2)}</td><td className="text-right">{f.deepest_m.toFixed(1)}</td>
              <td className="text-right">{(f.h3_km2 + f.h4_km2 + f.h5_km2 + f.h6_km2).toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1 text-[10px] text-slate-500">Model run: {stats.grid.dx_m.toFixed(0)} m grid, mass balance error {stats.mass_balance.error_pct}%, computed in {Math.round(stats.runtime_s / 60)} min. Lahore District only. Uncalibrated.</p>
    </div>
  );
});

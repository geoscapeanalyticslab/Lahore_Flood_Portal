/**
 * Frames of a precomputed city-wide storm run, and how they are painted.
 *
 * Each frame PNG (RGB, one every 10 minutes) holds, per grid cell:
 * R = depth code (1..200 = cm; 201..255 = 2 m + (code-200) × 10 cm; 0 = dry),
 * G = speed in 2 cm/s steps.
 * Between two frames depth and speed are interpolated linearly, so playback is
 * smooth at any speed.
 */
import { asset } from '../lib/data';
import { unpack, type Frame } from './framePixels';
export type { Frame } from './framePixels';

export interface StormFrameStats {
  t_min: number;
  rain_mm_h: number;
  rain_so_far_mm: number;
  /** river runs: inflow discharge (m³/s) */
  inflow_m3s?: number;
  flooded15_km2: number;
  deep50_km2: number;
  out_of_bank15_km2: number;
  built15_km2?: number;
  deepest_m: number;
  deepest_lon: number;
  deepest_lat: number;
  stored_m3: number;
  h1_km2: number; h2_km2: number; h3_km2: number; h4_km2: number; h5_km2: number; h6_km2: number;
}

export interface StormDef {
  id: string;
  group: 'example' | 'project' | 'river';
  /** river scenarios (dummy): inflow hydrograph */
  dummy?: boolean;
  peak_cusecs?: number;
  peak_m3s?: number;
  hydro?: { t_h: number[]; q_m3s: number[] };
  name: string;
  rp?: number;
  duration_h: number;
  hyeto: number[];
  block_min: number;
  total_mm: number;
  sim_hours: number;
  has_results: boolean;
}

export interface StormIndex {
  status: string;
  title: string;
  idf: { citation: string; station: string; distribution: string; formula: string; caveat: string };
  model: string;
  storms: StormDef[];
}

export interface StormStats {
  river?: { inflow_cells: number; channel_rule: string; note: string };
  storm: StormDef;
  grid: { z: number; nx: number; ny: number; dx_m: number; coordinates: [number, number][] };
  frame_minutes: number;
  image_minutes: number;
  mass_balance: { rain_m3: number; runoff_m3: number; stored_m3: number; outflow_m3: number; error_pct: number };
  runtime_s: number;
  frames: StormFrameStats[];
}

export type PaintMode = 'depth' | 'hazard';

/** ARR 2019 hazard classes (Book 6, Ch 7) */
export function hazardClass(d: number, v: number): number {
  if (d < 0.01) return 0;
  const dv = d * v;
  if (dv <= 0.3 && v <= 2 && d <= 0.3) return 1;
  if (dv <= 0.6 && v <= 2 && d <= 0.5) return 2;
  if (dv <= 0.6 && v <= 2 && d <= 1.2) return 3;
  if (dv <= 1.0 && v <= 2 && d <= 2.0) return 4;
  if (dv <= 4.0 && v <= 4 && d <= 4.0) return 5;
  return 6;
}

export const HAZARD = [
  { cls: 1, color: '#f4e27a', label: 'H1', who: 'Generally safe for people, vehicles and buildings' },
  { cls: 2, color: '#f6b24a', label: 'H2', who: 'Unsafe for small vehicles' },
  { cls: 3, color: '#ee7d2c', label: 'H3', who: 'Unsafe for vehicles, children and the elderly' },
  { cls: 4, color: '#d8432a', label: 'H4', who: 'Unsafe for vehicles and people' },
  { cls: 5, color: '#a1182f', label: 'H5', who: 'Unsafe for all; buildings may be damaged' },
  { cls: 6, color: '#5a0a35', label: 'H6', who: 'Unsafe for all; buildings may fail' },
];
const HAZ_RGB = HAZARD.map((h) => [parseInt(h.color.slice(1, 3), 16), parseInt(h.color.slice(3, 5), 16), parseInt(h.color.slice(5, 7), 16)]);

/** depth legend: cyan (shallow) → blue → purple → magenta (deep), as flood viewers use */
export const DEPTH_STOPS = [
  { m: 0.03, color: '#7ae8f7', label: '3 cm' },
  { m: 0.15, color: '#2ec5f0', label: '15 cm' },
  { m: 0.5, color: '#4f6df0', label: '50 cm' },
  { m: 1.0, color: '#9a3df0', label: '1 m' },
  { m: 2.0, color: '#e03fd8', label: '2 m+' },
];
// 0..300 cm lookup: rgba
const DEPTH_LUT = (() => {
  const lut = new Uint8ClampedArray(301 * 4);
  const pts = DEPTH_STOPS.map((s) => ({ cm: s.m * 100, rgb: [1, 3, 5].map((i) => parseInt(s.color.slice(i, i + 2), 16)) }));
  for (let cm = 0; cm <= 300; cm++) {
    let a = pts[0], b = pts[pts.length - 1];
    for (let i = 0; i < pts.length - 1; i++) if (cm >= pts[i].cm && cm <= pts[i + 1].cm) { a = pts[i]; b = pts[i + 1]; break; }
    const f = cm <= a.cm ? 0 : cm >= b.cm ? 1 : (cm - a.cm) / (b.cm - a.cm);
    for (let c = 0; c < 3; c++) lut[cm * 4 + c] = a.rgb[c] + (b.rgb[c] - a.rgb[c]) * f;
    // very shallow water fades in so wet streets read as a sheen, not a carpet
    lut[cm * 4 + 3] = cm < 3 ? 0 : cm < 15 ? 150 + (cm - 3) * 6 : cm < 50 ? 225 + (cm - 15) * 0.5 : 245;
  }
  return lut;
})();

let decoder: Worker | null | undefined;
let sequence = 0;
const pending = new Map<number,(frame?: Frame)=>void>();

async function decode(blob:Blob, peak:boolean):Promise<Frame> {
  if (decoder === undefined && typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined') {
    try {
      decoder = new Worker(new URL('./frameWorker.ts',import.meta.url),{type:'module'});
      decoder.onmessage = ({data:{id,frame}}) => {
        pending.get(id)?.(frame);
        pending.delete(id);
      };
      decoder.onerror = () => {
        decoder?.terminate();
        decoder = null;
        pending.forEach(f=>f());
        pending.clear();
      };
    } catch { decoder = null; }
  }
  if (decoder) {
    const worker = decoder;
    const frame = await new Promise<Frame|undefined>(resolve=>{
      const id = ++sequence;
      pending.set(id,resolve);
      worker.postMessage({id,blob,peak});
    });
    if (frame) return frame;
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext('2d',{willReadFrequently:true})!;
    ctx.drawImage(img,0,0);
    return unpack(ctx.getImageData(0,0,c.width,c.height),peak);
  } finally { URL.revokeObjectURL(url); }
}

/** LRU with shared pending requests. Failed downloads remain retryable. */
export function frameCache<T>(limit:number) {
  const entries = new Map<string, Promise<T>>();
  return (key:string, load:()=>Promise<T>) => {
    const value = entries.get(key) ?? load().catch(error=>{
      if (entries.get(key) === value) entries.delete(key);
      throw error;
    });
    entries.delete(key);
    entries.set(key,value);
    if (entries.size > limit) entries.delete(entries.keys().next().value!);
    return value;
  };
}
const cache = frameCache<Frame>(6);
const maxCache = frameCache<Uint16Array>(2);

async function download(key:string, peak=false) {
  const build = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';
  const response = await fetch(asset('data/storms/'+key+'.png?b='+build));
  if (!response.ok) throw Error('Missing storm data for '+key);
  return decode(await response.blob(),peak);
}

export function loadFrame(stormId:string, f:number) {
  const key = stormId+'/f'+String(f).padStart(3,'0');
  return cache(key,()=>download(key));
}
export function loadMaxDepth(stormId:string) {
  return maxCache(stormId, async ()=>(await download(stormId+'/max',true)).depthCm);
}

/**
 * Paint the water at a blend between two frames into an RGBA buffer.
 * `phase` animates the flow shimmer (seconds); `flow` adds light streaks where water moves fast.
 */
export function paint(
  out: ImageData,
  a: Frame,
  b: Frame,
  w: number,
  mode: PaintMode,
  flow: boolean,
  phase: number,
  detail = true,
) {
  const d = out.data;
  const nx = out.width;
  // Sorted union of visible cells, without building a temporary array.
  d.fill(0);
  let left = 0, right = 0;
  while (left < a.visible.length || right < b.visible.length) {
    const ka = a.visible[left] ?? Infinity, kb = b.visible[right] ?? Infinity;
    const k = Math.min(ka,kb);
    if (ka === k) left++;
    if (kb === k) right++;
    const cm = a.depthCm[k] + (b.depthCm[k] - a.depthCm[k]) * w;
    if (cm < 3) continue;
    const o = k * 4;
    if (mode === 'hazard') {
      const v = (a.speed[k] + (b.speed[k] - a.speed[k]) * w) / 50;
      const hc = hazardClass(cm / 100, v);
      if (!hc) continue;
      const rgb = HAZ_RGB[hc - 1];
      d[o] = rgb[0]; d[o + 1] = rgb[1]; d[o + 2] = rgb[2];
      d[o + 3] = cm < 15 ? 140 : 220;
      continue;
    }
    const li = Math.min(300, cm | 0) * 4;
    let r = DEPTH_LUT[li], g = DEPTH_LUT[li + 1], bl = DEPTH_LUT[li + 2];
    if (!detail) {
      d[o] = r; d[o+1] = g; d[o+2] = bl; d[o+3] = DEPTH_LUT[li+3];
      continue;
    }
    const j = (k / nx) | 0, i = k - j * nx;
    if (cm >= 15 && flow) {
      // surface sheen: a faint, slowly moving glint on standing water (colour only —
      // the wet area and the depth class never change)
      const sheen = (Math.sin(i * 0.21 + j * 0.17 + phase * 0.6) + Math.sin(i * 0.13 - j * 0.23 - phase * 0.45)) * 7;
      r = Math.min(255, Math.max(0, r + sheen)); g = Math.min(255, Math.max(0, g + sheen)); bl = Math.min(255, Math.max(0, bl + sheen));
    }
    if (flow) {
      const v = (a.speed[k] + (b.speed[k] - a.speed[k]) * w) / 50; // m/s
      if (v > 0.05) {
        // moving water: travelling bright ripples, faster where the water is faster
        const s = Math.sin(i * 0.9 + j * 0.7 - phase * (2 + v * 6)) * Math.sin(i * 0.35 - j * 0.55 + phase * 1.3);
        const lift = Math.max(0, s) * Math.min(1, v * 1.5) * 90;
        r = Math.min(255, r + lift); g = Math.min(255, g + lift); bl = Math.min(255, bl + lift * 0.6);
      }
    }
    d[o] = r; d[o + 1] = g; d[o + 2] = bl; d[o + 3] = DEPTH_LUT[li + 3];
  }
}

/** Paint B − A of maximum depth: red where B is deeper, blue where A is deeper (≥ 5 cm difference). */
export function paintDifference(out: ImageData, a: Uint16Array, b: Uint16Array) {
  const d = out.data;
  d.fill(0);
  for (let k = 0; k < a.length; k++) {
    const diff = b[k] - a[k];
    if (Math.abs(diff) < 5) continue;
    const o = k * 4;
    const s = Math.min(1, Math.abs(diff) / 100);
    if (diff > 0) { d[o] = 220; d[o + 1] = 60 - 40 * s; d[o + 2] = 40; }
    else { d[o] = 40; d[o + 1] = 110; d[o + 2] = 220; }
    d[o + 3] = 120 + 120 * s;
  }
}

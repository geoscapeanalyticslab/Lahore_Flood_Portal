/* Flood Intelligence System — demo data and the forecast-to-response scenario.
 * Every tab reads the same records from here, so a place shows the same figures
 * everywhere. All department figures are DEMO DATA (see scripts/fis/build_demo_data.py). */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { FeatureCollection, Polygon, MultiPolygon } from 'geojson';
import { fetchJson } from '../lib/data';

export interface Hotspot { id: string; name: string; lon: number; lat: number; uc: string | null; typical_depth_m: number; drain_capacity_mm_h: number; roads: string[]; depth_now_m: number }
export interface PmdPoint { id: string; name: string; hotspot: string; lon: number; lat: number; uc: string | null; hourly_mm: number[] }
export interface WasaStation { id: string; name: string; hotspot: string; uc: string | null; lon: number; lat: number; capacity_cusecs: number; pumps: number; pumps_working: number; generator: string; dewatering_machines: number; machines_free: number }
export interface RescueStation { id: string; name: string; uc: string | null; lon: number; lat: number; teams: number; rescuers: number; ambulances: number; boats: number; first_aid_kits: number; status: string }
export interface Incident { id: string; type: string; hotspot: string; uc: string | null; lon: number; lat: number; reported: string; status: Status }
export interface Shelter { id: string; name: string; uc: string | null; lon: number; lat: number; capacity: number; occupied: number; status: string; facilities: string[] }
export interface Camera { id: string; name: string; hotspot: string | null; uc: string | null; lon: number; lat: number; status: 'Online' | 'Offline'; stream_url: string; kind: 'urban' | 'river' }
export interface DemoFile {
  note: string; hotspots: Hotspot[]; pmd: PmdPoint[]; wasa: WasaStation[]; rescue: RescueStation[]; incidents: Incident[]; shelters: Shelter[]; cameras: Camera[];
  scenario: { pmd: string; rain_mm: number; hours: number; hotspot: string; radius_km: number };
}
export interface UcProps { id: string; name: string; tehsil: string; pop: number; hh: number; vuln_hh: number; secretary: string; phone: string; lon: number; lat: number }
export interface ZoneProps { id: string; cls: 'Very High' | 'High' | 'Moderate' | 'Low'; reason: string; dept: string; pop: number; area_km2: number; shelter: string; uc: string | null }
export type Status = 'Pending' | 'Dispatched' | 'On Site' | 'Completed';
export const STATUSES: Status[] = ['Pending', 'Dispatched', 'On Site', 'Completed'];
export const STATUS_COLOR: Record<Status, string> = { Pending: '#f59e0b', Dispatched: '#38bdf8', 'On Site': '#a78bfa', Completed: '#34d399' };

export interface FisData { demo: DemoFile; ucs: FeatureCollection<Polygon | MultiPolygon, UcProps>; zones: FeatureCollection<Polygon | MultiPolygon, ZoneProps> }

export function useFisData() {
  const [data, setData] = useState<FisData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    Promise.all([
      fetchJson<DemoFile>('data/fis/demo.json?v=' + (typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev')),
      fetchJson<FisData['ucs']>('data/fis/ucs.geojson'),
      fetchJson<FisData['zones']>('data/fis/river_zones.geojson'),
    ]).then(([demo, ucs, zones]) => setData({ demo, ucs, zones })).catch((e) => setErr(String(e)));
  }, []);
  return { data, err };
}

/* ---------- small helpers ---------- */
export const km = (a: { lon: number; lat: number }, b: { lon: number; lat: number }) =>
  Math.hypot((a.lon - b.lon) * 111.32 * Math.cos((31.5 * Math.PI) / 180), (a.lat - b.lat) * 111.32);
export const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);
export const nfmt = (v: number) => Math.round(v).toLocaleString('en-US');
export function nearest<T extends { lon: number; lat: number }>(list: T[], p: { lon: number; lat: number }, n = 1): T[] {
  return [...list].sort((a, b) => km(a, p) - km(b, p)).slice(0, n);
}
export const rainCat = (mm: number) =>
  mm >= 50 ? { label: 'Very heavy (50+ mm)', color: '#dc2626' } : mm >= 30 ? { label: 'Heavy (30–50 mm)', color: '#f97316' } : mm >= 10 ? { label: 'Moderate (10–30 mm)', color: '#facc15' } : { label: 'Light (under 10 mm)', color: '#7dd3fc' };
export const RAIN_CATS = [rainCat(60), rainCat(40), rainCat(20), rainCat(5)];
export const ZONE_COLORS: Record<ZoneProps['cls'], string> = { 'Very High': '#b91c1c', High: '#f97316', Moderate: '#facc15', Low: '#86efac' };
export const RISK_COLOR = { Severe: '#dc2626', High: '#f97316', Moderate: '#facc15', Low: '#34d399' } as const;

/* ---------- the forecast-to-response scenario ---------- */
export interface Action { id: string; dept: 'Rescue 1122' | 'WASA' | 'District Admin' | 'Traffic Police' | 'Union Council'; what: string; where: string; lon: number; lat: number; times: number[]; status: Status }
export interface ScenarioPlan {
  pmd: PmdPoint; hot: Hotspot; rainMm: number; hours: number; radiusKm: number;
  risk: keyof typeof RISK_COLOR; riskWhy: string;
  ucs: UcProps[]; pop: number; vulnHh: number;
  hotspots: Hotspot[]; shelters: Shelter[]; avoidRoads: string[];
  actions: Omit<Action, 'status'>[];
}

export function planScenario(d: FisData): ScenarioPlan {
  const sc = d.demo.scenario;
  const pmd = d.demo.pmd.find((p) => p.id === sc.pmd)!;
  const hot = d.demo.hotspots.find((h) => h.id === sc.hotspot)!;
  const ucs = d.ucs.features.map((f) => f.properties).filter((u) => km(u, hot) <= sc.radius_km);
  const hotspots = d.demo.hotspots.filter((h) => km(h, hot) <= sc.radius_km);
  const rate = sc.rain_mm / sc.hours;
  const ratio = rate / hot.drain_capacity_mm_h;
  const risk = ratio >= 1.5 ? 'Severe' : ratio >= 1 ? 'High' : ratio >= 0.6 ? 'Moderate' : 'Low';
  const shelters = nearest(d.demo.shelters, hot, 4).filter((s) => km(s, hot) <= sc.radius_km + 2);
  const avoidRoads = [...new Set(hotspots.flatMap((h) => h.roads))];
  const actions: Omit<Action, 'status'>[] = [];
  let n = 0;
  const id = () => `ACT-${String(++n).padStart(2, '0')}`;
  // demo minutes after the alert at which an action becomes Dispatched / On Site / Completed
  const at = (a: number, b: number, c: number) => [a, b, c];
  hotspots.slice(0, 4).forEach((h, i) => {
    const st = nearest(d.demo.rescue, h)[0];
    actions.push({ id: id(), dept: 'Rescue 1122', what: `Send 1 team + ambulance and ${20 + 10 * (3 - Math.min(i, 3))} first-aid kits from ${st.name}`, where: h.name, lon: h.lon, lat: h.lat, times: at(4 + i * 2, 18 + i * 4, 70 + i * 8) });
  });
  hotspots.slice(0, 5).forEach((h, i) => {
    const w = nearest(d.demo.wasa, h)[0];
    actions.push({ id: id(), dept: 'WASA', what: `Place ${Math.min(2 + (i === 0 ? 1 : 0), w.machines_free || 1)} dewatering machines from ${w.name}`, where: h.name, lon: h.lon, lat: h.lat, times: at(3 + i * 2, 15 + i * 3, 90 + i * 6) });
  });
  d.demo.wasa.filter((w) => km(w, hot) <= sc.radius_km + 1).forEach((w, i) => {
    actions.push({ id: id(), dept: 'WASA', what: `Run all ${w.pumps_working} working pumps, generator on standby`, where: w.name, lon: w.lon, lat: w.lat, times: at(2 + i, 6 + i, 100 + i * 4) });
  });
  shelters.forEach((s, i) => {
    actions.push({ id: id(), dept: 'District Admin', what: `Open shelter (${s.capacity} places), stock water and first aid`, where: s.name, lon: s.lon, lat: s.lat, times: at(6 + i * 3, 25 + i * 5, 60 + i * 5) });
  });
  avoidRoads.slice(0, 5).forEach((r, i) => {
    const h = hotspots.find((x) => x.roads.includes(r)) ?? hot;
    actions.push({ id: id(), dept: 'Traffic Police', what: `Divert traffic: avoid ${r}`, where: h.name, lon: h.lon, lat: h.lat, times: at(8 + i * 2, 20 + i * 3, 110) });
  });
  ucs.sort((a, b) => b.vuln_hh - a.vuln_hh).slice(0, 4).forEach((u, i) => {
    actions.push({ id: id(), dept: 'Union Council', what: `Warn ${nfmt(u.vuln_hh)} vulnerable households (SMS + mosque announcement)`, where: `${u.name} (${u.id})`, lon: u.lon, lat: u.lat, times: at(3 + i, 10 + i * 2, 35 + i * 4) });
  });
  return {
    pmd, hot, rainMm: sc.rain_mm, hours: sc.hours, radiusKm: sc.radius_km, risk,
    riskWhy: `${sc.rain_mm} mm in ${sc.hours} h = ${rate.toFixed(0)} mm/h against drains that carry about ${hot.drain_capacity_mm_h} mm/h at ${hot.name}`,
    ucs, pop: sum(ucs.map((u) => u.pop)), vulnHh: sum(ucs.map((u) => u.vuln_hh)), hotspots, shelters, avoidRoads, actions,
  };
}

export const statusAt = (times: number[], t: number): Status => (t >= times[2] ? 'Completed' : t >= times[1] ? 'On Site' : t >= times[0] ? 'Dispatched' : 'Pending');

/** Demo clock for the scenario: runs at `rate` demo minutes per real second. */
export function useScenarioClock() {
  const [running, setRunning] = useState(false);
  const [t, setT] = useState(-1); // demo minutes since the alert; -1 = not started
  const [rate, setRate] = useState(1);
  const tRef = useRef(-1);
  useEffect(() => {
    if (!running) return;
    let raf = 0, last: number | undefined;
    const tick = (now: number) => {
      if(last!==undefined && now-last<90){raf=requestAnimationFrame(tick);return;}
      tRef.current = Math.min(180, tRef.current + ((now - (last ?? now)) / 1000) * rate);
      last = now;
      setT(tRef.current);
      if (tRef.current >= 180) { setRunning(false); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [running, rate]);
  return useMemo(() => ({
    t, running, rate, setRate,
    start: () => { tRef.current = 0; setT(0); setRunning(true); },
    pause: () => setRunning((r) => !r),
    reset: () => { tRef.current = -1; setT(-1); setRunning(false); },
    jump: (m: number) => { tRef.current = m; setT(m); },
  }), [t, running, rate]);
}

/** Rain so far (mm) at the scenario location after t demo minutes: begins 15 min after the alert, falls over the 2 h window. */
export const scenarioRain = (plan: ScenarioPlan, t: number) => {
  if (t < 15) return 0;
  const f = Math.min(1, (t - 15) / (plan.hours * 60 - 15));
  return plan.rainMm * (f < 0.5 ? 2 * f * f : 1 - Math.pow(-2 * f + 2, 2) / 2);
};
/** Water depth at a hotspot (m) — the one number every tab and camera shows for that place. */
export function hotspotDepth(h: Hotspot, plan: ScenarioPlan | null, t: number): number {
  if (!plan || t < 0) return h.depth_now_m;
  const d = km(h, plan.hot);
  if (d > plan.radiusKm + 0.5) return h.depth_now_m;
  const rain = scenarioRain(plan, t) * Math.max(0.35, 1 - d / (plan.radiusKm + 0.5));
  const excess = Math.max(0, rain - h.drain_capacity_mm_h * 0.6);
  // pumps and dewatering machines lower the water once the rain ends
  const drain = t > plan.hours * 60 ? (t - plan.hours * 60) / 60 : 0;
  return Math.max(h.depth_now_m, +(h.typical_depth_m * Math.min(1.25, excess / 35) * Math.max(0, 1 - drain)).toFixed(2));
}

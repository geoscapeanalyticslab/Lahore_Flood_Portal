/* The Flood Intelligence System layers on the map: Union Councils, river risk zones,
 * the scenario area, roads to avoid, and point markers (forecast, 1122, WASA,
 * shelters, hotspots, incidents, cameras). Markers use the same icons as the legend. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Marker, type Map as MlMap } from 'maplibre-gl';
import type { Feature, FeatureCollection, Polygon } from 'geojson';
import { iconHtml, type IconKind } from './icons';
import { hotspotDepth, rainCat, sum, ZONE_COLORS, type FisData, type ScenarioPlan } from './data';

export type LayerKey =
  | 'depth' | 'hazard' | 'collects' | 'natural' | 'forecast' | 'hotspots' | 'rescue' | 'wasa' | 'shelters'
  | 'cameras' | 'incidents' | 'ucs' | 'zones' | 'scenario' | 'avoid' | 'traffic' | 'people';
export type Selection = { kind: 'hotspot' | 'pmd' | 'wasa' | 'rescue' | 'shelter' | 'camera' | 'incident' | 'uc' | 'zone'; id: string } | null;

const circle = (lon: number, lat: number, rKm: number): Feature<Polygon> => {
  const pts: [number, number][] = [];
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * 2 * Math.PI;
    pts.push([lon + (rKm / (111.32 * Math.cos((lat * Math.PI) / 180))) * Math.cos(a), lat + (rKm / 111.32) * Math.sin(a)]);
  }
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [pts] } };
};
const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

export interface Props {
  map: MlMap | null; data: FisData | null; show: Record<LayerKey, boolean>;
  plan: ScenarioPlan | null; t: number; selected: Selection; onSelect: (s: Selection) => void;
  forecastHours: number;
}

export default function FisLayers({ map, data, show, plan, t, selected, onSelect, forecastHours }: Props) {
  const [ver, setVer] = useState(0); // bumps when the layers were (re)added, e.g. after a basemap change
  const onSel = useRef(onSelect);
  onSel.current = onSelect;
  const active = plan && t >= 0;

  /* ---- vector layers ---- */
  useEffect(() => {
    if (!map || !data) return;
    const add = () => {
      if (map.getSource('fis-ucs')) return;
      map.addSource('fis-ucs', { type: 'geojson', data: data.ucs as never, promoteId: 'id' });
      map.addSource('fis-zones', { type: 'geojson', data: data.zones as never, promoteId: 'id' });
      map.addSource('fis-scn', { type: 'geojson', data: EMPTY });
      const zc = ['match', ['get', 'cls'], 'Very High', ZONE_COLORS['Very High'], 'High', ZONE_COLORS.High, 'Moderate', ZONE_COLORS.Moderate, ZONE_COLORS.Low];
      map.addLayer({ id: 'fis-zones-fill', type: 'fill', source: 'fis-zones', paint: { 'fill-color': zc as never, 'fill-opacity': ['case', ['boolean', ['feature-state', 'sel'], false], 0.7, 0.4] as never } });
      map.addLayer({ id: 'fis-zones-line', type: 'line', source: 'fis-zones', paint: { 'line-color': zc as never, 'line-width': ['case', ['boolean', ['feature-state', 'sel'], false], 3, 1] as never } });
      map.addLayer({ id: 'fis-uc-fill', type: 'fill', source: 'fis-ucs', paint: { 'fill-color': '#f97316', 'fill-opacity': ['case', ['boolean', ['feature-state', 'aff'], false], 0.28, ['boolean', ['feature-state', 'sel'], false], 0.2, 0] as never } });
      map.addLayer({ id: 'fis-uc-line', type: 'line', source: 'fis-ucs', paint: { 'line-color': ['case', ['boolean', ['feature-state', 'aff'], false], '#ea580c', '#475569'] as never, 'line-width': ['case', ['boolean', ['feature-state', 'aff'], false], 1.6, 0.6] as never, 'line-opacity': 0.75 } });
      map.addLayer({ id: 'fis-scn-fill', type: 'fill', source: 'fis-scn', paint: { 'fill-color': '#dc2626', 'fill-opacity': 0.08 } });
      map.addLayer({ id: 'fis-scn-line', type: 'line', source: 'fis-scn', paint: { 'line-color': '#dc2626', 'line-width': 2.5, 'line-dasharray': [2, 1.5] } });
      if (map.getSource('roads'))
        map.addLayer({ id: 'fis-avoid', type: 'line', source: 'roads', 'source-layer': 'roads', filter: ['in', ['get', 'name'], ['literal', []]] as never,
          layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#dc2626', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 3, 16, 9] as never, 'line-opacity': 0.85, 'line-dasharray': [1.4, 0.8] } });
    };
    const ensure = () => {
      try {
        if (!map.isStyleLoaded() && !map.getSource('fis-ucs')) return;
        if (!map.getSource('fis-ucs')) { add(); setVer((v) => v + 1); }
        if (!map.getLayer('fis-avoid') && map.getSource('roads')) {
          map.addLayer({ id: 'fis-avoid', type: 'line', source: 'roads', 'source-layer': 'roads', filter: ['in', ['get', 'name'], ['literal', []]] as never,
            layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#dc2626', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 3, 16, 9] as never, 'line-opacity': 0.85, 'line-dasharray': [1.4, 0.8] } });
          setVer((v) => v + 1);
        }
      } catch { /* style changing */ }
    };
    ensure();
    map.on('idle', ensure);
    const t = window.setInterval(ensure, 1500);
    return () => { window.clearInterval(t); map.off('idle', ensure); };
  }, [map, data]);

  // visibility
  useEffect(() => {
    if (!map) return;
    const vis = (ids: string[], on: boolean) => ids.forEach((id) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'));
    const apply = () => {
      vis(['fis-zones-fill', 'fis-zones-line'], show.zones);
      vis(['fis-uc-fill', 'fis-uc-line'], show.ucs);
      vis(['fis-scn-fill', 'fis-scn-line'], show.scenario && !!active);
      vis(['fis-avoid'], show.avoid && !!active);
      // zones and UC areas go UNDER the modelled water, so a flood always shows on top of them
      const under = map.getLayer('water') ? 'water' : undefined;
      for (const id of ['fis-zones-fill', 'fis-zones-line', 'fis-uc-fill', 'fis-uc-line']) if (map.getLayer(id)) map.moveLayer(id, under);
      for (const id of ['fis-scn-fill', 'fis-scn-line', 'fis-avoid']) if (map.getLayer(id)) map.moveLayer(id);
    };
    apply();
    // Re-order only when a newly added water layer changes the stack.
    let water = !!map.getLayer('water');
    const check = () => {
      const next = !!map.getLayer('water');
      if (water !== next) { water = next; apply(); }
    };
    map.on('styledata', check);
    return () => { map.off('styledata', check); };
  }, [map, show.zones, show.ucs, show.scenario, show.avoid, active, ver]);

  // scenario area, affected UCs, roads to avoid
  const affKey = active && plan ? plan.ucs.map((u) => u.id).join(',') : '';
  useEffect(() => {
    if (!map || !data || !map.getSource('fis-ucs')) return;
    const s = map.getSource('fis-scn') as { setData?: (d: unknown) => void } | undefined;
    s?.setData?.(active && plan ? { type: 'FeatureCollection', features: [circle(plan.hot.lon, plan.hot.lat, plan.radiusKm)] } : EMPTY);
    const aff = new Set(affKey ? affKey.split(',') : []);
    for (const f of data.ucs.features) map.setFeatureState({ source: 'fis-ucs', id: f.properties.id }, { aff: aff.has(f.properties.id) });
    if (map.getLayer('fis-avoid')) map.setFilter('fis-avoid', ['in', ['get', 'name'], ['literal', active && plan ? plan.avoidRoads : []]] as never);
  }, [map, data, affKey, active, plan, ver]);

  // selected UC / zone highlight
  const prevSel = useRef<Selection>(null);
  useEffect(() => {
    if (!map || !map.getSource('fis-ucs')) return;
    const set = (s: Selection, v: boolean) => {
      try {
      if (!s) return;
      if (s.kind === 'uc') map.setFeatureState({ source: 'fis-ucs', id: s.id }, { sel: v });
      if (s.kind === 'zone') map.setFeatureState({ source: 'fis-zones', id: s.id }, { sel: v });
      } catch { /* ignore */ }
    };
    set(prevSel.current, false);
    set(selected, true);
    prevSel.current = selected;
  }, [map, selected, ver]);

  /* ---- point markers ---- */
  const pts = useMapPoints(data, plan, t, forecastHours);

  const markers = useRef(new Map<string, { m: Marker; el: HTMLDivElement; html: string }>());
  useEffect(() => {
    if (!map) return;
    const want = new Set<string>();
    for (const p of pts) {
      if (!show[p.layer]) continue;
      want.add(p.key);
      let rec = markers.current.get(p.key);
      if (!rec) {
        const el = document.createElement('div');
        el.className = 'fis-marker';
        el.addEventListener('click', (e) => { e.stopPropagation(); onSel.current({ kind: p.kind, id: p.id }); });
        const m = new Marker({ element: el, anchor: p.anchor }).setLngLat([p.lon, p.lat]).addTo(map);
        rec = { m, el, html: '' };
        markers.current.set(p.key, rec);
      }
      if (rec.html !== p.html) { rec.el.innerHTML = p.html; rec.html = p.html; }
      rec.el.title = p.title;
      rec.el.classList.toggle('fis-selected', !!selected && selected.kind === p.kind && selected.id === p.id);
    }
    for (const [k, rec] of markers.current) if (!want.has(k)) { rec.m.remove(); markers.current.delete(k); }
  }, [map, pts, show, selected]);
  useEffect(() => () => { for (const rec of markers.current.values()) rec.m.remove(); markers.current.clear(); }, [map]);

  // the scenario location: pulsing ring with the countdown
  const scn = useRef<{ m: Marker; el: HTMLDivElement } | null>(null);
  useEffect(() => {
    if (!map) return;
    if (!(active && plan && show.scenario)) { scn.current?.m.remove(); scn.current = null; return; }
    if (!scn.current) {
      const el = document.createElement('div');
      el.className = 'fis-scn';
      el.addEventListener('click', (e) => { e.stopPropagation(); onSel.current({ kind: 'pmd', id: plan.pmd.id }); });
      scn.current = { m: new Marker({ element: el, anchor: 'center' }).setLngLat([plan.hot.lon, plan.hot.lat]).addTo(map), el };
    }
    const left = Math.max(0, plan.hours * 60 - t);
    const hh = Math.floor(left / 60), mm = Math.floor(left % 60), ss = Math.floor((left * 60) % 60);
    scn.current.el.innerHTML = `<span class="fis-pulse"></span><div class="fis-scn-card"><b>PMD alert: ${plan.rainMm} mm in ${plan.hours} h</b><span>Dashed circle = ${plan.radiusKm} km around ${plan.hot.name}</span><span>${left > 0 ? `Rain ends in ${hh}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : 'Rain over — pumps draining'}</span></div>`;
  }, [map, active, plan, t, show.scenario]);
  useEffect(() => () => { scn.current?.m.remove(); scn.current = null; }, [map]);

  return null;
}

/** Both renderers share marker locations, titles, measurement units and icons. */
export function useMapPoints(data: FisData | null, plan: ScenarioPlan | null, t: number, forecastHours: number) {
  type Pt = { key: string; layer: LayerKey; kind: Selection extends null ? never : NonNullable<Selection>['kind']; id: string; lon: number; lat: number; html: string; anchor: 'center' | 'bottom'; title: string };
  const depthKey = data ? data.demo.hotspots.map((h) => hotspotDepth(h, plan, t).toFixed(2)).join(',') : '';
  const pts = useMemo<Pt[]>(() => {
    if (!data) return [];
    const d = data.demo;
    const out: Pt[] = [];
    const ic = (k: IconKind, size?: number) => iconHtml(k, size);
    for (const p of d.pmd) {
      const mm = sum(p.hourly_mm.slice(0, forecastHours));
      const c = rainCat(mm);
      out.push({ key: `pmd-${p.id}`, layer: 'forecast', kind: 'pmd', id: p.id, lon: p.lon + 0.0025, lat: p.lat - 0.0018, anchor: 'center', title: `${p.name}: ${mm.toFixed(0)} mm in ${forecastHours} h`,
        html: `<div class="fis-bubble" style="background:${c.color}">${mm.toFixed(0)}<small>mm</small></div>` });
    }
    for (const h of d.hotspots) {
      const dep = hotspotDepth(h, plan, t);
      out.push({ key: `hs-${h.id}`, layer: 'hotspots', kind: 'hotspot', id: h.id, lon: h.lon, lat: h.lat, anchor: 'center', title: `${h.name}: ${dep.toFixed(2)} m`,
        html: `<div class="fis-pin">${ic('hotspot', 22)}${dep >= 0.05 ? `<span class="fis-tag">${dep.toFixed(2)} m</span>` : ''}</div>` });
    }
    for (const s of d.rescue) out.push({ key: `r-${s.id}`, layer: 'rescue', kind: 'rescue', id: s.id, lon: s.lon, lat: s.lat, anchor: 'center', title: s.name, html: ic('rescue', 22) });
    for (const s of d.wasa) out.push({ key: `w-${s.id}`, layer: 'wasa', kind: 'wasa', id: s.id, lon: s.lon, lat: s.lat, anchor: 'center', title: s.name, html: ic('wasa', 22) });
    for (const s of d.shelters) out.push({ key: `s-${s.id}`, layer: 'shelters', kind: 'shelter', id: s.id, lon: s.lon, lat: s.lat, anchor: 'center', title: s.name, html: ic('shelter', 22) });
    for (const s of d.incidents) out.push({ key: `i-${s.id}`, layer: 'incidents', kind: 'incident', id: s.id, lon: s.lon - 0.0022, lat: s.lat + 0.0016, anchor: 'center', title: s.type, html: ic('incident', 20) });
    for (const c of d.cameras) out.push({ key: `c-${c.id}`, layer: 'cameras', kind: 'camera', id: c.id, lon: c.lon, lat: c.lat, anchor: 'bottom', title: `${c.name} (${c.status})`, html: ic(c.status === 'Online' ? 'camera' : 'camera-off', 34) });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, depthKey, forecastHours]);

  return pts;
}

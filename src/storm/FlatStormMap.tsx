import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { FeatureCollection, Polygon } from 'geojson';
import { AreaRain } from '../components/WaterOverlays';
import { useJson } from '../lib/data';
import { useMapPoints, type Props as LayerProps } from '../fis/FisLayers';
import { ZONE_COLORS, type Camera } from '../fis/data';
import { coverage } from '../fis/coverage';
import type { Point } from '../fis/routing';
import { BASE, BASE_ATTR, type StormMapProps } from './StormMap';
import { localStreets } from './flatRoads';
import './flat.css';

interface Props extends StormMapProps {
  scene: Omit<LayerProps, 'map'>;
  route: FeatureCollection | null;
  pin: {lng:number;lat:number} | null;
  inlet?: Point | null;
  sector: Camera | null;
  shower: {ring:Point[];rate:number} | null;
}

const ll = ([lon, lat]: number[]): L.LatLngTuple => [lat, lon];
const district: L.LatLngBoundsExpression = [[31.2, 74], [31.715, 74.655]];
const fit = (map: L.Map) => map.fitBounds(district, {padding: [22, 32], animate: false});
const colors: Record<string,string> = {
  start:'#0d9488', end:'#2563eb', damage:'#fb923c', route:'#00f5ca', water:'#ef244d',
  base:'#64748b', unknown:'#64748b', vertex:'#0369a1', pond:'#1e3a8a',
};

/** A separate, CPU-only renderer. The model and its coordinates stay in StormView. */
export default function FlatStormMap(p: Props) {
  const root = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<L.Map | null>(null);
  const live = useRef(p);
  useLayoutEffect(() => { live.current = p; });
  const {data, plan, show, selected, onSelect, t, forecastHours} = p.scene;
  const points = useMapPoints(data, plan, t, forecastHours);
  const active = t >= 0;
  const boundary = useJson<FeatureCollection<Polygon>>('data/boundary/lahore_district.geojson').data;
  const built = useJson<FeatureCollection>('data/boundary/builtup_worldcover.geojson').data;
  const roads = useJson<FeatureCollection>('data/traffic/arterials.geojson').data;
  const water = useJson<FeatureCollection>('data/storm_layers/natural_water.geojson').data;

  useEffect(() => {
    const m = L.map(root.current!, {
      zoomControl:false, preferCanvas:true, minZoom:9, maxZoom:19, zoomSnap:0.1,
      zoomAnimation:false, fadeAnimation:false, maxBounds:[[30.6,73.2],[32.3,75.5]],
      maxBoundsViscosity:0.9,
    });
    m.attributionControl.setPrefix(false).addAttribution('© OpenStreetMap contributors · ESA WorldCover');
    L.control.zoom({position:'bottomleft'}).addTo(m);
    L.control.scale({imperial:false, maxWidth:90}).addTo(m);
    for (const [key, z] of Object.entries({land:210, streets:230, detail:240, rivers:260, regions:280, flood:320, outline:350})) {
      const pane = m.createPane(key);
      pane.style.zIndex = String(z);
      pane.style.pointerEvents = 'none';
    }
    fit(m);
    m.on('click', ({latlng:{lng, lat}}) => {
      const cur = live.current;
      if (!cur.onMapClick?.(lng,lat)) cur.onPick?.([lng,lat], 'open');
    });
    m.on('dblclick', () => { if (live.current.drawing) live.current.onMapDblClick?.(); });
    const observer = new ResizeObserver(() => {
      m.invalidateSize({pan:false});
      if (m.getZoom() < 11) fit(m);
    });
    observer.observe(root.current!);
    setMap(m);
    return () => { observer.disconnect(); m.remove(); };
  }, []);

  useEffect(() => {
    if (!map) return;
    if (p.drawing) map.doubleClickZoom.disable();
    else map.doubleClickZoom.enable();
  }, [map,p.drawing]);

  useEffect(() => {
    if (!map) return;
    if (!p.camera || p.camera.zoom === 0) { fit(map); return; }
    // Leaflet uses 256 px world tiles, MapLibre uses 512 px.
    map.setView(ll(p.camera.center), p.camera.zoom + 1, {animate:false});
  }, [map,p.camera]);

  useEffect(() => {
    if (!map) return;
    const g = L.layerGroup().addTo(map);
    const base = {interactive:false, pane:'land', stroke:false, fillOpacity:1};
    if (boundary) {
      L.geoJSON(boundary,{style:{...base,fillColor:'#e5edd9'}}).addTo(g);
      const ring = boundary.features[0].geometry.coordinates[0].map(ll);
      const outside: L.LatLngTuple[] = [[29,72],[29,77],[34,77],[34,72]];
      L.polygon([outside,ring],{...base,pane:'outline',fillColor:'#e5ebf0', fillRule:'evenodd'}).addTo(g);
      for(const [color,weight] of [['#ffffff',4.5],['#b94548',2]] as const)
        L.polyline(ring,{pane:'outline',interactive:false,color,weight}).addTo(g);
    }
    if (built) L.geoJSON(built,{style:{...base,fillColor:'#e1ceba'}}).addTo(g);
    if (roads) L.geoJSON(roads,{interactive:false,pane:'land',style:f=>({
      color:f?.properties.class<2?'#c79458':'#fffaf3',weight:f?.properties.class<2?1.7:1,
      opacity:.88,
    })}).addTo(g);
    return () => {g.remove();};
  }, [map,boundary,built,roads]);

  useEffect(() => map ? localStreets(map) : undefined, [map]);

  // Keep the local map below online tiles so a network failure never hides Lahore.
  useEffect(() => {
    if (!map || p.basemap==='styled') return;
    const key = p.basemap === 'satellite' ? 'satellite' : 'light';
    const tiles = L.tileLayer(BASE[key][0], {
      pane:'detail', minZoom:9, maxZoom:19, maxNativeZoom:18,
      attribution:BASE_ATTR[key], updateWhenIdle:true, keepBuffer:1, bounds:district,
    }).addTo(map);
    return () => {tiles.remove();};
  }, [map,p.basemap]);

  useEffect(() => {
    if (!map || !water || !p.naturalWater) return;
    const layer = L.geoJSON(water,{pane:'rivers',interactive:false,style:f=>({
      color:'#297f90',fillColor:'#3894a1',fillOpacity:.95,
      weight:f?.properties.kind==='river'?2.5:f?.properties.kind==='canal'?1.4:.7,
    })}).addTo(map);
    return () => {layer.remove();};
  }, [map,water,p.naturalWater]);

  // Place the original raster once. Canvas writes update it in place, without
  // serialising a PNG, resampling the grid, or repainting the base layers.
  useEffect(() => {
    const c = p.canvas, corners = p.coordinates;
    if (!map || !c || !corners) return;
    const update = () => {
      const origin = map.getPixelOrigin();
      const nw = map.project(ll(corners[0])).subtract(origin);
      const se = map.project(ll(corners[2])).subtract(origin);
      c.style.setProperty('transform', 'translate('+nw.x+'px,'+nw.y+'px) scale('+((se.x-nw.x)/c.width)+','+((se.y-nw.y)/c.height)+')');
    };
    c.classList.add('flood-raster');
    map.getPane('flood')!.append(c);
    map.on('zoom viewreset moveend',update);
    update();
    return () => {
      map.off('zoom viewreset moveend',update);
      c.remove(); c.classList.remove('flood-raster'); c.style.removeProperty('transform');
    };
  }, [map,p.canvas,p.coordinates]);

  useEffect(() => {
    if (!map || !data) return;
    const g = L.layerGroup().addTo(map);
    const opts = {interactive:false, pane:'regions'};
    if (show.zones) L.geoJSON(data.zones,{...opts,style:f=>{
      const sel = selected?.kind==='zone' && f?.properties.id===selected.id;
      return {color:ZONE_COLORS[f?.properties.cls as keyof typeof ZONE_COLORS], weight:sel?3:1, fillOpacity:sel ? .65 : .36};
    }}).addTo(g);
    if (show.ucs) {
      const affected = new Set(active ? plan?.ucs.map(u=>u.id) : []);
      L.geoJSON(data.ucs,{...opts,style:f=>{
        const sel = selected?.kind==='uc' && f?.properties.id===selected.id;
        const hit = affected.has(f?.properties.id);
        return {color:hit?'#ea580c':'#475569',weight:sel?2:.7,fillOpacity:sel ? .35 : hit ? .24 : 0};
      }}).addTo(g);
    }
    if (plan && active) {
      if (show.scenario) L.circle([plan.hot.lat,plan.hot.lon], {radius:plan.radiusKm*1000,
        color:'#dc2626',weight:2,dashArray:'6 4',fillOpacity:.08,interactive:false}).addTo(g);
      if (show.avoid && roads) L.geoJSON(roads,{interactive:false,
        filter:f=>plan.avoidRoads.includes(f.properties.name),
        style:{color:'#dc2626',weight:4,dashArray:'6 4'}}).addTo(g);
    }
    return () => {g.remove();};
  }, [map,data,plan,active,roads,show.ucs,show.zones,show.scenario,show.avoid,selected]);

  useEffect(() => {
    if (!map) return;
    const g = L.layerGroup().addTo(map);
    for (const pt of points) {
      if (!show[pt.layer]) continue;
      const sel = selected?.id===pt.id && selected?.kind===pt.kind;
      const size = pt.kind==='pmd'?40:pt.kind==='camera'?34:22;
      const icon = L.divIcon({className:'flat-pin',html:'<div class="fis-marker'+(sel?' fis-selected':'')+'">'+pt.html+'</div>',
        iconSize:[size,size],iconAnchor:[size/2,pt.anchor==='bottom'?size:size/2]});
      L.marker([pt.lat,pt.lon],{icon,title:pt.title,riseOnHover:true})
        .on('click',()=>onSelect({kind:pt.kind,id:pt.id})).addTo(g);
    }
    if (p.sector && p.sector.status==='Online' && !p.sector.stream_url)
      L.polygon(coverage(p.sector).sector.map(ll),{interactive:false,color:'#075e56',weight:1,fillColor:'#00d3bd',fillOpacity:.36}).addTo(g);
    return () => {g.remove();};
  }, [map,points,show,selected,onSelect,p.sector]);

  useEffect(() => {
    if (!map) return;
    const g = L.layerGroup().addTo(map);
    const dot = (at:L.LatLngTuple, color:string) => L.circleMarker(at,{radius:6,
      color:'white',weight:2,fillColor:color,fillOpacity:1,interactive:false}).addTo(g);
    if (p.pin) dot([p.pin.lat,p.pin.lng],'#2f8fd8');
    if (p.inlet) dot(ll(p.inlet),'#dc2626').bindTooltip('Breach',{permanent:true});
    for (const label of p.labels)
      dot(ll(label.lngLat),'#c83a40').bindTooltip(label.text,{permanent:true, direction:'top',offset:[0,-6]});
    for (const fc of [p.shapes,p.route]) if (fc) L.geoJSON(fc, {
      interactive:false,
      style:f=>f?.geometry.type==='Point'?{}:{color:colors[f?.properties.kind]??'#0369a1', weight:f?.properties.kind==='route'?6:3,
        dashArray:fc===p.shapes?'6 4':undefined,fillOpacity:.1},
      pointToLayer:(f,at)=>{
        const marker = L.circleMarker(at,{radius:7,color:'#fff',weight:2,fillOpacity:1,
          fillColor:colors[f.properties.kind],interactive:false});
        if(f.properties.rank) marker.bindTooltip(String(f.properties.rank),{permanent:true});
        return marker;
      },
    }).addTo(g);
    return () => {g.remove();};
  }, [map,p.route,p.shapes,p.pin,p.labels,p.inlet]);

  const projection = useMemo(()=>map && ({project:(at:Point)=>map.latLngToContainerPoint(ll(at))}),[map]);
  return <><div ref={root} className={'absolute inset-0 flat-lahore'+(p.drawing?' drawing':'')}
    role="region" aria-label="Interactive 2D map of Lahore" />
    {p.shower && <div className="pointer-events-none absolute inset-0">
      <AreaRain map={projection} ring={p.shower.ring} rateMmH={p.shower.rate} enabled />
    </div>}
  </>;
}

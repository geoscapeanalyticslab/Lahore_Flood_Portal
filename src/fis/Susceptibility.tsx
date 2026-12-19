import { useEffect, useState } from 'react';
import { Marker, type Map as MapLibre } from 'maplibre-gl';
import { asset } from '../lib/data';
import { Card } from './Panels';

type Bounds = [number, number, number, number];
type Meta = { bounds: Bounds; campus: Bounds; district: number[]; forecast: number[]; colors: string[] };
type Raster = Meta & { ctx: CanvasRenderingContext2D };
const url = asset('data/gfsm/lahore.png');
const names = ['No data', 'Very low', 'Low', 'Moderate', 'High', 'Very high'];
const merc = (lat: number) => Math.asinh(Math.tan(lat * Math.PI / 180));

export function cellFraction([w,s,e,n]: Bounds, lon: number, lat: number) {
  const x = (lon-w)/(e-w), y = (merc(n)-merc(lat))/(merc(n)-merc(s));
  return x>=0 && x<1 && y>=0 && y<1 ? [x,y] : null;
}

export function classId(colors: string[], pixel: Uint8ClampedArray) {
  const [r,g,b,a] = pixel;
  return a === 255 ? colors.indexOf(((r<<16)+(g<<8)+b).toString(16).padStart(6,'0'))+1 : 0;
}

async function load(signal: AbortSignal): Promise<Raster> {
  const response = await fetch(asset('data/gfsm/meta.json'), {signal});
  if (!response.ok) throw Error('Missing GFSM metadata');
  const meta: Meta = await response.json();
  const img = new Image();
  img.src = url;
  await img.decode();
  signal.throwIfAborted();
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d', {willReadFrequently:true})!;
  ctx.drawImage(img,0,0);
  return {...meta, ctx};
}

export function useSusceptibility(enabled: boolean, map: MapLibre|null) {
  const [raster,setRaster] = useState<Raster|null>(null);
  const [failed,setFailed] = useState(false);
  const [campus,setCampus] = useState(false);
  const [point,setPoint] = useState<{lon:number;lat:number;id:number}|null>(null);
  useEffect(()=>{
    if(!enabled) return;
    const abort = new AbortController();
    setFailed(false);
    load(abort.signal).then(setRaster).catch(()=>{if(!abort.signal.aborted) setFailed(true);});
    return ()=>{ abort.abort(); setRaster(null); setPoint(null); setCampus(false); };
  },[enabled]);
  useEffect(()=>{
    if(!enabled || !map || !raster) return;
    const [w,s,e,n] = raster.bounds;
    map.addSource('gfsm',{type:'canvas',canvas:raster.ctx.canvas,animate:false,
      coordinates:[[w,n],[e,n],[e,s],[w,s]]});
    map.addLayer({id:'gfsm',type:'raster',source:'gfsm',
      paint:{'raster-opacity':.77,'raster-resampling':'nearest','raster-fade-duration':0}},
      map.getLayer('place-labels')?'place-labels':undefined);
    return ()=>{
      if(map.getLayer('gfsm')) map.removeLayer('gfsm');
      if(map.getSource('gfsm')) map.removeSource('gfsm');
    };
  },[enabled,map,raster]);
  useEffect(()=>{
    if(!enabled || !map || !raster || !campus) return;
    const [w,s,e,n] = raster.campus;
    map.addSource('pu-window',{type:'geojson',data:{type:'Feature',properties:{},
      geometry:{type:'LineString',coordinates:[[w,n],[e,n],[e,s],[w,s],[w,n]]}}});
    map.addLayer({id:'pu-window',type:'line',source:'pu-window',
      paint:{'line-color':'#0d2540','line-width':2,'line-dasharray':[4,2]}});
    return ()=>{
      if(map.getLayer('pu-window')) map.removeLayer('pu-window');
      if(map.getSource('pu-window')) map.removeSource('pu-window');
    };
  },[enabled,map,raster,campus]);
  function focus(area: boolean) {
    if(!enabled || !map || !raster) return;
    const [w,s,e,n] = area?raster.campus:raster.bounds;
    map.fitBounds([[w,s],[e,n]],{padding:34,duration:550,pitch:0,bearing:0});
  }
  useEffect(()=>{focus(campus);},[enabled,map,raster,campus]);
  useEffect(()=>{
    if(!map || !point || !enabled) return;
    const pin = new Marker({color:'#102b45',scale:.7}).setLngLat([point.lon,point.lat]).addTo(map);
    return ()=>{pin.remove();};
  },[enabled,map,point]);
  function inspect(lon:number,lat:number) {
    if(!raster) return;
    const {ctx,bounds,colors} = raster;
    const xy = cellFraction(bounds,lon,lat);
    const id = xy ? classId(colors,ctx.getImageData(Math.floor(xy[0]*ctx.canvas.width),
      Math.floor(xy[1]*ctx.canvas.height),1,1).data) : 0;
    setPoint({lon,lat,id});
  }
  const counts = raster && (campus?raster.forecast:raster.district);
  const valid = counts?.slice(1).reduce((a,b)=>a+b,0) ?? 0;
  return {inspect,
    panel:<Card title="Flood susceptibility · 30 m">
      {!raster || !counts ? <p>{failed?'GFSM data unavailable. No classes inferred.':'Loading Lahore classes…'}</p> :
        <div className="space-y-3 text-xs">
          <div className="fis-seg fis-seg-full">
            {['Lahore district','PU area'].map((label,i)=><button key={label} aria-pressed={campus===!!i}
              onClick={()=>{if(campus===!!i) focus(campus); setCampus(!!i);setPoint(null);}}>{label}</button>)}
          </div>
          {campus && <p>University of the Punjab and surroundings · same rectangle as the 4 PM demo forecast.</p>}
          <p><strong className="block text-2xl text-teal-300">{((counts[4]+counts[5])*100/valid).toFixed(1)}%</strong>
            of classified cells are High or Very high</p>
          {raster.colors.map((color,i)=><div key={color} className="flex items-center gap-2">
            <span className="h-3 w-3 rounded-sm" style={{background:'#'+color}}/>{names[i+1]}
            <span className="ml-auto tabular-nums">{(counts[i+1]*100/valid).toFixed(1)}%</span>
          </div>)}
          <p>{valid.toLocaleString('en')} classified cells · {counts[0].toLocaleString('en')} masked cells excluded.</p>
          <div aria-live="polite" className="rounded-md bg-slate-950/40 p-3">
            {point ? <><b>{names[point.id]}{point.id? ' · '+point.id+'/5':''}</b>
              <p>{point.lat.toFixed(5)}° N, {point.lon.toFixed(5)}° E</p></> : 'Click the map to inspect a cell.'}
          </div>
        </div>}
    </Card>,
    fallback: !map && raster && <FlatMap raster={raster} campus={campus} inspect={inspect}/>};
}

export function MethodCard({forecast}:{forecast:()=>void}) {
  return <Card title="Planning baseline · GFSM v1">
    <div className="space-y-3 text-xs leading-relaxed">
      <p>Use these classes to prioritise field checks. The five equal intervals rank relative susceptibility. They give no storm probability, water depth or road clearance.</p>
      <p>Waleed et al. trained XGBoost on modelled five-year flood extents using elevation, slope, aspect, wetness index, height above drainage, vegetation, rainfall frequency and distances to roads and water.</p>
      <p>Global model · no local validation here. Open water and missing cells may be masked.</p>
      <button className="route-btn" onClick={forecast}>Open PMD demo forecast →</button>
      <p>GFSM v1 EI-5 · M. Waleed (2026). Clipped to Lahore, reprojected with nearest neighbour and colourised.</p>
      <div className="flex flex-wrap gap-3 text-teal-300 underline">
        <a href="https://doi.org/10.1038/s41597-026-08338-1" target="_blank" rel="noreferrer">Paper</a>
        <a href="https://doi.org/10.5281/zenodo.20568218" target="_blank" rel="noreferrer">Dataset</a>
        <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>
      </div>
    </div>
  </Card>;
}


function FlatMap({raster,campus,inspect}:{raster:Raster;campus:boolean;inspect:(lng:number,lat:number)=>void}) {
  const {width,height} = raster.ctx.canvas;
  const [w,s,e,n] = campus?raster.campus:raster.bounds;
  const [left,top] = cellFraction(raster.bounds,w,n)!;
  const [right,bottom] = campus?cellFraction(raster.bounds,e,s)!:[1,1];
  return <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-900">
    <svg className="h-full w-full cursor-crosshair" aria-label="Susceptibility map, north up"
      viewBox={[left*width,top*height,(right-left)*width,(bottom-top)*height].join(' ')}
      onClick={ev=>{
        const matrix=ev.currentTarget.getScreenCTM();
        if(!matrix) return;
        const p=new DOMPoint(ev.clientX,ev.clientY).matrixTransform(matrix.inverse());
        const [west,south,east,north]=raster.bounds;
        inspect(west+(east-west)*p.x/width,
          Math.atan(Math.sinh(merc(north)+(merc(south)-merc(north))*p.y/height))*180/Math.PI);
      }}>
      <svg x={left*width} y={top*height} width={(right-left)*width} height={(bottom-top)*height} overflow="hidden">
        <image href={url} x={-left*width} y={-top*height} width={width} height={height} style={{imageRendering:'pixelated'}}/>
      </svg>
    </svg>
  </div>;
}

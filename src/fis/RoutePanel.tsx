import {useEffect,useState} from 'react';
import type {Map as MlMap} from 'maplibre-gl';
import type {Feature, FeatureCollection, LineString, Point as GeoPoint} from 'geojson';
import {coverage} from "./coverage";
import {assess,metres,roads,type Point,type Sample} from './routing';
import type {Camera} from './data';

type Result=Awaited<ReturnType<typeof assess>>;
type Mode='Start'|'Destination'|'Damage';
type Props={map:MlMap|null; onFlatRoute?:(data: FeatureCollection|null)=>void; sample:Sample; stamp:string; ready:boolean; cams:Camera[];
  damage:Point[]; setDamage:React.Dispatch<React.SetStateAction<Point[]>>;
  inspect:(p:Point|null)=>void;
  checkCamera:(id:string)=>void; pickRef:{current:((p:Point)=>void)|null}};

export default function RoutePanel({map,onFlatRoute,sample,stamp,ready,cams,checkCamera,pickRef,damage,setDamage,inspect}:Props){
  const [mode,setMode]=useState<Mode|null>(null);
  const [a,setA]=useState<Point>(),[b,setB]=useState<Point>();

  const [result,setResult]=useState<Result>();
  const [status,setStatus]=useState('');
  const [open,setOpen]=useState(false);
  useEffect(()=>{
    pickRef.current=!open||!mode ? null : p=>{
      inspect(null);
      if(mode==='Start'){setA(p);setMode('Destination');}
      else if(mode==='Destination'){setB(p);setMode(null);}
      else {setDamage(list=>[...list,p]);setMode(null);}
    };
    return ()=>{pickRef.current=null;};
  },[mode,open,pickRef,inspect,setDamage]);
  useEffect(()=>{
    setResult(undefined); setStatus('');
    if(!open || !a || !b || !ready) return;
    const controller=new AbortController(),signal=controller.signal;
    setStatus('Checking road segments…');
    roads(a,b).then(raw=>{signal.throwIfAborted();return assess(raw,a,b,damage,sample,signal);})
      .then(r=>{if(!signal.aborted){setResult(r);setStatus('');}})
      .catch(e=>{if(!signal.aborted) setStatus(e instanceof SyntaxError?'Road tiles unavailable.':String(e.message));});
    return ()=>controller.abort();
  },[a,b,damage,sample,stamp,ready,open]);
  useEffect(()=>{
    if(!open) return;
    const features:Feature<LineString|GeoPoint>[]=[];
    const line=(points:Point[],kind:string)=>features.push({type:'Feature',properties:{kind},geometry:{type:'LineString',coordinates:points}});
    const point=(coordinates:Point,kind:string)=>features.push({type:'Feature',properties:{kind},geometry:{type:'Point',coordinates}});
    if(result && ready){
      for(const link of result.direct?.links??[]) line(link.points,'base');
      for(const link of result.blocked) line(link.points,link.status);
      for(const link of result.route?.links??[]) line(link.points,'route');
    }
    if(a)point(a,'start');if(b)point(b,'end');
    damage.forEach(p=>point(p,'damage'));
    if(!map){
      onFlatRoute?.({type:'FeatureCollection',features});
      return ()=>onFlatRoute?.(null);
    }
    map.addSource('response-path',{type:'geojson',data:{type:'FeatureCollection',features}});
    map.addLayer({id:'response-lines',type:'line',source:'response-path',filter:['==',['geometry-type'],'LineString'],
      paint:{'line-color':['match',['get','kind'],'route','#00f5ca','water','#ef244d','damage','#fb923c','#64748b'],
        'line-width':['match',['get','kind'],'route',6,'base',4,3]}});
    map.addLayer({id:'response-points',type:'circle',source:'response-path',filter:['==',['geometry-type'],'Point'],
      paint:{'circle-color':['match',['get','kind'],'start','#0d9488','end','#2563eb','#fb923c'],'circle-radius':7,'circle-stroke-color':'white','circle-stroke-width':2}});
    return ()=>{if(!map.getSource('response-path'))return;
      map.removeLayer('response-points');map.removeLayer('response-lines');map.removeSource('response-path');};
  },[map,onFlatRoute,open,result,a,b,damage,ready]);
  const report=damage.at(-1);
  const wet=ready?result?.direct?.links.find(l=>l.status==='water')?.wetPoint:undefined;
  const target=report??wet??b;
  const near=target?cams.filter(c=>c.status==='Online').map(c=>({c,d:metres([c.lon,c.lat],target)})).sort((l,r)=>l.d-r.d)[0]:null;
  return <section className="fis-card p-3 text-xs space-y-2">
    <button className="w-full text-left font-semibold text-teal-300" aria-expanded={open} onClick={()=>{setOpen(!open);setMode(null);inspect(null);}}>Rescue route · demo {open?'−':'+'}</button>
    {open && <>
      <p>Choose two road junctions within 4.5 km. Orange damage reports close segments within 18 m.</p>
      <div className="flex flex-wrap gap-1">
        {(['Start','Destination','Damage'] as const).map(k=><button key={k} className="route-btn" aria-pressed={mode===k} onClick={()=>setMode(mode===k?null:k)}>{k}</button>)}
        <button className="route-btn" onClick={()=>{setA(undefined);setB(undefined);setDamage([]);inspect(null);setMode(null);}}>Reset</button>
        {damage.length>0&&<button className="route-btn" onClick={()=>{setDamage(damage.slice(0,-1));inspect(null);}}>Undo damage</button>}
      </div>
      {mode&&<p className="text-amber-300">Click the map · {mode}</p>}
      {!ready&&<p>Wait for model data and pause playback to check roads.</p>}
      {status&&<p role="status">{status}</p>}
      {ready&&result&&<>
        <p className="text-rose-300">Impassable · {result.blocked.filter(l=>l.status==='water').length} wet segments in red · {result.blocked.filter(l=>l.status==='damage').length} damaged</p>
        <p className="text-teal-200">{result.route?
          (result.direct?.links.some(l=>l.status!=='dry')?'Alternative':'Candidate')+' · '+Math.round(result.route.length)+' m in teal':
          'No dry connection found. Do not dispatch.'}</p>
        <p>Nearest junction offsets {result.snap.map(s=>Math.round(s.dist)+' m').join(' / ')}. Access to those junctions is unchecked.</p>
      </>}
      {wet && <button className="route-btn" onClick={()=>inspect(wet)}>View flooded road · simulated camera</button>}
      {report && <button className="route-btn" onClick={()=>inspect(report)}>View damaged road · simulated camera</button>}
      {near && report && !coverage(near.c).covers(report) && <p className="text-amber-300">Report outside nearest camera’s demo sector. No visual confirmation.</p>}
      {near&&<button className="route-btn" onClick={()=>checkCamera(near.c.id)}>Enable nearest camera · {near.c.name} ({Math.round(near.d)} m from {report?'report':wet?'flooded segment':'destination'})</button>}
      <p className="text-slate-400">Gray shows the original path. Teal excludes ≥1 cm modelled water, missing depths, tunnels and raised roads. OSM turn restrictions and real conditions unverified. Training only.</p>
    </>}
  </section>;
}

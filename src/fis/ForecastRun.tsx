import {useEffect,useState} from 'react';
import {fetchJson} from '../lib/data';
import type {Ring} from '../sim/grid';

// Source adapter boundary. The demo file deliberately cannot assert live status.
// Replace with an authenticated, timestamped and freshness-checked adapter before operational use.
export interface Alert {
  id:string; agency:string; demo:true; place:string; startPKT:string; totalMm:number; hours:number;
  bounds:[number,number,number,number];
}
export function validAlert(a:Alert){
  if(!a || a.demo!==true || !a.id || !a.agency || !a.place || !Array.isArray(a.bounds) ||
    a.bounds.length!==4 || !a.bounds.every(Number.isFinite)) return false;
  const [w,s,e,n]=a.bounds;
  return w>=73.92 && w<e && e<=74.73 && s>=31.13 && s<n && n<=31.78 &&
    /^([01]\d|2[0-3]):[0-5]\d$/.test(a.startPKT) && Number.isFinite(a.totalMm) &&
    a.totalMm>0 && a.totalMm<=500 && Number.isInteger(a.hours) && a.hours>=1 && a.hours<=12;
}
export function footprint({bounds:[w,s,e,n]}:Alert):Ring{return [[w,s],[e,s],[e,n],[w,n]];}
export function clock(start:string,minute:number){
  const [h,m]=start.split(':').map(Number);
  const t=h*60+m+Math.round(minute);
  return String(Math.floor(t/60)%24).padStart(2,'0')+':'+String(t%60).padStart(2,'0')+' PKT'+(t>=1440?' (+1 day)':'');
}
export default function ForecastRun({run}:{run:(a:Alert)=>void}){
  const [alert,setAlert]=useState<Alert>();
  const [error,setError]=useState(false);
  useEffect(()=>{
    fetchJson<Alert[]>('data/fis/alerts.json?v='+(typeof __BUILD_ID__==='string'?__BUILD_ID__:'dev'))
      .then(rows=>{const a=rows.find(validAlert);if(!a) throw Error(); setAlert(a);})
      .catch(()=>setError(true));
  },[]);
  if(!alert) return <p className="p-2 text-xs">{error?'No valid demo bulletin available.':'Loading forecast…'}</p>;
  return <section className="fis-card space-y-2 p-3 text-xs">
    <p className="font-semibold uppercase tracking-wide text-amber-300">{alert.agency} · Demo bulletin</p>
    <h3 className="text-sm font-semibold">{alert.place}</h3>
    <p>Simulate before onset · PKT · GEM-15 terrain</p>
    <div className="grid grid-cols-3 gap-2">
      <label>Onset<input className="forecast-input" type="time" value={alert.startPKT} onChange={e=>setAlert({...alert,startPKT:e.target.value})}/></label>
      <label>Rain (mm)<input className="forecast-input" type="number" min={1} max={500} value={alert.totalMm||''} onChange={e=>setAlert({...alert,totalMm:+e.target.value})}/></label>
      <label>Hours<input className="forecast-input" type="number" min={1} max={12} value={alert.hours||''} onChange={e=>setAlert({...alert,hours:+e.target.value})}/></label>
    </div>
    <button disabled={!validAlert(alert)} className="w-full rounded-md bg-teal-300 p-2 font-semibold text-slate-950 disabled:opacity-40" onClick={()=>run(alert)}>Run forecast now</button>
    {!validAlert(alert)&&<p>Choose a time, up to 500 mm and 1–12 whole hours.</p>}
    <p className="text-slate-400">Uniform rain over campus and nearby streets. No live PMD connection.</p>
  </section>;
}

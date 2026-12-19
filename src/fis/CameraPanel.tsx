import { useEffect, useRef, useState } from 'react';
import type { Camera } from './data';
import {coverage} from './coverage';
import { roadScene } from './RoadScene';

export const CAMERA_STREAMS: Record<string, string> = {};

interface Props {
  cam: Camera; depth: number | null; raining: boolean; source: string;
  damaged?:boolean; ucName?: string; onClose: () => void;
}

function DemoFeed({cam,depth,raining,damaged}: Pick<Props,'cam'|'depth'|'raining'|'damaged'>) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [sweep,setSweep] = useState(()=>!window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [zoom,setZoom] = useState(1);
  const [preview,setPreview] = useState(false);
  const settings = useRef({depth,raining,sweep,zoom,preview,damaged});
  settings.current = {depth,raining,sweep,zoom,preview,damaged};
  useEffect(()=>{
    const cv=ref.current!;
    const g=cv.getContext('2d',{alpha:false});
    if(!g) return;
    const render=roadScene(g,cam);
    let last=0, time=0, angle=0, frame=0, visible=true;
    const tick=(now:number)=>{
      frame=requestAnimationFrame(tick);
      if(!visible || now-last<40) return;
      const dt=Math.min(.1,(now-last)/1000);
      last=now; time+=dt;
      const s=settings.current;
      if(s.sweep) angle+=dt*.36;
      render(time,dt,s.preview ? .18 : s.depth ?? 0,s.preview||s.raining,.205+.19*Math.sin(angle),s.zoom,s.damaged);
    };
    const observer=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;});
    observer.observe(cv);
    frame=requestAnimationFrame(tick);
    return ()=>{cancelAnimationFrame(frame); observer.disconnect();};
  },[cam]);
  return <>
    <div className="relative">
      <canvas ref={ref} width={960} height={540} className="w-full rounded-md" aria-label={'Simulated street at '+cam.name}/>
      <span className="absolute left-2 top-2 rounded bg-slate-950/90 px-2 py-1 font-mono text-[10px] text-amber-300">
        {preview?'RAIN PREVIEW · 18 cm':'SIMULATED'} · {cam.id}
      </span>
    </div>
    <div className="mt-2 flex gap-1 text-xs">
      <button aria-pressed={sweep} onClick={()=>setSweep(!sweep)}>{sweep?'Hold view':'Auto pan'}</button>
      <button aria-label="Change zoom" onClick={()=>setZoom(zoom===1?1.5:1)}>{zoom}×</button>
      <button aria-pressed={preview} onClick={()=>setPreview(!preview)}>{preview?'End preview':'Preview rain'}</button>
    </div>
    {damaged && <p className="mt-2 text-xs text-orange-300">Road closed · simulated damage report</p>}
    {preview && <p className="mt-1 text-xs text-amber-300">Camera preview only. Map and model unchanged.</p>}
  </>;
}

export default function CameraPanel({cam,depth,raining,source,ucName,onClose,damaged}:Props) {
  const view=coverage(cam);
  const url=CAMERA_STREAMS[cam.id] || cam.stream_url;
  const [wide,setWide]=useState(false);
  const [failed,setFailed]=useState(false);
  const root=useRef<HTMLElement>(null);
  useEffect(()=>{
    const panel=root.current!;
    panel.parentElement!.scrollTop=0;
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape') wide?setWide(false):onClose();};
    window.addEventListener('keydown',key);
    return ()=>window.removeEventListener('keydown',key);
  },[wide,onClose]);
  return <section ref={root} className={'fis-card monitor p-3'+(wide?' monitor-wide':'')} aria-label="Roadside camera">
    <div className="mb-2 flex flex-wrap items-center gap-1">
      <strong className="flex-1 text-sm">{cam.name}</strong>
      <button onClick={()=>{if(document.fullscreenElement) void document.exitFullscreen();
        else if(root.current?.requestFullscreen) void root.current.requestFullscreen().catch(()=>setWide(true));
        else setWide(true);}} aria-label="Full screen" title="Full screen">⛶</button>
      <button onClick={()=>setWide(!wide)}>{wide?'Restore':'Expand'}</button>
      <button onClick={onClose} aria-label="Close camera">✕</button>
    </div>
    {cam.status==='Offline'||failed ? <div className="grid aspect-video place-items-center rounded bg-black text-slate-300">{failed?'Stream unavailable':'Camera offline'}</div>
      : !url ? <DemoFeed damaged={damaged} cam={cam} depth={depth} raining={raining}/>
      : /\.(mp4|webm|m3u8)(\?|$)/i.test(url)
        ? <video src={url} autoPlay muted playsInline controls onError={()=>setFailed(true)} className="aspect-video w-full bg-black"/>
        : <iframe src={url} title={cam.name} className="aspect-video w-full bg-black" allow="autoplay; fullscreen"/>}
    <div className="mt-3 flex items-center justify-between border-t border-slate-600 pt-2 text-xs">
      <span>{source} · demo depth</span>
      <strong className="text-base text-cyan-200">{depth==null?'Unavailable':Math.round(depth*100)+' cm'}</strong>
    </div>
    {!url && cam.id!=='REPORT' && <p className="text-xs text-teal-300">{view.type} · demo sector {view.bearing}° · {view.range} m · {view.fov}° lens</p>}
    <p className="text-xs text-slate-300">{ucName || cam.uc || cam.id} · {cam.lat.toFixed(5)}, {cam.lon.toFixed(5)}</p>
    <p className="mt-2 text-[11px] text-slate-400">{url?'External feed. ':'Illustrative scene. Cannot verify road access. '}Depth is simulated. For training only.</p>
  </section>;
}

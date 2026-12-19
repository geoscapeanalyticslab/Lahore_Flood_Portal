/* Map legend: lists only the layers that are switched on, with the same colours and
 * icons the map uses, and lets the user switch layers on and off. */
import { useState } from 'react';
import { Icon } from './icons';
import { RAIN_CATS, ZONE_COLORS } from './data';
import type { LayerKey } from './FisLayers';
import { DEPTH_STOPS, HAZARD } from '../storm/frames';

export const LAYER_LABEL: Record<LayerKey, string> = {
  depth: 'Modelled water depth', hazard: 'Flood hazard (ARR 2019)', collects: 'Where water collects', natural: 'River, canal, pond (mapped)',
  forecast: 'PMD rain forecast', hotspots: 'Flood-prone spots (water depth)', rescue: 'Rescue 1122 stations', wasa: 'WASA disposal stations',
  shelters: 'Relief shelters', cameras: 'Flood cameras', incidents: 'Incidents (1122)', ucs: 'Union Council areas', zones: 'Riverine risk zones',
  scenario: 'PMD alert area (dashed circle)', avoid: 'Roads to avoid', traffic: 'Traffic (illustrative)', people: 'People & vehicles (illustrative)',
};

function Swatch({ k }: { k: LayerKey }) {
  const box = (bg: string, border?: string) => <span className="inline-block h-3 w-4 rounded-sm" style={{ background: bg, border: border ? `1.5px solid ${border}` : undefined }} />;
  switch (k) {
    case 'forecast': return <span className="inline-block h-3.5 w-3.5 rounded-full border border-white" style={{ background: '#f97316' }} />;
    case 'hotspots': return <Icon kind="hotspot" size={16} />;
    case 'rescue': return <Icon kind="rescue" size={16} />;
    case 'wasa': return <Icon kind="wasa" size={16} />;
    case 'shelters': return <Icon kind="shelter" size={16} />;
    case 'incidents': return <Icon kind="incident" size={15} />;
    case 'cameras': return <span className="-my-1"><Icon kind="camera" size={14} /></span>;
    case 'ucs': return box('transparent', '#64748b');
    case 'zones': return box(ZONE_COLORS.High);
    case 'scenario': return box('rgba(220,38,38,.12)', '#dc2626');
    case 'avoid': return <span className="inline-block h-1 w-4 rounded" style={{ background: 'repeating-linear-gradient(90deg,#dc2626 0 5px,transparent 5px 8px)' }} />;
    case 'natural': return box('#2f8f9e');
    case 'depth': return box(`linear-gradient(90deg,${DEPTH_STOPS.map((d) => d.color).join(',')})`);
    case 'hazard': return box(`linear-gradient(90deg,${HAZARD.map((h) => h.color).join(',')})`);
    case 'collects': return box(`linear-gradient(90deg,${DEPTH_STOPS.map((d) => d.color).join(',')})`);
    case 'traffic': return box('linear-gradient(90deg,#e74c3c 0 25%,#2b6cb0 25% 50%,#f1c40f 50% 75%,#2e9e4f 75%)');
    case 'people': return box('linear-gradient(90deg,#e63946 0 33%,#f4a261 33% 66%,#2a9d8f 66%)');
  }
}

/** Extra rows under a layer: the classes it uses */
function Detail({ k }: { k: LayerKey }) {
  const row = (color: string, label: string, round = false) => (
    <p key={label} className="flex items-center gap-1.5"><span className={`inline-block h-2.5 w-2.5 ${round ? 'rounded-full' : 'rounded-sm'}`} style={{ background: color }} />{label}</p>
  );
  if (k === 'forecast') return <div className="ml-6 mt-0.5 space-y-0.5 text-[10px] text-slate-500">{RAIN_CATS.map((c) => row(c.color, c.label, true))}</div>;
  if (k === 'zones') return <div className="ml-6 mt-0.5 space-y-0.5 text-[10px] text-slate-500">{(Object.keys(ZONE_COLORS) as (keyof typeof ZONE_COLORS)[]).map((c) => row(ZONE_COLORS[c], c))}</div>;
  if (k === 'hazard') return <div className="ml-6 mt-0.5 space-y-0.5 text-[10px] text-slate-500">{HAZARD.map((h) => row(h.color, `${h.label} ${h.who}`))}</div>;
  if (k === 'depth')
    return (
      <div className="ml-6 mt-0.5">
        <div className="flex h-2 overflow-hidden rounded">{DEPTH_STOPS.map((s) => <span key={s.m} className="flex-1" style={{ background: s.color }} />)}</div>
        <div className="mt-0.5 flex justify-between text-[9px] text-slate-500">{DEPTH_STOPS.filter((_, i) => i % 2 === 0).map((s) => <span key={s.m}>{s.label}</span>)}</div>
      </div>
    );
  if (k === 'cameras') return <div className="ml-6 mt-0.5 flex gap-3 text-[10px] text-slate-500"><span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-green-500" />Online</span><span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-slate-400" />Offline</span></div>;
  return null;
}

export default function Legend({ keys, show, toggle, local }: { local?:boolean; keys: LayerKey[]; show: Record<LayerKey, boolean>; toggle: (k: LayerKey) => void }) {
  const [expanded,setExpanded]=useState<boolean>();
  const open=expanded??false;
  const [more, setMore] = useState(false);
  const on = keys.filter((k) => show[k]);
  const off = keys.filter((k) => !show[k]);
  return (
    <div className="fis-legend pointer-events-auto absolute bottom-9 right-3 z-20 w-[232px] rounded-lg border border-slate-200 bg-white/95 text-[11px] shadow-lg backdrop-blur">
      <button aria-expanded={open} onClick={() => setExpanded(!open)} className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 font-semibold text-slate-900">
        <span>Legend &amp; layers <span className="font-normal text-slate-500">({on.length})</span></span><span className="text-slate-500">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className="max-h-[46vh] overflow-y-auto border-t border-slate-200 px-2.5 py-1.5">
          {on.length === 0 && <p className="text-slate-500">No layers on.</p>}
          {on.map((k) => (
            <div key={k} className="py-0.5">
              <label className="flex cursor-pointer items-center gap-1.5 text-slate-800">
                <input type="checkbox" checked disabled={local && (k==="depth"||k==="hazard")} onChange={() => toggle(k)} className="h-3 w-3 accent-teal-500" aria-label={`Hide ${LAYER_LABEL[k]}`} />
                <span className="flex w-5 justify-center"><Swatch k={k} /></span>
                <span>{LAYER_LABEL[k]}</span>
              </label>
              {local && k==='depth'?<div className="ml-6 text-xs"><div className="h-2 rounded" style={{background:'linear-gradient(90deg,#a5f3fc,#2ec5f0,#7846f0,#e03fd8)'}}/>1 cm · 10 cm · 60 cm · 3 m+</div>:<Detail k={k} />}
            </div>
          ))}
          {off.length > 0 && (
            <div className="mt-1 border-t border-slate-200 pt-1">
              <button onClick={() => setMore((m) => !m)} className="text-[10px] font-medium text-teal-700">{more ? '− Hide other layers' : `+ More layers (${off.length})`}</button>
              {more && off.map((k) => (
                <label key={k} className="flex cursor-pointer items-center gap-1.5 py-0.5 text-slate-500">
                  <input type="checkbox" checked={false} onChange={() => toggle(k)} className="h-3 w-3 accent-teal-500" aria-label={`Show ${LAYER_LABEL[k]}`} />
                  <span>{LAYER_LABEL[k]}</span>
                </label>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

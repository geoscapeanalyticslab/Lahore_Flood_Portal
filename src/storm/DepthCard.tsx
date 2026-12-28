import {useState} from 'react';
import { HAZARD, hazardClass } from './frames';

/**
 * What the water at a clicked point means, in pictures (after the "depth at a click"
 * idea of inunda.ai): a person on open ground, a car on a road, a house at a building,
 * each filled to the model's water depth. The figures are a guide only: 1.75 m person,
 * 1.45 m car, 2-storey house; the depths are model output (uncalibrated).
 */
export type PlaceKind = 'open' | 'road' | 'building';
export interface DepthInfo {
  kind: PlaceKind;
  depthM: number | null; // null = outside the model
  speedMs: number | null; // null = not known (your rain test)
  peakM: number | null; // deepest here in this storm, if known
  when: string; // e.g. "1:20 since the rain began"
  source: string; // e.g. "Severe storm (1 in 10 years)"
}

const W = 160, H = 176, PAD_B = 14, PAD_T = 10, AX = 32;
const WATER = '#2f8fd8';

/** water depth → words, per figure */
function verdict(kind: PlaceKind, d: number): string {
  if (d < 0.01) return 'Dry';
  if (kind === 'road') {
    if (d < 0.1) return 'Wet road, puddles';
    if (d < 0.3) return 'Water over the wheels’ lower half';
    if (d < 0.6) return 'Up to the doors: water gets into cars, small cars can float';
    if (d < 1.4) return 'Cars float or are swept away';
    return 'Cars fully under water';
  }
  if (kind === 'building') {
    if (d < 0.15) return 'Water at the doorstep';
    if (d < 0.5) return 'Water likely inside the ground floor';
    if (d < 1.5) return 'Ground floor flooded';
    if (d < 3) return 'Ground floor deep under water';
    return 'Water reaching the first floor';
  }
  if (d < 0.07) return 'Below ankle height';
  if (d < 0.15) return 'Around ankle height';
  if (d < 0.5) return 'Up to the knees';
  if (d < 0.85) return 'Up to the thighs';
  if (d < 1.1) return 'Up to the waist';
  if (d < 1.4) return 'Up to the chest';
  if (d < 1.75) return 'Up to the neck';
  return 'Over head height';
}

function Figure({ kind, d }: { kind: PlaceKind; d: number }) {
  const top = Math.max(kind==='building'?7:2,Math.ceil(d)); // metres shown on the scale
  const y = (m: number) => H - PAD_B - (Math.min(m, top) / top) * (H - PAD_B - PAD_T);
  const ticks = [0,1,2,3,4].map(n=>n*top/4);
  const wy = y(Math.max(0, d));
  const id = `fig-${kind}`;
  // shapes, drawn in metres: x from 0 (left of the figure area), y up from the ground
  let shape = null;
  if (kind === 'open') {
    // a standing person, 1.75 m tall
    const s = (H - PAD_B - PAD_T) / top; // px per metre
    const cx = 100, g = H - PAD_B;
    shape = (
      <>
        <circle cx={cx} cy={g - 1.63 * s} r={0.11 * s} />
        <path d={`M${cx - 0.2 * s},${g - 1.45 * s} Q${cx},${g - 1.53 * s} ${cx + 0.2 * s},${g - 1.45 * s} L${cx + 0.24 * s},${g - 0.85 * s} L${cx + 0.15 * s},${g - 0.85 * s} L${cx + 0.13 * s},${g} L${cx + 0.03 * s},${g} L${cx},${g - 0.8 * s} L${cx - 0.03 * s},${g} L${cx - 0.13 * s},${g} L${cx - 0.15 * s},${g - 0.85 * s} L${cx - 0.24 * s},${g - 0.85 * s} Z`} />
      </>
    );
  } else if (kind === 'road') {
    const s = (H - PAD_B - PAD_T) / top;
    const g = H - PAD_B, x0 = 48, L = 104;
    shape = (
      <>
        <path d={`M${x0},${g - 0.25 * s} L${x0},${g - 0.75 * s} Q${x0 + 8},${g - 0.85 * s} ${x0 + 20},${g - 0.9 * s} L${x0 + 32},${g - 1.42 * s} L${x0 + 70},${g - 1.42 * s} L${x0 + 86},${g - 0.92 * s} L${x0 + L},${g - 0.85 * s} L${x0 + L},${g - 0.25 * s} Z`} />
        <circle cx={x0 + 22} cy={g - 0.3 * s} r={0.3 * s} />
        <circle cx={x0 + 80} cy={g - 0.3 * s} r={0.3 * s} />
      </>
    );
  } else {
    const s = (H - PAD_B - PAD_T) / top;
    const g = H - PAD_B, x0 = 54, w = 96;
    shape = (
      <>
        <path d={`M${x0},${g} L${x0},${g - 6 * s} L${x0 + w / 2},${g - 6.9 * s} L${x0 + w},${g - 6 * s} L${x0 + w},${g} Z`} />
      </>
    );
  }
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="max-w-[50%] shrink-0">
      <defs><clipPath id={id}>{shape}</clipPath></defs>
      {/* scale */}
      {ticks.map((t) => (
        <g key={t}>
          <line x1={AX} x2={W - 4} y1={y(t)} y2={y(t)} stroke="#e2e8f0" strokeWidth={1} />
          <text x={AX - 4} y={y(t) + 3} fontSize={9} textAnchor="end" fill="#64748b">{t} m</text>
        </g>
      ))}
      {/* water across the scene (light), then the figure filled with water up to the depth */}
      <rect x={AX} width={W - 4 - AX} y={wy} height={Math.max(0, H - PAD_B - wy)} fill={WATER} opacity={0.16} style={{ transition: 'y 0.35s ease, height 0.35s ease' }} />
      <g fill="#f1f5f9" stroke="#475569" strokeWidth={1.4}>{shape}</g>
      <rect x={0} width={W} y={wy} height={Math.max(0, H - PAD_B - wy)} fill={WATER} opacity={0.85} clipPath={`url(#${id})`} style={{ transition: 'y 0.35s ease, height 0.35s ease' }} />
      <g fill="none" stroke="#334155" strokeWidth={1.4}>{shape}</g>
      {kind === 'building' && (
        <g fill="none" stroke="#475569" strokeWidth={1}>
          {[0.6, 3.4].map((f) => <rect key={f} x={68} y={y(f + 1.6)} width={20} height={y(f) - y(f + 1.6)} />)}
          {[0.6, 3.4].map((f) => <rect key={`r${f}`} x={112} y={y(f + 1.6)} width={20} height={y(f) - y(f + 1.6)} />)}
        </g>
      )}
      {/* water surface line across */}
      {d >= 0.01 && <line x1={AX} x2={W - 4} y1={wy} y2={wy} stroke={WATER} strokeWidth={1.5} strokeDasharray="4 3" style={{ transition: 'y1 0.35s ease, y2 0.35s ease' }} />}
      <line x1={AX} x2={W - 4} y1={H - PAD_B} y2={H - PAD_B} stroke="#94a3b8" strokeWidth={1.5} />
    </svg>
  );
}

export default function DepthCard({ info, onClose }: { info: DepthInfo; onClose: () => void }) {
  const [figure,setFigure]=useState<PlaceKind>('open');
  const title = info.kind === 'road' ? 'Depth on the road' : info.kind === 'building' ? 'Depth at this building' : 'Depth here';
  const d = info.depthM;
  const hc = d != null && info.speedMs != null ? hazardClass(d, info.speedMs) : 0;
  const hz = hc ? HAZARD[hc - 1] : null;
  return (
    <div role="dialog" aria-label="Modelled water depth" className="depth-popup pointer-events-auto absolute bottom-3 right-3 z-30 w-[334px] max-w-[calc(100%-1.5rem)] max-h-[90%] overflow-auto rounded-xl border border-slate-200 bg-white/95 p-2.5 shadow-xl backdrop-blur">
      <div className="flex items-start justify-between">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{title}</p>
        <button onClick={onClose} className="-mr-1 -mt-1 px-1 text-slate-400 hover:text-slate-700" aria-label="Close">✕</button>
      </div>
      {d!=null && <div className="my-1 flex gap-1">
        {(['open','road','building'] as const).map(k=><button key={k} className="route-btn" aria-pressed={figure===k} onClick={()=>setFigure(k)}>{k==='open'?'Person · 1.75 m':k==='road'?'Car':'House'}</button>)}
      </div>}
      {d == null ? (
        <p className="mt-1 text-[12px] text-slate-600">No model depth here.</p>
      ) : (
        <div className="flex items-end gap-2">
          <Figure kind={figure} d={d} />
          <div className="min-w-0 pb-3 text-[12px] leading-snug">
            <p className="text-xl font-bold tabular-nums text-slate-900">{d === 0 ? '0 cm' : `${Number((d*100).toFixed(1))} cm`}</p>
            {d >= 0.01 && <p className="text-[11px] text-slate-500">{(d * 3.281).toFixed(1)} ft{info.speedMs != null ? (info.speedMs < 0.01 ? ' · still water' : ` · moving ${info.speedMs.toFixed(2)} m/s`) : ''}</p>}
            {d >= 0.01 ? <p className="mt-1 font-medium text-slate-800">{verdict(figure, d)}</p> : <p className="mt-1 text-[11px] text-slate-500">No water here at this moment</p>}
            {hz && <p className="mt-1 flex items-start gap-1 text-[11px] text-slate-600"><span className="mt-0.5 h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: hz.color }} /><span><b>{hz.label}</b> {hz.who}</span></p>}
            {info.peakM != null && <p className="mt-1 text-[11px] text-slate-500">Deepest here in this storm: <b>{info.peakM < 0.01 ? 'dry' : `${info.peakM.toFixed(2)} m`}</b></p>}
          </div>
        </div>
      )}
      <p className="text-[10px] text-slate-600">{info.when} · {info.source}. Model depth, uncalibrated; figure is a guide (person 1.75 m, car 1.45 m).</p>
    </div>
  );
}

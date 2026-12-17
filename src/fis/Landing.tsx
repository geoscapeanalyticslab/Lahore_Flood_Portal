/* Opening screen: what this is, and what you can test (in the style of a 3D city simulation atlas). */
import { useMemo } from 'react';
import type { FisTab } from './Panels';

/** A small isometric city with flood water, drawn in SVG (decoration only). */
function IsoCity() {
  const blocks = useMemo(() => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    const out: { x: number; y: number; h: number; c: string }[] = [];
    for (let i = 0; i < 9; i++)
      for (let j = 0; j < 9; j++) {
        if (rnd() < 0.18) continue;
        out.push({ x: i, y: j, h: 10 + rnd() * (rnd() < 0.15 ? 70 : 30), c: ['#d9c8a9', '#c98262', '#e9c9bc', '#b9b2a6', '#c3ccd4'][Math.floor(rnd() * 5)] });
      }
    return out.sort((a, b) => a.x + a.y - (b.x + b.y));
  }, []);
  const iso = (x: number, y: number, z = 0) => [300 + (x - y) * 30, 150 + (x + y) * 16 - z] as const;
  const poly = (pts: (readonly [number, number])[]) => pts.map((p) => p.join(',')).join(' ');
  return (
    <svg viewBox="0 0 600 470" className="h-full w-full" aria-hidden>
      <defs>
        <radialGradient id="flood" cx="45%" cy="62%" r="45%">
          <stop offset="0" stopColor="#e03fd8" stopOpacity=".85" />
          <stop offset=".35" stopColor="#9a3df0" stopOpacity=".8" />
          <stop offset=".65" stopColor="#2ec5f0" stopOpacity=".7" />
          <stop offset="1" stopColor="#7ae8f7" stopOpacity="0" />
        </radialGradient>
      </defs>
      <polygon points={poly([iso(-0.5, -0.5), iso(9, -0.5), iso(9, 9), iso(-0.5, 9)])} fill="#203248" />
      <polygon points={poly([iso(-0.5, -0.5), iso(9, -0.5), iso(9, 9), iso(-0.5, 9)])} fill="url(#flood)" />
      {blocks.map((b, k) => {
        const s = 0.72, x0 = b.x + 0.14, y0 = b.y + 0.14;
        const top = [iso(x0, y0, b.h), iso(x0 + s, y0, b.h), iso(x0 + s, y0 + s, b.h), iso(x0, y0 + s, b.h)];
        const left = [iso(x0, y0 + s, b.h), iso(x0 + s, y0 + s, b.h), iso(x0 + s, y0 + s), iso(x0, y0 + s)];
        const right = [iso(x0 + s, y0, b.h), iso(x0 + s, y0 + s, b.h), iso(x0 + s, y0 + s), iso(x0 + s, y0)];
        return (
          <g key={k}>
            <polygon points={poly(left)} fill={b.c} style={{ filter: 'brightness(.78)' }} />
            <polygon points={poly(right)} fill={b.c} style={{ filter: 'brightness(.62)' }} />
            <polygon points={poly(top)} fill="#9aa3ad" />
          </g>
        );
      })}
    </svg>
  );
}

export default function Landing({ onOpen }: { onOpen: (tab: FisTab, run?: boolean) => void }) {
  const cards: [FisTab, string, string, string, boolean?][] = [
    ['urban', 'Rainfall flood', 'See where rain collects when the drains fill up.', '🌧'],
    ['river', 'River flood & bank break', 'Ravi risk zones, and draw a breach to see where water goes.', '🌊'],
    ['response', 'Forecast to response', 'PMD warns of 60 mm in 2 h — who goes where, and when.', '🚨', true],
    ['cameras', 'Flood cameras', 'Roadside cameras at the spots that flood first.', '📹'],
  ];
  return (
    <div className="fis-landing" role="dialog" aria-label="Welcome">
      <div className="fis-landing-left">
        <div className="flex items-center gap-2"><span className="fis-logo">≋</span><span className="text-[15px] font-semibold text-white">Flood Intelligence <span className="text-teal-300">System</span></span><span className="fis-demo">Demo Data</span></div>
        <h1 className="mt-10 text-[44px] font-bold leading-[1.05] text-white">Lahore<br /><span className="text-teal-300">Flood Simulations</span></h1>
        <p className="mt-3 max-w-md text-[15px] text-slate-300">Explore rainfall flooding, Ravi river floods and the response of PMD, Rescue 1122, WASA and the Union Councils — on a 3D map of the city.</p>
        <p className="mt-8 text-[11px] font-semibold uppercase tracking-[.16em] text-teal-300">What do you want to see?</p>
        <div className="mt-3 grid max-w-xl grid-cols-2 gap-3">
          {cards.map(([k, t, s, e, run]) => (
            <button key={k} onClick={() => onOpen(k, run)} className="fis-landing-card text-left">
              <span className="text-[22px]">{e}</span>
              <span className="mt-1 block text-[14px] font-semibold text-slate-900">{t}</span>
              <span className="block text-[12px] leading-snug text-slate-600">{s}</span>
            </button>
          ))}
        </div>
        <button onClick={() => onOpen('overview')} className="mt-6 max-w-xl rounded-md bg-teal-400 px-5 py-2.5 text-[14px] font-semibold text-slate-900 hover:bg-teal-300">Open the dashboard →</button>
        <p className="mt-auto pt-6 text-[10px] text-slate-500">Department figures are demo data. Flood model uncalibrated — not for emergency use. © OpenStreetMap contributors · GEM-15 (Google) · WorldPop.</p>
      </div>
      <div className="fis-landing-right"><IsoCity /></div>
    </div>
  );
}

import { nf } from '../lib/format';
import { HAZARD } from '../storm/frames';
import { NumField } from './RainTestPanel';
import type { RainTest } from '../sim/useRainTest';

/** Riverine "what if": the Ravi bank breaks at a point the user picks; the water that
 *  leaves the river spreads over the land (in-browser 2D model, dummy breach flow). */
export default function BreachPanel({ test }: { test: RainTest }) {
  const on = test.mode === 'breach';
  const busy = on && (test.status === 'loading' || test.status === 'running');
  const done = on && test.status === 'done';
  const s = on ? test.stats : null;
  const label = (m: number) => `${Math.floor(m / 60)}:${String(Math.round(m % 60)).padStart(2, '0')}`;
  const openNow = on && test.minute < test.hours * 60;

  return (
    <div className="mt-3 rounded-md border border-slate-200 p-2 text-[11px]">
      <p className="text-[12px] font-semibold text-slate-900">What if the bank breaks?</p>
      <p className="mt-0.5 leading-snug text-slate-500">Draw a rectangle on the Ravi bank where it breaks, set the river flow, and watch the water pour out and spread. Play to replay the flow. Select Dangerous zones for peak hazard.</p>

      <div className="mt-2 flex flex-wrap gap-1.5">
        <button type="button" disabled={busy} onClick={test.startPicking}
          className={`rounded-full border px-2.5 py-1 ${test.picking ? 'border-amber-500 bg-amber-50 text-amber-900' : 'border-slate-300 text-slate-700 hover:bg-slate-50'}`}>
          ▭ {test.breach ? 'Draw another breach' : 'Draw the breach'}
        </button>
        {on && test.breach && <button type="button" disabled={busy} onClick={test.clear} className="rounded-full border border-slate-300 px-2.5 py-1 text-slate-600 hover:bg-slate-50">Clear</button>}
      </div>
      {test.picking && <p className="mt-1.5 rounded bg-amber-50 p-1.5 text-amber-900">{test.rectStart ? 'Now click the opposite corner of the breach.' : 'Zoom in on the Ravi bank, then click one corner of the breach, then the opposite corner. Start on the bank that should flood.'}</p>}
      {on && <label className="my-2 flex flex-wrap items-center gap-2">Looking downstream
        <select className="rounded border p-1" disabled={busy || done} value={test.bank} onChange={e=>test.setBank(e.target.value as typeof test.bank)}>
          <option value="auto">First corner</option><option value="left">Left bank</option><option value="right">Right bank</option>
        </select>
      </label>}
      {on && test.outlet && <p className="text-teal-300">{test.outlet.side} bank · inlet {test.outlet.offset} m from centre, on the mapped shore</p>}
      {on && test.breachRect && <p className="mt-1.5 text-slate-600">Breach about {nf(Math.max(Math.abs(test.breachRect[1][0] - test.breachRect[0][0]) * 111320 * Math.cos((31.5 * Math.PI) / 180), Math.abs(test.breachRect[1][1] - test.breachRect[0][1]) * 111320), 0)} m long.</p>}
      {on && test.breach && <p className="mt-1.5 text-slate-600">Centre {test.breach[1].toFixed(4)}, {test.breach[0].toFixed(4)} · model area {test.check.plan ? `${nf((test.check.plan.nx * test.check.plan.dx) / 1000, 0)} × ${nf((test.check.plan.ny * test.check.plan.dx) / 1000, 0)} km on GEM-15 terrain, ${nf(test.check.plan.dx, 0)} m cells` : 'around it'}. Water leaves the river on this side only.</p>}
      {on && test.check.message && <p className="mt-1.5 rounded border border-amber-300 bg-amber-50 p-1.5 text-amber-900">{test.check.message}</p>}

      <div className="mt-2 grid grid-cols-2 gap-1.5">
        <NumField label="Ravi flow (cusecs)" value={test.riverCusecs} min={1000} max={2000000} disabled={busy} onChange={test.setRiverCusecs} />
        <NumField label="Through the breach (%)" value={test.sharePct} min={0.5} max={100} disabled={busy} onChange={test.setSharePct} />
        <NumField label="Breach open (h)" value={test.hours} min={0.5} max={72} disabled={busy} onChange={test.setHours} />
        <NumField label="Then watch (h)" value={test.afterHours} min={0} max={72} disabled={busy} onChange={test.setAfterHours} />
      </div>
      <div className="mt-1.5 flex flex-wrap gap-1">
        {[100000, 200000, 450000, 800000].map((c) => (
          <button key={c} type="button" disabled={busy} onClick={() => test.setRiverCusecs(c)}
            className={`rounded-full border px-2 py-0.5 text-[10px] ${test.riverCusecs === c ? 'border-amber-500 bg-amber-50 text-amber-900' : 'border-slate-300 text-slate-600'}`}>
            {c / 100000} lakh
          </button>
        ))}
      </div>
      <p className="mt-1 text-slate-500">≈ {nf(test.breachQ, 0)} m³/s ({nf(test.breachQ * 35.315, 0)} cusecs) leaves the river through the breach. <span className="font-semibold text-amber-800">Dummy</span> — breach size and flow are assumed.</p>

      <button type="button" disabled={!on || !test.check.ok || busy} onClick={() => void test.run()}
        className="mt-2 w-full rounded-md bg-amber-600 px-2 py-1.5 font-medium text-white disabled:opacity-40">
        {on && test.status === 'loading' ? 'Reading the terrain…' : on && test.status === 'running' ? `Water spreading… ${Math.round(test.progress * 100)}%` : '🌊 Break the bank'}
      </button>
      {on && test.refining != null && <p className="mt-1 text-[11px] text-slate-500">Quick view ready. Sharpening to the 16 m grid in the background… {Math.round(test.refining * 100)}%</p>}
      {busy && (
        <button type="button" onClick={test.stop} className="mt-1.5 w-full rounded-md border border-rose-400 px-2 py-1 font-medium text-rose-700">■ Stop now (keep the water so far)</button>
      )}
      {on && test.status === 'error' && <p className="mt-1.5 rounded border border-rose-300 bg-rose-50 p-1.5 text-rose-900">{test.error}</p>}

      {s && (on && (test.status === 'running' || done)) && (
        <div className="mt-2 space-y-1.5">
          <div className="flex items-center gap-2">
            <button type="button" disabled={!done} aria-label="Play or pause breach" onClick={() => { test.setDanger(false); test.setPlaying(!test.playing); }} className="rounded-md bg-amber-600 px-2 py-0.5 text-white disabled:opacity-40">
              {test.playing ? '❚❚' : '▶'}
            </button>
            <input type="range" min={0} max={test.lastMin} step={1} value={Math.round(test.minute)} disabled={!done}
              onChange={(e) => { test.setDanger(false); test.setPlaying(false); test.setMinute(Number(e.target.value)); }} aria-label="Time since the breach" className="min-w-0 flex-1 accent-amber-600" />
            <span className="font-mono tabular-nums">T+{label(test.minute)}</span>
          </div>
          <div className="flex flex-wrap items-center gap-1 text-[10px]">
            <span className="text-slate-500">Playback</span>
            {([['Slow', 120], ['Normal', 60], ['Fast', 25]] as const).map(([l, v]) => (
              <button key={l} type="button" onClick={() => test.setLoopSeconds(v)} className={`rounded-full border px-2 py-0.5 ${test.loopSeconds === v ? 'border-amber-500 bg-amber-50 text-amber-900' : 'border-slate-300 text-slate-600'}`}>{l}</button>
            ))}
            <span className="w-full text-slate-500">Zoom in to follow the moving water.</span>
          </div>
          {done && test.hazard && (
            <div>
              <div className="flex gap-1">
                <button type="button" onClick={() => test.setDanger(false)} className={`flex-1 rounded-md border px-2 py-1 ${!test.danger ? 'border-amber-500 bg-amber-50 text-amber-900' : 'border-slate-300 text-slate-600'}`}>Water</button>
                <button type="button" onClick={() => { test.setPlaying(false); test.setDanger(true); }} className={`flex-1 rounded-md border px-2 py-1 ${test.danger ? 'border-rose-500 bg-rose-50 text-rose-800' : 'border-slate-300 text-slate-600'}`}>⚠ Dangerous zones</button>
              </div>
              {test.danger && (
                <div className="mt-1.5 space-y-0.5">
                  <p className="text-[10px] text-slate-500">Worst danger each place reached (water depth × speed, ARR 2019):</p>
                  {HAZARD.map((h) => (
                    <p key={h.cls} className="flex items-center gap-1.5 text-[10px]"><span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: h.color }} /><b className="w-6">{h.label}</b><span className="flex-1 text-slate-600">{h.who}</span><span className="tabular-nums text-slate-500">{nf(test.hazard!.areaKm2[h.cls], 2)} km²</span></p>
                  ))}
                </div>
              )}
            </div>
          )}
          <p className={`rounded px-1.5 py-0.5 ${openNow ? 'bg-amber-50 text-amber-900' : 'bg-slate-100 text-slate-600'}`}>{openNow ? 'Breach open — water pouring out' : 'Breach closed — water still spreading'}</p>
          <div className="grid grid-cols-2 gap-1.5">
            {[
              ['Flood extent ≥ 3 cm', `${nf(s.wet3, 2)} km²`],
              ['Out of the river', `${nf(s.inflow / 1e6, 2)} M m³`],
              ['Left the area', `${nf(s.out / 1e6, 2)} M m³`],
            ].map(([l, v]) => (
              <div key={l} className="rounded border border-slate-200 bg-slate-50 p-1.5">
                <p className="text-[9px] uppercase tracking-wide text-slate-500">{l}</p>
                <p className="text-[13px] font-semibold tabular-nums text-slate-900">{v}</p>
              </div>
            ))}
          </div>
          <p className="text-[10px] leading-snug text-slate-500">Click the water for its depth. The river area (OpenStreetMap) and the far bank are kept out, so only the water escaping on your side is shown. Water that reaches the edge of the model area leaves it. Bare-earth terrain, no buildings or drains; uncalibrated.</p>
        </div>
      )}
    </div>
  );
}

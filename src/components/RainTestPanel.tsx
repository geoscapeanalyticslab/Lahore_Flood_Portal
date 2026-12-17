import { useEffect, useState } from 'react';
import type { Map as MlMap } from 'maplibre-gl';
import Chart from './Chart';
import { Card } from './ui';
import { nf } from '../lib/format';
import { RAIN_TEST_RAMP, type Losses, type RainTest } from '../sim/useRainTest';

const FT = 3.280839895;

export default function RainTestPanel({ test, map }: { test: RainTest; map: MlMap | null }) {
  const busy = test.status === 'loading' || test.status === 'running';
  const s = test.stats;
  const done = test.status === 'done';
  const hasResult = (test.status === 'running' || done) && !!s;
  const label = (m: number) => `${Math.floor(m / 60)}:${String(Math.round(m % 60)).padStart(2, '0')}`;

  return (
    <Card title="Test rain on an area" status="verified-model">
      <p className="mb-3 text-xs leading-relaxed text-slate-600">
        Draw an area anywhere in Lahore District, make it rain there, and watch where the water runs
        and where it collects. A 2D flood model runs in your browser on the GEM-15 15 m
        terrain; water always moves from a higher water surface to a lower one.
      </p>

      {/* 1. choose the area */}
      <div className="space-y-2">
        <button type="button" disabled={busy} onClick={() => {
            test.useOutline([[74.2585, 31.5100], [74.3173, 31.5100], [74.3173, 31.4757], [74.2585, 31.4757]]);
            test.setRainMm(50); test.setHours(2); test.setAfterHours(1); test.setLeadMin(120);
            map?.fitBounds([[74.25, 31.47], [74.325, 31.516]], { padding: 40, pitch: 50, duration: 1200 });
          }}
          className="w-full rounded-md border border-amber-400 bg-amber-50 p-2 text-left text-xs text-amber-900 hover:bg-amber-100">
          <b>⚠ PMD warning example:</b> 50 mm of rain in 2 h over Punjab University and around it, starting in 2 hours. Click to set it up, then press “Make it rain” to see the runoff before the rain comes.
        </button>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">1. Draw the area</p>
        <div className="flex flex-wrap gap-1.5">
          {!test.drawing ? (
            <>
              <button type="button" className="btn !py-1 !text-xs" onClick={test.startRect} disabled={busy}>
                ▭ Draw a rectangle
              </button>
              <button type="button" className="btn !py-1 !text-xs" onClick={test.startDrawing} disabled={busy}>
                ✎ {test.ring.length ? 'Draw a new area' : 'Draw an area'}
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-primary !py-1 !text-xs" onClick={() => test.finishDrawing()} disabled={test.ring.length < 3}>
              ✓ Finish area ({test.ring.length} points)
            </button>
          )}
          {test.ring.length > 0 && (
            <button type="button" className="btn !py-1 !text-xs" onClick={test.clear} disabled={busy}>
              Clear
            </button>
          )}
        </div>
        {test.drawing && test.rectDraw && (
          <p className="rounded bg-sky-50 p-2 text-xs text-sky-900">Click one corner of the rectangle on the map, then the opposite corner.</p>
        )}
        {test.drawing && !test.rectDraw && (
          <p className="rounded bg-sky-50 p-2 text-xs text-sky-900">
            Click on the map to add corners around the place you want to test. Double-click or press
            “Finish” to close the area. Zoom in first for a precise outline.
          </p>
        )}
        {test.closed && (
          <p className="text-xs text-slate-600">
            Area: <strong>{test.areaKm2 < 1 ? `${nf(test.areaKm2 * 100, 1)} ha` : `${nf(test.areaKm2, 2)} km²`}</strong>
            {test.check.plan && (
              <span className="text-slate-500">
                {' '}· grid {test.check.plan.nx} × {test.check.plan.ny} cells of {nf(test.check.plan.dx, 0)} m
              </span>
            )}
          </p>
        )}
        {test.check.message && <p className="rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">{test.check.message}</p>}
      </div>

      {/* 2. the storm */}
      <div className="mt-4 space-y-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">2. The rain</p>
        <div className="grid grid-cols-3 gap-2">
          <NumField label="Rain (mm)" value={test.rainMm} min={0.1} max={5000} disabled={busy} onChange={test.setRainMm} />
          <NumField label="Over (hours)" value={test.hours} min={0.1} max={168} disabled={busy} onChange={test.setHours} />
          <NumField label="Then watch (h)" value={test.afterHours} min={0} max={72} disabled={busy} onChange={test.setAfterHours} />
        </div>
        <div className="flex flex-wrap gap-1">
          {[[30, 2], [74, 3], [142, 6], [300, 12], [500, 24]].map(([mm, h]) => (
            <button key={`${mm}-${h}`} type="button" disabled={busy} onClick={() => { test.setRainMm(mm); test.setHours(h); }}
              className={`rounded-full border px-2 py-0.5 text-[10px] ${test.rainMm === mm && test.hours === h ? 'border-sky-500 bg-sky-50 text-sky-800' : 'border-slate-300 text-slate-600 hover:bg-slate-50'}`}>
              {mm} mm / {h} h
            </button>
          ))}
        </div>
        <p className="text-[11px] text-slate-500">
          {nf(test.rainMm / test.hours, 1)} mm/h on average. For scale: the 1-in-10-year Lahore storm is 74 mm in 3 h, the 1-in-50-year 142 mm in 6 h.
          {test.rainMm / test.hours > 150 && <span className="text-amber-700"> Far heavier than Lahore’s design storms.</span>}
          {test.hours + test.afterHours > 24 && <span className="text-amber-700"> A long run takes longer to compute.</span>}
        </p>
        <label className="block text-xs text-slate-600">
          Water soaking into the ground
          <select value={test.losses} disabled={busy} onChange={(e) => test.setLosses(e.target.value as Losses)}
            className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 text-sm focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500">
            <option value="none">None — every drop runs off (same as HEC-RAS S1)</option>
            <option value="cn90">Built-up soil (curve number 90)</option>
            <option value="cn85">Fields / mixed (curve number 85)</option>
          </select>
        </label>
        <button type="button" className="btn btn-primary w-full justify-center" disabled={!test.check.ok || busy} onClick={() => void test.run()}>
          {test.status === 'loading' ? 'Reading the terrain…' : test.status === 'running' ? `Raining… ${Math.round(test.progress * 100)}%` : '☔ Make it rain'}
        </button>
        {test.leadMin > 0 && test.closed && (
          <p className="rounded bg-amber-50 p-1.5 text-[11px] text-amber-900">PMD: rain expected in {Math.floor(test.leadMin / 60)} h {test.leadMin % 60 ? `${test.leadMin % 60} min` : ''} — this run shows now where the runoff will go when it comes, so teams and pumps can be sent ahead.</p>
        )}
        {test.refining != null && <p className="text-[11px] text-slate-500">Sharpening to the 16 m grid in the background… {Math.round(test.refining * 100)}%</p>}
        {test.status === 'running' && (
          <div className="h-1.5 overflow-hidden rounded bg-sky-100">
            <div className="h-full bg-sky-600 transition-all" style={{ width: `${Math.round(test.progress * 100)}%` }} />
          </div>
        )}
        {test.status === 'error' && <p className="rounded border border-rose-300 bg-rose-50 p-2 text-xs text-rose-900">{test.error}</p>}
      </div>

      {/* 3. results */}
      {hasResult && (
        <div className="mt-4 space-y-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">3. What the water did</p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-primary !py-1 !text-xs min-w-[5.5rem] justify-center" disabled={!done} onClick={() => test.setPlaying(!test.playing)}>
              {test.playing ? '❚❚ Pause' : test.minute >= test.lastMin ? '▶ Replay' : '▶ Play'}
            </button>
            <input type="range" min={0} max={test.lastMin} step={1} value={Math.round(test.minute)} disabled={!done}
              onChange={(e) => { test.setPlaying(false); test.setMinute(Number(e.target.value)); }}
              aria-label="Time since the rain started" className="min-w-0 flex-1 accent-sky-700" />
            <span className="font-mono text-sm font-semibold tabular-nums text-sky-950">T+{label(test.minute)}</span>
          </div>
          <p className={`rounded px-2 py-1 text-xs font-medium ${test.raining ? 'bg-sky-100 text-sky-900' : 'bg-slate-100 text-slate-600'}`}>
            {test.raining ? `☔ Raining ${nf(test.rainRateMmH, 1)} mm/h on the area` : 'Rain has stopped — water is still moving'}
          </p>
          <div className="grid grid-cols-2 gap-2 text-xs">
            {[
              ['Water on the ground', `${nf(s!.stored / 1000, 1)}k m³`],
              ['Ran out of the grid', `${nf(s!.out / 1000, 1)}k m³`],
              ['Deeper than 0.1 ft', `${nf(s!.wet3 * 100, 1)} ha`],
              ['Deepest point', `${nf(s!.maxDepth * FT, 2)} ft`],
            ].map(([l, v]) => (
              <div key={l} className="rounded border border-slate-200 bg-slate-50 p-2">
                <p className="text-[10px] uppercase tracking-wide text-slate-500">{l}</p>
                <p className="text-sm font-semibold tabular-nums text-slate-900">{v}</p>
              </div>
            ))}
          </div>
          <div>
            <div className="h-2.5 rounded" aria-hidden="true"
              style={{ background: `linear-gradient(to right, ${RAIN_TEST_RAMP.map(([, r, g, b, a]) => `rgba(${r},${g},${b},${a})`).join(', ')})` }} />
            <div className="mt-0.5 flex justify-between text-[10px] text-slate-500">
              <span>1 cm</span><span>10 cm</span><span>60 cm</span><span>3 m</span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">Lighter blue = water on the move; deep blue = water standing in a hollow. Click the water for its depth.</p>
          </div>

          {done && test.ponds.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-semibold text-slate-700">Where it collected (end of run) — dots mark each pool's deepest point</p>
              <ol className="space-y-1">
                {test.ponds.map((p) => (
                  <li key={p.rank} className="flex items-center gap-2 rounded border border-slate-200 p-1.5 text-xs">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-900 text-[10px] font-bold text-white">{p.rank}</span>
                    <span className="min-w-0 flex-1 tabular-nums text-slate-700">
                      {nf(p.volume, 0)} m³ · up to {nf(p.maxDepth * FT, 1)} ft · {nf(p.areaKm2 * 100, 2)} ha
                    </span>
                    <button type="button" className="text-sky-700 underline underline-offset-2 hover:text-sky-900"
                      onClick={() => map?.flyTo({ center: [p.lng, p.lat], zoom: 16, duration: 800 })}>
                      Show
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {done && (
            <Chart
              height={120}
              ariaLabel="Water held on the ground and water that left the grid over time"
              option={{
                grid: { left: 40, right: 8, top: 22, bottom: 22 },
                legend: { top: 0, right: 0, data: ['On the ground (m³)', 'Left the grid (m³)'], itemWidth: 10, itemHeight: 6, textStyle: { fontSize: 10 } },
                xAxis: { type: 'value', max: test.lastMin, axisLabel: { formatter: (v: number) => label(v), fontSize: 10 } },
                yAxis: { type: 'value', axisLabel: { formatter: (v: number) => `${v / 1000}k`, fontSize: 10 } },
                series: [
                  { name: 'On the ground (m³)', type: 'line', showSymbol: false, lineStyle: { color: '#0369a1', width: 2 }, itemStyle: { color: '#0369a1' }, areaStyle: { color: 'rgba(3,105,161,0.08)' }, data: test.series.map((x) => [x.minute, Math.round(x.stored)]) },
                  { name: 'Left the grid (m³)', type: 'line', showSymbol: false, lineStyle: { color: '#7dd3fc', width: 2, type: 'dashed' }, itemStyle: { color: '#7dd3fc' }, data: test.series.map((x) => [x.minute, Math.round(x.out)]) },
                  { name: 'now', type: 'line', data: [], markLine: { silent: true, symbol: 'none', data: [{ xAxis: Math.round(test.minute) }], lineStyle: { color: '#dc2626', width: 1.2 }, label: { show: false } } },
                ],
              }}
            />
          )}

          {done && test.runtime !== null && (
            <p className="text-[11px] text-slate-500">
              Simulated {label(test.lastMin)} of water movement in {nf(test.runtime, 1)} s on this device.
            </p>
          )}
        </div>
      )}

      <details className="mt-4 text-[11px] leading-relaxed text-slate-500">
        <summary className="cursor-pointer font-medium text-slate-600">How it works, and how far to trust it</summary>
        <ul className="mt-1 ml-4 list-disc space-y-1">
          <li>2D local-inertial shallow-water model (Bates et al. 2010, the LISFLOOD-FP scheme) on the GEM-15 terrain tiles, about 16 m cells. Water crosses each cell edge according to the difference in water-surface height, slowed by friction (Manning's n 0.06, as in the HEC-RAS model).</li>
          <li>Physics checks in the test suite: on flat ground the rain stays put; in a bowl it gathers at the bottom; on a slope none travels uphill; water is neither created nor lost (balance error under 0.01%).</li>
          <li>Against HEC-RAS S1 over a 6.5 × 7 km block of central Lahore, the flooded area above 0.1 ft agreed closely (7.1 against 6.7 km²) and the deepest spots largely coincided, but this model gave about half the area above 1 ft — partly because HEC-RAS also received water flowing in from rain on the rest of the district.</li>
          <li>Rain falls only inside your area. Water can run out of it, and out of the grid, which is counted as outflow.</li>
          <li>Not included: drains and pumping, buildings and walls (the terrain is bare ground), and water arriving from outside the grid. It is a quick indicative test, not a replacement for a HEC-RAS run.</li>
        </ul>
      </details>
    </Card>
  );
}

/** A number box you can type freely in; the value is used once it is a valid number in range. */
export function NumField({ label, value, min, max, disabled, onChange }: { label: string; value: number; min: number; max: number; disabled: boolean; onChange: (v: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => { if (Number(text) !== value) setText(String(value)); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const n = Number(text);
  const ok = text.trim() !== '' && Number.isFinite(n) && n >= min && n <= max;
  return (
    <label className="text-xs text-slate-600">
      {label}
      <input type="number" inputMode="decimal" step="any" min={min} max={max} value={text} disabled={disabled}
        onChange={(e) => { setText(e.target.value); const v = Number(e.target.value); if (e.target.value.trim() !== '' && Number.isFinite(v) && v >= min && v <= max) onChange(v); }}
        onBlur={() => { if (!ok) setText(String(value)); }}
        className={`mt-0.5 w-full rounded border px-2 py-1 text-sm tabular-nums focus:outline-none focus:ring-1 ${ok ? 'border-slate-300 focus:border-sky-500 focus:ring-sky-500' : 'border-amber-400 focus:ring-amber-400'}`} />
    </label>
  );
}

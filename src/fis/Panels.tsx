/* Tab panels and the right-hand "situation" cards of the Flood Intelligence System. */
import { Fragment, useState } from 'react';
import { Icon } from './icons';
import {
  hotspotDepth, km, nfmt, rainCat, RISK_COLOR, scenarioRain, statusAt, STATUS_COLOR, STATUSES, sum, ZONE_COLORS,
  type FisData, type ScenarioPlan, type Status,
} from './data';
import type { Selection } from './FisLayers';

export type FisTab = 'gfsm' | 'overview' | 'forecast' | 'urban' | 'river' | 'cameras' | 'departments' | 'response';
export const TABS: [FisTab,string,FisTab[]][] = [
  ['overview','Overview',['overview','gfsm']],
  ['forecast','Forecast',['forecast']],
  ['urban','Flooding',['urban','river']],
  ['response','Response',['response','departments','cameras']],
];
export const VIEWS:Record<FisTab,string> = {
  overview:'Dashboard',gfsm:'Susceptibility',forecast:'Rainfall Forecast',urban:'Urban Flooding',
  river:'Riverine Flooding',response:'Response plan',departments:'Departments',cameras:'Cameras',
};
interface Ctx { d: FisData; plan: ScenarioPlan; t: number; select: (s: Selection) => void; selected: Selection }
const active = (t: number) => t >= 0;

export function Card({ title, children, right, className = '' }: { title?: React.ReactNode; children: React.ReactNode; right?: React.ReactNode; className?: string }) {
  return (
    <section className={`fis-card ${className}`}>
      {title && <div className="flex flex-wrap items-center justify-between gap-1 px-3 pt-2.5"><h3 className="text-[12px] font-semibold uppercase tracking-wide text-slate-500">{title}</h3>{right}</div>}
      <div className="px-3 pb-3 pt-2">{children}</div>
    </section>
  );
}
export function StatusPill({ s }: { s: Status }) {
  return <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold" style={{ background: `${STATUS_COLOR[s]}26`, color: STATUS_COLOR[s] }}><span className="h-1.5 w-1.5 rounded-full" style={{ background: STATUS_COLOR[s] }} />{s}</span>;
}
const Row = ({ onClick, children, sel }: { onClick?: () => void; children: React.ReactNode; sel?: boolean }) => (
  <button onClick={onClick} className={`fis-row flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left ${sel ? 'fis-row-sel' : ''}`}>{children}</button>
);
const isSel = (s: Selection, kind: string, id: string) => !!s && s.kind === kind && s.id === id;

/* ---------- KPIs (right column, every tab) ---------- */
export function useKpis({ d, plan, t }: { d: FisData; plan: ScenarioPlan; t: number }) {
  const forecastMax = Math.max(...d.demo.pmd.map((p) => sum(p.hourly_mm.slice(0, 2))));
  const atRiskPop = active(t) ? plan.pop : 0;
  const deployedTeams = active(t) ? plan.actions.filter((a) => a.dept === 'Rescue 1122' && statusAt(a.times, t) !== 'Pending').length : 0;
  const teams = sum(d.demo.rescue.map((r) => r.teams));
  const pumps = sum(d.demo.wasa.map((w) => w.pumps)), working = sum(d.demo.wasa.map((w) => w.pumps_working));
  const camsOn = d.demo.cameras.filter((c) => c.status === 'Online').length;
  const alerts = alertsList({ d, plan, t }).length;
  return [
    { label: 'Active alerts', v: String(alerts), tone: alerts ? '#f97316' : undefined },
    { label: 'Max rain next 2 h (PMD)', v: `${forecastMax.toFixed(0)} mm`, tone: rainCat(forecastMax).color },
    { label: 'People in alert UCs', v: atRiskPop ? nfmt(atRiskPop) : '0' },
    { label: '1122 teams ready', v: `${teams - deployedTeams} / ${teams}` },
    { label: 'WASA pumps working', v: `${working} / ${pumps}` },
    { label: 'Cameras online', v: `${camsOn} / ${d.demo.cameras.length}` },
  ];
}
export function Kpis(props: { d: FisData; plan: ScenarioPlan; t: number }) {
  const k = useKpis(props);
  return (
    <div className="grid grid-cols-2 gap-1.5">
      {k.map((x) => (
        <div key={x.label} className="fis-kpi">
          <p className="text-[10px] leading-tight text-slate-500">{x.label}</p>
          <p className="text-[17px] font-semibold tabular-nums leading-tight" style={x.tone ? { color: x.tone } : undefined}>{x.v}</p>
        </div>
      ))}
    </div>
  );
}

/* ---------- alerts ---------- */
interface AlertItem { id: string; level: 'red' | 'orange' | 'yellow'; title: string; detail: string; sel: Selection }
export function alertsList({ d, plan, t }: { d: FisData; plan: ScenarioPlan; t: number }): AlertItem[] {
  const out: AlertItem[] = [];
  if (active(t)) out.push({ id: 'scn', level: 'red', title: `${plan.risk} urban flood risk — ${plan.hot.name}`, detail: `PMD: ${plan.rainMm} mm in the next ${plan.hours} h · ${plan.ucs.length} UCs, ${nfmt(plan.pop)} people`, sel: { kind: 'pmd', id: plan.pmd.id } });
  for (const p of d.demo.pmd) {
    const mm = sum(p.hourly_mm.slice(0, 2));
    if (mm >= 30 && !(active(t) && p.id === plan.pmd.id)) out.push({ id: p.id, level: 'orange', title: `Heavy rain forecast — ${p.name}`, detail: `${mm.toFixed(0)} mm in the next 2 h (PMD)`, sel: { kind: 'pmd', id: p.id } });
  }
  for (const h of d.demo.hotspots) {
    const dep = hotspotDepth(h, plan, t);
    if (dep >= 0.3) out.push({ id: h.id, level: dep >= 0.6 ? 'red' : 'orange', title: `Water ${dep.toFixed(2)} m — ${h.name}`, detail: `Drains carry about ${h.drain_capacity_mm_h} mm/h here`, sel: { kind: 'hotspot', id: h.id } });
  }
  for (const i of d.demo.incidents) if (i.status !== 'Completed') out.push({ id: i.id, level: 'yellow', title: `${i.type}`, detail: `${d.demo.hotspots.find((h) => h.id === i.hotspot)?.name} · ${i.status} · reported ${i.reported}`, sel: { kind: 'incident', id: i.id } });
  return out;
}
const LV = { red: '#dc2626', orange: '#f97316', yellow: '#eab308' };
export function Alerts(props: Ctx & { max?: number }) {
  const list = alertsList(props);
  return (
    <div className="space-y-1">
      {list.length === 0 && <p className="text-[11px] text-slate-500">No active alerts.</p>}
      {list.slice(0, props.max ?? 99).map((a) => (
        <Row key={a.id} onClick={() => props.select(a.sel)} sel={isSel(props.selected, a.sel!.kind, a.sel!.id)}>
          <span className="mt-0.5 h-8 w-1 shrink-0 self-stretch rounded" style={{ background: LV[a.level] }} />
          <span className="min-w-0"><span className="block truncate text-[12px] font-medium text-slate-900">{a.title}</span><span className="block truncate text-[10px] text-slate-500">{a.detail}</span></span>
        </Row>
      ))}
      {list.length > (props.max ?? 99) && <p className="text-[10px] text-slate-500">+ {list.length - (props.max ?? 99)} more</p>}
    </div>
  );
}

/* ---------- Overview ---------- */
export function OverviewPanel(props: Ctx & { go: (t: FisTab) => void; run: () => void }) {
  const cards: [FisTab, string, string, string][] = [
    ['forecast', 'Rainfall forecast', 'PMD rain by place for the next hours', '🌧'],
    ['urban', 'Urban flooding', 'Where rain water collects in the city', '🏙'],
    ['river', 'Riverine flooding', 'Ravi risk zones, floods and bank breaks', '🌊'],
    ['cameras', 'Cameras', 'Simulated roadside views', '📹'],
    ['departments', 'Departments', 'PMD, Rescue 1122, WASA, Union Councils', '🏛'],
    ['response', 'Response', 'Who goes where, and the status', '🚨'],
  ];
  return (
    <div className="space-y-3">
      <div className="fis-hero">
        <p className="text-[10px] font-semibold uppercase tracking-[.14em] text-teal-300">Lahore District · Demo Data</p>
        <h2 className="mt-1 text-[22px] font-bold leading-tight text-white">Flood Intelligence<br /><span className="text-teal-300">System</span></h2>
        <p className="mt-1.5 text-[12px] leading-snug text-slate-300">See where flooding is expected, where water is collecting, and what each department needs to do.</p>
        <button onClick={props.run} className="mt-3 w-full rounded-md bg-teal-400 px-3 py-2 text-[13px] font-semibold text-slate-900 hover:bg-teal-300">▶ Run Scenario: 60 mm in 2 h</button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {cards.map(([k, t, s, e]) => (
          <button key={k} onClick={() => props.go(k)} className="fis-tile text-left">
            <span className="text-[18px]">{e}</span>
            <span className="mt-1 block text-[12px] font-semibold text-slate-900">{t}</span>
            <span className="block text-[10px] leading-snug text-slate-500">{s}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/* ---------- Rainfall forecast (PMD) ---------- */
export function ForecastPanel(props: Ctx & { hours: number; setHours: (h: number) => void }) {
  const { d, hours } = props;
  const rows = [...d.demo.pmd].map((p) => ({ p, mm: sum(p.hourly_mm.slice(0, hours)) })).sort((a, b) => b.mm - a.mm);
  const sel = props.selected?.kind === 'pmd' ? d.demo.pmd.find((p) => p.id === props.selected!.id) : rows[0].p;
  return (
    <div className="space-y-3">
      <Card title="PMD forecast" right={<div className="fis-seg">{[2, 6, 24].map((h) => <button key={h} aria-pressed={hours === h} onClick={() => props.setHours(h)}>{h} h</button>)}</div>}>
        <p className="mb-1.5 text-[11px] text-slate-500">Rain expected in the next {hours} hours, by place. Click a place to see it hour by hour.</p>
        <div className="space-y-0.5">
          {rows.map(({ p, mm }) => (
            <Row key={p.id} onClick={() => props.select({ kind: 'pmd', id: p.id })} sel={isSel(props.selected, 'pmd', p.id)}>
              <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: rainCat(mm).color }} />
              <span className="flex-1 truncate text-[12px] text-slate-900">{p.name}</span>
              <span className="text-[12px] font-semibold tabular-nums text-slate-900">{mm.toFixed(0)} mm</span>
            </Row>
          ))}
        </div>
      </Card>
      {sel && (
        <Card title={`Hourly — ${sel.name}`}>
          <HourBars mm={sel.hourly_mm} hours={hours} />
          <p className="mt-1 text-[10px] text-slate-500">Bars: mm per hour for the next 24 h. Highlighted: the {hours}-hour window.</p>
        </Card>
      )}
    </div>
  );
}
export function HourBars({ mm, hours }: { mm: number[]; hours: number }) {
  const max = Math.max(10, ...mm);
  return (
    <div className="flex h-24 items-end gap-[2px]">
      {mm.map((v, i) => (
        <div key={i} className="flex h-full flex-1 flex-col items-center justify-end" title={`+${i}–${i + 1} h: ${v} mm`}>
          <div className="w-full rounded-t-sm" style={{ height: `${(v / max) * 100}%`, minHeight: v > 0 ? 2 : 0, background: i < hours ? rainCat(v * 2).color : '#94a3b855' }} />
          {i % 6 === 0 && <span className="mt-0.5 text-[8px] text-slate-500">+{i}h</span>}
        </div>
      ))}
    </div>
  );
}

/* ---------- Cameras ---------- */
export function CamerasPanel(props: Ctx) {
  const { d } = props;
  const [f, setF] = useState<'all' | 'urban' | 'river'>('all');
  const list = d.demo.cameras.filter((c) => f === 'all' || c.kind === f);
  return (
    <Card title={`Cameras (${d.demo.cameras.filter((c) => c.status === 'Online').length} online)`} right={<div className="fis-seg">{(['all', 'urban', 'river'] as const).map((k) => <button key={k} aria-pressed={f === k} onClick={() => setF(k)}>{k === 'all' ? 'All' : k === 'urban' ? 'City' : 'River'}</button>)}</div>}>
      <p className="mb-1.5 text-[11px] text-slate-500">Demo Feed · Choose a location to pan, zoom or preview rain.</p>
      <div className="space-y-0.5">
        {list.map((c) => {
          const h = d.demo.hotspots.find((x) => x.id === c.hotspot);
          const dep = h ? hotspotDepth(h, props.plan, props.t) : null;
          return (
            <Row key={c.id} onClick={() => props.select({ kind: 'camera', id: c.id })} sel={isSel(props.selected, 'camera', c.id)}>
              <span className={`h-2 w-2 shrink-0 rounded-full ${c.status === 'Online' ? 'bg-green-500' : 'bg-slate-400'}`} />
              <span className="flex-1 truncate text-[12px] text-slate-900">{c.name}</span>
              <span className="text-[11px] tabular-nums text-slate-500">{dep == null ? '—' : `${dep.toFixed(2)} m`}</span>
            </Row>
          );
        })}
      </div>
    </Card>
  );
}

/* ---------- Departments ---------- */
export function DepartmentsPanel(props: Ctx) {
  const { d } = props;
  const [dep, setDep] = useState<'pmd' | '1122' | 'wasa' | 'uc'>('1122');
  const [q, setQ] = useState('');
  const ucs = d.ucs.features.map((f) => f.properties).filter((u) => !q || u.name.toLowerCase().includes(q.toLowerCase()) || u.id.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="space-y-3">
      <div className="fis-seg fis-seg-full">{([['pmd', 'PMD'], ['1122', 'Rescue 1122'], ['wasa', 'WASA'], ['uc', 'Union Councils']] as const).map(([k, l]) => <button key={k} aria-pressed={dep === k} onClick={() => setDep(k)}>{l}</button>)}</div>
      {dep === 'pmd' && (
        <Card title="PMD — rain forecast points">
          {d.demo.pmd.map((p) => (
            <Row key={p.id} onClick={() => props.select({ kind: 'pmd', id: p.id })} sel={isSel(props.selected, 'pmd', p.id)}>
              <span className="h-3 w-3 rounded-full" style={{ background: rainCat(sum(p.hourly_mm.slice(0, 2))).color }} />
              <span className="flex-1 truncate text-[12px] text-slate-900">{p.name}</span>
              <span className="text-[11px] tabular-nums text-slate-500">{sum(p.hourly_mm.slice(0, 2)).toFixed(0)} mm / 2 h</span>
            </Row>
          ))}
        </Card>
      )}
      {dep === '1122' && (
        <>
          <Card title="Rescue 1122 — stations">
            <div className="mb-2 grid grid-cols-4 gap-1 text-center">
              {[['Teams', sum(d.demo.rescue.map((r) => r.teams))], ['Ambulances', sum(d.demo.rescue.map((r) => r.ambulances))], ['Boats', sum(d.demo.rescue.map((r) => r.boats))], ['First aid kits', sum(d.demo.rescue.map((r) => r.first_aid_kits))]].map(([l, v]) => (
                <div key={l as string} className="fis-kpi"><p className="text-[15px] font-semibold tabular-nums">{v}</p><p className="text-[9px] text-slate-500">{l}</p></div>
              ))}
            </div>
            {d.demo.rescue.map((r) => (
              <Row key={r.id} onClick={() => props.select({ kind: 'rescue', id: r.id })} sel={isSel(props.selected, 'rescue', r.id)}>
                <Icon kind="rescue" size={16} />
                <span className="flex-1 truncate text-[12px] text-slate-900">{r.name.replace('Rescue 1122 Station ', '')}</span>
                <span className="text-[10px] tabular-nums text-slate-500">{r.teams} teams · {r.ambulances} amb · {r.boats} boats</span>
              </Row>
            ))}
          </Card>
          <Card title="Incidents">
            {d.demo.incidents.map((i) => (
              <Row key={i.id} onClick={() => props.select({ kind: 'incident', id: i.id })} sel={isSel(props.selected, 'incident', i.id)}>
                <Icon kind="incident" size={15} />
                <span className="min-w-0 flex-1"><span className="block truncate text-[12px] text-slate-900">{i.type}</span><span className="block text-[10px] text-slate-500">{d.demo.hotspots.find((h) => h.id === i.hotspot)?.name} · {i.reported}</span></span>
                <StatusPill s={i.status} />
              </Row>
            ))}
          </Card>
        </>
      )}
      {dep === 'wasa' && (
        <Card title="WASA — disposal stations and dewatering">
          <div className="mb-2 grid grid-cols-3 gap-1 text-center">
            {[['Pumps working', `${sum(d.demo.wasa.map((w) => w.pumps_working))}/${sum(d.demo.wasa.map((w) => w.pumps))}`], ['Capacity', `${nfmt(sum(d.demo.wasa.map((w) => w.capacity_cusecs)))} cusecs`], ['Machines free', `${sum(d.demo.wasa.map((w) => w.machines_free))}/${sum(d.demo.wasa.map((w) => w.dewatering_machines))}`]].map(([l, v]) => (
              <div key={l} className="fis-kpi"><p className="text-[14px] font-semibold tabular-nums">{v}</p><p className="text-[9px] text-slate-500">{l}</p></div>
            ))}
          </div>
          {d.demo.wasa.map((w) => {
            const h = d.demo.hotspots.find((x) => x.id === w.hotspot)!;
            return (
              <Row key={w.id} onClick={() => props.select({ kind: 'wasa', id: w.id })} sel={isSel(props.selected, 'wasa', w.id)}>
                <Icon kind="wasa" size={16} />
                <span className="min-w-0 flex-1"><span className="block truncate text-[12px] text-slate-900">{w.name.replace('WASA Disposal Station ', '')}</span><span className="block text-[10px] text-slate-500">{w.pumps_working}/{w.pumps} pumps · {w.capacity_cusecs} cusecs · depth {hotspotDepth(h, props.plan, props.t).toFixed(2)} m</span></span>
                {w.pumps_working < w.pumps && <span className="text-[10px] text-amber-500">{w.pumps - w.pumps_working} down</span>}
              </Row>
            );
          })}
        </Card>
      )}
      {dep === 'uc' && (
        <Card title={`Union Councils (${d.ucs.features.length})`}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or UC number" className="fis-input mb-1.5 w-full" />
          <div className="max-h-[52vh] overflow-y-auto">
            {ucs.slice(0, 120).map((u) => (
              <Row key={u.id} onClick={() => props.select({ kind: 'uc', id: u.id })} sel={isSel(props.selected, 'uc', u.id)}>
                <span className="w-14 shrink-0 text-[10px] tabular-nums text-slate-500">{u.id}</span>
                <span className="flex-1 truncate text-[12px] text-slate-900">{u.name}</span>
                <span className="text-[10px] tabular-nums text-slate-500">{nfmt(u.pop)}</span>
              </Row>
            ))}
          </div>
          <p className="mt-1 text-[10px] text-slate-500">UC areas are zones around OpenStreetMap places (not official boundaries); population WorldPop 2020. Contacts and vulnerable households are demo data.</p>
        </Card>
      )}
    </div>
  );
}

/* ---------- Response (the scenario) ---------- */
export function ResponsePanel(props: Ctx & { clock: { t: number; running: boolean; rate: number; setRate: (r: number) => void; start: () => void; pause: () => void; reset: () => void } }) {
  const { plan, t, clock } = props;
  const [dept, setDept] = useState<string>('All');
  const on = active(t);
  const acts = plan.actions.map((a) => ({ ...a, status: statusAt(a.times, on ? t : -1) }));
  const shown = acts.filter((a) => dept === 'All' || a.dept === dept);
  const count = (s: Status) => acts.filter((a) => a.status === s).length;
  const left = Math.max(0, plan.hours * 60 - t);
  return (
    <div className="space-y-3">
      <Card title="Forecast-to-response scenario">
        <p className="text-[12px] text-slate-700">PMD forecasts <b>{plan.rainMm} mm of rain in the next {plan.hours} hours</b> at <b>{plan.hot.name}</b>.</p>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {!on ? (
            <button onClick={clock.start} className="rounded-md bg-teal-400 px-3 py-1.5 text-[12px] font-semibold text-slate-900 hover:bg-teal-300">▶ Run Scenario</button>
          ) : (
            <>
              <button onClick={clock.pause} className="rounded-md border border-slate-300 px-2.5 py-1 text-[12px]">{clock.running ? '❚❚ Pause' : '▶ Resume'}</button>
              <button onClick={clock.reset} className="rounded-md border border-slate-300 px-2.5 py-1 text-[12px]">↺ Reset</button>
            </>
          )}
          <div className="fis-seg ml-auto">{[1, 5, 15].map((r) => <button key={r} aria-pressed={clock.rate === r} onClick={() => clock.setRate(r)} title={`${r} demo minute(s) per second`}>{r}×</button>)}</div>
        </div>
        {on && (
          <div className="mt-2 grid grid-cols-3 gap-1.5">
            <div className="fis-kpi"><p className="text-[9px] text-slate-500">Rain window left</p><p className="text-[16px] font-semibold tabular-nums">{Math.floor(left / 60)}:{String(Math.floor(left % 60)).padStart(2, '0')}:{String(Math.floor((left * 60) % 60)).padStart(2, '0')}</p></div>
            <div className="fis-kpi"><p className="text-[9px] text-slate-500">Rain so far</p><p className="text-[16px] font-semibold tabular-nums">{scenarioRain(plan, t).toFixed(0)} mm</p></div>
            <div className="fis-kpi"><p className="text-[9px] text-slate-500">Risk level</p><p className="text-[16px] font-semibold" style={{ color: RISK_COLOR[plan.risk] }}>{plan.risk}</p></div>
          </div>
        )}
        <p className="mt-2 text-[10px] text-slate-500">Demo clock: {clock.rate} demo minute{clock.rate > 1 ? 's' : ''} per second. Statuses move Pending → Dispatched → On Site → Completed.</p>
      </Card>
      <Card title="Risk and who is affected">
        <p className="text-[12px]"><span className="font-semibold" style={{ color: RISK_COLOR[plan.risk] }}>{plan.risk} risk.</span> <span className="text-slate-600">{plan.riskWhy}.</span></p>
        <div className="mt-2 grid grid-cols-3 gap-1.5 text-center">
          <div className="fis-kpi"><p className="text-[15px] font-semibold">{plan.ucs.length}</p><p className="text-[9px] text-slate-500">Union Councils</p></div>
          <div className="fis-kpi"><p className="text-[15px] font-semibold">{nfmt(plan.pop)}</p><p className="text-[9px] text-slate-500">People</p></div>
          <div className="fis-kpi"><p className="text-[15px] font-semibold">{nfmt(plan.vulnHh)}</p><p className="text-[9px] text-slate-500">Vulnerable households</p></div>
        </div>
        <div className="mt-2 max-h-28 overflow-y-auto">
          {[...plan.ucs].sort((a, b) => b.pop - a.pop).map((u) => (
            <Row key={u.id} onClick={() => props.select({ kind: 'uc', id: u.id })} sel={isSel(props.selected, 'uc', u.id)}>
              <span className="w-14 text-[10px] text-slate-500">{u.id}</span><span className="flex-1 truncate text-[12px] text-slate-900">{u.name}</span><span className="text-[10px] tabular-nums text-slate-500">{nfmt(u.pop)}</span>
            </Row>
          ))}
        </div>
        <p className="mt-1.5 text-[11px] text-slate-600"><b>Roads to avoid:</b> {plan.avoidRoads.join(', ')}</p>
      </Card>
      <Card title={`Actions (${acts.length})`} right={<span className="flex gap-1">{STATUSES.map((s) => <span key={s} title={s} className="text-[10px] tabular-nums" style={{ color: STATUS_COLOR[s] }}>{count(s)}</span>)}</span>}>
        <div className="fis-seg fis-seg-full mb-1.5">{['All', 'Rescue 1122', 'WASA', 'District Admin', 'Traffic Police', 'Union Council'].map((k) => <button key={k} aria-pressed={dept === k} onClick={() => setDept(k)}>{k === 'District Admin' ? 'Shelters' : k === 'Traffic Police' ? 'Roads' : k === 'Union Council' ? 'UCs' : k === 'Rescue 1122' ? '1122' : k}</button>)}</div>
        <div className="space-y-1">
          {shown.map((a) => (
            <div key={a.id} className="fis-row rounded-md px-2 py-1.5">
              <div className="flex items-center justify-between gap-2"><span className="text-[10px] font-semibold uppercase text-slate-500">{a.dept}</span><StatusPill s={a.status} /></div>
              <p className="text-[12px] text-slate-900">{a.what}</p>
              <p className="text-[10px] text-slate-500">at {a.where}</p>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

/* ---------- details of the selected item (right column) ---------- */
export function DetailCard({ d, plan, t, selected, onClose }: Ctx & { onClose: () => void }) {
  if (!selected) return null;
  const ucName = (id: string | null) => { const u = d.ucs.features.find((f) => f.properties.id === id)?.properties; return u ? `${u.name} (${u.id})` : '—'; };
  let title = '', rows: [string, React.ReactNode][] = [], extra: React.ReactNode = null;
  const dd = d.demo;
  if (selected.kind === 'hotspot') {
    const h = dd.hotspots.find((x) => x.id === selected.id)!;
    title = h.name;
    rows = [['Water depth now', `${hotspotDepth(h, plan, t).toFixed(2)} m`], ['Typical ponding', `${h.typical_depth_m} m`], ['Drains carry', `${h.drain_capacity_mm_h} mm/h`], ['Union Council', ucName(h.uc)], ['Nearest WASA', dd.wasa.filter((w) => w.hotspot === h.id)[0]?.name ?? '—'], ['Roads', h.roads.join(', ')]];
  } else if (selected.kind === 'pmd') {
    const p = dd.pmd.find((x) => x.id === selected.id)!;
    title = `PMD forecast — ${p.name}`;
    rows = [['Next 2 h', `${sum(p.hourly_mm.slice(0, 2)).toFixed(0)} mm`], ['Next 6 h', `${sum(p.hourly_mm.slice(0, 6)).toFixed(0)} mm`], ['Next 24 h', `${sum(p.hourly_mm).toFixed(0)} mm`], ['Union Council', ucName(p.uc)]];
    extra = <HourBars mm={p.hourly_mm} hours={2} />;
  } else if (selected.kind === 'wasa') {
    const w = dd.wasa.find((x) => x.id === selected.id)!;
    title = w.name;
    rows = [['Pumps working', `${w.pumps_working} of ${w.pumps}`], ['Capacity', `${w.capacity_cusecs} cusecs`], ['Generator', w.generator], ['Dewatering machines', `${w.machines_free} free of ${w.dewatering_machines}`], ['Serves', dd.hotspots.find((h) => h.id === w.hotspot)?.name ?? '—'], ['Union Council', ucName(w.uc)]];
  } else if (selected.kind === 'rescue') {
    const r = dd.rescue.find((x) => x.id === selected.id)!;
    const out = active(t) ? plan.actions.filter((a) => a.dept === 'Rescue 1122' && a.what.includes(r.name) && statusAt(a.times, t) !== 'Pending' && statusAt(a.times, t) !== 'Completed').length : 0;
    title = r.name;
    rows = [['Status', out ? `${out} team(s) deployed` : r.status], ['Teams', `${r.teams - out} ready of ${r.teams}`], ['Rescuers on duty', String(r.rescuers)], ['Ambulances', String(r.ambulances)], ['Boats', String(r.boats)], ['First aid kits', String(r.first_aid_kits)], ['Union Council', ucName(r.uc)]];
  } else if (selected.kind === 'shelter') {
    const s = dd.shelters.find((x) => x.id === selected.id)!;
    const act = active(t) ? plan.actions.find((a) => a.where === s.name) : undefined;
    const st = act ? statusAt(act.times, t) : null;
    title = s.name;
    rows = [['Status', st === 'Completed' || st === 'On Site' ? 'Open' : st === 'Dispatched' ? 'Opening' : s.status], ['Capacity', `${s.capacity} people`], ['Facilities', s.facilities.join(', ')], ['Union Council', ucName(s.uc)]];
  } else if (selected.kind === 'incident') {
    const i = dd.incidents.find((x) => x.id === selected.id)!;
    title = i.type;
    rows = [['Status', <StatusPill key="s" s={i.status} />], ['Where', dd.hotspots.find((h) => h.id === i.hotspot)?.name ?? '—'], ['Reported', i.reported], ['Nearest 1122', dd.rescue.slice().sort((a, b) => km(a, i) - km(b, i))[0].name], ['Union Council', ucName(i.uc)]];
  } else if (selected.kind === 'uc') {
    const u = d.ucs.features.find((f) => f.properties.id === selected.id)?.properties;
    if (!u) return null;
    const sh = dd.shelters.slice().sort((a, b) => km(a, u) - km(b, u))[0];
    title = `${u.name} — ${u.id}`;
    rows = [['Tehsil', u.tehsil], ['Population', nfmt(u.pop)], ['Households', nfmt(u.hh)], ['Vulnerable households', nfmt(u.vuln_hh)], ['Contact', u.secretary], ['Phone', u.phone], ['Nearest shelter', sh.name], ['In alert area', active(t) && plan.ucs.some((x) => x.id === u.id) ? 'Yes' : 'No']];
  } else if (selected.kind === 'zone') {
    const z = d.zones.features.find((f) => f.properties.id === selected.id)?.properties;
    if (!z) return null;
    title = `Riverine risk zone — ${z.cls}`;
    rows = [['Class', <span key="c" className="font-semibold" style={{ color: ZONE_COLORS[z.cls] }}>{z.cls}</span>], ['Why', z.reason], ['Population', nfmt(z.pop)], ['Area', `${z.area_km2} km²`], ['Nearest shelter', dd.shelters.find((s) => s.id === z.shelter)?.name ?? '—'], ['Responsible', z.dept], ['Union Council', ucName(z.uc)]];
  } else return null;
  return (
    <Card title={selected.kind === 'zone' ? 'Zone' : selected.kind === 'uc' ? 'Union Council' : selected.kind === 'pmd' ? 'PMD' : selected.kind === 'wasa' ? 'WASA' : selected.kind === 'rescue' ? 'Rescue 1122' : selected.kind === 'shelter' ? 'Shelter' : selected.kind === 'incident' ? 'Incident' : 'Flood-prone spot'} right={<button onClick={onClose} aria-label="Close details" className="text-slate-500 hover:text-slate-900">✕</button>}>
      <p className="mb-1.5 text-[13px] font-semibold text-slate-900">{title}</p>
      {extra}
      <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[11px]">
        {rows.map(([k, v]) => <Fragment key={k}><dt className="text-slate-500">{k}</dt><dd className="text-slate-900">{v}</dd></Fragment>)}
      </dl>
    </Card>
  );
}

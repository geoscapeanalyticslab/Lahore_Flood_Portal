/**
 * "What would make this portal real": the data and steps that would turn this
 * uncalibrated demo into a tested model fit for decisions. Shown on the dashboard
 * so every visitor sees what is missing, why it matters and who holds it.
 */

type Status = 'Missing' | 'Partial' | 'In use';
const BADGE: Record<Status, string> = {
  Missing: 'bg-rose-100 text-rose-800',
  Partial: 'bg-amber-100 text-amber-800',
  'In use': 'bg-emerald-100 text-emerald-800',
};

interface Row { data: string; why: string; source: string; status: Status; now: string }

const GROUPS: { title: string; note: string; tone: string; rows: Row[] }[] = [
  {
    title: 'Essential: without these the results cannot be trusted for decisions',
    note: 'These three let the model be tested against a real flood (validation) and fix its biggest gap.',
    tone: 'border-rose-300',
    rows: [
      {
        data: 'Drainage network: drains, sewers, their sizes and depths; disposal stations and pump capacities',
        why: 'The model has no drains, so water stays too deep for too long. This is the largest gap.',
        source: 'WASA Lahore',
        status: 'Missing',
        now: 'Not in the model. Depths shown are an upper bound.',
      },
      {
        data: 'Records of past floods: where water stood, how deep, for how long',
        why: 'Needed to check and calibrate the model. Without them it stays an uncalibrated demo.',
        source: 'WASA ponding points, Rescue 1122 records, news photos, Sentinel-1/-2 satellite images, residents',
        status: 'Missing',
        now: 'No past event has been checked yet.',
      },
      {
        data: 'Rain gauge records: several gauges across the city, every 10–15 minutes, for past storms',
        why: 'To re-run a real storm and see whether the model floods the same places.',
        source: 'PMD, WASA rain gauges',
        status: 'Partial',
        now: 'Design storms from the PMD Jail Road IDF study (1960–2014); no event records.',
      },
    ],
  },
  {
    title: 'Much better results',
    note: 'These sharpen where and how deep the water goes.',
    tone: 'border-amber-300',
    rows: [
      {
        data: 'Fine ground levels: LiDAR, drone survey or survey levels (1–5 m)',
        why: 'Streets, underpasses and small dips come out right.',
        source: 'Survey departments, LDA, drone surveys',
        status: 'Partial',
        now: 'GEM-15 (15 m), run on a ~33 m grid city-wide.',
      },
      {
        data: 'Building footprints and real heights',
        why: 'Buildings block and steer the water.',
        source: 'Building survey data, LDA',
        status: 'Partial',
        now: 'Footprints from Overture Maps; storeys illustrative (not measured); not in the city-wide model.',
      },
      {
        data: 'Levels of underpasses, roads and drains',
        why: 'Underpasses are where Lahore floods first.',
        source: 'TEPA / LDA, WASA',
        status: 'Missing',
        now: 'Only what the 15 m terrain shows.',
      },
      {
        data: 'Soil infiltration tests',
        why: 'How much rain soaks in, measured instead of estimated.',
        source: 'Field tests, university labs',
        status: 'Partial',
        now: 'Estimated from SoilGrids 250 m and land cover.',
      },
      {
        data: 'Ravi river: discharges, cross-sections, past floods',
        why: 'Needed to turn the riverine view from dummy flows into a real river flood model.',
        source: 'Punjab Irrigation Department',
        status: 'Partial',
        now: 'Riverine view runs on dummy flows and an OSM centreline; no surveyed channel or bunds.',
      },
    ],
  },
  {
    title: 'For decisions: who and what is affected',
    note: 'These turn water depths into impacts people can act on.',
    tone: 'border-sky-300',
    rows: [
      {
        data: 'Population: Census 2023 at block level',
        why: 'Better estimates of how many people are affected.',
        source: 'Pakistan Bureau of Statistics',
        status: 'Partial',
        now: 'WorldPop 2020 estimates.',
      },
      {
        data: 'Critical places: hospitals, schools, Rescue stations, grid stations, pumping stations',
        why: 'Which services fail first, and which routes ambulances can still use.',
        source: 'Health and Education Departments, Rescue 1122, LESCO, WASA',
        status: 'Partial',
        now: 'Crossings and localities from OpenStreetMap only.',
      },
      {
        data: 'Live rain and forecasts: real-time gauges or radar, weather forecasts',
        why: 'So the portal can warn ahead of time while it rains (a flood digital twin).',
        source: 'PMD, WASA',
        status: 'Missing',
        now: 'Only precomputed storms and "Your rain".',
      },
    ],
  },
];

export default function RoadmapSection() {
  return (
    <div id="make-it-real" className="rounded-lg bg-white p-3 shadow">
      <p className="text-[13px] font-semibold text-slate-900">What would make this portal real and ready for decisions</p>
      <p className="mt-0.5 text-[11px] text-slate-600">
        This portal is a demo: the model has not yet been checked against a real flood, and it has no drains. The data below would turn it into a tested model.
        If you hold any of it, please share it with the portal team.
      </p>

      <div className="mt-2 space-y-3">
        {GROUPS.map((g) => (
          <div key={g.title} className={`border-l-4 pl-2 ${g.tone}`}>
            <p className="text-[12px] font-semibold text-slate-800">{g.title}</p>
            <p className="text-[11px] text-slate-500">{g.note}</p>
            <div className="mt-1 overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-[11px]">
                <thead className="text-slate-500">
                  <tr>
                    <th className="py-1 pr-2 font-medium">Data needed</th>
                    <th className="py-1 pr-2 font-medium">Why it matters</th>
                    <th className="py-1 pr-2 font-medium">Likely source</th>
                    <th className="py-1 pr-2 font-medium">In the portal now</th>
                  </tr>
                </thead>
                <tbody>
                  {g.rows.map((r) => (
                    <tr key={r.data} className="border-t border-slate-100 align-top">
                      <td className="py-1 pr-2 font-medium text-slate-800">{r.data}</td>
                      <td className="py-1 pr-2 text-slate-600">{r.why}</td>
                      <td className="py-1 pr-2 text-slate-600">{r.source}</td>
                      <td className="py-1 pr-2 text-slate-600">
                        <span className={`mr-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${BADGE[r.status]}`}>{r.status}</span>
                        {r.now}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-3 grid gap-2 md:grid-cols-2">
        <div className="rounded border border-slate-200 bg-slate-50 p-2">
          <p className="text-[12px] font-semibold text-slate-800">Beyond data</p>
          <ul className="mt-1 list-disc pl-4 text-[11px] text-slate-600">
            <li><b>Validation report:</b> how well the model matched a past flood, in numbers (for example, the share of flooded places it found).</li>
            <li><b>Uncertainty:</b> a range or confidence with each result, not a single number.</li>
            <li><b>Official partners:</b> WASA, PDMA Punjab and the District Administration make the decisions and hold most of this data.</li>
          </ul>
        </div>
        <div className="rounded border border-emerald-200 bg-emerald-50 p-2">
          <p className="text-[12px] font-semibold text-emerald-900">First three steps</p>
          <ol className="mt-1 list-decimal pl-4 text-[11px] text-emerald-900">
            <li>Get WASA’s drainage network and pump capacities.</li>
            <li>Collect the record of one big past rain: where water stood and how deep.</li>
            <li>Get the rain gauge readings for that same day, re-run it, and compare.</li>
          </ol>
          <p className="mt-1 text-[11px] text-emerald-800">After these, the portal can say how well it matches reality, and stop being only a demo.</p>
        </div>
      </div>
      <p className="mt-2 text-[10px] text-slate-400">For warnings, follow the Pakistan Meteorological Department, PDMA Punjab and WASA Lahore.</p>
    </div>
  );
}

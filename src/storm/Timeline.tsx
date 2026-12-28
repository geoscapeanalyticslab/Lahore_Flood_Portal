import ReactECharts from 'echarts-for-react';
import type { EChartsOption } from 'echarts';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { StormFrameStats, StormDef } from './frames';

/** Rain intensity bars above, flooded area below, a red cursor at the current time. Click to jump. */
export default memo(function Timeline({
  storm,
  frames,
  tMin,
  onSeek,
  tall = false,
}: {
  storm: StormDef;
  frames: StormFrameStats[];
  tMin: number;
  onSeek: (t: number) => void;
  tall?: boolean;
}) {
  const total = storm.sim_hours * 60;
  const river = storm.group === 'river';
  const option = useMemo<EChartsOption>(() => {
    const flow = frames.map((f) => [f.t_min, Math.round((f.inflow_m3s ?? 0) * 35.315)]);
    const bars = storm.hyeto.map((mm, i) => [i * storm.block_min + storm.block_min / 2, (mm / storm.block_min) * 60]);
    const area = frames.map((f) => [f.t_min, river ? f.out_of_bank15_km2 : f.flooded15_km2]);
    const axis = {
      type: 'value' as const,
      min: 0,
      max: total,
      interval: total > 720 ? 360 : 60,
      axisLabel: { formatter: (v: number) => `${v / 60}h`, color: '#cbd5e1', fontSize: 13, fontWeight: 600 as const },
      axisTick: { show: false },
      axisLine: { lineStyle: { color: '#3b5a7d', width: 1.5 } },
      splitLine: { show: true, lineStyle: { color: 'rgba(148,163,184,.12)' } },
    };
    const cursor = {
      silent: true, symbol: 'none',
      lineStyle: { color: '#2dd4bf', width: 2.5, type: 'solid' as const, shadowBlur: 8, shadowColor: '#2dd4bf' },
      label: { show: true, position: 'end' as const, formatter: () => `${Math.floor(tMin / 60)}:${String(Math.floor(tMin % 60)).padStart(2, '0')}`, color: '#04231f', backgroundColor: '#2dd4bf', padding: [2, 6], borderRadius: 4, fontWeight: 700 as const, fontSize: 12 },
      data: [{ xAxis: tMin }],
    };
    const yName = { align: 'left' as const, fontSize: 14, fontWeight: 700 as const, color: '#e6edf6', padding: [0, 0, 4, -44] };
    const yAx = { type: 'value' as const, nameLocation: 'end' as const, nameGap: 10, nameTextStyle: yName, splitNumber: tall ? 3 : 1, axisLabel: { fontSize: 12, color: '#cbd5e1' }, splitLine: { lineStyle: { color: 'rgba(148,163,184,.16)', type: 'dashed' as const } } };
    const grad = (c: string) => ({ type: 'linear' as const, x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: `${c}99` }, { offset: 1, color: `${c}08` }] });
    const peak = (unit: string) => ({ symbol: 'pin', symbolSize: 42, data: [{ type: 'max' as const, name: 'Peak' }], label: { formatter: (p: { value?: unknown }) => `${typeof p.value === 'number' ? (p.value >= 100 ? Math.round(p.value).toLocaleString('en-US') : p.value.toFixed(1)) : ''}`, fontSize: 10, fontWeight: 700 as const, color: '#fff' }, itemStyle: { color: unit } });
    return {
      animation: false,
      backgroundColor: 'transparent',
      grid: [
        tall ? { left: 62, right: 24, top: 40, height: 110 } : { left: 44, right: 14, top: 16, height: 30 },
        tall ? { left: 62, right: 24, top: 205, height: 110 } : { left: 44, right: 14, top: 72, height: 26 },
      ],
      xAxis: [
        { ...axis, gridIndex: 0, axisLabel: { show: false } },
        { ...axis, gridIndex: 1 },
      ],
      yAxis: [
        { ...yAx, gridIndex: 0, name: river ? 'Ravi flow (dummy), cusecs' : 'Rainfall intensity, mm/h' },
        { ...yAx, gridIndex: 1, name: river ? 'Flooded out of the river (≥ 15 cm), km²' : 'Area flooded (≥ 15 cm), km²' },
      ],
      tooltip: {
        trigger: 'axis', axisPointer: { type: 'line', lineStyle: { color: '#94a3b8' } },
        backgroundColor: 'rgba(15,30,51,.96)', borderColor: '#2dd4bf', textStyle: { color: '#e6edf6', fontSize: 13 },
        valueFormatter: (v) => (typeof v === 'number' ? (v >= 100 ? Math.round(v).toLocaleString('en-US') : v.toFixed(2)) : String(v)),
      },
      series: [
        river
          ? { type: 'line', xAxisIndex: 0, yAxisIndex: 0, data: flow, showSymbol: false, smooth: true, lineStyle: { color: '#fb923c', width: 3.5, shadowBlur: 10, shadowColor: 'rgba(251,146,60,.6)' }, areaStyle: { color: grad('#fb923c') }, name: 'Ravi flow (cusecs)', markLine: cursor, markPoint: peak('#ea580c') }
          : { type: 'bar', xAxisIndex: 0, yAxisIndex: 0, data: bars, barWidth: '75%', itemStyle: { color: grad('#38bdf8') as never, borderRadius: [3, 3, 0, 0] }, name: 'Rain (mm/h)', markLine: cursor },
        { type: 'line', xAxisIndex: 1, yAxisIndex: 1, data: area, showSymbol: false, smooth: true, lineStyle: { color: '#22d3ee', width: 3.5, shadowBlur: 10, shadowColor: 'rgba(34,211,238,.6)' }, areaStyle: { color: grad('#22d3ee') }, name: 'Flooded (km²)', markLine: cursor, markPoint: peak('#0891b2') },
      ],
    };
  }, [storm, frames, tMin, total, tall, river]);

  const host = useRef<HTMLDivElement>(null);
  const [visible,setVisible] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(()=>{
    if (!host.current || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry])=>setVisible(entry.isIntersecting));
    observer.observe(host.current);
    return ()=>observer.disconnect();
  },[]);
  return (
    <div ref={host} style={{height:tall?345:122}}>
    {visible && <ReactECharts
      option={option}
      notMerge
      style={{ height: tall ? 345 : 122, width: '100%', cursor: 'pointer' }}
      onEvents={{
        click: (e: { value?: unknown }) => {
          const v = Array.isArray(e.value) ? Number(e.value[0]) : NaN;
          if (Number.isFinite(v)) onSeek(Math.max(0, Math.min(total, v)));
        },
      }}
      onChartReady={(chart) => {
        const zr = chart.getZr();
        zr.on('click', (ev: { offsetX: number; offsetY: number }) => {
          const pt = chart.convertFromPixel({ gridIndex: 1 }, [ev.offsetX, ev.offsetY]) as number[] | undefined;
          if (pt && Number.isFinite(pt[0])) onSeek(Math.max(0, Math.min(total, pt[0])));
        });
      }}
    />}
    </div>
  );
});

import {describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {bankCells} from '../sim/bank';
import {planDomain,pxToLat,pxToLon,pointInRing,rasterizeRing,type Domain,type Ring} from '../sim/grid';
import {assess,type Point,type Road} from '../fis/routing';
import {validAlert,clock,footprint,type Alert} from '../fis/ForecastRun';

const d:Domain={nx:24,ny:24,dx:16,z:13,px0:1500000,py0:850000,coordinates:[]};
const pt=(x:number,y:number):Point=>[pxToLon(d.px0+x,13),pxToLat(d.py0+y,13)];
const river={line:[pt(0,12),pt(24,12)],area:[pt(0,9),pt(24,9),pt(24,15),pt(0,15)]};
describe('Ravi breach geometry',()=>{
  it('uses the first corner and moves the inlet to the correct shoreline',()=>{
    for(const bank of ['left','right','auto'] as const){
      const z=new Float32Array(24*24);
      const result=bankCells(d,z,river,pt(12,12),[pt(10,6),pt(14,18)],bank);
      const left=bank!=='right';
      expect(result.side).toBe(left?'Left':'Right');
      expect(result.cells.length).toBeGreaterThan(1);
      for(const k of result.cells) expect(Math.floor(k/24)).toBe(left?8:15);
      expect(Number.isNaN(z[(left?15:8)*24+12])).toBe(true);
      expect(result.location[1]>pt(12,12)[1]).toBe(left);
    }
  });
  it('reverses bank labels with upstream orientation',()=>{
    const result=bankCells(d,new Float32Array(576),{...river,line:[...river.line].reverse()},pt(12,12),null,'left');
    expect(result.cells[0]>>0).toBeGreaterThan(14*24);
  });
  it('matches centre point inclusion for a concave mask',()=>{
    const ring:Ring=[[1,1],[20,1],[20,16],[15,16],[15,6],[1,6]];
    const mask=rasterizeRing(ring.map(([x,y])=>pt(x,y)),d);
    for(let k=0;k<mask.length;k++)expect(!!mask[k]).toBe(pointInRing(k%24+.5,Math.floor(k/24)+.5,ring));
  });
  it('handles both shores at the actual Ravi bend near Shahdara',()=>{
    const [line,area]=JSON.parse(readFileSync('public/data/river/ravi.geojson','utf8')).features;
    const model=planDomain([[74.278,31.584],[74.31,31.614]],13,[73.93,31.14,74.72,31.77],520,true);
    if('error' in model)throw Error(model.error);
    for(const side of ['left','right'] as const){
      const outlet=bankCells(model,new Float32Array(model.nx*model.ny),{line:line.geometry.coordinates,area:area.geometry.coordinates[0]},[74.293,31.600],null,side);
      expect(outlet.side.toLowerCase()).toBe(side);
      expect(pointInRing(...outlet.location,area.geometry.coordinates[0])).toBe(false);
    }
  });
});

const road=(x:number,y:number,a:number,b:number):Road=>[x,y,a,b,3,1,0,2,0,[]];
const network=[road(0,0,2000,0),road(0,0,0,1000),road(0,1000,2000,1000),road(2000,1000,2000,0)];
const signal=new AbortController().signal;
const start:Point=[0,0],end:Point=[.002,0];
describe('response paths',()=>{
  it('avoids water inside a segment even when endpoints are dry',async()=>{
    const r=await assess(network,start,end,[],(x,y)=>!y&&Math.abs(x-.001)<.0001?.03:0,signal);
    expect(r.route?.links.length).toBe(3);
    expect(r.direct?.links[0].status).toBe('water');
    expect(r.direct?.links[0].wetPoint?.[0]).toBeCloseTo(.001,3);
  });
  it('reroutes on a damage report and respects one way roads',async()=>{
    expect((await assess(network,start,end,[[.001,0]],()=>0,signal)).route?.links.length).toBe(3);
    expect((await assess(network,end,start,[],()=>0,signal)).route).toBeNull();
  });
  it('never recommends a wet or unmodelled path',async()=>{
    for(const v of [.01,null,NaN])expect((await assess(network,start,end,[],()=>v,signal)).route).toBeNull();
  });
});
it('loads a valid campus bulletin and rejects malformed or falsely live input',()=>{
  const [a]:Alert[]=JSON.parse(readFileSync('public/data/fis/alerts.json','utf8'));
  expect(validAlert(a)).toBe(true);
  expect(validAlert({...a,startPKT:'25:10'})).toBe(false);
  expect(validAlert({...a,demo:false} as unknown as Alert)).toBe(false);
  expect(pointInRing(74.30627,31.50118,footprint(a))).toBe(true);
  expect(clock(a.startPKT,90)).toBe('17:30 PKT');
  expect(clock('23:30',90)).toBe('01:00 PKT (+1 day)');
});

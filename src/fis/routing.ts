import {fetchJson} from '../lib/data';
import {latToPx, lonToPx} from '../sim/grid';

export type Point=[number, number];
export type Road=[number,number,number,number,number,number,number,number,number,number[]];
export type Sample=(lng:number,lat:number)=>number|null;
type Link={wetPoint?:Point;start:string; end:string; points:Point[]; length:number; status:'dry'|'unknown'|'water'|'damage'};
export const metres=(a:Point,b:Point)=>Math.hypot((a[0]-b[0])*95000,(a[1]-b[1])*111320);

export async function roads(a:Point,b:Point){
  if(metres(a,b)>4500) throw Error('Choose two points within 4.5 km for a local check.');
  const index=await fetchJson<{tiles:string[]}>('data/traffic/index.json');
  const names=new Set(index.tiles);
  const files:Promise<{e:Road[]}>[]=[];
  const x=(p:Point)=>Math.floor(lonToPx(p[0],14)/256);
  const y=(p:Point)=>Math.floor(latToPx(p[1],14)/256);
  for(let i=Math.min(x(a),x(b))-1;i<=Math.max(x(a),x(b))+1;i++)
    for(let j=Math.min(y(a),y(b))-1;j<=Math.max(y(a),y(b))+1;j++){
      const key=i+'_'+j;
      if(names.has(key)) files.push(fetchJson('data/traffic/14/'+key+'.json'));
    }
  if(!files.length) throw Error('No road tiles here.');
  return (await Promise.all(files)).flatMap(tile=>tile.e);
}

// A* with a binary min-heap. Road distances and heuristic use the same local scale.
function path(graph:Map<string,Link[]>,start:string,end:string,avoid:boolean){
  const cost=new Map([[start,0]]);
  const prev=new Map<string,Link>();
  const heap:[number,string,number][]=[[0,start,0]];
  const target=end.split(',').map(Number) as Point;
  while(heap.length){
    const [,node,g]=heap[0],last=heap.pop()!;
    if(heap.length){
      let i=0;
      while(i*2+1<heap.length){
        let j=i*2+1;
        if(j+1<heap.length && heap[j+1][0]<heap[j][0]) j++;
        if(heap[j][0]>=last[0]) break;
        heap[i]=heap[j]; i=j;
      }
      heap[i]=last;
    }
    if(g!==cost.get(node)) continue;
    if(node===end){
      const links:Link[]=[];
      for(let p=end;p!==start;){const l=prev.get(p)!;links.push(l);p=l.start;}
      return {length:g,links:links.reverse()};
    }
    for(const link of graph.get(node)??[]){
      if(avoid && link.status!=='dry') continue;
      const next=g+link.length;
      if(next>=(cost.get(link.end)??Infinity)) continue;
      cost.set(link.end,next); prev.set(link.end,link);
      const score=next+metres(link.points.at(-1)!,target);
      let i=heap.length;
      while(i>0 && heap[(i-1)>>1][0]>score){heap[i]=heap[(i-1)>>1];i=(i-1)>>1;}
      heap[i]=[score,link.end,next];
    }
  }
  return null;
}

export function roadPoints(e:Road) {
  let x=e[0],y=e[1];
  const points:Point[]=[[x/1e6,y/1e6]];
  for(let i=0;i<e[9].length;i+=2){
    x+=e[9][i];y+=e[9][i+1];points.push([x/1e6,y/1e6]);
  }
  points.push([e[2]/1e6,e[3]/1e6]);
  return points;
}

export async function assess(raw:Road[],a:Point,b:Point,damage:Point[],sample:Sample,signal:AbortSignal){
  const graph=new Map<string,Link[]>(), blocked:Link[]=[];
  const snap=[a,b].map(p=>({p,id:'',dist:125}));
  const reports=damage.map(p=>({p,matched:false}));
  const add=(l:Link)=>{
    let list=graph.get(l.start);
    if(!list) graph.set(l.start,list=[]);
    list.push(l);
  };
  let batch=performance.now();
  for(const e of raw){
    if(performance.now()-batch>10){
      await new Promise(resolve=>setTimeout(resolve,0));
      signal.throwIfAborted(); batch=performance.now();
    }
    const points = roadPoints(e);
    for(const p of [points[0],points.at(-1)!]) for(const s of snap){
      const dist=metres(p,s.p);
      if(dist<s.dist){s.dist=dist;s.id=p.join(',');}
    }
    // No deck heights or tunnel drainage are available. Don't infer access there.
    let unknown=!!e[6]||!!e[8], water=false,damaged=false,length=0;
    let wetPoint:Point|undefined;
    for(let i=1;i<points.length;i++){
      const p=points[i-1],q=points[i],len=metres(p,q);
      length+=len;
      const steps=Math.max(1,Math.ceil(len/7));
      for(let j=0;j<=steps;j++){
        const lon=p[0]+(q[0]-p[0])*j/steps,lat=p[1]+(q[1]-p[1])*j/steps;
        const depth=sample(lon,lat);
        if(depth==null || !Number.isFinite(depth)) unknown=true;
        else if(depth>=.01){water=true;wetPoint??=[lon,lat];}
        for(const report of reports) if(metres(report.p,[lon,lat])<=18){
          report.matched=true; damaged=true;
        }
      }
    }
    const link:Link={wetPoint,start:points[0].join(','),end:points.at(-1)!.join(','),points,length,
      status:damaged?'damage':water?'water':unknown?'unknown':'dry'};
    if(damaged||water) blocked.push(link);
    add(link);
    if(!e[5]) add({...link,start:link.end,end:link.start,points:[...points].reverse()});
  }
  if(reports.some(r=>!r.matched)) throw Error('Damage point missed the road. Zoom in and mark the road centre.');
  if(snap.some(s=>!s.id)) throw Error('Choose points within 125 m of road junctions.');
  if(snap[0].id===snap[1].id) throw Error('Select different junctions.');
  const direct=path(graph,snap[0].id,snap[1].id,false);
  const route=path(graph,snap[0].id,snap[1].id,true);
  return {route, direct,blocked,snap};
}

import {latToPx, lonToPx, pxToLat, pxToLon, rasterizeRing, type Domain, type Ring} from './grid';

export type Bank = 'auto' | 'left' | 'right';
type Point = [number, number];

// The mapped line is ordered upstream first. Mercator pixel y increases SOUTH,
// so a negative cross product is the left bank looking downstream.
export function bankCells(d: Domain, z: Float32Array, river: {line: Ring; area: Ring},
  centre: Point, corners: [Point,Point] | null, bank: Bank) {
  const project = ([x,y]: Point):Point => [lonToPx(x,d.z)-d.px0,latToPx(y,d.z)-d.py0];
  const line=river.line.map(project);
  const segments:{x:number;y:number;u:number;v:number;inv:number}[]=[];
  for(let i=1;i<line.length;i++){
    const [x,y]=line[i-1], [a,b]=line[i];
    const u=a-x,v=b-y;
    if(!u&&!v) continue;
    if(Math.max(x,a)<-d.nx || Math.min(x,a)>2*d.nx || Math.max(y,b)<-d.ny || Math.min(y,b)>2*d.ny) continue;
    segments.push({x,y,u,v,inv:1/(u*u+v*v)});
  }
  function side(x:number,y:number){
    let distance=Infinity,sign=0;
    for(const s of segments){
      const a=x-s.x,b=y-s.y;
      const t=Math.max(0,Math.min(1,(a*s.u+b*s.v)*s.inv));
      const r=(a-t*s.u)**2+(b-t*s.v)**2;
      if(r<distance){distance=r; sign=Math.sign(s.u*b-s.v*a);}
    }
    return sign;
  }
  const [cx,cy]=project(centre);
  const [ax,ay]=project(corners?.[0]??centre);
  const [bx,by]=project(corners?.[1]??centre);
  const wanted=bank==='auto'?side(ax,ay):bank==='left'?-1:1;
  if(!wanted) throw Error('Select the left or right bank looking downstream.');
  const water=rasterizeRing(river.area,d);
  const {nx,ny}=d;
  const edge:number[]=[];
  for(let j=0;j<ny;j++) for(let i=0;i<nx;i++){
    const k=j*nx+i;
    if(water[k] || side(i+.5,j+.5)!==wanted){z[k]=NaN;continue;}
    if(!Number.isFinite(z[k]) || !i || !j || i===nx-1 || j===ny-1) continue;
    if(water[k-1]||water[k+1]||water[k-nx]||water[k+nx]) edge.push(k);
  }
  const dist=(k:number)=>(k%nx+.5-cx)**2+(Math.floor(k/nx)+.5-cy)**2;
  edge.sort((a,b)=>dist(a)-dist(b));
  const anchor=edge[0];
  if(anchor==null || Math.sqrt(dist(anchor))*d.dx>650)
    throw Error('No mapped shoreline within 650 m on this bank. Draw closer to the Ravi or change banks.');
  const inside=(k:number)=>Math.abs(k%nx+.5-cx)<=Math.abs(ax-bx)/2+.5 &&
    Math.abs(Math.floor(k/nx)+.5-cy)<=Math.abs(ay-by)/2+.5;
  const cells=edge.filter(inside);
  if(!cells.length) cells.push(anchor);
  const first=cells[0];
  const location:Point=[pxToLon(d.px0+first%nx+.5,d.z),pxToLat(d.py0+Math.floor(first/nx)+.5,d.z)];
  return {cells:Int32Array.from(cells),location,side:wanted<0?'Left':'Right',offset:Math.round(Math.sqrt(dist(first))*d.dx)};
}

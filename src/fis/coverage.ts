import type {Camera} from './data';
import {metres,type Point} from './routing';

// Illustrative presets only. Replace with surveyed pole poses and sightlines.
export function coverage(cam:Camera){
  const n=Number(cam.id.split('-')[1]) || Math.floor(Math.abs(cam.lat*1e5));
  const bearing=(n*137+21)%360,range=65+(n*23)%60;
  const fov=52+(n*17)%30;
  const origin:Point=[cam.lon,cam.lat];
  const sector:Point[]=[origin];
  for(let i=0;i<=16;i++){
    const a=(bearing+fov*(i/16-.5))*Math.PI/180;
    sector.push([cam.lon+range*Math.sin(a)/95000,cam.lat+range*Math.cos(a)/111320]);
  }
  sector.push(origin);
  function covers(p:Point){
    const az=Math.atan2((p[0]-cam.lon)*95000,(p[1]-cam.lat)*111320)*180/Math.PI;
    return metres(origin,p)<=range && Math.abs((az-bearing+540)%360-180)<=fov/2;
  }
  const type=cam.kind==='river'?'Riverside':cam.name.includes('University')?'Campus':
    ['Residential','Market','Boulevard','Flyover','Park edge'][n%5];
  return {bearing,range,fov,sector,covers,type,n};
}

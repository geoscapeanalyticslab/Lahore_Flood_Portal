import {useEffect} from 'react';
import type {Map as MlMap,GeoJSONSource} from 'maplibre-gl';
import type {Feature, Polygon} from 'geojson';

// Schematic station links only. PITB public Wi-Fi tender, pp. 78–79
// https://pitb.gov.pk/system/files/Tender%20Doc-WiFi-%28DC-15%29-25-Mar-24.pdf
// Chauburji interpolated. No surveyed track, deck heights or operational timetable.
const stops:[number,number,string][]=[[74.24275254,31.4691771,"Ali Town"],
[74.242816,31.4758031,"Thokar Niaz Baig"],
[74.2512917,31.4826244,"Canal View"],
[74.2617524,31.4911788,"Hanjarwal"],
[74.2631143,31.4946144,"Wahdat Road"],
[74.26810825,31.50333183,"Awan Town"],
[74.2729854,31.5104897,"Sabzazar"],
[74.2776451,31.51782498,"Khatam-e-Nabuwat"],
[74.2832476,31.5244742,"Salahudin Road"],
[74.2875445,31.5324669,"Band Road"],
[74.2926578,31.53993458,"Samanabad"],
[74.29497517,31.54528319,"Gulshan-e-Ravi"],
[74.2982,31.552,"Chauburji"],
[74.30939913,31.56732894,"Anarkali"],
[74.31592226,31.57083911,"G.P.O"],
[74.32690859,31.57259414,"Lakshmi"],
[74.33480501,31.57610412,"Railway"],
[74.3527436,31.5765431,"Sultanpura"],
[74.3599749,31.5776397,"U.E.T"],
[74.3706822,31.5796871,"Baghbanpura"],
[74.3800579,31.58380078,"Shalamar Garden"],
[74.38905715,31.58541461,"Pakistan Mint"],
[74.40239212,31.5869137,"Mahmood Booti"],
[74.41274967,31.58806746,"Salamatpura"],
[74.41301783,31.58843259,"Islam Park"],
[74.43101281,31.5898368,"Dera Gujran"]];
const segments=stops.slice(1).map(([x,y],i)=>{
  const [lon,lat]=stops[i],dx=(x-lon)*95000,dy=(y-lat)*111320;
  const length=Math.hypot(dx,dy);
  function point(s:number,w:number){
    return [lon+(s*dx-w*dy)/length/95000,lat+(s*dy+w*dx)/length/111320];
  }
  function box(a:number,b:number,u:number,v:number,base:number,h:number,c:string):Feature<Polygon>{
    return {type:'Feature',properties:{base,h,c},geometry:{type:'Polygon',coordinates:[[
      point(a,u),point(b,u),point(b,v),point(a,v),point(a,u)
    ]]}};
  }
  return {box,length,point,i};
}).filter(s=>s.i<12 || s.i>=15);
const deck=segments.flatMap(({length:L,box})=>{
  const shapes=[box(0,L,-4,4,8,9.3,'#aba79e'),box(0,L,-3.5,3.5,9.3,9.45,'#565e63'),
    box(0,55,-6,-3.5,8,10,'#dddad2'),box(0,55,-6,-3.5,13,13.4,'#cc6a29')];
  for(let d=4;d<L;d+=34) shapes.push(box(d-1,d+1,-1,1,0,8,'#aaa69d'));
  for(let d=1;d<55;d+=10) shapes.push(box(d,d+.4,-5,-4.6,10,13,'#b2b1ab'));
  for(const w of [-2.8,-1.3,1.3,2.8]) shapes.push(box(0,L,w,w+.15,9.45,9.6,'#bec3c7'));
  return shapes;
});

export default function OrangeLine({map,lowPower}:{map:MlMap|null;lowPower:boolean}){
  useEffect(()=>{
    if(!map) return;
    const ids=['ol-route','ol-stops','ol-deck','ol-train'];
    map.addSource('ol-route',{type:'geojson',attribution:'Orange Line · PITB · schematic',data:{type:'Feature',properties:{},
      geometry:{type:'LineString',coordinates:stops.map(([x,y])=>[x,y])}}});
    map.addLayer({id:'ol-route',source:'ol-route',type:'line',paint:{'line-color':'#ef711c','line-width':3,'line-opacity':['interpolate',['linear'],['zoom'],14,1,16,.28]}});
    map.addSource('ol-stops',{type:'geojson',data:{type:'FeatureCollection',features:stops.map(([x,y,name])=>({
      type:'Feature',properties:{name},geometry:{type:'Point',coordinates:[x,y]}}))}});
    map.addLayer({id:'ol-stops',source:'ol-stops',type:'circle',minzoom:11,maxzoom:16,paint:{'circle-color':'white','circle-radius':4,'circle-stroke-width':2,'circle-stroke-color':'#ed671a'}});
    for(const id of ids.slice(2)){
      map.addSource(id,{type:'geojson',data:{type:'FeatureCollection',features:id==='ol-deck'?deck:[]}});
      map.addLayer({id,source:id,type:'fill-extrusion',minzoom:14,paint:{
        'fill-extrusion-color':['get','c'],'fill-extrusion-base':['get','base'],'fill-extrusion-height':['get','h']}});
    }
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const start=performance.now();
    function update(){
      if(!map || map.getZoom()<14 || document.hidden) return;
      const bounds=map.getBounds();
      const cars:Feature<Polygon>[]=[];
      for(const {length:L,i,box,point} of segments){
        if(L<130) continue;
        const period=(L-106)/13;
        const phase=reduced?0:((performance.now()-start)/1000+(i===5?0:i*13))%(2*(period+6));
        const t=phase>period+6 ? 2*(period+6)-phase : phase;
        const s=6+Math.min(period,Math.max(0,t-3))*13;
        const [x,y]=point(s+47,2);
        if(!bounds.contains([x,y])) continue;
        for(let j=0;j<5;j++){
          const a=s+j*19,b=a+18.6;
          cars.push(box(a,b,.55,3.5,9.6,10.9,'#e4e5e3'),box(a,b,.55,3.5,10.9,11.95,'#243848'),
            box(a,b,.55,3.5,11.95,12.35,'#f67619'),box(a+.4,b-.4,.7,3.35,12.35,12.55,'#d2d6d5'),
            box(a+4,b-4,1.3,2.75,12.55,12.9,'#a3adb1'));
          for(const d of [a,a+6,a+12,b-.5]) cars.push(box(d,d+.5,.53,3.52,10.9,11.96,'#d8dcd9'));
        }
      }
      map.getSource<GeoJSONSource>('ol-train')?.setData({type:'FeatureCollection',features:cars});
    }
    update();map.on('moveend',update);
    const timer=reduced?undefined:window.setInterval(update,lowPower?200:75);
    return ()=>{
      clearInterval(timer);map.off('moveend',update);
      for(const id of ids.reverse()){
        if(map.getLayer(id)) map.removeLayer(id);
        if(map.getSource(id)) map.removeSource(id);
      }
    };
  },[map,lowPower]);
  return <span className="absolute bottom-3 left-2 rounded bg-slate-950/90 px-2 py-1 text-[11px] text-orange-300 pointer-events-none">Orange Line · schematic · flat terrain</span>;
}

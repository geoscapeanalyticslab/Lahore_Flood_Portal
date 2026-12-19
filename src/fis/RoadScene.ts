import {coverage} from './coverage';
import type { Camera } from './data';

// Pinhole projection in metres. Rotate about a fixed roadside pole, 5 m above the road.
export function roadScene(g: CanvasRenderingContext2D, cam: Camera) {
  const river = cam.kind === 'river';
  const {n,type,fov}=coverage(cam);
  const garden=type==='Campus'||type==='Park edge';
  const pole=4.6+(n*7%13)*.21;
  const offset=4.2+(n*11%12)*.14;
  let seed=n;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const phase = random() * 20000;
  for(let j=0;j<phase%9;j++) random();
  const blocks = Array.from({length: 24}, () => ({
    height: 4 + random()*(type==="Residential"?4:type==="Boulevard"?22:11), tint: ['#a99078','#c2b39f','#bca28b','#928575','#beb8ab'][Math.floor(random()*5)],
    sign: ['#126456','#963f35','#325678','#604633'][Math.floor(random()*4)]
  }));
  const rain = Array.from({length: 225}, () => [random()*960,random()*560,350+random()*300]);
  let sn = 0, cs = 1, focal = 680;
  function point(x:number,z:number,h=0) {
    x += offset;
    const k = focal / Math.max(.3,z*cs+x*sn);
    return [480+(x*cs-z*sn)*k, 66+(pole-h)*k,k];
  }
  function poly(color:string,...pts:number[][]) {
    g.fillStyle=color;
    g.beginPath();
    for(const p of pts) g.lineTo(p[0],p[1]);
    g.closePath(); g.fill();
  }
  function oval(x:number,y:number,w:number,h:number,color:string) {
    g.fillStyle=color; g.beginPath(); g.ellipse(x,y,w,h,0,0,7); g.fill();
  }
  function strip(x:number,w:number,a:number,b:number,h:number,color:string) {
    poly(color,point(x,a,h),point(x+w,a,h),point(x+w,b,h),point(x,b,h));
  }
  function facade(x:number,z:number,w:number,h:number,b:number,color:string) {
    poly(color,point(x,z,b),point(x,z+w,b),point(x,z+w,b+h),point(x,z,b+h));
  }
  function car(x:number,z:number,color:string,d:number) {
    const p=(a:number,b:number,h:number)=>point(x+a,z+b,Math.max(d,h));
    const [u,v,k]=p(0,0,0);
    oval(u,v,.99*k,.16*k,'#11182066');
    if (d>0) {
      for(const side of [-1,1]) {
        const [a,b]=p(side*.84,0,d);
        oval(a,b,.12*k,.025*k,'#e0efeeaa');
        g.fillStyle=x>0?'#ffffd166':'#fd775544';
        g.fillRect(a,b,.05*k,.55*k);
      }
    }
    if (d>=1.53) return;
    for (const a of [-.84,.58]) {
      const [l,t]=p(a,0,.44);
      g.fillStyle='#182027'; g.fillRect(l,t,k*.26,Math.max(0,.44-d)*k);
    }
    const near=-.94;
    poly(color,p(near,0,.23),p(near,0,.97),p(near,4,.97),p(near,4,.23));
    poly('#12233155',p(near,0,.23),p(near,0,.97),p(near,4,.97),p(near,4,.23));
    poly(color,p(-.94,0,.23),p(.94,0,.23),p(.94,0,.97),p(-.94,0,.97));
    poly('#24333b',p(-.91,0,.28),p(.91,0,.28),p(.91,0,.36),p(-.91,0,.36));
    poly('#16253777',p(.94,0,.23),p(.94,4,.23),p(.94,4,.97),p(.94,0,.97));
    poly(color,p(-.94,0,.97),p(.94,0,.97),p(.94,4,.97),p(-.94,4,.97));
    poly('#2a404e',p(-.86,.64,.98),p(.86,.64,.98),p(.74,1.36,1.53),p(-.74,1.36,1.53));
    poly('#172832',p(-.86,.64,.98),p(-.74,1.36,1.53),p(-.74,3.1,1.53),p(-.86,3.7,.98));
    poly(color,p(-.86,2,.98),p(-.74,2,1.53),p(-.74,2.1,1.53),p(-.86,2.1,.98));
    poly(color,p(-.74,1.36,1.53),p(.74,1.36,1.53),p(.74,3.1,1.53),p(-.74,3.1,1.53));
    poly('#ffffff44',p(-.74,1.36,1.53),p(.74,1.36,1.53),p(.74,3.1,1.53),p(-.74,3.1,1.53));
    for(const a of [-.86,.42, -.2]) {
      const plate=a===-.2;
      const [l,t]=p(a,0,plate?.57:.8);
      if(d<(plate?.57:.8)) {
        g.fillStyle=plate?'#e4e6d6':x>0?'#fffada':'#f34b32';
        g.fillRect(l,t,k*.43,k*.13);
      }
    }
  }
  let travel=0,walk=0;
  return (t:number,dt:number,d:number,wet:boolean,yaw:number,zoom:number,closed=false)=>{
    yaw+=.045*Math.sin(n*3.7);
    sn=Math.sin(yaw); cs=Math.cos(yaw); focal=480/Math.tan(fov*Math.PI/360)*zoom;
    travel+=dt*Math.max(0,1-d/.32)*(wet?5:8);
    walk+=dt*(d>.22?0:1.25);
    g.fillStyle=wet?'#a4b0b5':'#c3d7df'; g.fillRect(0,0,960,540);
    g.fillStyle='#666968'; g.fillRect(0,66,960,474);
    strip(-4,8,3,180,0,wet?'#40494e':'#535858');
    for(let z=5;z<130;z+=6) strip(-.06,.12,z,z+3,0,'#e4e0cf');
    for(const side of [-1,1]) {
      strip(4*side,side*4,3,180,.17,'#a59e91');
      for(let z=4;z<120;z+=2) strip(4*side,.22*side,z,z+2,.19,z%4?'#262b2f':'#e4c473');
    }
    if(river) {
      strip(6,110,3,180,0,'#788e90');
      for(let j=0;j<140;j++) strip(6+(j*17%27),.7,5+j*.4+Math.sin(t+j),5.05+j*.4+Math.sin(t+j),0,'#c4d7dc77');
      for(let z=5;z<110;z+=3) facade(5.8,z,.1,1,0,'#424e54');
      facade(5.8,4,110,.13,1,'#ddd6c9');
    }
    for(let i=11;i>=0;i--) for(const side of [-1,1]) {
      if(river && side===1) continue;
      const b=blocks[2*i+(side>0?1:0)], z=5+i*9,x=side*7;
      if(garden && side===1) {
        strip(x,29,z,z+9,.18,'#687957');
        facade(x,z,9,1.2,0,'#baac92');
      } else {
      poly('#796e63',point(x,z),point(x*3,z),point(x*3,z,b.height),point(x,z,b.height));
      facade(x,z,9,b.height,0,b.tint);
      for(let h=3.8;h<b.height-1.3;h+=2.9) for(let j=0;j<4;j++) {
        facade(x,z+.4+j*2.1,1.4,1.4,h,'#34454a');
        facade(x,z+.4+j*2.1,1.4,.12,h,'#dfd7c9');
      }
      for(let j=0;j<3;j++) facade(x,z+.12+j*3,2.76,2.6,.17,'#404542');
      facade(x,z,9,.85,2.8,b.sign);
      for(let j=0;j<20;j++) facade(x,z+.4+j*.4,.25,.32,3.05,'#ffffff88');
      strip(x,-side,z,z+9,2.8,'#c4b190');
      }
      if(garden || (i+n)%(type==='Market'?4:2)===0) {
        facade(side*6.45,z+3,.23,5.4,0,'#524c40');
        const [a,b,k]=point(side*6.45,z+3,5.4);
        for(let j=0;j<65;j++) oval(a+Math.cos(j*5)*k*1.05,b+Math.sin(j*7)*k,k*(.26+j%5*.06),k*.44,['#314937','#425d40','#536c49','#374e3b','#526740'][j%5]);
      }
    }
    if(type==='Flyover'){
      const z=23+n%6;
      for(const x of [-5.4,5.4]) poly('#938c82',point(x,z),point(x+1,z),point(x+1,z,5.6),point(x,z,5.6));
      strip(-5,10,z,z+10,.02,'#18223355');
      for(const [h,c] of [[5.6,'#7f7b74'],[6.5,'#c0b8a8'],[7.4,'#4a5154']] as const)
        poly(c,point(-24,z,h),point(24,z,h),point(24,z,h+.9),point(-24,z,h+.9));
    }
    if(type==='Boulevard') for(let z=90;z>5;z-=14){
      facade(4.2,z,.13,6,0,'#353f49');
      strip(2,2.3,z,z+.25,6,'#d4d6cd');
    }
    // Kerb depressions join across the road as the example water level rises.
    if(d>0) {
      const w=Math.min(4,d*32);
      for(const x of [-4,4-w]) {
        strip(x,w,3,155,d,'#82969cd9');
        for(let j=0;j<210;j++){
          const z=5+(j*13.19%60)+Math.sin(t+j)*.25;
          strip(x+(j*7%41)/41*w,Math.min(.38,w/4),z,z+.04,d,j%3?'#d6e5e688':'#3e575a77');
        }
      }
    }
    const drawables:{z:number,paint:()=>void}[]=[];
    if(closed) {
      const h=Math.max(.025,d+.02);
      if(d<.04){
        for(let i=0;i<4;i++){
          const z=17+i*1.5;
          poly('#201e1b',point(-3,z,h),point(-1,z+.5,h),point(1,z-.4,h),point(3,z+.4,h),point(.6,z+.1,h),point(-1,z+1,h));
        }
        oval(...(point(0,18,h).slice(0,2) as [number,number]),75,16,'#282522');
      }
      for(const z of [24,14]){
        for(const x of [-3,0,3]) facade(x,z,.2,1.2,h,'#33383b');
        for(let j=0;j<14;j++){
          const x=-3.5+j*.5;
          poly(j%2?'#fb5b22':'#fff5db',point(x,z,h+.56),point(x+.5,z,h+.56),point(x+.75,z,h+1.2),point(x+.25,z,h+1.2));
        }
      }
    }
    for(let i=0;i<10;i++) {
      const side=i%2?1:-1;
      const z=3+((i*11+phase-side*travel)%110+110)%110;
      if(!closed) drawables.push({z,paint:()=>car(side*1.95,z,['#d3d5d2','#83959e','#923e34','#eceae2','#38474f'][i%5],d)});
      const y=4+((i*7+phase+side*walk)%70+70)%70;
      if(d<.6) drawables.push({z:y,paint:()=>{
        const [a,b,k]=point(side*4.97,y,.17);
        g.save();g.translate(a,b);g.scale(k,k);
        const step=.1*Math.sin(walk*5+i);
        for(const s of [-1,1]) {
          g.strokeStyle='#202a31';g.lineWidth=.115;g.beginPath();
          g.moveTo(s*.08,-.65); g.lineTo(s*.09+s*step*.7,-.31);g.lineTo(s*.095+s*step,-.055+s*step*.5);g.stroke();
          g.strokeStyle='#604332';g.lineWidth=.085;g.beginPath();
          g.moveTo(s*.17,-1.37);g.lineTo(s*.225,-1.1);g.lineTo(s*.25-s*step,-.88);g.stroke();
        }
        g.fillStyle=['#e0d5bc','#30495f','#92453d','#56716d'][i%4];g.beginPath();g.roundRect(-.2,-1.43,.4,.86,[.12,.12,.04,.04]);g.fill();
        oval(0,-1.57,.125,.16,'#734d39');oval(0,-1.67,.13,.08,'#27282a');
        if(wet) oval(0,-1.83,.56,.23,i%2?'#293e50':'#763f31');
        g.restore();
      }});
    }
    drawables.sort((a,b)=>b.z-a.z).forEach(o=>o.paint());
    const fog=g.createLinearGradient(0,60,0,340);
    fog.addColorStop(0,wet?'#a4b0b5ed':'#c3d7dfdc'); fog.addColorStop(1,'#9caab200');
    g.fillStyle=fog;g.fillRect(0,0,960,540);
    if(wet) {
      g.strokeStyle='#e6f2ff65'; g.beginPath();
      for(const [x,y,s] of rain) {
        const v=(y+t*s)%560-10,u=(x+960-v*.15)%960;
        g.moveTo(u,v);g.lineTo(u-2,v+12);
      }
      g.stroke();
    }
  };
}

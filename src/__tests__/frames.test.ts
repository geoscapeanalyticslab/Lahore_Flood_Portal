import { describe, expect, it, vi } from 'vitest';
import { unpack } from '../storm/framePixels';
import { frameCache, HAZARD, hazardClass, paint } from '../storm/frames';

function raster(codes:number[]) {
  return {width:codes.length, height:1,
    data:Uint8ClampedArray.from(codes.flatMap((d,i)=>[d,i*7,0,255]))} as ImageData;
}

describe('storm playback',()=>{
  it('keeps shallow cells for inspection and decodes the full model range',()=>{
    const image = raster([0,1,2,3,200,201,255]);
    const frame = unpack(image,false);
    expect([...frame.depthCm]).toEqual([0,1,2,3,200,210,750]);
    expect([...frame.visible]).toEqual([3,4,5,6]);
    expect([...frame.speed]).toEqual([0,7,14,21,28,35,42]);
    expect(unpack(image,true).depthCm).toEqual(frame.depthCm);
  });
  it('matches a dense reference when cells flood, dry, or cross a hazard threshold',()=>{
    const a = unpack(raster([0,1,2,3,4,60,99,200,201,255]),false);
    const b = unpack(raster([0,1,7,0,2,20,99,201,12,0]),false);
    const out = raster(new Array(a.width).fill(255));
    for(const w of [0,.25,.5,.75,1]) {
      paint(out,a,b,w,'hazard',false,0);
      for (let k=0;k<a.width;k++) {
        const depth = (1-w)*a.depthCm[k]+w*b.depthCm[k];
        const speed = ((1-w)*a.speed[k]+w*b.speed[k])/50;
        const rgba = [...out.data.slice(4*k,4*k+4)];
        if(depth<3) expect(rgba).toEqual([0,0,0,0]);
        else {
          const hex = HAZARD[hazardClass(depth/100,speed)-1].color;
          expect(rgba.slice(0,3)).toEqual([1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)));
          expect(rgba[3]).toBe(depth<15 ? 140 : 220);
        }
      }
      const detail = raster(Array(a.width).fill(0));
      paint(out,a,b,w,'depth',false,0,false);
      paint(detail,a,b,w,'depth',true,2);
      expect(out.data.filter((_,i)=>i%4===3)).toEqual(detail.data.filter((_,i)=>i%4===3));
    }
  });
  it('shares requests, evicts least recently used frames and permits retries',async()=>{
    const cache = frameCache<number>(2);
    const load = vi.fn(async()=>1);
    const a = cache('a',load);
    expect(cache('a',load)).toBe(a);
    await cache('b',load);
    await cache('a',load);
    await cache('c',load);
    expect(cache('a',load)).toBe(a);
    await cache('b',load);
    expect(load).toHaveBeenCalledTimes(4);
    await expect(cache('missing',async()=>{throw Error('missing');})).rejects.toThrow('missing');
    expect(await cache('missing',load)).toBe(1);
  });
});

import {it,expect} from 'vitest';
import {coverage} from '../fis/coverage';
import type {Camera} from '../fis/data';
it('assigns distinct demo sectors and excludes reports behind or beyond the camera',()=>{
  const sectors=new Set();
  for(let i=1;i<=26;i++){
    const view=coverage({id:'CAM-'+i,lon:74.3,lat:31.5,kind:'urban',name:'Site'} as Camera);
    sectors.add(view.bearing);
    const [x,y]=view.sector[9];
    expect(view.covers([(x+74.3)/2,(y+31.5)/2])).toBe(true);
    expect(view.covers([148.6-x,63-y])).toBe(false);
    expect(view.covers([74.32,31.5])).toBe(false);
  }
  expect(sectors.size).toBe(26);
});

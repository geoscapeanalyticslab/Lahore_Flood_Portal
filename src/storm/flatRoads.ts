import * as L from 'leaflet';
import { asset, fetchJson } from '../lib/data';
import { roadPoints, type Road } from '../fis/routing';

/** Local street detail from the same OSM junctions as the route tool.
 * Paint one path per road class and keep only the current neighbourhood.
 * Road widths are illustrative and never used in depth or route calculations. */
export function localStreets(map:L.Map) {
  const paths = L.layerGroup().addTo(map);
  let controller:AbortController | undefined;
  const draw = async () => {
    controller?.abort();
    const zoom = map.getZoom();
    if (zoom < 14) {paths.clearLayers(); return;}
    controller = new AbortController();
    const {signal} = controller;
    const bounds = map.getBounds().pad(.15);
    const nw = map.project(bounds.getNorthWest(),14).divideBy(256).floor();
    const se = map.project(bounds.getSouthEast(),14).divideBy(256).floor();
    const index = await fetchJson<{tiles:string[]}>('data/traffic/index.json');
    if (signal.aborted) return;
    const tiles = new Set(index.tiles);
    const jobs:Promise<Road[]>[] = [];
    // Edges are assigned by midpoint. Fetch the neighbouring tiles for crossings.
    for(let x=nw.x-1; x<=se.x+1; x++) for(let y=nw.y-1; y<=se.y+1; y++) {
      const key = x+'_'+y;
      if (!tiles.has(key)) continue;
      jobs.push(fetch(asset('data/traffic/14/'+key+'.json'),{signal})
        .then(async r=>r.ok?(await r.json()).e:[]).catch(()=>[]));
    }
    const tilesInView = await Promise.all(jobs);
    if (signal.aborted) return;
    const groups:L.LatLngTuple[][][] = [[],[],[]];
    for (const tile of tilesInView) for (const edge of tile) {
      if (edge[8]) continue;
      const line = roadPoints(edge).map(([x,y]):L.LatLngTuple=>[y,x]);
      if (bounds.intersects(L.latLngBounds(line))) groups[edge[4]<3?2:edge[4]<5?1:0].push(line);
    }
    paths.clearLayers();
    const scale = 2 ** (zoom-16);
    groups.forEach((group,i)=>{
      if (!group.length) return;
      const width = Math.max(1, [2.2,3.8,5.6][i] * scale);
      const style = {pane:'streets',interactive:false};
      if (width>3) L.polyline(group,{...style,color:'#b7ac99',weight:width+1.5}).addTo(paths);
      L.polyline(group,{...style,color:['#fffdf7','#fff7df','#f4c886'][i],weight:width}).addTo(paths);
      if (width>=10 && i>0)
        L.polyline(group,{...style,color:'#a48355',weight:1,dashArray:'5 6'}).addTo(paths);
    });
  };
  const refresh = () => { void draw().catch(()=>paths.clearLayers()); };
  map.on('moveend',refresh);
  refresh();
  return () => { controller?.abort(); map.off('moveend',refresh); paths.remove(); };
}

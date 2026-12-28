import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Map as MlMap, Marker, Popup, addProtocol, type StyleSpecification, type GeoJSONSource } from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import type { FeatureCollection } from 'geojson';
import { asset } from '../lib/data';

let pmtilesReady = false;
/** outer rings of Lahore District, once loaded */
export let DISTRICT_RINGS: [number, number][][] = [];
export function insideDistrict(lng: number, lat: number): boolean {
  for (const r of DISTRICT_RINGS) {
    let c = false;
    for (let a = 0, b = r.length - 1; a < r.length; b = a++) {
      const [xa, ya] = r[a], [xb, yb] = r[b];
      if ((ya > lat) !== (yb > lat) && lng < ((xb - xa) * (lat - ya)) / (yb - ya) + xa) c = !c;
    }
    if (c) return true;
  }
  return false;
}
function ensurePmtiles() {
  if (pmtilesReady) return;
  const protocol = new Protocol();
  addProtocol('pmtiles', protocol.tile);
  pmtilesReady = true;
}

// outside-mask sits above everything flat (basemap, labels, water) so nothing outside Lahore District shows
function restack(m: MlMap) {
  for (const id of ORDER) if (m.getLayer(id)) m.moveLayer(id);
}

/** roof colours: decoration only (Kina-style mixed roofs), not a data value */
// Display palette (decoration only, no data meaning): sandy/cream walls, grey-purple roofs
// varied, soft city colours: cream, terracotta, blue-grey, sand-yellow, lilac (walls) with matching roofs
// Lahore-like plastered and brick facades (cream, brick, pale pink, sand, grey-blue) and flat concrete roofs
const WALLS = ['#e2d6c0', '#af7157', '#d7bfa6', '#ccb598', '#c6c5bd'];
const ROOFS = ['#b9b2a6', '#9a5f48', '#aaa3a6', '#b8a679', '#8f99a4'];
const GLASS = [70, 96, 122];

/* ---- storeys with windows (close-up 3D city) ----
   Every building is drawn as stacked bands: a wall band, then a window band for each
   storey (3.2 m), then a top wall band with the parapet. The window band carries a
   repeating pier/glass pattern. Storeys: from OSM height/levels where mapped, otherwise
   the illustrative count n written by build_3d_layers.py (not measured). */
const STOREY = 3.2;
const BAND_FROM = 15.3; // zoom where the banded buildings replace the plain blocks
const MAX_BANDS = 8;
const N_EXPR = ['coalesce', ['get', 'n'], ['max', 1, ['round', ['/', ['coalesce', ['get', 'h'], 6], STOREY]]]];
const H_EXPR = ['*', N_EXPR, STOREY];
const BAND_IDS: string[] = [];
for (let k = 0; k < MAX_BANDS; k++) BAND_IDS.push(`bwall-${k}`, `bwin-${k}`);
BAND_IDS.push('bupper', 'btop');
const ORDER = ['bg', 'base', 'sat', 'hill', 'greens', 'parks', 'roads-case', 'roads-line', 'roads-centre', 'roads-edge-l', 'roads-edge-r', 'buildings-flat', 'natwater-fill', 'natwater-line', 'water', 'gfsm', 'place-labels', 'outside-mask', 'roads-q', 'traffic', 'bridge-piers', 'bridge-deck', 'bridge-top', 'bridge-rail', 'bridge-edge', 'trees', 'tree-trunks', 'buildings', ...BAND_IDS, 'roofs', 'roof-extras', 'agents', 'mly-seq', 'mly-img', 'user-fill', 'user-line', 'user-vertex', 'user-pond', 'user-pond-label', 'district-glow', 'district-halo', 'district-line', 'response-lines', 'response-points'];
const PATTERN_ZOOMS = [15, 16, 17, 18, 19, 20];

/** pier + glass stripes, one image per wall colour and zoom, sized so a window is ~3.6 m apart on the ground */
function addWindowImages(m: MlMap) {
  const W = 16, H = 2;
  WALLS.forEach((hex, ci) => {
    const wr = parseInt(hex.slice(1, 3), 16), wg = parseInt(hex.slice(3, 5), 16), wb = parseInt(hex.slice(5, 7), 16);
    const data = new Uint8Array(W * H * 4);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const o = (y * W + x) * 4;
        const glass = x >= 4 && x < 14 && x !== 9;
        const shine = x === 5 || x === 10 ? 29 : y===0 ? -10 : 0;
        const c = glass ? [GLASS[0] + shine, GLASS[1] + shine, GLASS[2] + shine] : [wr * 0.94, wg * 0.94, wb * 0.94];
        data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255;
      }
    for (const z of PATTERN_ZOOMS) {
      const mpp = (156543.03 * Math.cos((31.5 * Math.PI) / 180)) / 2 ** z;
      const cssPx = 3.6 / mpp;
      const id = `win-${ci}-${z}`;
      if (!m.hasImage(id)) m.addImage(id, { width: W, height: H, data }, { pixelRatio: W / cssPx });
    }
  });
}
const winPattern = () => {
  const byColour = (z: number) => ['match', ['get', 'c'], 0, `win-0-${z}`, 1, `win-1-${z}`, 2, `win-2-${z}`, 3, `win-3-${z}`, `win-4-${z}`];
  const e: unknown[] = ['step', ['zoom'], byColour(15)];
  for (const z of PATTERN_ZOOMS.slice(1)) e.push(z, byColour(z));
  return e;
};
const GREENS = ['#547049', '#73905c', '#3c6449', '#829a58'];

export const BASE = {
  // Google-Maps-like street map (colour roads, parks, water, names). Google's own map tiles
  // can't be used in a website without a Google Maps API key, so this is Esri's key-free equivalent.
  light: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'],
  satellite: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
};
export const BASE_ATTR = {
  light: 'Esri, HERE, Garmin, USGS, NGA, © OpenStreetMap contributors',
  satellite: 'Esri, Maxar, Earthstar Geographics',
};

export interface Camera {
  center: [number, number];
  zoom: number;
  pitch: number;
  bearing: number;
  duration?: number;
}

export interface MapLabel {
  id: string;
  lngLat: [number, number];
  text: string;
  tone?: 'dark' | 'red' | 'callout';
}

export interface StormMapProps {
  canvas: HTMLCanvasElement | null;
  coordinates: [number, number][] | null;
  /** bumped whenever the canvas content changes */
  canvasVersion: number;
  /** 'styled' = the portal's own light 3D city style; 'street' = Esri street map; 'satellite' */
  basemap: 'styled' | 'street' | 'satellite';
  /** slow device: fewer details and effects */
  lowPower?: boolean;
  terrain3d: boolean;
  /** Ground (hillshade) visible */
  ground: boolean;
  buildings: boolean;
  naturalWater: boolean;
  /** illustrative people and vehicles on roads (GeoJSON of small boxes) */
  agents: FeatureCollection | null;
  /** Mapillary client token; null = street photos unavailable */
  mapillaryToken: string | null;
  streetPhotos: boolean;
  camera: Camera | null;
  labels: MapLabel[];
  onProbe?: (lngLat: [number, number]) => string | null;
  /** map click with what was clicked (building, road or open ground); return true to show it yourself instead of a popup */
  onPick?: (lngLat: [number, number], kind: 'open' | 'road' | 'building') => boolean;
  /** map click while drawing; return true to consume the click */
  onMapClick?: (lng: number, lat: number) => boolean;
  onMapDblClick?: () => void;
  drawing?: boolean;
  /** user-drawn rain area, its corners and the pools found after the run */
  shapes?: FeatureCollection | null;
  /** screen space covered by the floating panels, so the map centres in what is visible */
  padding?: { top: number; bottom: number; left: number; right: number };
  onMap?: (m: MlMap | null) => void;
  onUnavailable: () => void;
}

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Popup with one Mapillary photo, its date and the photographer credit (CC BY-SA 4.0). */
async function showPhoto(m: MlMap, at: [number, number], token: string, d = 0.0002) {
  const pop = new Popup({ closeButton: true, maxWidth: '340px' }).setLngLat(at).setHTML('<p style="font-size:12px">Loading street photo…</p>').addTo(m);
  try {
    // Photo ids in the map tiles are larger than JavaScript numbers can hold exactly,
    // so the photo is looked up by its position instead (a ~40 m box around the dot).
    const bbox = [at[0] - d, at[1] - d, at[0] + d, at[1] + d].map((v) => v.toFixed(6)).join(',');
    const r = await fetch(`https://graph.mapillary.com/images?bbox=${bbox}&limit=10&fields=id,thumb_1024_url,captured_at,creator,computed_geometry,geometry`, { headers: { Authorization: `OAuth ${token}` } });
    if (!r.ok) throw new Error(String(r.status));
    type Img = { id: string; thumb_1024_url?: string; captured_at?: number; creator?: { username?: string }; computed_geometry?: { coordinates: number[] }; geometry?: { coordinates: number[] } };
    const list = ((await r.json()) as { data?: Img[] }).data ?? [];
    const dist = (x: Img) => {
      const c = (x.computed_geometry ?? x.geometry)?.coordinates;
      return c ? Math.hypot(c[0] - at[0], c[1] - at[1]) : 1;
    };
    const j = list.filter((x) => x.thumb_1024_url).sort((p, q) => dist(p) - dist(q))[0];
    if (!j || !j.thumb_1024_url || !/^https:\/\//.test(j.thumb_1024_url) || !/^\d+$/.test(j.id)) throw new Error('no image');
    const who = j.creator?.username ? esc(j.creator.username) : 'unknown';
    const when = j.captured_at ? new Date(j.captured_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'date unknown';
    const link = `https://www.mapillary.com/app/?pKey=${j.id}`;
    pop.setHTML(
      `<img src="${esc(j.thumb_1024_url)}" alt="Street photo from Mapillary" style="width:320px;max-width:100%;border-radius:4px;display:block"/>` +
      `<p style="font-size:11px;margin-top:4px;color:#334155">Photo taken ${when} — not during this storm.</p>` +
      `<p style="font-size:11px;color:#475569">Image from <a href="${link}" target="_blank" rel="noopener" style="text-decoration:underline">Mapillary</a>, CC BY-SA 4.0, by ` +
      (j.creator?.username ? `<a href="https://www.mapillary.com/profile/${encodeURIComponent(j.creator.username)}" target="_blank" rel="noopener" style="text-decoration:underline">@${who}</a>` : who) + '</p>',
    );
  } catch {
    pop.setHTML('<p style="font-size:12px">Street photo could not be loaded (Mapillary may be busy, or the token is not valid).</p>');
  }
}

export default function StormMap(p: StormMapProps) {
  const el = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MlMap | null>(null);
  const filesPresent = useRef(new Map<string,Promise<boolean>>());
  const [ready, setReady] = useState(false);
  const live = useRef(p);
  useLayoutEffect(() => { live.current = p; });

  /* ---- create the map once ---- */
  useEffect(() => {
    if (!el.current) return;
    ensurePmtiles();
    const root = new URL(import.meta.env.BASE_URL, window.location.href).href;
    const dem = {
      type: 'raster-dem' as const,
      tiles: [root + 'data/terrain/{z}/{x}/{y}.png'],
      tileSize: 256,
      encoding: 'terrarium' as const,
      minzoom: 8,
      maxzoom: 13,
      bounds: [73.92278, 31.13576, 74.7219, 31.77423] as [number, number, number, number],
      attribution: 'GEM-15 © Google (CC-BY 4.0)',
    };
    const style: StyleSpecification = {
      version: 8,
      glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
      sources: {
        base: { type: 'raster', tiles: [...BASE.light], tileSize: 256, maxzoom: 18, attribution: BASE_ATTR.light },
        sat: { type: 'raster', tiles: [...BASE.satellite], tileSize: 256, maxzoom: 19, attribution: BASE_ATTR.satellite },
        dem: dem,
        demT: dem,
        district: { type: 'geojson', data: asset('data/boundary/lahore_district.geojson') },
        outside: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
        labels: { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, maxzoom: 16, attribution: 'Esri' },
      },
      layers: [
        { id: 'bg', type: 'background', paint: { 'background-color': '#efe7d6' } },
        { id: 'base', type: 'raster', source: 'base', layout: { visibility: 'none' }, paint: {} },
        { id: 'sat', type: 'raster', source: 'sat', layout: { visibility: 'none' }, paint: { 'raster-saturation': -0.1 } },
        {
          id: 'hill', type: 'hillshade', source: 'dem',
          paint: { 'hillshade-exaggeration': 0.3, 'hillshade-shadow-color': '#8a7a66', 'hillshade-highlight-color': '#fffaf0', 'hillshade-accent-color': '#a89880' },
        },
        // prominent boundary: soft red glow, white halo, solid red line
        { id: 'district-glow', type: 'line', source: 'district', paint: { 'line-color': '#ef4444', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 10, 15, 22], 'line-opacity': 0.25, 'line-blur': 6 } },
        { id: 'district-halo', type: 'line', source: 'district', paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 5.5, 15, 9], 'line-opacity': 0.95 } },
        { id: 'district-line', type: 'line', source: 'district', paint: { 'line-color': '#dc2626', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 3, 15, 5] } },
        { id: 'place-labels', type: 'raster', source: 'labels', layout: { visibility: 'none' }, paint: { 'raster-opacity': 0.9 } },
        { id: 'outside-mask', type: 'fill', source: 'outside', paint: { 'fill-color': '#eef0f3', 'fill-opacity': 1 } },
      ],
    };
    let m: MlMap;
    try {
      m = new MlMap({
        container: el.current,
        style,
        center: [74.36, 31.45],
        zoom: 9.75,
        minZoom: 8,
        // keep the view on Lahore District (bbox 74.00-74.65 E, 31.20-31.72 N, with a margin)
        maxBounds: [[73.2, 30.6], [75.5, 32.3]],
        pitch: 0,
        maxPitch: 80,
        attributionControl: { compact: true },
        canvasContextAttributes: { preserveDrawingBuffer: false },
        // a lighter pixel load keeps dragging smooth on ordinary laptops
        pixelRatio: Math.min(window.devicePixelRatio || 1, live.current.lowPower ? 1 : 1.5),
        fadeDuration: 0,
      });
    } catch (error) {
      if (!(error instanceof Error) || !/GPUInitialization|WebGL/i.test(error.name + error.message)) throw error;
      live.current.onUnavailable();
      return;
    }
    mapRef.current = m;
    // A driver reset can also happen after startup. Keep the current scenario
    // and viewport, and let React release the old map and all its listeners.
    const lost = () => live.current.onUnavailable();
    const surface = m.getCanvas();
    surface.addEventListener('webglcontextlost', lost);
    const resize = new ResizeObserver(() => m.resize());
    resize.observe(el.current);
    (window as unknown as { __lfsaStormMap?: MlMap }).__lfsaStormMap = m; // for debugging in the console
    m.on('load', () => {
      // keep the credits folded into the (i) button so they don't cover the map
      el.current?.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
      // the world with Lahore District cut out: hides every place outside the district
      void fetch(asset('data/boundary/lahore_district.geojson')).then((r) => r.json()).then((gj: FeatureCollection) => {
        if (mapRef.current !== m) return;
        const g0 = gj.features[0].geometry as { type: string; coordinates: number[][][] | number[][][][] };
        const holes = g0.type === 'Polygon' ? [(g0.coordinates as number[][][])[0]] : (g0.coordinates as number[][][][]).map((p) => p[0]);
        DISTRICT_RINGS = holes as [number, number][][];
        (m.getSource('outside') as GeoJSONSource | undefined)?.setData({
          type: 'Feature', properties: {},
          geometry: { type: 'Polygon', coordinates: [[[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]], ...holes.map((h) => [...h].reverse())] },
        });
        if (m.getLayer('mly-img')) {
          m.setFilter('mly-img', ['within', { type: 'Polygon', coordinates: holes }] as never);
          m.setFilter('mly-seq', ['within', { type: 'Polygon', coordinates: holes }] as never);
        }
      });
      setReady(true);
      live.current.onMap?.(m);
    });
    m.on('click', (e) => {
      if (live.current.onMapClick?.(e.lngLat.lng, e.lngLat.lat)) return;
      // a street-photo point takes the click before the water probe
      if (m.getLayer('mly-img')) {
        const box: [[number, number], [number, number]] = [[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]];
        // a dot gives its exact spot; a green line gives the clicked point on it
        const hit = m.queryRenderedFeatures(box, { layers: ['mly-img'] })[0] ?? m.queryRenderedFeatures(box, { layers: ['mly-seq'] })[0];
        const tok = live.current.mapillaryToken;
        if (hit && tok) {
          const g = hit.geometry as { type: string; coordinates: number[] };
          const at: [number, number] = g.type === 'Point' ? [g.coordinates[0], g.coordinates[1]] : [e.lngLat.lng, e.lngLat.lat];
          void showPhoto(m, at, tok, g.type === 'Point' ? 0.0002 : 0.0006);
          return;
        }
      }
      if (live.current.onPick) {
        const has = (ids: string[]) => ids.filter((id) => m.getLayer(id) && m.getLayoutProperty(id, 'visibility') !== 'none');
        const b = has(['buildings', 'roofs', 'buildings-flat', ...BAND_IDS]);
        const r = has(['roads-line', 'roads-case']);
        const kind = b.length && m.queryRenderedFeatures(e.point, { layers: b }).length ? 'building'
          : r.length && m.queryRenderedFeatures([[e.point.x - 3, e.point.y - 3], [e.point.x + 3, e.point.y + 3]], { layers: r }).length ? 'road' : 'open';
        if (live.current.onPick([e.lngLat.lng, e.lngLat.lat], kind)) return;
      }
      const txt = live.current.onProbe?.([e.lngLat.lng, e.lngLat.lat]);
      if (txt) new Popup({ closeButton: true, maxWidth: '260px' }).setLngLat(e.lngLat).setHTML(txt).addTo(m);
    });
    m.on('dblclick', (e) => {
      if (live.current.drawing) {
        e.preventDefault();
        live.current.onMapDblClick?.();
      }
    });
    return () => {
      surface.removeEventListener('webglcontextlost', lost);
      resize.disconnect();
      live.current.onMap?.(null);
      delete (window as unknown as { __lfsaStormMap?: MlMap }).__lfsaStormMap;
      m.remove();
      mapRef.current = null;
    };
  }, []);

  /* ---- basemap ---- */
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ready) return;
    m.setLayoutProperty('base', 'visibility', p.basemap === 'street' ? 'visible' : 'none');
    m.setLayoutProperty('sat', 'visibility', p.basemap === 'satellite' ? 'visible' : 'none');
    // the street map carries its own names; the other two get the transparent name layer
    m.setLayoutProperty('place-labels', 'visibility', 'none'); // no place names on the map (user request)
    const styled = p.basemap === 'styled' ? 'visible' : 'none';
    for (const id of ['greens', 'parks', 'roads-case', 'roads-line', 'roads-centre', 'roads-edge-l', 'roads-edge-r']) if (m.getLayer(id)) m.setLayoutProperty(id, 'visibility', styled);
    // soft late-morning sun from the south-west for the 3D city
    m.setLight({ anchor: 'map', color: '#fff3df', intensity: 0.42, position: [1.4, 215, 38] } as never);
  }, [p.basemap, ready]);

  /* ---- ground + 3D ---- */
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ready) return;
    m.setPixelRatio(Math.min(window.devicePixelRatio || 1, p.lowPower ? 1 : 1.5));
    m.setLayoutProperty('hill', 'visibility', p.ground ? 'visible' : 'none');
    // true vertical scale: the ground is never exaggerated
    m.setTerrain(p.terrain3d && !p.lowPower ? { source: 'demT', exaggeration: 1 } : null);
  }, [p.ground, p.terrain3d, p.lowPower, ready]);

  /* ---- water canvas ---- */
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ready) return;
    if (!p.canvas || !p.coordinates) {
      if (m.getLayer('water')) m.removeLayer('water');
      if (m.getSource('water')) m.removeSource('water');
      return;
    }
    const src = m.getSource('water') as unknown as { canvas?: HTMLCanvasElement; setCoordinates?: (c: unknown) => void } | undefined;
    if (src && src.canvas !== p.canvas) {
      m.removeLayer('water');
      m.removeSource('water');
    }
    if (m.getSource('water')) (m.getSource('water') as unknown as { setCoordinates: (c: unknown) => void }).setCoordinates(p.coordinates);
    if (!m.getSource('water')) {
      // animate:false — the texture is uploaded only when the picture changes (see below),
      // not on every frame, so panning stays smooth
      m.addSource('water', { type: 'canvas', canvas: p.canvas, coordinates: p.coordinates, animate: false } as never);
      m.addLayer(
        { id: 'water', type: 'raster', source: 'water', paint: { 'raster-opacity': 0.95, 'raster-resampling': 'linear', 'raster-fade-duration': 0 } },
      );
      restack(m);
    }
  }, [p.canvas, p.coordinates, ready]);

  /* ---- natural water, buildings, trees (each only if its file was built) ---- */
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ready) return;
    const root = new URL(import.meta.env.BASE_URL, window.location.href).href;
    const exists = (file: string) => {
      const known = filesPresent.current.get(file);
      if (known) return known;
      const check = fetch(asset(file),{method:'HEAD'}).then(r=>r.ok).catch(()=>false);
      filesPresent.current.set(file,check);
      void check.then(ok=>{if(!ok) filesPresent.current.delete(file);});
      return check;
    };
    // Probe optional assets concurrently instead of serialising a round trip
    // per layer. Add the layers in the same deterministic stacking order.
    const files = ['buildings','roofx','trees','roads','bridges','parks','greens'];
    const available = new Map(files.map(name => [name, exists('data/storm_layers/3d/'+name+'.pmtiles')]));
    let cancelled = false;
    void (async () => {
      if (!m.getSource('natwater') && (await exists('data/storm_layers/natural_water.geojson')) && !cancelled) {
        m.addSource('natwater', { type: 'geojson', data: asset('data/storm_layers/natural_water.geojson') });
        m.addLayer({ id: 'natwater-fill', type: 'fill', source: 'natwater', filter: ['in', ['geometry-type'], ['literal', ['Polygon', 'MultiPolygon']]], paint: { 'fill-color': '#2f8f9e', 'fill-opacity': 0.92, 'fill-outline-color': '#1f6f7c' } });
        m.addLayer({
          id: 'natwater-line', type: 'line', source: 'natwater', filter: ['in', ['geometry-type'], ['literal', ['LineString', 'MultiLineString']]],
          paint: { 'line-color': '#2f8f9e', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, ['match', ['get', 'kind'], 'river', 2.5, 'canal', 1.6, 1], 15, ['match', ['get', 'kind'], 'river', 14, 'canal', 7, 3]], 'line-opacity': 0.95 },
        });
      }
      if (cancelled) return;
      restack(m);
      const vis = live.current.naturalWater ? 'visible' : 'none';
      for (const id of ['natwater-fill', 'natwater-line']) if (m.getLayer(id)) m.setLayoutProperty(id, 'visibility', vis);

      if (cancelled) return;
      if (!m.getSource('bld') && (await available.get('buildings')) && !cancelled) {
        m.addSource('bld', { type: 'vector', url: `pmtiles://${root}data/storm_layers/3d/buildings.pmtiles`, attribution: 'Buildings: Overture Maps (Google Open Buildings, Microsoft, OpenStreetMap)' });
        const pick = (pal: string[]) => ['match', ['get', 'c'], 0, pal[0], 1, pal[1], 2, pal[2], 3, pal[3], pal[4]];
        const roof = pick(ROOFS);
        const wall = pick(WALLS);
        // Full-district view: the same footprints and colours drawn flat (light), under the water
        m.addLayer({
          id: 'buildings-flat', type: 'fill', source: 'bld', 'source-layer': 'buildings', minzoom: 7.5, maxzoom: 13.6,
          paint: { 'fill-color': roof as never, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 8, 1, 12.6, 0.95, 13.5, 0] as never },
        });
        // Close-up: full-detail 3D buildings fade in as you zoom
        m.addLayer({
          id: 'buildings', type: 'fill-extrusion', source: 'bld', 'source-layer': 'buildings', minzoom: 12.5,
          paint: {
            'fill-extrusion-color': wall,
            'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 12.5, 0, 13.5, H_EXPR],
            'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], 12.5, 0, 13.5, 0.96],
            'fill-extrusion-vertical-gradient': true,
          },
        } as never, 'district-line');
        // close-up: storeys with windows (replaces the plain blocks from BAND_FROM)
        addWindowImages(m);
        const band = (id: string, filter: unknown, base: unknown, top: unknown, pattern: boolean) =>
          m.addLayer({
            id, type: 'fill-extrusion', source: 'bld', 'source-layer': 'buildings', minzoom: BAND_FROM, filter,
            paint: {
              ...(pattern ? { 'fill-extrusion-pattern': winPattern() } : { 'fill-extrusion-color': wall }),
              'fill-extrusion-base': base, 'fill-extrusion-height': top,
              'fill-extrusion-vertical-gradient': false,
            },
          } as never, 'district-line');
        for (let k = 0; k < MAX_BANDS; k++) {
          const has = ['>', N_EXPR, k];
          band(`bwall-${k}`, has, k === 0 ? 0 : (k - 1) * STOREY + 2.3, k * STOREY + 1.0, false);
          band(`bwin-${k}`, has, k * STOREY + 1.0, k * STOREY + 2.3, true);
        }
        band('bupper', ['>', N_EXPR, MAX_BANDS], (MAX_BANDS - 1) * STOREY + 2.3, ['-', H_EXPR, 0.9], false);
        band('btop', true, ['-', H_EXPR, 0.9], H_EXPR, false);
        // a thin roof slab on top (from zoom 14.5, skipped on slow devices)
        m.addLayer({
          id: 'roofs', type: 'fill-extrusion', source: 'bld', 'source-layer': 'buildings', minzoom: 14.5,
          paint: {
            'fill-extrusion-color': roof,
            'fill-extrusion-base': H_EXPR,
            'fill-extrusion-height': ['+', H_EXPR, 0.3],
            'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], 14.5, 0, 15, 1],
            'fill-extrusion-vertical-gradient': false,
          },
        } as never, 'district-line');
      }
      if (cancelled) return;
      if (!m.getSource('roofx') && (await available.get('roofx')) && !cancelled) {
        // Lahore roof-tops: stair rooms (mumty) and water tanks — placed by a rule, not mapped
        m.addSource('roofx', { type: 'vector', url: `pmtiles://${root}data/storm_layers/3d/roofx.pmtiles` });
        m.addLayer({
          id: 'roof-extras', type: 'fill-extrusion', source: 'roofx', 'source-layer': 'roofx', minzoom: BAND_FROM,
          paint: {
            'fill-extrusion-color': ['match', ['get', 'k'], 'm', ['match', ['get', 'c'], 0, WALLS[0], 1, WALLS[1], 2, WALLS[2], 3, WALLS[3], WALLS[4]], ['match', ['%', ['get', 'c'], 3], 0, '#2b2b2b', 1, '#ececec', '#2f6fb0']],
            'fill-extrusion-base': ['get', 'b'], 'fill-extrusion-height': ['get', 't'], 'fill-extrusion-opacity': 1,
          },
        } as never, 'district-line');
      }
      if (cancelled) return;
      if (!m.getSource('trees') && (await available.get('trees')) && !cancelled) {
        m.addSource('trees', { type: 'vector', url: `pmtiles://${root}data/storm_layers/3d/trees.pmtiles`, attribution: 'Trees: ESA WorldCover 2021, OpenStreetMap' });
        const green = ['match', ['get', 'g'], 0, GREENS[0], 1, GREENS[1], 2, GREENS[2], GREENS[3]];
        const fade = ['interpolate', ['linear'], ['zoom'], 14, 0, 14.6, 1];
        // crown: lumps of green
        m.addLayer({
          id: 'trees', type: 'fill-extrusion', source: 'trees', 'source-layer': 'trees', minzoom: 14, filter: ['==', ['get', 'p'], 'c'],
          paint: { 'fill-extrusion-color': green, 'fill-extrusion-base': ['get', 'b'], 'fill-extrusion-height': ['get', 't'], 'fill-extrusion-opacity': fade, 'fill-extrusion-vertical-gradient': true },
        } as never, 'district-line');
        // wood: the trunk and the branches under the crown
        m.addLayer({
          id: 'tree-trunks', type: 'fill-extrusion', source: 'trees', 'source-layer': 'trees', minzoom: 15, filter: ['match', ['get', 'p'], ['t', 'w'], true, false],
          paint: { 'fill-extrusion-color': ['match', ['get', 'p'], 'w', '#5b3a1e', '#6e4a2a'], 'fill-extrusion-base': ['get', 'b'], 'fill-extrusion-height': ['get', 't'], 'fill-extrusion-opacity': 1, 'fill-extrusion-vertical-gradient': true },
        } as never, 'district-line');
      }
      if (cancelled) return;
      if (!m.getSource('roads') && (await available.get('roads')) && !cancelled) {
        m.addSource('roads', { type: 'vector', url: `pmtiles://${root}data/storm_layers/3d/roads.pmtiles` });
        // Roads: clean white lines in the district view; close up they become real-width asphalt
        // with a light kerb, white lane markings and darker underpasses (Sheffield-style).
        const ROAD_M = ['match', ['get', 'hw'], ['motorway', 'trunk'], 21, 'primary', 15, 'secondary', 11.5, 'tertiary', 9,
          ['motorway_link', 'trunk_link', 'primary_link'], 7.5, ['secondary_link', 'tertiary_link'], 6.5, ['service', 'living_street'], 4.2, 6];
        const widthM = ['case', ['has', 'ln'], ['+', ['*', ['get', 'ln'], 3.4], 1], ROAD_M];
        const MPP20 = 133470 / 2 ** 20; // metres per pixel at zoom 20, Lahore
        const real = (extra: number, z: number) => ['/', ['+', widthM, extra], MPP20 * 2 ** (20 - z)];
        const w = () => ['interpolate', ['exponential', 2], ['zoom'], 9, ['match', ['get', 'hw'], ['motorway', 'trunk'], 1.8, ['primary', 'secondary'], 1.1, 0.55], 14, ['match', ['get', 'hw'], ['motorway', 'trunk'], 7, ['primary', 'secondary'], 5, 2.5], 15.5, real(0, 15.5), 20, real(0, 20)];
        // decks replace the flat road on flyovers when zoomed in (if the bridge tiles are there)
        const notBridge = ['!', ['==', ['get', 'br'], 1]];
        const asphalt = ['case', ['==', ['get', 'tn'], 1], '#5d6066', '#8b8e93'];
        m.addLayer({ id: 'roads-case', type: 'line', source: 'roads', 'source-layer': 'roads', layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': ['interpolate', ['linear'], ['zoom'], 12, '#b9ab90', 14, '#d6cfc0'] as never, 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 9, ['match', ['get', 'hw'], ['motorway', 'trunk'], 3.2, ['primary', 'secondary'], 2, 1], 14, ['match', ['get', 'hw'], ['motorway', 'trunk'], 9, ['primary', 'secondary'], 7, 4], 15.5, real(3, 15.5), 20, real(3, 20)] as never } });
        m.addLayer({ id: 'roads-line', type: 'line', source: 'roads', 'source-layer': 'roads', layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': ['interpolate', ['linear'], ['zoom'], 11.5, '#fdfbf6', 13.5, asphalt] as never, 'line-width': w() as never } });
        // one simple white dashed centre line on every road wider than a lane each way (zoom 15+)
        m.addLayer({ id: 'roads-centre', type: 'line', source: 'roads', 'source-layer': 'roads', minzoom: 15,
          filter: ['all', ['>=', widthM, 6], ['!', ['match', ['get', 'hw'], ['service', 'living_street'], true, false]]] as never,
          layout: { 'line-cap': 'butt' },
          paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 15, 1, 17, 1.8, 19, 3.2, 21, 6] as never, 'line-dasharray': [4, 3], 'line-opacity': 0.95 } });
        void notBridge;
        // invisible: only there so road geometry can be read for the people & vehicles layer
        m.addLayer({ id: 'roads-q', type: 'line', source: 'roads', 'source-layer': 'roads', minzoom: 14, paint: { 'line-opacity': 0 } });
      }
      if (cancelled) return;
      if (!m.getSource('bridges') && (await available.get('bridges')) && !cancelled) {
        // flyovers and bridges (OSM bridge=yes): concrete decks with an asphalt top, railings and piers
        m.addSource('bridges', { type: 'vector', url: `pmtiles://${root}data/storm_layers/3d/bridges.pmtiles`, attribution: 'Roads and bridges: OpenStreetMap' });
        const bl = (id: string, k: string, color: string, base: unknown, top: unknown, minzoom = 14) =>
          m.addLayer({ id, type: 'fill-extrusion', source: 'bridges', 'source-layer': 'bridges', minzoom, filter: ['==', ['get', 'k'], k],
            paint: { 'fill-extrusion-color': color, 'fill-extrusion-base': base, 'fill-extrusion-height': top, 'fill-extrusion-opacity': 1, 'fill-extrusion-vertical-gradient': true } } as never, 'district-line');
        bl('bridge-piers', 'p', '#8e8980', 0, ['get', 't'], 15);
        bl('bridge-deck', 'd', '#c9c2b5', ['get', 'b'], ['-', ['get', 't'], 0.12]);
        bl('bridge-top', 'd', '#515960', ['-', ['get', 't'], 0.12], ['get', 't']);
        bl('bridge-edge', 'r', '#b89445', ['get','b'], ['+', ['get','b'],0.18], 15);
        bl('bridge-rail', 'r', '#f0e6cb', ['get', 'b'], ['get', 't'], 15);
        // hide the flat road under a deck once the decks show
        for (const id of ['roads-case', 'roads-line', 'roads-centre', 'roads-edge-l', 'roads-edge-r'])
          if (m.getLayer(id)) {
            const f0 = m.getFilter(id);
            const nb = ['any', ['<', ['zoom'], 14], ['!', ['==', ['get', 'br'], 1]]];
            m.setFilter(id, (f0 ? ['all', f0, nb] : nb) as never);
          }
      }
      if (cancelled) return;
      if (!m.getSource('parks') && (await available.get('parks')) && !cancelled) {
        m.addSource('parks', { type: 'vector', url: `pmtiles://${root}data/storm_layers/3d/parks.pmtiles`, attribution: 'Parks: OpenStreetMap' });
        m.addLayer({ id: 'parks', type: 'fill', source: 'parks', 'source-layer': 'parks', paint: { 'fill-color': '#bfe39a', 'fill-opacity': 0.9 } });
      }
      if (cancelled) return;
      if (!m.getSource('greens') && (await available.get('greens')) && !cancelled) {
        m.addSource('greens', { type: 'vector', url: `pmtiles://${root}data/storm_layers/3d/greens.pmtiles`, attribution: 'Green cover: ESA WorldCover 2021' });
        m.addLayer({ id: 'greens', type: 'fill', source: 'greens', 'source-layer': 'greens', paint: { 'fill-color': '#d3ebb5', 'fill-opacity': 0.9 } });
      }
      if (cancelled) return;
      const styled = live.current.basemap === 'styled' ? 'visible' : 'none';
      for (const id of ['greens', 'parks', 'roads-case', 'roads-line', 'roads-centre', 'roads-edge-l', 'roads-edge-r']) if (m.getLayer(id)) m.setLayoutProperty(id, 'visibility', styled);
      for (const id of ['bridge-piers', 'bridge-deck', 'bridge-top', 'bridge-rail', 'bridge-edge']) if (m.getLayer(id)) m.setLayoutProperty(id, 'visibility', live.current.buildings ? 'visible' : 'none');
      if (m.getLayer('roofs')) m.setLayoutProperty('roofs', 'visibility', live.current.lowPower ? 'none' : 'visible');
      // light detail: plain blocks all the way in, no window bands or roof-tops
      const bOn = live.current.buildings;
      if (m.getLayer('buildings')) m.setLayerZoomRange('buildings', 12.5, live.current.lowPower ? 24 : BAND_FROM);
      for (const id of [...BAND_IDS, 'roof-extras']) if (m.getLayer(id)) m.setLayoutProperty(id, 'visibility', bOn && !live.current.lowPower ? 'visible' : 'none');
      if (m.getLayer('tree-trunks')) m.setLayoutProperty('tree-trunks', 'visibility', live.current.lowPower ? 'none' : 'visible');
      for (const id of ['buildings', 'buildings-flat', 'trees']) if (m.getLayer(id)) m.setLayoutProperty(id, 'visibility', live.current.buildings ? 'visible' : 'none');
      restack(m);
    })();
    return () => { cancelled = true; };
  }, [p.naturalWater, p.buildings, p.lowPower, ready]);

  /* ---- illustrative people & vehicles ---- */
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ready) return;
    const src = m.getSource('agents') as GeoJSONSource | undefined;
    const data = p.agents ?? { type: 'FeatureCollection', features: [] };
    if (!src) {
      m.addSource('agents', { type: 'geojson', data });
      m.addLayer({
        id: 'agents', type: 'fill-extrusion', source: 'agents', minzoom: 14.5,
        paint: { 'fill-extrusion-color': ['get', 'col'], 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-base': ['get', 'b'], 'fill-extrusion-opacity': 1 },
      } as never);
      restack(m);
    } else src.setData(data);
  }, [p.agents, ready]);

  /* ---- Mapillary street photos (only with a client token) ---- */
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ready) return;
    const tok = p.mapillaryToken;
    if (!tok) return;
    if (!m.getSource('mly')) {
      m.addSource('mly', {
        type: 'vector',
        tiles: [`https://tiles.mapillary.com/maps/vtp/mly1_public/2/{z}/{x}/{y}?access_token=${encodeURIComponent(tok)}`],
        minzoom: 6,
        maxzoom: 14,
        attribution: 'Street photos: <a href="https://www.mapillary.com" target="_blank" rel="noopener">Mapillary</a> contributors (CC BY-SA 4.0)',
      });
      const within = DISTRICT_RINGS.length ? (['within', { type: 'Polygon', coordinates: DISTRICT_RINGS }] as never) : undefined;
      m.addLayer({ id: 'mly-seq', type: 'line', source: 'mly', 'source-layer': 'sequence', minzoom: 12, ...(within ? { filter: within } : {}), paint: { 'line-color': '#05cb63', 'line-width': 2, 'line-opacity': 0.8 } });
      m.addLayer({ id: 'mly-img', type: 'circle', source: 'mly', 'source-layer': 'image', minzoom: 14, ...(within ? { filter: within } : {}), paint: { 'circle-color': '#05cb63', 'circle-radius': 4.5, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.2 } });
      restack(m);
      const enter = () => (m.getCanvas().style.cursor = 'pointer');
      const leave = () => (m.getCanvas().style.cursor = '');
      for (const id of ['mly-img', 'mly-seq']) {
        m.on('mouseenter', id, enter);
        m.on('mouseleave', id, leave);
      }
    }
    for (const id of ['mly-seq', 'mly-img']) m.setLayoutProperty(id, 'visibility', p.streetPhotos ? 'visible' : 'none');
  }, [p.mapillaryToken, p.streetPhotos, ready]);

  /* ---- camera (story steps) ---- */
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ready || !p.camera) return;
    m.flyTo({ ...p.camera, duration: p.camera.duration ?? (live.current.lowPower ? 400 : 1000), essential: false });
  }, [p.camera, ready]);

  /* ---- labels ---- */
  const markers = useRef(new Map<string, Marker>());
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ready) return;
    const keep = new Set(p.labels.map((l) => l.id));
    for (const [id, mk] of markers.current) if (!keep.has(id)) { mk.remove(); markers.current.delete(id); }
    for (const l of p.labels) {
      let mk = markers.current.get(l.id);
      if (!mk) {
        const div = document.createElement('div');
        mk = new Marker({ element: div, anchor: 'bottom' }).setLngLat(l.lngLat).addTo(m);
        markers.current.set(l.id, mk);
      }
      mk.setLngLat(l.lngLat);
      const div = mk.getElement();
      if (l.tone === 'callout') {
        // a small dark card on a leader line, pointing at the place
        div.className = 'pointer-events-none flex flex-col items-center';
        div.innerHTML = `<span style="background:rgba(15,23,42,.86);color:#fff;font-size:11px;line-height:1.25;padding:4px 8px;border-radius:6px;box-shadow:0 2px 6px rgba(0,0,0,.25);white-space:nowrap">${l.text}</span><span style="width:1px;height:22px;background:rgba(255,255,255,.9)"></span><span style="width:7px;height:7px;border-radius:9px;background:#fbbf24;border:1.5px solid #fff"></span>`;
        continue;
      }
      div.className =
        l.tone === 'red'
          ? 'pointer-events-none flex flex-col items-center'
          : 'pointer-events-none rounded-full border border-amber-300 bg-slate-900/85 px-2.5 py-0.5 text-xs font-medium text-white shadow';
      div.innerHTML =
        l.tone === 'red'
          ? `<span class="rounded bg-white/90 px-1 text-[10px] text-slate-800 shadow">${l.text}</span><span class="mt-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-red-500 shadow"></span>`
          : l.text;
    }
  }, [p.labels, ready]);

  /* ---- upload the canvas when its pixels change ---- */
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ready) return;
    const src = m.getSource('water') as unknown as { play?: () => void; pause?: () => void } | undefined;
    if (src?.play && src.pause) {
      // MapLibre 6 pause() prepares the current pixels synchronously. Leaving
      // this playing makes the GPU upload 16 MB every display refresh.
      src.play();
      src.pause();
    }
    // In 3D (terrain on) MapLibre caches the ground layers as textures and only redraws them
    // when a source's revision changes; a canvas source never changes it, so bump it here.
    try {
      const st = (m as unknown as { style?: { tileManagers?: Record<string, { getState?: () => { revision: number } }> } }).style;
      const state = st?.tileManagers?.water?.getState?.();
      if (state) state.revision++;
    } catch {
      /* older/newer MapLibre: falls back to redrawing when the camera moves */
    }
    m.triggerRepaint();
  }, [p.canvas, p.canvasVersion, ready]);

  /* ---- keep the map centred in the space the panels leave free ---- */
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ready || !p.padding) return;
    m.setPadding(p.padding);
  }, [p.padding?.top, p.padding?.bottom, p.padding?.left, p.padding?.right, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---- drawing a rain area ---- */
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ready) return;
    if (p.drawing) m.doubleClickZoom?.disable();
    else m.doubleClickZoom?.enable();
    m.getCanvas().style.cursor = p.drawing ? 'crosshair' : '';
  }, [p.drawing, ready]);
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ready) return;
    const data = p.shapes ?? { type: 'FeatureCollection', features: [] };
    const src = m.getSource('user') as GeoJSONSource | undefined;
    if (src) { src.setData(data); return; }
    m.addSource('user', { type: 'geojson', data });
    m.addLayer({ id: 'user-fill', type: 'fill', source: 'user', filter: ['==', ['get', 'kind'], 'area'], paint: { 'fill-color': '#0ea5e9', 'fill-opacity': 0.08 } });
    m.addLayer({ id: 'user-line', type: 'line', source: 'user', filter: ['in', ['get', 'kind'], ['literal', ['area', 'path']]], paint: { 'line-color': '#0369a1', 'line-width': 2.5, 'line-dasharray': [2, 1] } });
    m.addLayer({ id: 'user-vertex', type: 'circle', source: 'user', filter: ['==', ['get', 'kind'], 'vertex'], paint: { 'circle-radius': 5, 'circle-color': '#ffffff', 'circle-stroke-color': '#0369a1', 'circle-stroke-width': 2 } });
    m.addLayer({ id: 'user-pond', type: 'circle', source: 'user', filter: ['==', ['get', 'kind'], 'pond'], paint: { 'circle-radius': 11, 'circle-color': '#1e3a8a', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2 } });
    m.addLayer({ id: 'user-pond-label', type: 'symbol', source: 'user', filter: ['==', ['get', 'kind'], 'pond'], layout: { 'text-field': ['to-string', ['get', 'rank']], 'text-size': 12, 'text-font': ['Open Sans Bold'], 'text-allow-overlap': true }, paint: { 'text-color': '#ffffff' } });
    restack(m);
  }, [p.shapes, ready]);

  return <div ref={el} className="absolute inset-0" />;
}

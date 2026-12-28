import { readFileSync } from 'node:fs';
import type { FeatureCollection, LineString, Polygon } from 'geojson';

// Read the same source data as the offline model at build time. Ship only the
// two paths and grid parameters used by the interactive solver.
const read = (path: string) => JSON.parse(readFileSync(`public/data/${path}`, 'utf8'));
const river: FeatureCollection<LineString | Polygon> = read('river/ravi.geojson');
const line = river.features.find(f => f.geometry.type === 'LineString')?.geometry;
const area = river.features.find(f => f.geometry.type === 'Polygon')?.geometry;
if (line?.type !== 'LineString' || line.coordinates.length < 2 ||
    area?.type !== 'Polygon' || !area.coordinates[0] || area.coordinates[0].length < 4) {
  throw new Error('Ravi data must include an upstream-first centreline and a channel polygon.');
}
const { maxzoom, bounds, datum_offset_m } = read('terrain/terrain.json');
if (!Number.isInteger(maxzoom) || !Number.isFinite(datum_offset_m) ||
    !Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite)) {
  throw new Error('Invalid GEM-15 terrain grid metadata.');
}

export const modelInputs = {
  __MODEL_INPUTS__: JSON.stringify({
    ravi: { line: line.coordinates, area: area.coordinates[0] },
    terrainMeta: { maxzoom, bounds, datum_offset_m },
  }),
};

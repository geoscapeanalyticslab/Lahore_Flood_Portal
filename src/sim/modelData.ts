import type { TerrainMeta } from '../lib/types';
import type { Ring } from './grid';

// Supplied by Vite in development, tests and production. Neither map renderer
// needs a second network request to select a bank or plan the terrain grid.
declare const __MODEL_INPUTS__: {
  ravi: { line: Ring; area: Ring };
  terrainMeta: Pick<TerrainMeta, 'maxzoom' | 'bounds' | 'datum_offset_m'>;
};
export const { ravi, terrainMeta } = __MODEL_INPUTS__;

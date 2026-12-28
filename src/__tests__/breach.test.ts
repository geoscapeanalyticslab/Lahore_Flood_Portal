import { readFileSync } from 'node:fs';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bankCells } from '../sim/bank';
import { loadElevation, pointInRing, type Domain } from '../sim/grid';
import { ravi, terrainMeta } from '../sim/modelData';
import { useRainTest } from '../sim/useRainTest';

afterEach(() => vi.unstubAllGlobals());

describe('Ravi breach inputs', () => {
  it('ships the mapped shoreline, centreline and terrain settings from the source files', () => {
    const source = JSON.parse(readFileSync('public/data/river/ravi.geojson', 'utf8'));
    expect(ravi.line).toEqual(source.features[0].geometry.coordinates);
    expect(ravi.area).toEqual(source.features[1].geometry.coordinates[0]);
    expect(JSON.parse(readFileSync('public/data/terrain/terrain.json', 'utf8'))).toMatchObject(terrainMeta);
  });

  it('can draw a 223 m breach and reach either bank without any JSON downloads', () => {
    const fetch = vi.fn().mockRejectedValue(new Error('Network unavailable'));
    vi.stubGlobal('fetch', fetch);
    const { result, unmount } = renderHook(() => useRainTest('test-district.geojson'));
    act(() => result.current.startPicking());
    act(() => result.current.pickCorner(74.2812, 31.5963));
    act(() => result.current.pickCorner(74.2828, 31.5943));
    const { check, breach, breachRect } = result.current;
    expect(check.ok).toBe(true);
    expect(check.message).toBeNull();
    expect(check.plan?.z).toBe(13);
    expect(fetch.mock.calls.some(([url]) => /ravi\.geojson|terrain\.json/.test(url))).toBe(false);
    const d = check.plan!;
    for (const side of ['auto', 'left', 'right'] as const) {
      const out = bankCells(d, new Float32Array(d.nx * d.ny), ravi, breach!, breachRect, side);
      expect(out.side).toBe(side === 'left' ? 'Left' : 'Right');
      expect(pointInRing(...out.location, ravi.area)).toBe(false);
      expect(out.cells.length).toBeGreaterThan(0);
    }
    act(() => result.current.setBreach(74.325, 31.46));
    expect(result.current.check.ok).toBe(false);
    expect(result.current.check.message).toContain('from the Ravi');
    unmount();
  });

  it('retries a missing tile once and rejects an incomplete simulation grid', async () => {
    const urls: string[] = [];
    vi.stubGlobal('Image', class {
      onerror!: () => void;
      set src(url: string) { urls.push(url); this.onerror(); }
    });
    const d: Domain = { z: 13, nx: 1, ny: 1, dx: 16, px0: 5786 * 256, py0: 3337 * 256, coordinates: [] };
    await expect(loadElevation(d, { requireComplete: true })).rejects.toThrow('terrain tiles');
    expect(urls).toHaveLength(2);
    expect(urls[1]).toBe(urls[0] + '?retry=1');
  });
});

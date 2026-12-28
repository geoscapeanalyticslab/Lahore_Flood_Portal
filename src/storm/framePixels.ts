/** Unpack the model PNG, preserving centimetres even below the 3 cm display threshold. */
export function unpack({data, width, height}: ImageData, peak: boolean) {
  const n = width * height;
  const depthCm = new Uint16Array(n);
  const speed = new Uint8Array(peak ? 0 : n);
  let count = 0;
  for (let k = 0; k < n; k++) {
    const code = data[4*k];
    if (!code) continue;
    depthCm[k] = code <= 200 ? code : 200 + (code - 200) * 10;
    if (!peak) speed[k] = data[4*k+1];
    if (code >= 3) count++;
  }
  // Only cells visible in at least one endpoint can be visible in a linear blend.
  const visible = new Uint32Array(peak ? 0 : count);
  if (visible.length) {
    for (let k = 0, i = 0; k < n; k++) if (depthCm[k] >= 3) visible[i++] = k;
  }
  return { depthCm, speed, visible, width, height };
}

export type Frame = ReturnType<typeof unpack>;
export interface DecodeRequest { id: number; blob: Blob; peak: boolean }

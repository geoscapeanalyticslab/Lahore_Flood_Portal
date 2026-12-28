/// <reference lib="webworker" />
import { unpack, type DecodeRequest } from './framePixels';

const worker = self as unknown as DedicatedWorkerGlobalScope;
let canvas: OffscreenCanvas;
worker.onmessage = async ({data:{id,blob,peak}}:MessageEvent<DecodeRequest>) => {
  let image: ImageBitmap | undefined;
  try {
    image = await createImageBitmap(blob, {colorSpaceConversion:'none'});
    const {width,height} = image;
    if (canvas?.width !== width || canvas.height !== height) canvas = new OffscreenCanvas(width,height);
    const ctx = canvas.getContext('2d',{willReadFrequently:true})!;
    ctx.drawImage(image,0,0);
    const frame = unpack(ctx.getImageData(0,0,width,height),peak);
    worker.postMessage({id,frame}, [frame.depthCm.buffer,frame.speed.buffer,frame.visible.buffer]);
  } catch {
    // A partial OffscreenCanvas implementation can still use the main thread decoder.
    worker.postMessage({id});
  } finally { image?.close(); }
};

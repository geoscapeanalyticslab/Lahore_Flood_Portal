/* Camera video panel. With a stream URL (set `stream_url` for the camera in
 * public/data/fis/demo.json, or below in CAMERA_STREAMS) it plays the live stream:
 * an .mp4/.webm/.m3u8 link plays in a <video>, any other https link (a player page)
 * opens in an <iframe>. Without one it shows a drawn "Demo Feed". */
import { useEffect, useRef } from 'react';
import type { Camera } from './data';

/** Optional: live stream URLs by camera id, e.g. { 'CAM-01': 'https://…/index.m3u8' } */
export const CAMERA_STREAMS: Record<string, string> = {};

function DemoFeed({ cam, depth, raining }: { cam: Camera; depth: number; raining: boolean }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const st = useRef({ depth, raining });
  st.current = { depth, raining };
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const g = cv.getContext('2d');
    if (!g) return;
    const W = (cv.width = 640), H = (cv.height = 360);
    let raf = 0;
    let seed = cam.id.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
    const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    const blds = Array.from({ length: 9 }, (_, i) => ({ x: i * 78 - 20 + rnd() * 20, w: 60 + rnd() * 40, h: 90 + rnd() * 110, c: ['#c9a27e', '#b9b2a6', '#d9c8a9', '#a88d74', '#cfc1ad'][i % 5] }));
    const drops = Array.from({ length: 260 }, () => ({ x: rnd() * W, y: rnd() * H, v: 9 + rnd() * 8 }));
    const cars = Array.from({ length: 4 }, (_, i) => ({ x: rnd() * W, v: (i % 2 ? -1 : 1) * (0.8 + rnd()), y: i % 2 ? 268 : 292, c: ['#e74c3c', '#ecf0f1', '#2b6cb0', '#f1c40f'][i] }));
    const draw = (now: number) => {
      const { depth: d, raining: r } = st.current;
      // sky and buildings
      const sky = g.createLinearGradient(0, 0, 0, 200);
      sky.addColorStop(0, r ? '#5b6573' : '#8fb3d1'); sky.addColorStop(1, r ? '#8a929c' : '#d8e6f0');
      g.fillStyle = sky; g.fillRect(0, 0, W, H);
      for (const b of blds) {
        g.fillStyle = b.c; g.fillRect(b.x, 250 - b.h, b.w, b.h);
        g.fillStyle = 'rgba(40,55,70,.55)';
        for (let yy = 250 - b.h + 12; yy < 240; yy += 22) for (let xx = b.x + 8; xx < b.x + b.w - 12; xx += 16) g.fillRect(xx, yy, 8, 10);
      }
      // road in perspective
      g.fillStyle = '#5d6168'; g.beginPath(); g.moveTo(0, 250); g.lineTo(W, 250); g.lineTo(W, H); g.lineTo(0, H); g.fill();
      g.strokeStyle = '#e5e7eb'; g.setLineDash([22, 18]); g.lineWidth = 3; g.beginPath(); g.moveTo(0, 282); g.lineTo(W, 282); g.stroke(); g.setLineDash([]);
      for (const c of cars) {
        c.x = (c.x + c.v * (d > 0.3 ? 0.25 : 1) + W + 80) % (W + 80) - 40;
        g.fillStyle = c.c; g.fillRect(c.x, c.y - 14, 46, 16); g.fillRect(c.x + 9, c.y - 24, 26, 11);
        g.fillStyle = '#111'; g.beginPath(); g.arc(c.x + 10, c.y + 2, 5, 0, 7); g.arc(c.x + 36, c.y + 2, 5, 0, 7); g.fill();
      }
      // water: rises with the depth at this spot (0.6 m ≈ a car wheel arch)
      if (d > 0.01) {
        const top = H - 64 - Math.min(1.2, d) * 90;
        const wg = g.createLinearGradient(0, top, 0, H);
        wg.addColorStop(0, 'rgba(120,105,80,.80)'); wg.addColorStop(1, 'rgba(70,60,45,.92)');
        g.fillStyle = wg; g.beginPath(); g.moveTo(0, top);
        for (let x = 0; x <= W; x += 16) g.lineTo(x, top + Math.sin(x / 40 + now / 500) * 2.5);
        g.lineTo(W, H); g.lineTo(0, H); g.fill();
      }
      if (r) {
        g.strokeStyle = 'rgba(220,230,240,.55)'; g.lineWidth = 1.2; g.beginPath();
        for (const p of drops) { p.y += p.v; p.x -= 1.5; if (p.y > H) { p.y = -10; p.x = rnd() * W; } g.moveTo(p.x, p.y); g.lineTo(p.x - 2, p.y + 10); }
        g.stroke();
      }
      // camera overlay
      g.fillStyle = 'rgba(0,0,0,.08)'; for (let y = 0; y < H; y += 3) g.fillRect(0, y, W, 1);
      g.font = '600 15px ui-monospace, monospace'; g.fillStyle = '#fff'; g.shadowColor = '#000'; g.shadowBlur = 4;
      const ts = new Date().toLocaleString('en-GB', { hour12: false });
      g.fillText(`${cam.id}  ${cam.name.toUpperCase()}`, 14, 24); g.fillText(ts, W - 190, 24);
      g.fillStyle = '#fbbf24'; g.fillText('DEMO FEED — not a real camera', 14, H - 14);
      g.fillStyle = (now / 600) % 2 < 1 ? '#ef4444' : 'transparent'; g.beginPath(); g.arc(W - 22, H - 19, 6, 0, 7); g.fill();
      g.shadowBlur = 0;
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [cam.id, cam.name]);
  return <canvas ref={ref} className="aspect-video w-full rounded-md bg-black" aria-label={`Demo feed for ${cam.name}`} />;
}

export default function CameraPanel({ cam, depth, raining, ucName, onClose }: { cam: Camera; depth: number | null; raining: boolean; ucName?: string; onClose: () => void }) {
  const url = CAMERA_STREAMS[cam.id] || cam.stream_url;
  const isVideo = /\.(mp4|webm|m3u8)(\?|$)/i.test(url);
  const online = cam.status === 'Online';
  return (
    <div className="fis-card overflow-hidden">
      <div className="flex items-center justify-between px-3 py-2">
        <p className="font-semibold text-slate-900">{cam.name}</p>
        <button onClick={onClose} aria-label="Close camera" className="text-slate-500 hover:text-slate-900">✕</button>
      </div>
      <div className="relative px-3">
        {!online ? (
          <div className="flex aspect-video w-full flex-col items-center justify-center rounded-md bg-black text-slate-400"><span className="text-2xl">⦸</span><span className="text-[12px]">Camera offline — no signal</span></div>
        ) : url ? (
          isVideo ? <video src={url} autoPlay muted playsInline controls className="aspect-video w-full rounded-md bg-black" /> : <iframe src={url} title={cam.name} className="aspect-video w-full rounded-md bg-black" allow="autoplay; fullscreen" />
        ) : (
          <DemoFeed cam={cam} depth={depth ?? 0} raining={raining} />
        )}
        <span className={`absolute left-5 top-2 rounded px-1.5 py-0.5 text-[10px] font-semibold ${online ? 'bg-green-600 text-white' : 'bg-slate-600 text-white'}`}>{online ? (url ? '● LIVE' : '● Demo Feed') : 'Offline'}</span>
      </div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 px-3 py-2 text-[11px]">
        <dt className="text-slate-500">Status</dt><dd className={online ? 'text-green-600' : 'text-slate-500'}>{cam.status}</dd>
        <dt className="text-slate-500">Location</dt><dd>{cam.lat.toFixed(4)}, {cam.lon.toFixed(4)}</dd>
        <dt className="text-slate-500">Union Council</dt><dd>{ucName ?? cam.uc ?? '—'}</dd>
        <dt className="text-slate-500">Water depth</dt><dd>{depth == null ? 'No depth sensor' : `${depth.toFixed(2)} m`}</dd>
        <dt className="text-slate-500">Time</dt><dd>{new Date().toLocaleTimeString('en-GB', { hour12: false })}</dd>
        <dt className="text-slate-500">Stream</dt><dd>{url ? 'Live stream connected' : 'Not connected (demo)'}</dd>
      </dl>
    </div>
  );
}

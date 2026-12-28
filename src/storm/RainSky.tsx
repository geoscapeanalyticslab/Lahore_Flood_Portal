import { useEffect, useLayoutEffect, useRef } from 'react';

const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Falling rain over the whole map, as dense as the storm's current intensity,
 * plus an occasional lightning flash in heavy rain when `lightning` is on.
 * Decoration only: the water on the map comes from the simulation.
 */
export default function RainSky({ rateMmH, animate, lightning, wetness = 0, lowPower = false }: { animate:boolean; rateMmH: number; lightning: boolean; wetness?: number; lowPower?: boolean }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const flash = useRef<HTMLDivElement | null>(null);
  const live = useRef({ rateMmH, lightning, lowPower });
  useLayoutEffect(() => { live.current = { rateMmH, lightning, lowPower }; });

  const raining = animate && rateMmH > 0;
  useEffect(() => {
    const c = ref.current;
    if (!raining || !c || reduced()) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    type Drop = { x: number; y: number; l: number; v: number };
    const drops: Drop[] = [];
    let raf = 0;
    let last = performance.now();
    let nextFlash = performance.now() + 4000;
    const tick = (now: number) => {
      if (live.current.lowPower && now-last < 30) {
        raf = requestAnimationFrame(tick);
        return;
      }
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const w = c.parentElement?.clientWidth ?? 0, h = c.parentElement?.clientHeight ?? 0;
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      const { rateMmH: r, lightning: lt } = live.current;
      // the same intensity everywhere: the design storms are uniform over the district
      const want = Math.round(Math.min(900, r <= 0 ? 0 : 40 + r * 9) * (w * h) / (1400 * 800) * (live.current.lowPower ? 0.5 : 1));
      while (drops.length < want) {
        const depth = Math.random();
        drops.push({x:Math.random()*w,y:Math.random()*h,l:5+depth*14,v:400+depth*600});
      }
      if (drops.length > want) drops.length = want;
      ctx.clearRect(0, 0, w, h);
      // Parallax and a gentle shared change of angle suggest a gust.
      // These screen-space streaks encode no model velocity or wind data.
      const drift = .09 + .045*Math.sin(now*.0014) + .02*Math.cos(now*.004);
      for (let layer = 0; layer < 2; layer++) {
        ctx.strokeStyle = layer ? 'rgba(242,250,255,.52)' : 'rgba(215,237,251,.32)';
        ctx.lineWidth = layer ? 1.2 : .8;
        ctx.beginPath();
        for (const d of drops) {
          if ((d.l>12 ? 1:0)!==layer) continue;
          d.y += d.v*dt;
          d.x += d.v*dt*drift;
          if (d.y>h) {d.y=-d.l; d.x=Math.random()*w;}
          if (d.x>w) d.x=0;
          ctx.moveTo(d.x,d.y);
          ctx.lineTo(d.x+d.l*drift,d.y+d.l);
        }
        ctx.stroke();
      }
      if (lt && r > 40 && now > nextFlash && flash.current) {
        const f = flash.current;
        f.style.opacity = '0.55';
        setTimeout(() => (f.style.opacity = '0'), 90);
        setTimeout(() => (f.style.opacity = '0.35'), 180);
        setTimeout(() => (f.style.opacity = '0'), 260);
        nextFlash = now + 2500 + Math.random() * 6000 * (60 / r);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ctx.clearRect(0,0,c.width,c.height);
    };
  }, [raining]);

  // clouds darken with the rain rate; the ground looks wet while it rains and dries after (display only)
  const cloud = rateMmH > 0 ? Math.min(0.55, 0.18 + rateMmH / 120) : 0;
  return (
    <>
      <div className="pointer-events-none absolute inset-0 transition-opacity duration-1000" aria-hidden="true"
        style={{ opacity: wetness * 0.22, background: 'rgba(38,56,74,1)', mixBlendMode: 'multiply' }} />
      <div className="lfsa-clouds pointer-events-none absolute inset-x-0 top-0 h-[45%] transition-opacity duration-1000" aria-hidden="true"
        style={{ opacity: cloud, animationPlayState: lowPower || !raining ? 'paused' : 'running' }} />
      <canvas ref={ref} className="pointer-events-none absolute inset-0" aria-hidden="true" />
      <div ref={flash} className="pointer-events-none absolute inset-0 bg-white opacity-0 transition-opacity duration-75" aria-hidden="true" />
    </>
  );
}

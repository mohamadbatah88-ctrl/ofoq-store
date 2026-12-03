import { useEffect, useRef } from 'react';

/** Lightweight particle network: capped node count, 30fps, paused in hidden tabs, static with reduced motion. */
export default function NeuralBackground({ theme }) {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current, ctx = canvas.getContext('2d');
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const color = getComputedStyle(document.documentElement).getPropertyValue('--net').trim();
    const mouse = { x: -999, y: -999 };
    let w, h, nodes, frame, last = 0;
    const resize = () => {
      const dpr = Math.min(devicePixelRatio, 1.5);
      w = innerWidth; h = innerHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      nodes = Array.from({ length: Math.min(80, Math.round((w * h) / 18000)) }, () => ({
        x: Math.random() * w, y: Math.random() * h, vx: (Math.random() - 0.5) * 0.5, vy: (Math.random() - 0.5) * 0.5 }));
      draw();
    };
    const line = (a, b, max) => {
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d >= max) return;
      ctx.globalAlpha = (1 - d / max) * 0.35;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    };
    function draw() {
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = ctx.fillStyle = color;
      nodes.forEach((n, i) => {
        for (let j = i + 1; j < nodes.length; j++) line(n, nodes[j], 130);
        line(n, mouse, 170);
        ctx.globalAlpha = 0.5;
        ctx.beginPath(); ctx.arc(n.x, n.y, 1.6, 0, 7); ctx.fill();
      });
    }
    const tick = (t) => {
      frame = requestAnimationFrame(tick);
      if (t - last < 33) return;
      last = t;
      for (const n of nodes) {
        n.x += n.vx; n.y += n.vy;
        if (n.x < 0 || n.x > w) n.vx *= -1;
        if (n.y < 0 || n.y > h) n.vy *= -1;
      }
      draw();
    };
    const move = (e) => { mouse.x = e.clientX; mouse.y = e.clientY; };
    resize();
    addEventListener('resize', resize);
    addEventListener('pointermove', move, { passive: true });
    if (!still) frame = requestAnimationFrame(tick); // rAF already pauses in hidden tabs
    return () => { cancelAnimationFrame(frame); removeEventListener('resize', resize); removeEventListener('pointermove', move); };
  }, [theme]);
  return <canvas ref={ref} className="net" aria-hidden="true" />;
}

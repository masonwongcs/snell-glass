import { useEffect, useRef } from 'react';

// The hero backdrop: slow drifting colour fields under a fine dot grid. The
// colour gives the glass something to tint and split; the dots are what show
// the refraction, since evenly spaced crisp points visibly curve at the lens rim
// where soft gradients alone wouldn't. It's a live <canvas>, so the glass
// re-captures it as it moves.

const DOT_GAP = 22;
const DOT_RADIUS = 1.15;

const BLOBS = [
  { color: '255, 91, 58', r: 0.42, sx: 0.00021, sy: 0.00017, px: 0.2, py: 0.3 },
  { color: '35, 71, 255', r: 0.38, sx: 0.00016, sy: 0.00023, px: 0.75, py: 0.35 },
  { color: '199, 242, 90', r: 0.3, sx: 0.00025, sy: 0.00012, px: 0.55, py: 0.8 },
  { color: '177, 140, 255', r: 0.34, sx: 0.00013, sy: 0.0002, px: 0.15, py: 0.85 },
  { color: '255, 207, 63', r: 0.26, sx: 0.00019, sy: 0.00015, px: 0.9, py: 0.75 }
];

export const HeroCanvas = () => {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    let cssW = 1;
    let cssH = 1;
    let dpr = 1;
    // The dots never move: drawn once per resize, then stamped each frame.
    const grid = document.createElement('canvas');
    const drawGrid = () => {
      grid.width = canvas.width;
      grid.height = canvas.height;
      const g = grid.getContext('2d');
      if (!g) return;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.fillStyle = 'rgba(18, 18, 18, 0.22)';
      g.beginPath();
      for (let y = DOT_GAP / 2; y < cssH; y += DOT_GAP) {
        for (let x = DOT_GAP / 2; x < cssW; x += DOT_GAP) {
          g.moveTo(x + DOT_RADIUS, y);
          g.arc(x, y, DOT_RADIUS, 0, Math.PI * 2);
        }
      }
      g.fill();
    };
    // Crisp dots need full resolution (capped at 2x).
    const resize = () => {
      const { width, height } = canvas.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      cssW = Math.max(1, width);
      cssH = Math.max(1, height);
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawGrid();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    const draw = (time: number) => {
      const w = cssW;
      const h = cssH;
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#f4f1ea';
      ctx.fillRect(0, 0, w, h);

      // Drifting colour fields.
      ctx.globalCompositeOperation = 'multiply';
      const size = Math.max(w, h);
      for (const [i, b] of BLOBS.entries()) {
        const x = (b.px + Math.sin(time * b.sx + i) * 0.18) * w;
        const y = (b.py + Math.cos(time * b.sy + i * 1.7) * 0.16) * h;
        const r = b.r * size;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(${b.color}, 0.8)`);
        g.addColorStop(0.55, `rgba(${b.color}, 0.32)`);
        g.addColorStop(1, `rgba(${b.color}, 0)`);
        ctx.fillStyle = g;
        // Only the gradient's own square: outside it, it's fully transparent anyway.
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
      ctx.globalCompositeOperation = 'source-over';

      // The dot grid, pre-drawn at device resolution.
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(grid, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (!reduced) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, []);

  return <canvas ref={ref} className="hero-canvas" aria-hidden />;
};

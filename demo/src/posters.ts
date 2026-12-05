// Generative poster art for the demo: drawn on a canvas, turned into blob-URL
// images. Same-origin, so the glass can read them, and no image files to ship.

export type Poster = { src: string; title: string; ink: string };

const PALETTES = [
  { bg: ['#ff5b3a', '#ffb199'], ink: '#1a0f0c', accent: '#fff4e8' },
  { bg: ['#2347ff', '#8fa5ff'], ink: '#f2f4ff', accent: '#ffd84a' },
  { bg: ['#c7f25a', '#f6ffd9'], ink: '#14200a', accent: '#ff4f9a' },
  { bg: ['#ffcf3f', '#fff2bf'], ink: '#231a00', accent: '#2347ff' },
  { bg: ['#b18cff', '#efe5ff'], ink: '#1b1030', accent: '#ff7a1a' },
  { bg: ['#121212', '#3c3c3c'], ink: '#fafafa', accent: '#ff5b3a' },
  { bg: ['#00b388', '#b6f5e2'], ink: '#03241b', accent: '#ffe0f0' },
  { bg: ['#ff8ac2', '#ffe1ef'], ink: '#2b0a1a', accent: '#2347ff' }
];

const WORDS = ['Lumen', 'Prism', 'Halo', 'Drift', 'Nº 07', 'Orbit', 'Bloom', 'Tide', 'Ember', 'Echo', 'Flux', 'Vela'];

const rand = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

const drawPoster = (index: number, w = 600, h = 760) => {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const r = rand(index * 7919 + 13);
  const p = PALETTES[index % PALETTES.length];

  const bg = ctx.createLinearGradient(0, 0, w * 0.4, h);
  bg.addColorStop(0, p.bg[0]);
  bg.addColorStop(1, p.bg[1]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // One of a few compositions, so the wall doesn't repeat.
  const style = index % 4;
  ctx.fillStyle = p.accent;
  ctx.strokeStyle = p.ink;
  if (style === 0) {
    for (let i = 0; i < 5; i++) {
      ctx.globalAlpha = 0.85 - i * 0.12;
      ctx.beginPath();
      ctx.arc(w * (0.3 + r() * 0.4), h * (0.25 + r() * 0.35), 60 + r() * 140, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (style === 1) {
    ctx.globalAlpha = 0.9;
    for (let y = 0; y < h; y += 46) {
      ctx.fillRect(0, y, w, 18 + (y / h) * 10);
    }
  } else if (style === 2) {
    ctx.globalAlpha = 0.95;
    ctx.beginPath();
    ctx.moveTo(w * 0.1, h * 0.7);
    ctx.lineTo(w * 0.5, h * 0.12);
    ctx.lineTo(w * 0.9, h * 0.7);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 6;
    for (let i = 0; i < 6; i++) {
      ctx.beginPath();
      ctx.arc(w / 2, h * 0.48, 40 + i * 38, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else {
    const cell = 60;
    for (let y = 0; y < h * 0.7; y += cell) {
      for (let x = 0; x < w; x += cell) {
        if (r() > 0.55) continue;
        ctx.globalAlpha = 0.4 + r() * 0.6;
        ctx.beginPath();
        ctx.arc(x + cell / 2, y + cell / 2, cell * 0.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  const title = WORDS[index % WORDS.length];
  ctx.globalAlpha = 1;
  ctx.fillStyle = p.ink;
  ctx.font = `800 ${w * 0.2}px ui-sans-serif, -apple-system, "Helvetica Neue", Arial, sans-serif`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(title, w * 0.07, h * 0.9);
  ctx.font = `600 ${w * 0.035}px ui-monospace, "SF Mono", Menlo, monospace`;
  ctx.fillText(`SERIES ${String(index + 1).padStart(2, '0')} — SNELL`, w * 0.07, h * 0.955);
  return { canvas, title, ink: p.ink };
};

let cache: Promise<Poster[]> | null = null;

export const loadPosters = (count = 16) => {
  cache ??= Promise.all(
    Array.from({ length: count }, (_, i) => {
      const { canvas, title, ink } = drawPoster(i);
      return new Promise<Poster>((resolve) => {
        canvas.toBlob((blob) => resolve({ src: blob ? URL.createObjectURL(blob) : canvas.toDataURL(), title, ink }), 'image/jpeg', 0.9);
      });
    })
  );
  return cache;
};

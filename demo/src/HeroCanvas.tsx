import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';

// The hero backdrop: a faint white beam from a light fixed just off the
// right edge, turning to follow the lens. At rest it strikes the lens
// off-centre; while the lens moves its aim trails the motion a little, striking
// nearer the rim or centre, so the rainbow swings with the drag.
// Each ray is traced through the lens with Snell's law (in at one surface, out
// at the other), once per colour with its own index of refraction, so white
// light splits into a spectrum. Drag the lens and the angle the light arrives
// at changes, so the spectrum swings. Some light also reflects off the surface
// where it enters (Fresnel). It's a <canvas>, drawn from the lens's own frame
// callback, so the glass on top refracts it in the same frame.

/** The lens as the light sees it; `presence` (0..1) fades the light in with the lens's intro. */
export type Circle = { x: number; y: number; r: number; presence?: number };
export type HeroCanvasHandle = { draw: (lens: Circle | null) => void };

type Vec = { x: number; y: number };

/**
 * A beam: a spotlight anchored at a fixed point that turns to follow the lens.
 * It always strikes the glass `strike` radii off centre (dead centre wouldn't
 * split), but the angle it arrives at changes as the lens moves, so the
 * spectrum leaving it swings.
 */
type Beam = {
  /** The light's fixed position, as fractions of the hero. */
  from: Vec;
  /** Where across the lens it strikes, as a signed fraction of the radius (0 = dead centre, no split). */
  strike: number;
  /** Band width, px. */
  width: number;
  strength: number;
};

// One light, just off the right edge at mid height.
const BEAMS: Beam[] = [{ from: { x: 1.02, y: 0.5 }, strike: -0.7, width: 10, strength: 1 }];

const RAYS = 11;

// Seven bands of the spectrum, each with its own index of refraction. Real
// glass disperses far less; this is exaggerated so the split reads on screen.
const SPECTRUM = [
  { rgb: '255, 92, 92', n: 1.33 },
  { rgb: '255, 165, 70', n: 1.43 },
  { rgb: '255, 226, 90', n: 1.53 },
  { rgb: '120, 225, 140', n: 1.64 },
  { rgb: '100, 200, 255', n: 1.74 },
  { rgb: '120, 140, 255', n: 1.85 },
  { rgb: '190, 130, 255', n: 1.95 }
];

// The page's own cream, so the hero sits flush with the rest of the site.
const BG = '#f4f1ea';
// Where shadows fall, relative to what casts them (light from the upper right).
const SHADOW = { x: -5, y: 9 };

const dot = (a: Vec, b: Vec) => a.x * b.x + a.y * b.y;

/** GLSL-style refract: I and N unit, N facing against I, eta = n1 / n2. */
const refract = (I: Vec, N: Vec, eta: number): Vec | null => {
  const c = dot(N, I);
  const k = 1 - eta * eta * (1 - c * c);
  if (k < 0) return null;
  const s = eta * c + Math.sqrt(k);
  return { x: eta * I.x - s * N.x, y: eta * I.y - s * N.y };
};

/** First hit of the ray O + t·d (d unit) on the circle, if ahead of O. */
const hit = (O: Vec, d: Vec, c: Circle): number | null => {
  const f = { x: O.x - c.x, y: O.y - c.y };
  const b = dot(f, d);
  const disc = b * b - (dot(f, f) - c.r * c.r);
  if (disc <= 0) return null;
  const t = -b - Math.sqrt(disc);
  return t > 0 ? t : null;
};

export const HeroCanvas = forwardRef<HeroCanvasHandle>(function HeroCanvas(_props, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const state = useRef({ w: 1, h: 1, dpr: 1, visible: true, lens: null as Circle | null });
  const drawRef = useRef<(lens: Circle | null) => void>(() => {});

  useImperativeHandle(ref, () => ({ draw: (lens) => drawRef.current(lens) }), []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const s = state.current;

    // The spectrum is drawn at quarter resolution and scaled up: a cheap way
    // to get the soft, out-of-focus bands of light cast across a room.
    // Firefox runs canvas blur filters on the CPU, slow enough to drop frames
    // under the glass: there the spectrum skips the blur and is drawn smaller
    // instead, so scaling it up softens it about as much.
    const slowFilters = /firefox/i.test(navigator.userAgent);
    const SOFT = slowFilters ? 0.1 : 0.25;
    const spec = document.createElement('canvas');
    const sctx = spec.getContext('2d')!;
    const canBlur = 'filter' in sctx && !slowFilters;
    // The light inside the lens: half resolution, softer than the page but
    // crisper than the spread-out spectrum.
    const HALF = 0.5;
    const innerLayer = document.createElement('canvas');
    const ictx = innerLayer.getContext('2d')!;

    // The stage: the page cream, with a faint lift where the light falls.
    const stage = document.createElement('canvas');
    const paintStage = () => {
      stage.width = canvas.width;
      stage.height = canvas.height;
      const g = stage.getContext('2d')!;
      g.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
      g.fillStyle = BG;
      g.fillRect(0, 0, s.w, s.h);
      const glow = g.createRadialGradient(s.w * 0.45, s.h * 0.55, 0, s.w * 0.45, s.h * 0.55, Math.max(s.w, s.h) * 0.7);
      glow.addColorStop(0, 'rgba(255, 255, 255, 0.45)');
      glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
      g.fillStyle = glow;
      g.fillRect(0, 0, s.w, s.h);
    };

    const line = (a: Vec, b: Vec) => {
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    };

    // How the light reacts to motion. It points where it wants to at once, but
    // offset back along the lens's velocity: a fast drag makes the beam strike
    // nearer the rim or the centre (the rainbow swings and stretches), and the
    // moment the lens stops, the offset is gone. Responsive, nothing to settle.
    const LAG = 0.07; // seconds of motion the aim trails by
    const motion = { x: 0, y: 0, vx: 0, vy: 0, at: 0, set: false };
    const follow = (want: Vec, lens: Circle): Vec => {
      const now = performance.now();
      if (!motion.set) {
        Object.assign(motion, { x: lens.x, y: lens.y, vx: 0, vy: 0, at: now, set: true });
        return want;
      }
      const dt = (now - motion.at) / 1000;
      if (dt > 0.001) {
        // Velocity, lightly smoothed so one uneven frame doesn't jolt the beam.
        const vx = (lens.x - motion.x) / dt;
        const vy = (lens.y - motion.y) / dt;
        const s = Math.min(1, dt * 30);
        motion.vx += (vx - motion.vx) * s;
        motion.vy += (vy - motion.vy) * s;
        motion.x = lens.x;
        motion.y = lens.y;
        motion.at = now;
      }
      let ox = -motion.vx * LAG;
      let oy = -motion.vy * LAG;
      // Never trail by more than most of a radius, so it rarely misses.
      const max = lens.r * 0.6;
      const m = Math.hypot(ox, oy);
      if (m > max) {
        ox *= max / m;
        oy *= max / m;
      }
      return { x: want.x + ox, y: want.y + oy };
    };

    const draw = (lens: Circle | null) => {
      s.lens = lens;
      if (!s.visible) return;
      const { w, h } = s;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(stage, 0, 0);
      ctx.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
      // On a light page light can't be added: the beam is a white core with a
      // faint warm shade either side, and the colours are multiplied like light
      // cast on paper.
      ctx.globalCompositeOperation = 'source-over';
      ctx.lineCap = 'round';

      const far = Math.hypot(w, h) * 2;
      if (!lens) return;
      const presence = lens.presence ?? 1;
      if (presence <= 0.001) return;
      // Everything below fades in with the lens.
      ctx.globalAlpha = presence;

      for (const beam of BEAMS) {
        const O = { x: beam.from.x * w, y: beam.from.y * h };
        // The light wants to point `strike` radii to the side of the lens
        // centre, but turns on a soft spring. While the lens moves, the beam
        // lags behind and strikes nearer the rim or the centre, so the rainbow
        // widens, swings or fades to white; when the lens rests, it settles.
        const toC = { x: lens.x - O.x, y: lens.y - O.y };
        const dist = Math.hypot(toC.x, toC.y) || 1;
        const side = { x: -toC.y / dist, y: toC.x / dist };
        const want = { x: lens.x + side.x * beam.strike * lens.r, y: lens.y + side.y * beam.strike * lens.r };
        const trailed = follow(want, lens);
        // However fast the lens moves, the beam must still land on the glass:
        // keep only the across-the-beam part of the aim (the part that decides
        // where it strikes) and hold it inside the rim.
        const across0 = dot({ x: trailed.x - lens.x, y: trailed.y - lens.y }, side);
        const limit = lens.r * 0.88;
        const strikeAt = Math.max(-limit, Math.min(limit, across0));
        const aim = { x: lens.x + side.x * strikeAt, y: lens.y + side.y * strikeAt };
        const len = Math.hypot(aim.x - O.x, aim.y - O.y) || 1;
        const d = { x: (aim.x - O.x) / len, y: (aim.y - O.y) / len };
        const across = { x: -d.y, y: d.x };
        const a = beam.strength;
        const bandW = beam.width;

        // Trace each ray in, through and out, once per colour.
        type Ray = { start: Vec; enter: Vec | null; exits: ({ from: Vec; dir: Vec } | null)[] };
        const rays: Ray[] = [];
        for (let i = 0; i < RAYS; i++) {
          const off = (i / (RAYS - 1) - 0.5) * bandW;
          const start = { x: O.x + across.x * off, y: O.y + across.y * off };
          const t1 = hit(start, d, lens);
          if (t1 === null) {
            rays.push({ start, enter: null, exits: [] });
            continue;
          }
          const P1 = { x: start.x + d.x * t1, y: start.y + d.y * t1 };
          const N1 = { x: (P1.x - lens.x) / lens.r, y: (P1.y - lens.y) / lens.r };
          const exits = SPECTRUM.map((band) => {
            const T = refract(d, N1, 1 / band.n);
            if (!T) return null;
            const L = -2 * dot({ x: P1.x - lens.x, y: P1.y - lens.y }, T);
            const P2 = { x: P1.x + T.x * L, y: P1.y + T.y * L };
            const N2 = { x: (lens.x - P2.x) / lens.r, y: (lens.y - P2.y) / lens.r };
            const E = refract(T, N2, band.n);
            return E ? { from: P2, dir: E } : null;
          });
          rays.push({ start, enter: P1, exits });
        }
        const mid = rays[Math.floor(RAYS / 2)];
        const end = mid.enter ?? { x: mid.start.x + d.x * far, y: mid.start.y + d.y * far };

        // A soft band of light from `from` along `dir`, its colour stops laid
        // across its width.
        const band = (from: Vec, to: Vec, halfW: number, shift: Vec, stops: [number, string][]) => {
          const l = Math.hypot(to.x - from.x, to.y - from.y) || 1;
          const nx = -(to.y - from.y) / l;
          const ny = (to.x - from.x) / l;
          const g = ctx.createLinearGradient(
            from.x - nx * halfW + shift.x,
            from.y - ny * halfW + shift.y,
            from.x + nx * halfW + shift.x,
            from.y + ny * halfW + shift.y
          );
          for (const [at, c] of stops) g.addColorStop(at, c);
          ctx.beginPath();
          ctx.moveTo(from.x - nx * halfW + shift.x, from.y - ny * halfW + shift.y);
          ctx.lineTo(to.x - nx * halfW + shift.x, to.y - ny * halfW + shift.y);
          ctx.lineTo(to.x + nx * halfW + shift.x, to.y + ny * halfW + shift.y);
          ctx.lineTo(from.x + nx * halfW + shift.x, from.y + ny * halfW + shift.y);
          ctx.closePath();
          ctx.fillStyle = g;
          ctx.fill();
        };
        const shade = 'rgba(70, 62, 50, ';
        // White light: a bright core with a faint shadow just below it.
        // A beam of white light. `fade` ramps it along its length: 'in' rises
        // from nothing at `from` (so the source never shows), 'out' dies away
        // from `from` over `reach` px. Drawn as short pieces at stepped opacity,
        // since one fill can't carry gradients across and along at once.
        const beamOf = (from: Vec, to: Vec, k: number, fade: 'in' | 'out', reach: number) => {
          const total = Math.hypot(to.x - from.x, to.y - from.y) || 1;
          const span = fade === 'in' ? total : Math.min(total, reach);
          const ux = (to.x - from.x) / total;
          const uy = (to.y - from.y) / total;
          const STEPS = 24;
          for (let i = 0; i < STEPS; i++) {
            const t0 = i / STEPS;
            const t1 = (i + 1) / STEPS;
            const mid = (t0 + t1) / 2;
            // Eased: 'in' stays near invisible for most of the way.
            const level = fade === 'in' ? Math.pow(mid, 2.4) : Math.pow(1 - mid, 1.6);
            if (level < 0.01) continue;
            const p0 = { x: from.x + ux * span * t0, y: from.y + uy * span * t0 };
            const p1 = { x: from.x + ux * span * t1, y: from.y + uy * span * t1 };
            const kk = k * level;
            band(p0, p1, bandW * 2.2, SHADOW, [
              [0, `${shade}0)`],
              [0.5, `${shade}${0.02 * kk})`],
              [1, `${shade}0)`]
            ]);
            band(p0, p1, bandW * 1.3, { x: 0, y: 0 }, [
              [0, 'rgba(255, 255, 255, 0)'],
              [0.35, `rgba(255, 255, 255, ${0.16 * kk})`],
              [0.5, `rgba(255, 255, 255, ${0.38 * kk})`],
              [0.65, `rgba(255, 255, 255, ${0.16 * kk})`],
              [1, 'rgba(255, 255, 255, 0)']
            ]);
          }
        };
        // Run it on to the lens centre, clipped to outside the lens, so it ends
        // on the glass's round edge instead of a flat cut.
        const stop = mid.enter ? { x: lens.x + d.x * lens.r * 0.2, y: lens.y + d.y * lens.r * 0.2 } : end;
        ctx.save();
        if (mid.enter) {
          ctx.beginPath();
          ctx.rect(0, 0, w, h);
          ctx.arc(lens.x, lens.y, lens.r, 0, Math.PI * 2);
          ctx.clip('evenodd');
        }
        beamOf(mid.start, stop, a, 'in', 0);
        // Part of the light reflects off the surface where it enters, more the
        // more glancing the hit (Schlick's Fresnel approximation).
        if (mid.enter) {
          const N1 = { x: (mid.enter.x - lens.x) / lens.r, y: (mid.enter.y - lens.y) / lens.r };
          const c = -dot(d, N1);
          const R0 = 0.04;
          const fresnel = R0 + (1 - R0) * Math.pow(1 - Math.max(0, c), 5);
          const R = { x: d.x + 2 * c * N1.x, y: d.y + 2 * c * N1.y };
          beamOf(mid.enter, { x: mid.enter.x + R.x * far, y: mid.enter.y + R.y * far }, a * Math.min(0.9, 0.12 + fresnel * 1.6), 'out', lens.r * 4);
        }
        ctx.restore();
        if (!mid.enter) continue;

        const inner = mid.exits[3];

        // The split starts at the first surface: each colour bends by its own
        // amount on the way in, so inside the glass the light is already a thin
        // fan, white at the entry point and separating toward the far side.
        // Out the far side, each colour leaves from its own exit point in its
        // own direction; each fills the strip between the halfway lines to its
        // neighbours, so the bands sit side by side and widen with distance.
        const outs = mid.exits.filter((e): e is { from: Vec; dir: Vec } => !!e);
        if (outs.length === SPECTRUM.length) {
          const norm = (v: Vec) => {
            const l = Math.hypot(v.x, v.y) || 1;
            return { x: v.x / l, y: v.y / l };
          };
          const avg = (p: Vec, q: Vec) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
          // Boundaries between bands (and beyond the two ends), as directions.
          const dirs = outs.map((e) => e.dir);
          const edges: Vec[] = [];
          for (let i = 0; i <= dirs.length; i++) {
            if (i === 0) edges.push(norm({ x: 1.5 * dirs[0].x - 0.5 * dirs[1].x, y: 1.5 * dirs[0].y - 0.5 * dirs[1].y }));
            else if (i === dirs.length) {
              const n = dirs.length;
              edges.push(norm({ x: 1.5 * dirs[n - 1].x - 0.5 * dirs[n - 2].x, y: 1.5 * dirs[n - 1].y - 0.5 * dirs[n - 2].y }));
            } else edges.push(norm(avg(dirs[i - 1], dirs[i])));
          }
          const origin = outs[3].from;
          const mean = norm(avg(dirs[0], dirs[dirs.length - 1]));
          // How far the colours actually separate. Near a dead-centre hit they
          // barely do, so the light leaves (mostly) white; the rainbow comes in
          // as the split widens.
          const spread = Math.acos(Math.max(-1, Math.min(1, dot(dirs[0], dirs[dirs.length - 1]))));
          const split = Math.min(1, spread / 0.09);
          if (split < 1) beamOf(origin, { x: origin.x + mean.x * far, y: origin.y + mean.y * far }, a * (1 - split), 'out', lens.r * 6);
          // Where each band boundary leaves the glass: halfway between
          // neighbouring colours' exit points (extrapolated at the two ends).
          const exitsAt = outs.map((e) => e.from);
          const n = exitsAt.length;
          const starts: Vec[] = [];
          for (let i = 0; i <= n; i++) {
            if (i === 0) starts.push({ x: 1.5 * exitsAt[0].x - 0.5 * exitsAt[1].x, y: 1.5 * exitsAt[0].y - 0.5 * exitsAt[1].y });
            else if (i === n) starts.push({ x: 1.5 * exitsAt[n - 1].x - 0.5 * exitsAt[n - 2].x, y: 1.5 * exitsAt[n - 1].y - 0.5 * exitsAt[n - 2].y });
            else starts.push(avg(exitsAt[i - 1], exitsAt[i]));
          }
          const startOf = (i: number) => starts[i];

          // Inside: one thin ribbon of light per colour from the entry point to
          // its own exit, added together on a soft half-resolution layer. Where
          // they still overlap (near the entry) the colours sum back to white;
          // as they separate, the rainbow emerges gradually, the way it does in
          // real glass, with no hard wedge edges.
          const enter = mid.enter;
          ictx.setTransform(1, 0, 0, 1, 0, 0);
          ictx.clearRect(0, 0, innerLayer.width, innerLayer.height);
          ictx.setTransform(HALF, 0, 0, HALF, 0, 0);
          ictx.globalCompositeOperation = 'lighter';
          if (canBlur) ictx.filter = 'blur(1.5px)';
          const gapAtExit = Math.hypot(exitsAt[n - 1].x - exitsAt[0].x, exitsAt[n - 1].y - exitsAt[0].y) / Math.max(1, n - 1);
          SPECTRUM.forEach((band, k) => {
            const P2 = exitsAt[k];
            const len = Math.hypot(P2.x - enter.x, P2.y - enter.y) || 1;
            const nx = -(P2.y - enter.y) / len;
            const ny = (P2.x - enter.x) / len;
            // Thin where it enters, about two colour-gaps wide where it leaves,
            // so neighbouring colours blend into each other.
            const w0 = bandW * 0.35;
            const w1 = Math.max(bandW * 0.5, gapAtExit * 1.1);
            ictx.beginPath();
            ictx.moveTo(enter.x + nx * w0, enter.y + ny * w0);
            ictx.lineTo(P2.x + nx * w1, P2.y + ny * w1);
            ictx.lineTo(P2.x - nx * w1, P2.y - ny * w1);
            ictx.lineTo(enter.x - nx * w0, enter.y - ny * w0);
            ictx.closePath();
            const g = ictx.createLinearGradient(enter.x, enter.y, P2.x, P2.y);
            g.addColorStop(0, `rgba(${band.rgb}, ${0.22 * a})`);
            g.addColorStop(1, `rgba(${band.rgb}, ${0.32 * a})`);
            ictx.fillStyle = g;
            ictx.fill();
          });
          if (canBlur) ictx.filter = 'none';
          ictx.globalCompositeOperation = 'source-over';
          // Only inside the glass.
          ctx.save();
          ctx.beginPath();
          ctx.arc(lens.x, lens.y, lens.r, 0, Math.PI * 2);
          ctx.clip();
          ctx.drawImage(innerLayer, 0, 0, w, h);
          ctx.restore();
          sctx.setTransform(1, 0, 0, 1, 0, 0);
          sctx.clearRect(0, 0, spec.width, spec.height);
          sctx.setTransform(SOFT, 0, 0, SOFT, 0, 0);
          if (canBlur) sctx.filter = 'blur(2px)';
          SPECTRUM.forEach((band, k) => {
            const s0 = startOf(k);
            const s1 = startOf(k + 1);
            const e0 = edges[k];
            const e1 = edges[k + 1];
            sctx.beginPath();
            sctx.moveTo(s0.x, s0.y);
            sctx.lineTo(s0.x + e0.x * far, s0.y + e0.y * far);
            sctx.lineTo(s1.x + e1.x * far, s1.y + e1.y * far);
            sctx.lineTo(s1.x, s1.y);
            sctx.closePath();
            // Already split when it leaves the glass: colour, then fading out.
            const reach = lens.r * 9;
            const g = sctx.createLinearGradient(origin.x, origin.y, origin.x + mean.x * reach, origin.y + mean.y * reach);
            g.addColorStop(0, `rgba(${band.rgb}, ${0.55 * a * split})`);
            g.addColorStop(0.12, `rgba(${band.rgb}, ${0.5 * a * split})`);
            g.addColorStop(0.55, `rgba(${band.rgb}, ${0.32 * a * split})`);
            g.addColorStop(1, `rgba(${band.rgb}, 0)`);
            sctx.fillStyle = g;
            sctx.fill();
          });
          if (canBlur) sctx.filter = 'none';
          ctx.drawImage(spec, 0, 0, w, h);
        }

        ctx.globalCompositeOperation = 'source-over';

        // A small glint where the light enters the glass, the one point where
        // it's still all white (and where the surface reflection starts).
        if (inner) {
          const p = mid.enter;
          const R = lens.r * 0.3;
          const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, R);
          g.addColorStop(0, `rgba(255, 255, 255, ${0.7 * a})`);
          g.addColorStop(1, 'rgba(255, 255, 255, 0)');
          ctx.fillStyle = g;
          ctx.fillRect(p.x - R, p.y - R, R * 2, R * 2);
        }
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    };
    drawRef.current = draw;

    const resize = () => {
      const r = canvas.getBoundingClientRect();
      // Soft light doesn't need retina pixels; 1.5x keeps edges clean for less fill.
      s.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      s.w = Math.max(1, r.width);
      s.h = Math.max(1, r.height);
      canvas.width = Math.round(s.w * s.dpr);
      canvas.height = Math.round(s.h * s.dpr);
      paintStage();
      spec.width = Math.max(1, Math.round(s.w * SOFT));
      spec.height = Math.max(1, Math.round(s.h * SOFT));
      innerLayer.width = Math.max(1, Math.round(s.w * HALF));
      innerLayer.height = Math.max(1, Math.round(s.h * HALF));
      draw(s.lens);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    const io = new IntersectionObserver(([entry]) => {
      s.visible = entry.isIntersecting;
      if (s.visible) draw(s.lens);
    });
    io.observe(canvas);
    return () => {
      observer.disconnect();
      io.disconnect();
      drawRef.current = () => {};
    };
  }, []);

  return <canvas ref={canvasRef} className="hero-canvas" aria-hidden />;
});

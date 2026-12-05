import { useEffect, useRef, type ReactNode } from 'react';

type VelocityRowProps = {
  children: ReactNode;
  /** px per second when the page is still; negative runs right-to-left the other way. */
  velocity?: number;
  /** Degrees the row leans into its motion at full scroll speed. */
  skew?: number;
  className?: string;
};

// Scroll speed (px/s) that counts as "full speed" for the boost and the lean.
const FULL = 2400;
// How much faster the row runs at full scroll speed (React Bits maps 0..1000 px/s to 0..5x).
const BOOST = 5;

/**
 * A marquee row in the spirit of React Bits' ScrollVelocity: it drifts on its
 * own, speeds up with the page's scroll speed, flips direction when you scroll
 * back up, and leans into the motion. The children must be rendered twice in a
 * row (two identical halves) so the loop is seamless.
 *
 * Plain transforms set each frame, no animation library. Mount it before any
 * glass that sits over it, so its rAF runs first and the glass refracts this
 * frame's position, not the last one.
 */
export const VelocityRow = ({ children, velocity = 60, skew = 10, className }: VelocityRowProps) => {
  const trackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    let last = performance.now();
    let lastScroll = window.scrollY;
    let x = 0;
    // Spring-smoothed scroll velocity, so the boost and lean ease in and out.
    let v = 0;
    let vv = 0;
    let direction = 1;
    // The flex gap sits between the halves too, so one loop is half of width + gap.
    const gap = parseFloat(getComputedStyle(track).columnGap) || 0;

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      const scroll = window.scrollY;
      const raw = (scroll - lastScroll) / dt;
      lastScroll = scroll;
      // Stiffness 400, damping 50: the same feel as motion's useSpring defaults there.
      // Sub-stepped: at 50 damping a single 30 ms Euler step would blow up.
      for (let t = dt; t > 0; t -= 1 / 240) {
        const h = Math.min(t, 1 / 240);
        vv += ((raw - v) * 400 - vv * 50) * h;
        v += vv * h;
      }

      const factor = Math.max(-1, Math.min(1, v / FULL));
      if (factor < -0.002) direction = -1;
      else if (factor > 0.002) direction = 1;

      const half = (track.scrollWidth + gap) / 2;
      if (half > 0) {
        x -= direction * velocity * (1 + Math.abs(factor) * BOOST) * dt;
        // Wrap within one half so the two copies loop seamlessly.
        x = ((x % half) - half) % half;
      }
      // skewX > 0 pushes the top left: lean the top of the row ahead of its motion.
      const lean = factor * skew * Math.sign(velocity);
      track.style.transform = `translate3d(${x.toFixed(2)}px, 0, 0) skewX(${lean.toFixed(3)}deg)`;
      raf = requestAnimationFrame(tick);
    };
    if (!reduced) raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [velocity, skew]);

  return (
    <div ref={trackRef} className={['velocity-row', className].filter(Boolean).join(' ')}>
      {children}
    </div>
  );
};

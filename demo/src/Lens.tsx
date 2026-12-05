import { useEffect, useRef } from 'react';
import { SnellGlass, type Glass } from 'snell-glass/react';

type LensProps = {
  /** Diameter in px. */
  size: number;
  /** The area the lens can be dragged around in. */
  bounds: React.RefObject<HTMLElement | null>;
  /** What it drifts over when left alone (the headline). */
  track: React.RefObject<HTMLElement | null>;
  /** Called every frame with the lens circle (area coordinates), before the glass renders. */
  onFrame?: (lens: { x: number; y: number; r: number; presence: number }) => void;
  /** ms after mount before the lens grows in (after the headline's reveal). */
  introDelay?: number;
  /** ms after mount when the lens leaves the centre and starts drifting (the "Drag me" label shows then). */
  releaseDelay?: number;
};

const INTRO_MS = 750;

// Ease out with a little overshoot, so the lens pops in like a drop of glass.
const easeOutBack = (t: number) => {
  const c1 = 1.5;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

/**
 * A round lens that drifts on its own until you grab it, then follows the
 * pointer on a spring. It moves with transforms and asks the glass to render in
 * the same frame, so the refraction never trails the lens.
 */
export const Lens = ({ size, bounds, track, onFrame, introDelay = 1100, releaseDelay = 2000 }: LensProps) => {
  const onFrameRef = useRef(onFrame);
  onFrameRef.current = onFrame;
  const glassRef = useRef<Glass | null>(null);
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    const area = bounds.current;
    if (!host || !area) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const pos = { x: 0, y: 0, vx: 0, vy: 0 };
    const target = { x: 0, y: 0 };
    let dragging = false;
    let grabbedAt = { dx: 0, dy: 0 };
    let idleSince = performance.now();
    let raf = 0;
    let last = performance.now();
    const introAt = performance.now() + (reduced ? 0 : introDelay);
    // Until release the lens sits still in the middle of the hero; then it glides off.
    const releaseAt = performance.now() + (reduced ? 0 : releaseDelay);
    let released = false;
    const centre = () => {
      const b = box();
      return { x: b.width / 2 - size / 2, y: b.height / 2 - size / 2 };
    };

    const box = () => area.getBoundingClientRect();
    // The headline's box, in the area's coordinates: the lens drifts over the
    // letters so the bending is always on show.
    // A heading's box spans the full width; a range over its contents measures
    // just the letters.
    const range = document.createRange();
    const lane = () => {
      const b = box();
      let t = area.getBoundingClientRect();
      if (track.current) {
        range.selectNodeContents(track.current);
        t = range.getBoundingClientRect();
      }
      return { left: t.left - b.left, top: t.top - b.top, width: t.width, height: t.height };
    };
    // Where the drift is at time t (seconds): a slow sweep along the lines,
    // dipping between them, with the lens centre always over the text.
    const driftAt = (t: number) => {
      const l = lane();
      const x = l.left + l.width * (0.5 + 0.42 * Math.sin(t * 0.32)) - size / 2;
      const y = l.top + l.height * (0.5 + 0.3 * Math.sin(t * 0.71 + 0.6)) - size / 2;
      return { x, y };
    };
    Object.assign(pos, reduced ? driftAt(performance.now() / 1000) : centre());
    Object.assign(target, pos);

    const release = () => {
      if (released) return;
      released = true;
      idleSince = -Infinity;
      host.classList.add('is-live');
    };

    const onDown = (event: PointerEvent) => {
      release();
      dragging = true;
      host.setPointerCapture(event.pointerId);
      const b = box();
      grabbedAt = { dx: event.clientX - b.left - pos.x, dy: event.clientY - b.top - pos.y };
      host.classList.add('is-grabbed');
    };
    const onMove = (event: PointerEvent) => {
      if (!dragging) return;
      const b = box();
      target.x = event.clientX - b.left - grabbedAt.dx;
      target.y = event.clientY - b.top - grabbedAt.dy;
    };
    const onUp = () => {
      dragging = false;
      idleSince = performance.now();
      host.classList.remove('is-grabbed');
    };
    host.addEventListener('pointerdown', onDown);
    host.addEventListener('pointermove', onMove);
    host.addEventListener('pointerup', onUp);
    host.addEventListener('pointercancel', onUp);

    const tick = (now: number) => {
      const dt = Math.min(0.032, (now - last) / 1000);
      last = now;
      const b = box();
      if (!released && now >= releaseAt) release();
      if (!released) Object.assign(target, centre());
      // After a moment idle, glide back to the headline and sweep over it.
      if (released && !dragging && !reduced && now - idleSince > 1800) Object.assign(target, driftAt(now / 1000));
      target.x = Math.max(-size * 0.25, Math.min(b.width - size * 0.75, target.x));
      target.y = Math.max(-size * 0.25, Math.min(b.height - size * 0.75, target.y));
      // Critically-damped-ish spring: quick to follow a drag, soft when drifting.
      const k = dragging ? 520 : 60;
      const c = dragging ? 42 : 14;
      pos.vx += ((target.x - pos.x) * k - pos.vx * c) * dt;
      pos.vy += ((target.y - pos.y) * k - pos.vy * c) * dt;
      pos.x += pos.vx * dt;
      pos.y += pos.vy * dt;
      // A pure translate: the glass sizes itself from the element's box on screen.
      // Grows in from nothing after the headline has revealed.
      const p = reduced ? 1 : Math.max(0, Math.min(1, (now - introAt) / INTRO_MS));
      const grow = p >= 1 ? 1 : Math.max(0, easeOutBack(p));
      host.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0) scale(${grow.toFixed(4)})`;
      host.style.visibility = grow < 0.001 ? 'hidden' : '';
      // Whatever sits behind (the hero's beams) updates first, then the glass
      // captures it: lens, light and refraction all land in the same frame.
      onFrameRef.current?.({
        x: pos.x + size / 2,
        y: pos.y + size / 2,
        r: (size / 2) * Math.max(0.001, grow),
        presence: Math.min(1, p * 1.4)
      });
      glassRef.current?.render();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      host.removeEventListener('pointerdown', onDown);
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerup', onUp);
      host.removeEventListener('pointercancel', onUp);
    };
  }, [bounds, track, size, introDelay, releaseDelay]);

  return (
    <div ref={hostRef} className="lens" style={{ width: size, height: size }}>
      <SnellGlass ref={glassRef} className="lens-glass" wash={0.08} depth={70} bezel={60} dispersion={0.22} shine={1.1}>
        <span className="lens-hint">Drag me</span>
      </SnellGlass>
    </div>
  );
};

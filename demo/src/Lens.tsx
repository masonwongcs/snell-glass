import { useEffect, useRef } from 'react';
import { SnellGlass, type Glass } from 'snell-glass/react';

type LensProps = {
  /** Diameter in px. */
  size: number;
  /** The area the lens can be dragged around in. */
  bounds: React.RefObject<HTMLElement | null>;
  /** What it drifts over when left alone (the headline). */
  track: React.RefObject<HTMLElement | null>;
};

/**
 * A round lens that drifts on its own until you grab it, then follows the
 * pointer on a spring. It moves with transforms and asks the glass to render in
 * the same frame, so the refraction never trails the lens.
 */
export const Lens = ({ size, bounds, track }: LensProps) => {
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
    Object.assign(pos, driftAt(performance.now() / 1000));
    Object.assign(target, pos);

    const onDown = (event: PointerEvent) => {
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
      // After a moment idle, glide back to the headline and sweep over it.
      if (!dragging && !reduced && now - idleSince > 1800) Object.assign(target, driftAt(now / 1000));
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
      host.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0)`;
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
  }, [bounds, track, size]);

  return (
    <div ref={hostRef} className="lens" style={{ width: size, height: size }}>
      <SnellGlass ref={glassRef} className="lens-glass" wash={0.08} depth={70} bezel={60} dispersion={0.22} shine={1.1}>
        <span className="lens-hint">Drag me</span>
      </SnellGlass>
    </div>
  );
};

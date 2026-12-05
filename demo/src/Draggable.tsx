import { useEffect, useRef, type ReactNode } from 'react';

type DraggableProps = {
  children: ReactNode;
  /** Called every frame the element moves, e.g. to render a glass in step. */
  onMove?: () => void;
  className?: string;
};

/**
 * Lets its child be dragged around its offset parent. The element follows the
 * pointer on a spring and stays where it's dropped, kept inside the parent;
 * double-click sends it back to the centre. It moves with a transform only, and
 * calls onMove in the same frame so a glass inside never trails behind.
 */
export const Draggable = ({ children, onMove, className }: DraggableProps) => {
  const ref = useRef<HTMLDivElement>(null);
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;

  useEffect(() => {
    const el = ref.current;
    const area = el?.parentElement;
    if (!el || !area) return;
    const pos = { x: 0, y: 0, vx: 0, vy: 0 };
    const target = { x: 0, y: 0 };
    let grab: { x: number; y: number } | null = null;
    let raf = 0;
    let last = 0;

    // The furthest the element may move from its resting (centred) spot, so it
    // never leaves the area by more than a sliver.
    const limits = () => {
      const a = area.getBoundingClientRect();
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      return { x: Math.max(0, (a.width - w) / 2 + w * 0.2), y: Math.max(0, (a.height - h) / 2 + h * 0.2) };
    };

    const tick = (now: number) => {
      const dt = Math.min(0.032, (now - last) / 1000 || 0.016);
      last = now;
      const lim = limits();
      target.x = Math.max(-lim.x, Math.min(lim.x, target.x));
      target.y = Math.max(-lim.y, Math.min(lim.y, target.y));
      const k = grab ? 700 : 260;
      const c = grab ? 50 : 30;
      pos.vx += ((target.x - pos.x) * k - pos.vx * c) * dt;
      pos.vy += ((target.y - pos.y) * k - pos.vy * c) * dt;
      pos.x += pos.vx * dt;
      pos.y += pos.vy * dt;
      el.style.transform = `translate3d(${pos.x.toFixed(2)}px, ${pos.y.toFixed(2)}px, 0)`;
      onMoveRef.current?.();
      const settled =
        !grab && Math.abs(target.x - pos.x) < 0.1 && Math.abs(target.y - pos.y) < 0.1 && Math.hypot(pos.vx, pos.vy) < 1;
      if (settled) {
        Object.assign(pos, { x: target.x, y: target.y, vx: 0, vy: 0 });
        el.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0)`;
        onMoveRef.current?.();
        raf = 0;
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    const wake = () => {
      if (raf) return;
      last = performance.now();
      raf = requestAnimationFrame(tick);
    };

    const onDown = (e: PointerEvent) => {
      if ((e.target as Element).closest('button, a, input')) return;
      el.setPointerCapture(e.pointerId);
      grab = { x: e.clientX - target.x, y: e.clientY - target.y };
      el.classList.add('is-grabbed');
      wake();
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!grab) return;
      target.x = e.clientX - grab.x;
      target.y = e.clientY - grab.y;
    };
    const onUp = () => {
      grab = null;
      el.classList.remove('is-grabbed');
    };
    const onDouble = () => {
      target.x = 0;
      target.y = 0;
      wake();
    };
    // Sliders change the size: re-clamp so it never ends up outside.
    const observer = new ResizeObserver(wake);
    observer.observe(el);
    observer.observe(area);

    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    el.addEventListener('dblclick', onDouble);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      el.removeEventListener('dblclick', onDouble);
    };
  }, []);

  return (
    <div ref={ref} className={['draggable', className].filter(Boolean).join(' ')}>
      {children}
    </div>
  );
};

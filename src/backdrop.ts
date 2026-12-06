/**
 * The backdrop: WebGL can't read what the browser composited under an element,
 * so everything behind a glass is repainted into a 2D canvas the shader samples.
 *
 * Sources, all inside the backdrop root (document.body by default):
 * - <img> (same-origin, or crossorigin="anonymous" from a host that allows it)
 * - <canvas> and <video> (live: re-captured on a clock)
 * - [data-glass-box]: an element's background color, linear gradients and radius
 * - [data-glass-text]: the text inside, drawn word by word where the browser laid it out
 * - anything a registered painter claims (see registerPainter)
 *
 * Elements with [data-glass-ignore] (and everything inside them) are skipped.
 */

// ---------------------------------------------------------------- painters

export type PainterContext = {
  /** Draw in page (CSS px, viewport) coordinates; the transform is already set. */
  ctx: CanvasRenderingContext2D;
  /** The element the painter claimed. */
  element: HTMLElement;
  /** Its border box on screen. */
  rect: DOMRect;
};

export type Painter = {
  /** CSS selector for the elements this painter draws. */
  selector: string;
  /** Draws one element into the capture. */
  paint: (context: PainterContext) => void;
  /**
   * What the drawing depends on besides the element's position and size. The
   * capture is redrawn when it changes. Omit if only position matters.
   */
  signature?: (element: HTMLElement) => string;
  /** True if the element changes on its own every frame (re-captured on the live clock). */
  live?: boolean;
};

const painters = new Set<Painter>();

/** Teach the glass to draw something it can't on its own. Returns an unregister function. */
export const registerPainter = (painter: Painter) => {
  painters.add(painter);
  scene.dirty = true;
  return () => {
    painters.delete(painter);
    scene.dirty = true;
  };
};

// ---------------------------------------------------------------- geometry

export const intersects = (rect: DOMRect, left: number, top: number, right: number, bottom: number) =>
  rect.right > left && rect.left < right && rect.bottom > top && rect.top < bottom;

// Quarter-pixel rounding for fingerprints: sub-pixel jitter shouldn't force a redraw.
const q = (n: number) => Math.round(n * 4);

// A cross-origin bitmap taints the capture, and the next texture upload throws.
const readableImage = (img: HTMLImageElement) => {
  // A CORS-mode image only finishes loading if its host allowed it, so it can't taint.
  if (img.crossOrigin === 'anonymous' || img.crossOrigin === 'use-credentials') return true;
  const src = img.currentSrc || img.src;
  if (src.startsWith('data:') || src.startsWith('blob:')) return true;
  try {
    return new URL(src, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
};

type ChainInfo = {
  opacity: number;
  brightness: number;
  /** z-index of the nearest ancestor that sets one, so stacked items paint in order */
  z: number;
  /** Outermost ancestor turned far in 3D, or mirrored: those can't be drawn flat */
  warp: boolean;
  /** Product of the 2D scales up the chain, and whether any ancestor turns in 3D */
  scale: number;
  tilt: boolean;
  /** The 2D linear part of every transform up the chain (a, b, c, d), for rotated or skewed items */
  lin: [number, number, number, number];
};

const ROOT_CHAIN: ChainInfo = { opacity: 1, brightness: 1, z: 0, warp: false, scale: 1, tilt: false, lin: [1, 0, 0, 1] };

// Screen-space linear map = parent's map × the element's own.
const mul = (p: ChainInfo['lin'], a: number, b: number, c: number, d: number): ChainInfo['lin'] => [
  p[0] * a + p[2] * b,
  p[1] * a + p[3] * b,
  p[0] * c + p[2] * d,
  p[1] * c + p[3] * d
];

// Ancestor walks, memoized for one capture. Items share most of their ancestors,
// so each element's computed style is read once per frame, not once per walk.
const chainCache = new Map<Element, ChainInfo>();
// Element boxes, shared the same way: every glass rendering in one frame sees
// the same page, so each element is measured once per frame, not once per glass.
const rectCache = new Map<Element, DOMRect>();
let cachedStamp: number | null = -1;
// The frame's own timestamp: the same for every requestAnimationFrame callback
// in a frame, unlike a clock, so glasses that render far apart still share.
const frameTime = () => (typeof document !== 'undefined' && document.timeline ? document.timeline.currentTime : null);
/** Starts a new frame's caches. Within one frame it's a no-op unless forced (a manual render after a move). */
export const resetFrameCache = (force = false) => {
  const now = Number(frameTime() ?? performance.now());
  if (!force && now === cachedStamp) return;
  cachedStamp = now;
  chainCache.clear();
  rectCache.clear();
};
const rectOf = (el: Element) => {
  let rect = rectCache.get(el);
  if (!rect) {
    rect = el.getBoundingClientRect();
    rectCache.set(el, rect);
  }
  return rect;
};

const chainOf = (el: Element | null): ChainInfo => {
  if (!el) return ROOT_CHAIN;
  const cached = chainCache.get(el);
  if (cached) return cached;
  const parent = chainOf(el.parentElement);
  const style = getComputedStyle(el);
  let scale = parent.scale;
  let tilt = parent.tilt;
  let lin = parent.lin;
  let ownWarp = false;
  const transform = style.transform;
  if (transform && transform !== 'none') {
    const m = new DOMMatrix(transform);
    if (m.is2D) {
      const next = Math.hypot(m.a, m.b);
      if (next > 0.001) scale *= next;
      if (m.a * m.d - m.b * m.c < 0) ownWarp = true;
      lin = mul(lin, m.a, m.b, m.c, m.d);
    } else {
      tilt = true;
      // How far the X/Y axes turn out of the screen, ignoring uniform scale.
      const turnX = Math.abs(m.m11) / (Math.hypot(m.m11, m.m12, m.m13) || 1);
      const turnY = Math.abs(m.m22) / (Math.hypot(m.m21, m.m22, m.m23) || 1);
      if (turnX < 0.95 || turnY < 0.95) ownWarp = true;
    }
  }
  let info: ChainInfo;
  if (el === document.body || el === document.documentElement) {
    info = { ...ROOT_CHAIN, scale, tilt, lin };
  } else {
    let opacity = parent.opacity;
    const o = parseFloat(style.opacity);
    if (Number.isFinite(o)) opacity *= o;
    let brightness = parent.brightness;
    if (style.filter && style.filter !== 'none') {
      const match = /brightness\(([\d.]+)(%?)\)/.exec(style.filter);
      if (match) brightness *= parseFloat(match[1]) / (match[2] ? 100 : 1);
    }
    info = {
      opacity,
      brightness,
      z: style.zIndex !== 'auto' ? Number(style.zIndex) || 0 : parent.z,
      warp: parent.warp || ownWarp,
      scale,
      tilt,
      lin
    };
  }
  chainCache.set(el, info);
  return info;
};

// Where to draw an element. An affine transform keeps the element's centre at
// the centre of its on-screen box, so a rotated or skewed item is its layout
// size, mapped by the chain's 2D matrix around that centre. Exact for any 2D
// transform. A gentle 3D tilt (which inflates the bounds) is drawn flat at its
// scaled layout size, so the picture doesn't jump in size as it tilts.
type Frame = { cx: number; cy: number; w: number; h: number; m: ChainInfo['lin'] | null };

const frameOf = (el: Element, rect = el.getBoundingClientRect()): Frame => {
  const chain = chainOf(el);
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const layoutW = el instanceof HTMLElement ? el.offsetWidth : 0;
  const layoutH = el instanceof HTMLElement ? el.offsetHeight : 0;
  if (chain.tilt) {
    if (!layoutW) return { cx, cy, w: rect.width, h: rect.height, m: null };
    return { cx, cy, w: layoutW * chain.scale, h: layoutH * chain.scale, m: null };
  }
  const [a, b, c, d] = chain.lin;
  // Axis-aligned (only scaled or not transformed at all): the box on screen is exact.
  if (Math.abs(b) < 1e-4 && Math.abs(c) < 1e-4) return { cx, cy, w: rect.width, h: rect.height, m: null };
  if (!layoutW || !layoutH) return { cx, cy, w: rect.width, h: rect.height, m: null };
  return { cx, cy, w: layoutW, h: layoutH, m: [a, b, c, d] };
};

/** Runs draw(x, y, w, h) in the element's own frame (rotated if it is). Call inside save/restore. */
const inFrame = (ctx: CanvasRenderingContext2D, f: Frame) => {
  if (f.m) {
    ctx.translate(f.cx, f.cy);
    ctx.transform(f.m[0], f.m[1], f.m[2], f.m[3], 0, 0);
    return { x: -f.w / 2, y: -f.h / 2, w: f.w, h: f.h };
  }
  return { x: f.cx - f.w / 2, y: f.cy - f.h / 2, w: f.w, h: f.h };
};

// CSS radii are in layout px; scale them when the frame is drawn at screen size.
const radiusIn = (el: Element, f: Frame, radius: number) => {
  const fit = f.m || !(el instanceof HTMLElement) || !el.offsetWidth ? 1 : f.w / el.offsetWidth;
  return Math.max(0, Math.min(radius * fit, f.w / 2, f.h / 2));
};

// ---------------------------------------------------------------- clipping

type ClipCandidate = { node: HTMLElement; radius: number };

// Every ancestor that hides overflow. Memoized per scene rebuild.
const clipMemo = new Map<HTMLElement, ClipCandidate[]>();
const clipsFrom = (node: HTMLElement | null): ClipCandidate[] => {
  if (!node || node === document.body) return [];
  const cached = clipMemo.get(node);
  if (cached) return cached;
  const style = getComputedStyle(node);
  const clips = /hidden|clip/.test(style.overflowX) || /hidden|clip/.test(style.overflowY);
  const outer = clipsFrom(node.parentElement);
  const found = clips ? [{ node, radius: parseFloat(style.borderTopLeftRadius) || 0 }, ...outer] : outer;
  clipMemo.set(node, found);
  return found;
};

// Intersects the canvas clip with each overflow box that actually cuts into the item.
const applyClips = (ctx: CanvasRenderingContext2D, candidates: ClipCandidate[], box: DOMRect) => {
  for (const { node, radius } of candidates) {
    const outer = rectOf(node);
    const inset = Math.min(radius, outer.width / 2, outer.height / 2);
    if (
      box.left >= outer.left + inset &&
      box.right <= outer.right - inset &&
      box.top >= outer.top + inset &&
      box.bottom <= outer.bottom - inset
    )
      continue;
    // The clip path is built in the box's own frame, then the transform goes
    // back; the clip stays.
    const base = ctx.getTransform();
    const frame = frameOf(node, outer);
    const at = inFrame(ctx, frame);
    ctx.beginPath();
    roundRect(ctx, at.x, at.y, at.w, at.h, radiusIn(node, frame, radius));
    ctx.setTransform(base);
    ctx.clip();
  }
};

const roundRect = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number | number[]
) => {
  if (ctx.roundRect) {
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  // Safari before 16 (one radius for every corner).
  const rr = Math.min(typeof r === 'number' ? r : (r[0] ?? 0), w / 2, h / 2);
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
};

// Something fixed behind the page (a negative z-index) paints under everything,
// whatever its document order. The outermost non-zero z-index decides.
const behindMemo = new Map<HTMLElement, boolean | null>();
const stackSide = (node: HTMLElement | null): boolean | null => {
  if (!node || node === document.documentElement) return null;
  const cached = behindMemo.get(node);
  if (cached !== undefined) return cached;
  let side = stackSide(node.parentElement);
  if (side === null) {
    const z = getComputedStyle(node).zIndex;
    const n = z === 'auto' ? 0 : Number(z);
    side = n < 0 ? true : n > 0 ? false : null;
  }
  behindMemo.set(node, side);
  return side;
};

// ---------------------------------------------------------------- CSS backgrounds

const splitTop = (value: string) => {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === ',' && depth === 0) {
      parts.push(value.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(value.slice(start).trim());
  return parts;
};

type LinearSpec = {
  /** Degrees (CSS: 0 = to top, clockwise), or a corner like [1, -1] for "to right top" */
  angle: number | [number, number];
  stops: { color: string; at: number | null }[];
};

const linearCache = new Map<string, LinearSpec | null>();

// Parses one computed linear-gradient() layer. Only %-positioned (or unpositioned)
// stops are supported; anything else returns null and the layer is skipped.
const parseLinear = (layer: string): LinearSpec | null => {
  if (linearCache.has(layer)) return linearCache.get(layer)!;
  let spec: LinearSpec | null = null;
  const match = /^linear-gradient\((.*)\)$/.exec(layer);
  if (match) {
    const args = splitTop(match[1]);
    let angle: LinearSpec['angle'] = 180;
    const head = args[0];
    const deg = /^(-?[\d.]+)(deg|turn|rad)$/.exec(head);
    if (deg) {
      const n = parseFloat(deg[1]);
      angle = deg[2] === 'turn' ? n * 360 : deg[2] === 'rad' ? (n * 180) / Math.PI : n;
      args.shift();
    } else if (head.startsWith('to ')) {
      const words = head.slice(3).split(/\s+/);
      const sx = words.includes('right') ? 1 : words.includes('left') ? -1 : 0;
      const sy = words.includes('bottom') ? 1 : words.includes('top') ? -1 : 0;
      angle = sx && sy ? [sx, sy] : sx ? (sx > 0 ? 90 : 270) : sy > 0 ? 180 : 0;
      args.shift();
    }
    const stops: LinearSpec['stops'] = [];
    let ok = true;
    for (const arg of args) {
      const pos = /\s(-?[\d.]+)%$/.exec(arg);
      const color = pos ? arg.slice(0, pos.index).trim() : arg;
      if (!pos && /\d(px|em|rem)$/.test(arg)) ok = false;
      stops.push({ color, at: pos ? parseFloat(pos[1]) / 100 : null });
    }
    if (ok && stops.length >= 2) {
      if (stops[0].at == null) stops[0].at = 0;
      if (stops[stops.length - 1].at == null) stops[stops.length - 1].at = 1;
      for (let i = 1; i < stops.length - 1; i++) {
        if (stops[i].at != null) continue;
        let j = i;
        while (stops[j].at == null) j++;
        const from = stops[i - 1].at!;
        const to = stops[j].at!;
        for (let k = i; k < j; k++) stops[k].at = from + ((to - from) * (k - i + 1)) / (j - i + 1);
      }
      spec = { angle, stops };
    }
  }
  linearCache.set(layer, spec);
  return spec;
};

const makeLinear = (ctx: CanvasRenderingContext2D, spec: LinearSpec, x: number, y: number, w: number, h: number) => {
  let dx: number;
  let dy: number;
  if (Array.isArray(spec.angle)) {
    const [sx, sy] = spec.angle;
    const n = Math.hypot(w, h) || 1;
    dx = (sx * h) / n;
    dy = (sy * w) / n;
  } else {
    const rad = (spec.angle * Math.PI) / 180;
    dx = Math.sin(rad);
    dy = -Math.cos(rad);
  }
  const half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const gradient = ctx.createLinearGradient(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half);
  for (const stop of spec.stops) {
    try {
      gradient.addColorStop(Math.max(0, Math.min(1, stop.at ?? 0)), stop.color);
    } catch {
      return null;
    }
  }
  return gradient;
};

type BoxStyle = { color: string | null; layers: LinearSpec[]; radius: number; key: string };

const boxStyleOf = (el: HTMLElement): BoxStyle | null => {
  const style = getComputedStyle(el);
  const bg = style.backgroundColor;
  const color = bg && bg !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(bg) ? bg : null;
  const image = style.backgroundImage;
  const layers =
    image && image !== 'none' && !image.includes('url(')
      ? splitTop(image)
          .map(parseLinear)
          .filter((spec): spec is LinearSpec => spec != null)
          .reverse()
      : [];
  if (!color && layers.length === 0) return null;
  const radius = parseFloat(style.borderTopLeftRadius) || 0;
  return { color, layers, radius, key: `${bg}|${image}|${radius}` };
};

// ---------------------------------------------------------------- text

const fontOf = (style: CSSStyleDeclaration) =>
  `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;

const transformText = (text: string, mode: string) =>
  mode === 'uppercase' ? text.toUpperCase() : mode === 'lowercase' ? text.toLowerCase() : text;

const textRange = typeof document !== 'undefined' ? document.createRange() : null;

// Draws the text inside an element word by word, at the boxes the browser laid
// each word out in, so it lines up with the real text (wrapping, alignment and all).
const paintText = (
  ctx: CanvasRenderingContext2D,
  host: HTMLElement,
  view: { left: number; top: number; right: number; bottom: number }
) => {
  if (!textRange) return;
  const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
  const canSpace = 'letterSpacing' in ctx;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue ?? '';
    const parent = node.parentElement;
    if (!parent || !text.trim()) continue;
    const style = getComputedStyle(parent);
    if (style.visibility === 'hidden') continue;
    const chain = chainOf(parent);
    if (chain.opacity <= 0.01) continue;
    ctx.save();
    ctx.globalAlpha = Math.min(1, chain.opacity);
    ctx.font = fontOf(style);
    const fill = style.webkitTextFillColor;
    ctx.fillStyle = fill && fill !== style.color && !/rgba\(.*,\s*0\)$/.test(fill) ? fill : style.color;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    if (canSpace) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing;
    const metrics = ctx.measureText('Hg');
    const ascent = metrics.fontBoundingBoxAscent ?? metrics.actualBoundingBoxAscent;
    const descent = metrics.fontBoundingBoxDescent ?? metrics.actualBoundingBoxDescent;
    const words = /\S+/g;
    for (let match = words.exec(text); match; match = words.exec(text)) {
      textRange.setStart(node, match.index);
      textRange.setEnd(node, match.index + match[0].length);
      const rects = textRange.getClientRects();
      const rect = rects[0];
      if (!rect || !intersects(rect, view.left, view.top, view.right, view.bottom)) continue;
      // A range's box is the font's content area; the baseline sits ascent below
      // its top, centred if the box is taller than the font.
      const y = rect.top + (rect.height - (ascent + descent)) / 2 + ascent;
      ctx.fillText(transformText(match[0], style.textTransform), rect.left, y);
    }
    ctx.restore();
  }
};

// ---------------------------------------------------------------- scene

type Kind = 'image' | 'canvas' | 'video' | 'box' | 'text' | 'painter' | 'glass';

// How every glass looks, by its element, so other glasses can draw a stand-in
// for it. A group's shapes each stand in on their own, with the group's look.
export type GlassLook = {
  tone: () => 'light' | 'dark';
  tint: () => string | undefined;
  shapes?: () => HTMLElement[];
};
const glassLooks = new WeakMap<HTMLElement, GlassLook>();
const shapeOwner = new WeakMap<HTMLElement, HTMLElement>();
export const registerGlassLook = (element: HTMLElement, look: GlassLook) => {
  glassLooks.set(element, look);
  scene.dirty = true;
};
export const unregisterGlassLook = (element: HTMLElement) => {
  glassLooks.delete(element);
  scene.dirty = true;
};
const lookOf = (node: HTMLElement) => glassLooks.get(node) ?? glassLooks.get(shapeOwner.get(node)!);

type SceneEntry = {
  node: HTMLElement;
  kind: Kind;
  clips: ClipCandidate[];
  behind: boolean;
  box?: BoxStyle;
  painter?: Painter;
  /** Own corner radius (layout px) of an image, canvas or video, so it's drawn rounded like on screen. */
  radius?: number;
};

// Everything the capture needs that only changes when the DOM does. Shared by
// every glass, rebuilt on mutation (and at most once a second as a safety net).
const scene = {
  entries: [] as SceneEntry[],
  bg: '#ffffff',
  dirty: true,
  builtAt: 0,
  observer: null as MutationObserver | null,
  users: 0
};

const SCENE_TTL_MS = 1000;
const BASE_SELECTOR = 'img, canvas, video, [data-glass-box], [data-glass-text]';

const rebuildScene = () => {
  clipMemo.clear();
  behindMemo.clear();
  const selector = [BASE_SELECTOR, ...[...painters].map((p) => p.selector)].join(', ');
  const behind: SceneEntry[] = [];
  const front: SceneEntry[] = [];
  // Text containers already drawn, so what's nested in one can go underneath it.
  const textEntries = new Map<Element, { list: SceneEntry[]; entry: SceneEntry }>();
  document.querySelectorAll<HTMLElement>(selector).forEach((node) => {
    if (node.closest('[data-glass-ignore]')) return;
    // Another glass: its WebGL surface can't be read in step with this one, so it's
    // drawn as a frosted stand-in of its shape (a glass never draws itself).
    if (node instanceof HTMLCanvasElement && node.hasAttribute('data-snell-surface')) {
      const host = node.parentElement;
      if (host && !host.closest('[data-glass-ignore]')) {
        const isBehind = stackSide(host) ?? false;
        const list = isBehind ? behind : front;
        // Below the glass's own tagged text or boxes, which were collected first
        // when the host itself is tagged.
        const first = list.findIndex((e) => host.contains(e.node));
        const shapes = glassLooks.get(host)?.shapes?.() ?? [host];
        const standIns = shapes.map((shape): SceneEntry => {
          if (shape !== host) shapeOwner.set(shape, host);
          return { node: shape, kind: 'glass', clips: clipsFrom(shape.parentElement), behind: isBehind };
        });
        if (first < 0) list.push(...standIns);
        else list.splice(first, 0, ...standIns);
      }
      return;
    }
    // Inside a text container its words are already drawn by that container,
    // but its own fill or media isn't: add those just below the container's text
    // (a code block's background, an inline image), never its words again.
    const textHost = node.parentElement?.closest('[data-glass-text]');
    if (textHost) {
      const host = textEntries.get(textHost);
      if (!host) return;
      const nested: SceneEntry[] = [];
      const clips = clipsFrom(node.parentElement);
      const isBehind = host.entry.behind;
      if (node instanceof HTMLImageElement) nested.push({ node, kind: 'image', clips, behind: isBehind });
      else if (node instanceof HTMLCanvasElement) nested.push({ node, kind: 'canvas', clips, behind: isBehind });
      else if (node instanceof HTMLVideoElement) nested.push({ node, kind: 'video', clips, behind: isBehind });
      else if (node.hasAttribute('data-glass-box')) {
        const box = boxStyleOf(node);
        if (box) nested.push({ node, kind: 'box', clips, behind: isBehind, box });
      }
      for (const item of nested) {
        if (item.kind !== 'box') item.radius = parseFloat(getComputedStyle(node).borderTopLeftRadius) || 0;
        host.list.splice(host.list.indexOf(host.entry), 0, item);
      }
      return;
    }
    let entry: SceneEntry | null = null;
    const clips = clipsFrom(node.parentElement);
    const isBehind = stackSide(node) ?? false;
    const painter = [...painters].find((p) => node.matches(p.selector));
    if (painter) entry = { node, kind: 'painter', clips, behind: isBehind, painter };
    else if (node instanceof HTMLImageElement) entry = { node, kind: 'image', clips, behind: isBehind };
    else if (node instanceof HTMLCanvasElement) entry = { node, kind: 'canvas', clips, behind: isBehind };
    else if (node instanceof HTMLVideoElement) entry = { node, kind: 'video', clips, behind: isBehind };
    else {
      // A box can also hold text: its background first, then its words.
      if (node.hasAttribute('data-glass-box')) {
        const box = boxStyleOf(node);
        if (box) (isBehind ? behind : front).push({ node, kind: 'box', clips, behind: isBehind, box });
      }
      if (node.hasAttribute('data-glass-text')) entry = { node, kind: 'text', clips, behind: isBehind };
    }
    if (entry && (entry.kind === 'image' || entry.kind === 'canvas' || entry.kind === 'video')) {
      entry.radius = parseFloat(getComputedStyle(node).borderTopLeftRadius) || 0;
    }
    if (entry) {
      const list = isBehind ? behind : front;
      list.push(entry);
      if (entry.kind === 'text') textEntries.set(node, { list, entry });
    }
  });
  scene.entries = behind.concat(front);
  const bg = getComputedStyle(document.body).backgroundColor;
  const rootBg = getComputedStyle(document.documentElement).backgroundColor;
  const opaque = (c: string) => c && c !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(c);
  scene.bg = opaque(bg) ? bg : opaque(rootBg) ? rootBg : '#ffffff';
  clipMemo.clear();
  behindMemo.clear();
  scene.dirty = false;
  scene.builtAt = performance.now();
};

export const retainScene = () => {
  scene.users += 1;
  if (scene.observer) return;
  scene.observer = new MutationObserver(() => {
    scene.dirty = true;
  });
  scene.observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    // Not style/class: animations change those every frame. Style-only changes
    // (a new background on a box) are picked up by the once-a-second rebuild.
    attributeFilter: ['src', 'data-glass-box', 'data-glass-text', 'data-glass-ignore', 'data-glass-shape']
  });
  scene.dirty = true;
};

export const releaseScene = () => {
  scene.users = Math.max(0, scene.users - 1);
  if (scene.users > 0 || !scene.observer) return;
  scene.observer.disconnect();
  scene.observer = null;
  scene.entries = [];
};

/** Forces the glass to re-read the page structure (rarely needed; DOM changes are observed). */
export const invalidateBackdrop = () => {
  scene.dirty = true;
};

const ensureScene = () => {
  if (scene.dirty || performance.now() - scene.builtAt > SCENE_TTL_MS) rebuildScene();
};

// ---------------------------------------------------------------- capture

type VisibleItem = { entry: SceneEntry; rect: DOMRect; chain: ChainInfo; order: number };

export type Backdrop = {
  view: { left: number; top: number; width: number; height: number };
  items: VisibleItem[];
  background: string;
  /** Changes whenever the painted result would; equal strings mean the last capture still holds */
  signature: string;
  /** Something under the glass changes on its own (canvas, video, live painter) */
  live: boolean;
};

const animatingInside = (node: HTMLElement) => {
  if (typeof node.getAnimations !== 'function') return false;
  try {
    return node.getAnimations({ subtree: true }).some((a) => a.playState === 'running');
  } catch {
    return false;
  }
};

// One value per animation frame, shared by every glass rendering in it.
let stamp = 0;
let stampAt = -1;
const frameStamp = () => {
  const now = performance.now();
  if (now - stampAt > 4) {
    stamp++;
    stampAt = now;
  }
  return stamp;
};

// Firefox keeps 2D canvases on the GPU and reads one back every time it is
// copied into a CPU-backed canvas or uploaded to WebGL. There, the glass capture
// is CPU-backed (one cheap upload), and each live source (a canvas or a video)
// is read back once per frame into a shared copy that every glass then draws
// from, instead of once per glass. Chrome and Safari copy GPU canvases cheaply.
export const CPU_CAPTURE = typeof navigator !== 'undefined' && /firefox/i.test(navigator.userAgent);

type Snapshot = { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; stamp: number };
const snapshots = new WeakMap<HTMLCanvasElement | HTMLVideoElement, Snapshot>();

const liveSource = (source: HTMLCanvasElement | HTMLVideoElement): CanvasImageSource => {
  if (!CPU_CAPTURE) return source;
  const w = source instanceof HTMLVideoElement ? source.videoWidth : source.width;
  const h = source instanceof HTMLVideoElement ? source.videoHeight : source.height;
  if (w < 1 || h < 1) return source;
  let snap = snapshots.get(source);
  if (!snap) {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return source;
    snap = { canvas, ctx, stamp: -1 };
    snapshots.set(source, snap);
  }
  const now = frameStamp();
  if (snap.stamp !== now) {
    if (snap.canvas.width !== w || snap.canvas.height !== h) {
      snap.canvas.width = w;
      snap.canvas.height = h;
    } else {
      snap.ctx.clearRect(0, 0, w, h);
    }
    snap.ctx.drawImage(source, 0, 0);
    snap.stamp = now;
  }
  return snap.canvas;
};

// The cheap half of a capture: what overlaps the glass, in paint order, plus a
// fingerprint of everything that affects the picture. No pixels are touched.
export const collectBackdrop = (
  glass: HTMLElement,
  scope: Element,
  background: string | undefined,
  left: number,
  top: number,
  width: number,
  height: number
): Backdrop => {
  const right = left + width;
  const bottom = top + height;
  ensureScene();
  const items: VisibleItem[] = [];
  scene.entries.forEach((entry, order) => {
    const { node } = entry;
    if (!node.isConnected || glass.contains(node) || !scope.contains(node)) return;
    const rect = rectOf(node);
    if (rect.width < 1 || rect.height < 1 || !intersects(rect, left, top, right, bottom)) return;
    if (entry.kind === 'image') {
      const img = node as HTMLImageElement;
      if (!(img.complete && img.naturalWidth > 0 && readableImage(img))) return;
    }
    if (entry.kind === 'video' && (node as HTMLVideoElement).readyState < 2) return;
    const chain = chainOf(node);
    if (chain.opacity <= 0.01 || chain.warp) return;
    // Only glasses underneath this one show through it: lower in the stack, or
    // level with it and earlier in the page.
    if (entry.kind === 'glass') {
      const ownZ = chainOf(glass).z;
      const later = glass.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING;
      if (chain.z > ownZ || (chain.z === ownZ && later && !node.contains(glass))) return;
    }
    items.push({ entry, rect, chain, order });
  });
  items.sort((a, b) => Number(b.entry.behind) - Number(a.entry.behind) || a.chain.z - b.chain.z || a.order - b.order);

  const bg = background ?? scene.bg;
  let live = false;
  const parts: (string | number)[] = [bg, q(left), q(top), q(width), q(height)];
  for (const { entry, rect, chain, order } of items) {
    const { node } = entry;
    if (entry.kind === 'canvas' || entry.kind === 'video' || entry.painter?.live) live = true;
    parts.push(order, entry.kind, q(rect.left), q(rect.top), q(rect.width), q(rect.height));
    parts.push(Math.round(chain.opacity * 1000), Math.round(chain.brightness * 1000), chain.z);
    if (entry.kind === 'image') parts.push((node as HTMLImageElement).currentSrc || (node as HTMLImageElement).src);
    if (entry.kind === 'box') parts.push(entry.box!.key);
    if (entry.kind === 'glass') {
      const look = lookOf(node);
      const style = getComputedStyle(node);
      parts.push(look?.tone() ?? 'light', look?.tint() ?? '', style.borderRadius);
    }
    if (entry.kind === 'text') parts.push(node.textContent?.length ?? 0);
    // Text and boxes are fingerprinted by their own box, but what's inside can
    // move without it (letters animating in, a gradient transition). While any
    // CSS or Web Animation runs inside, the fingerprint changes every frame so the
    // capture follows it.
    if ((entry.kind === 'text' || entry.kind === 'box') && animatingInside(node)) parts.push('anim', frameStamp());
    if (entry.painter?.signature) parts.push(entry.painter.signature(node));
  }
  return { view: { left, top, width, height }, items, background: bg, signature: parts.join('|'), live };
};

// The part of the bitmap an object-fit: cover image actually shows.
const sourceRect = (img: HTMLImageElement, boxW: number, boxH: number) => {
  const nw = img.naturalWidth;
  const nh = img.naturalHeight;
  if (getComputedStyle(img).objectFit !== 'cover' || boxW <= 0 || boxH <= 0) return { sx: 0, sy: 0, sw: nw, sh: nh };
  const scale = Math.max(boxW / nw, boxH / nh);
  const sw = boxW / scale;
  const sh = boxH / scale;
  return { sx: (nw - sw) / 2, sy: (nh - sh) / 2, sw, sh };
};

// Clips to a media element's own rounded corners, in its frame (call after inFrame).
const clipOwnRadius = (
  ctx: CanvasRenderingContext2D,
  node: Element,
  frame: Frame,
  at: { x: number; y: number; w: number; h: number },
  radius: number | undefined
) => {
  if (!radius) return;
  ctx.beginPath();
  roundRect(ctx, at.x, at.y, at.w, at.h, radiusIn(node, frame, radius));
  ctx.clip();
};

// What another glass looks like from behind this one: its rounded shape, frosted
// in its tone, with a bright rim and a soft drop shadow. Not refracted, but close
// enough at a glance, and it never depends on the order glasses render in.
const paintGlassStandIn = (ctx: CanvasRenderingContext2D, node: HTMLElement, rect: DOMRect) => {
  const frame = frameOf(node, rect);
  const at = inFrame(ctx, frame);
  const style = getComputedStyle(node);
  const w = node.offsetWidth || rect.width;
  const h = node.offsetHeight || rect.height;
  const r = (
    ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomRightRadius', 'borderBottomLeftRadius'] as const
  ).map((prop) => {
    const css = style[prop].split(' ')[0] ?? '';
    const px = css.endsWith('%') ? (parseFloat(css) / 100) * Math.min(w, h) : parseFloat(css) || 0;
    return radiusIn(node, frame, px);
  });
  const look = lookOf(node);
  const dark = look?.tone() === 'dark';
  const tint = look?.tint();

  const shape = () => {
    ctx.beginPath();
    roundRect(ctx, at.x, at.y, at.w, at.h, r);
  };
  ctx.save();
  shape();
  ctx.shadowColor = dark ? 'rgba(0, 0, 0, 0.35)' : 'rgba(20, 20, 20, 0.16)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  const fill = ctx.createLinearGradient(0, at.y, 0, at.y + at.h);
  if (dark) {
    fill.addColorStop(0, 'rgba(58, 58, 62, 0.82)');
    fill.addColorStop(1, 'rgba(28, 28, 32, 0.88)');
  } else {
    fill.addColorStop(0, 'rgba(255, 255, 255, 0.86)');
    fill.addColorStop(1, 'rgba(246, 246, 248, 0.74)');
  }
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();
  if (tint) {
    ctx.save();
    shape();
    ctx.globalAlpha *= 0.6;
    ctx.fillStyle = tint;
    ctx.fill();
    ctx.restore();
  }
  shape();
  ctx.lineWidth = 1;
  ctx.strokeStyle = dark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(255, 255, 255, 0.95)';
  ctx.stroke();
};

// The expensive half: repaints the backdrop into the 2D capture.
export const paintBackdrop = (ctx: CanvasRenderingContext2D, backdrop: Backdrop, scaleX: number, scaleY: number) => {
  const { left, top, width, height } = backdrop.view;
  ctx.setTransform(scaleX, 0, 0, scaleY, -left * scaleX, -top * scaleY);
  ctx.clearRect(left, top, width, height);
  ctx.fillStyle = backdrop.background;
  ctx.fillRect(left, top, width, height);
  const view = { left, top, right: left + width, bottom: top + height };

  const canFilter = 'filter' in ctx;
  for (const { entry, rect, chain } of backdrop.items) {
    const { node, clips, box, kind, painter } = entry;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, chain.opacity));
    if (canFilter && Math.abs(chain.brightness - 1) > 0.01) ctx.filter = `brightness(${chain.brightness})`;
    applyClips(ctx, clips, rect);
    try {
      if (kind === 'box' && box) {
        const frame = frameOf(node, rect);
        const at = inFrame(ctx, frame);
        ctx.beginPath();
        roundRect(ctx, at.x, at.y, at.w, at.h, radiusIn(node, frame, box.radius));
        if (box.color) {
          ctx.fillStyle = box.color;
          ctx.fill();
        }
        for (const layer of box.layers) {
          const gradient = makeLinear(ctx, layer, at.x, at.y, at.w, at.h);
          if (!gradient) continue;
          ctx.fillStyle = gradient;
          ctx.fill();
        }
      } else if (kind === 'glass') {
        paintGlassStandIn(ctx, node, rect);
      } else if (kind === 'text') {
        paintText(ctx, node, view);
      } else if (kind === 'canvas') {
        const frame = frameOf(node, rect);
        const at = inFrame(ctx, frame);
        clipOwnRadius(ctx, node, frame, at, entry.radius);
        ctx.drawImage(liveSource(node as HTMLCanvasElement), at.x, at.y, at.w, at.h);
      } else if (kind === 'video') {
        const video = node as HTMLVideoElement;
        const frame = frameOf(node, rect);
        const at = inFrame(ctx, frame);
        clipOwnRadius(ctx, node, frame, at, entry.radius);
        const fit = getComputedStyle(video).objectFit;
        const source = liveSource(video);
        if (fit === 'cover' && video.videoWidth > 0) {
          const s = Math.max(at.w / video.videoWidth, at.h / video.videoHeight);
          const sw = at.w / s;
          const sh = at.h / s;
          ctx.drawImage(source, (video.videoWidth - sw) / 2, (video.videoHeight - sh) / 2, sw, sh, at.x, at.y, at.w, at.h);
        } else {
          ctx.drawImage(source, at.x, at.y, at.w, at.h);
        }
      } else if (kind === 'image') {
        const img = node as HTMLImageElement;
        const frame = frameOf(node, rect);
        const at = inFrame(ctx, frame);
        clipOwnRadius(ctx, node, frame, at, entry.radius);
        const { sx, sy, sw, sh } = sourceRect(img, img.offsetWidth, img.offsetHeight);
        ctx.drawImage(img, sx, sy, sw, sh, at.x, at.y, at.w, at.h);
      } else if (kind === 'painter' && painter) {
        painter.paint({ ctx, element: node, rect });
      }
    } catch {
      // One bad source (a broken image, a painter that threw) shouldn't stop the rest.
    }
    ctx.restore();
  }
};

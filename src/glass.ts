import {
  CPU_CAPTURE,
  collectBackdrop,
  paintBackdrop,
  registerGlassLook,
  releaseScene,
  resetFrameCache,
  retainScene,
  unregisterGlassLook
} from './backdrop';
import { FRAG, MAX_SHAPES, VERT } from './shader';

/** Corner radii in CSS px: top-left, top-right, bottom-right, bottom-left. */
export type Corners = [number, number, number, number];
/** Ready-made looks. Options you pass win over the preset's. */
export type GlassPreset = 'nav' | 'button' | 'card' | 'lens' | 'panel';
/** Shape of the rounded edge: a smooth squircle, a quarter circle, or one flat facet. */
export type BezelProfile = 'squircle' | 'circle' | 'chamfer';
/** Why the CSS stand-in is showing instead of the WebGL glass. */
export type FallbackReason = 'no-webgl2' | 'shader' | 'context-lost';

export type GlassOptions = {
  /** Start from a ready-made look ('nav', 'button', 'card', 'lens', 'panel'); other options override it. */
  preset?: GlassPreset;
  /**
   * 'light' washes the top with white; 'dark' with a smoky tint. 'auto' picks by how
   * bright the content behind is, and eases between them. Default 'light'.
   */
  tone?: 'light' | 'dark' | 'auto';
  /** A colour the glass is tinted with (any CSS colour). Its alpha is the strength. */
  tint?: string;
  /** Corner radius in CSS px, or one per corner [tl, tr, br, bl]. Default: the element's own border-radius. */
  radius?: number | Corners;
  /** 0 = clear, 1 = fully frosted. Fractions blend, so it can be animated. Default 0. */
  frost?: number;
  /** Frost blur radius (gaussian sigma) in CSS px. Default 9. */
  blur?: number;
  /** Index of refraction. 1 = no bending; glass is ~1.5. Default 1.5. */
  ior?: number;
  /** How far red and blue split at the edge (chromatic aberration). Default 0.14. */
  dispersion?: number;
  /** Thickness of the slab in CSS px: how far the edge reaches for what it shows. Default 50. */
  depth?: number;
  /** Width of the rounded edge in CSS px, where all the bending happens. Default 36. */
  bezel?: number;
  /** Shape of the rounded edge. Default 'squircle'. */
  bezelProfile?: BezelProfile;
  /** Strength of the top-down white (or dark) wash, 0..~1.5. Default 0.35. */
  wash?: number;
  /** Colour saturation of what's seen through the glass. Default 1.1. */
  saturation?: number;
  /** Strength of the rim light and sheen. Default 1. */
  shine?: number;
  /** Where the light comes from, in degrees clockwise from straight up. Default -33 (upper left). */
  lightAngle?: number;
  /** How much the light turns toward the pointer, 0..1. Default 0.8 (0 with reduced motion). */
  lightFollow?: number;
  /** Responds to presses: a glow from the touch point, a brighter rim and a slight grow. Default false. */
  interactive?: boolean;
  /** How much a pressed glass grows (with `interactive`), via the CSS `scale` property. 1 = not at all. Default 1.05. */
  pressScale?: number;
  /** Stops rendering and keeps the last frame. */
  paused?: boolean;
  /** Only things inside this element are seen through the glass. Default document.body. */
  backdrop?: Element | null;
  /** Colour under everything. Default: the page background. */
  background?: string;
  /** How often (ms) a live source under the glass (canvas, video) is re-captured. Default 33. */
  liveInterval?: number;
  /** Highest device pixel ratio rendered at. Lower it for big glasses on weak GPUs. Default 2. */
  maxDpr?: number;
  /** Called once the WebGL glass has drawn its first frame. */
  onReady?: () => void;
  /** Called when the CSS stand-in shows instead (no WebGL2, a shader error, a lost context). */
  onFallback?: (reason: FallbackReason) => void;
  /** Called with the tone in use whenever it changes (and once at the start). Useful with tone: 'auto'. */
  onToneChange?: (tone: 'light' | 'dark') => void;
};

export type GlassGroupOptions = GlassOptions & {
  /**
   * How close (CSS px) shapes must come before they melt together, and how
   * soft the join is. 0 = never merge. Default 20.
   */
  merge?: number;
  /** Selector for the shapes inside the group. Default '[data-glass-shape]'. */
  shapes?: string;
};

export type Glass = {
  readonly element: HTMLElement;
  /** True once WebGL drew its first frame (false where WebGL2 is unavailable). */
  readonly ready: boolean;
  /** The tone in use: with tone: 'auto', the one picked for what's behind. */
  readonly tone: 'light' | 'dark';
  /** Changes options; takes effect on the next frame. */
  set: (options: Partial<GlassGroupOptions>) => void;
  /**
   * Renders now. Call it right after moving or resizing the element inside your
   * own requestAnimationFrame callback, so the glass matches it in the same frame.
   */
  render: () => void;
  /** Stops rendering and removes everything the glass added. */
  destroy: () => void;
};

// See CPU_CAPTURE: in Firefox a GPU canvas costs ~3-6 ms per texImage2D.
const CAPTURE_CONTEXT: CanvasRenderingContext2DSettings = { willReadFrequently: CPU_CAPTURE };

const DEFAULTS = {
  tone: 'light' as 'light' | 'dark' | 'auto',
  frost: 0,
  blur: 9,
  ior: 1.5,
  dispersion: 0.14,
  depth: 50,
  bezel: 36,
  bezelProfile: 'squircle' as BezelProfile,
  wash: 0.35,
  saturation: 1.1,
  shine: 1,
  lightAngle: -33,
  lightFollow: 0.8,
  interactive: false,
  pressScale: 1.05,
  liveInterval: 33,
  maxDpr: 2,
  merge: 20,
  shapes: '[data-glass-shape]'
};

export const PRESETS: Record<GlassPreset, GlassOptions> = {
  nav: { wash: 0.85, depth: 44, bezel: 30 },
  button: { wash: 0.6, depth: 36, bezel: 24, interactive: true },
  card: { tone: 'dark', wash: 0.95, radius: 32 },
  lens: { wash: 0.05, depth: 90, bezel: 110, dispersion: 0.24, radius: 999 },
  panel: { frost: 0.85, blur: 12, wash: 0.4 }
};

const PROFILE_ID: Record<BezelProfile, number> = { squircle: 0, circle: 1, chamfer: 2 };

// Padding only has to cover the blur's reach, since refraction pulls inward.
const PAD_CSS = 24;
const MAX_TAPS = 12;
// GPU buffers and the canvas grow and shrink in steps of this many device px, so
// a glass that changes size every frame reuses them instead of reallocating.
// Safari in particular is slow to resize WebGL canvases.
const ALLOC_STEP = 128;
const BLUR_ROWS_STEP = 64;
const SHRINK_AFTER_FRAMES = 30;
const stepUp = (n: number, step: number) => Math.ceil(n / step) * step;
const LIGHT_EASE = 0.12;
// tone: 'auto' measures what's behind at most this often, and switches with hysteresis.
const TONE_PROBE_MS = 150;
const TONE_TO_DARK = 0.42;
const TONE_TO_LIGHT = 0.52;
const TONE_EASE_MS = 220;
const PRESS_IN_MS = 70;
const PRESS_OUT_MS = 180;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

// Drops undefined, so `{ radius: undefined }` doesn't hide a preset's or default's value.
const defined = <T extends object>(o: T | undefined): Partial<T> => {
  const out: Partial<T> = {};
  if (!o) return out;
  for (const key of Object.keys(o) as (keyof T)[]) if (o[key] !== undefined) out[key] = o[key];
  return out;
};

const resolve = (options: GlassGroupOptions) => {
  const preset = options.preset ? PRESETS[options.preset] : undefined;
  return { ...DEFAULTS, ...defined(preset), ...defined(options) } as typeof DEFAULTS &
    Omit<GlassGroupOptions, keyof typeof DEFAULTS>;
};

// One shared pointer listener; every glass reads the last position.
const pointer = { x: NaN, y: NaN, users: 0 };
const onPointerMove = (event: PointerEvent) => {
  pointer.x = event.clientX;
  pointer.y = event.clientY;
};
const retainPointer = () => {
  if (pointer.users++ === 0) {
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerMove, { passive: true, capture: true });
  }
};
const releasePointer = () => {
  if (--pointer.users === 0) {
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerdown', onPointerMove, { capture: true });
  }
};

// Any CSS colour to straight RGBA 0..1, by letting a 1x1 canvas paint it.
const colourCache = new Map<string, [number, number, number, number] | null>();
let colourCtx: CanvasRenderingContext2D | null | undefined;
export const parseColour = (value: string | undefined): [number, number, number, number] | null => {
  if (!value) return null;
  const cached = colourCache.get(value);
  if (cached !== undefined) return cached;
  if (colourCtx === undefined) {
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    colourCtx = c.getContext('2d', { willReadFrequently: true });
  }
  let out: [number, number, number, number] | null = null;
  if (colourCtx && CSS.supports('color', value)) {
    colourCtx.clearRect(0, 0, 1, 1);
    colourCtx.fillStyle = value;
    colourCtx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = colourCtx.getImageData(0, 0, 1, 1).data;
    out = [r / 255, g / 255, b / 255, a / 255];
  }
  // Animated tints make a new string every frame: keep the cache small.
  if (colourCache.size > 64) colourCache.clear();
  colourCache.set(value, out);
  return out;
};

// Average brightness of part of a canvas, read through a tiny shared canvas.
const PROBE = 8;
let probeCtx: CanvasRenderingContext2D | null | undefined;
const measureLuma = (src: HTMLCanvasElement, x: number, y: number, w: number, h: number) => {
  if (probeCtx === undefined) {
    const c = document.createElement('canvas');
    c.width = c.height = PROBE;
    probeCtx = c.getContext('2d', { willReadFrequently: true });
  }
  if (!probeCtx || w < 1 || h < 1) return null;
  probeCtx.clearRect(0, 0, PROBE, PROBE);
  probeCtx.drawImage(src, x, y, w, h, 0, 0, PROBE, PROBE);
  const data = probeCtx.getImageData(0, 0, PROBE, PROBE).data;
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
  return sum / (PROBE * PROBE * 255);
};

const CORNER_PROPS = [
  'borderTopLeftRadius',
  'borderTopRightRadius',
  'borderBottomRightRadius',
  'borderBottomLeftRadius'
] as const;

// Computed radii can stay percentages (50% for a circle): resolve them against
// the box. Elliptical radii ("40px 20px") use the first value.
const cssCorners = (style: CSSStyleDeclaration, w: number, h: number): Corners =>
  CORNER_PROPS.map((prop) => {
    const value = style[prop].split(' ')[0] ?? '';
    const n = value.endsWith('%') ? (parseFloat(value) / 100) * Math.min(w, h) : parseFloat(value);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }) as Corners;

const asCorners = (r: number | Corners): Corners => (typeof r === 'number' ? [r, r, r, r] : r);
const radiusCss = (r: number | Corners) =>
  typeof r === 'number' ? `${r}px` : r.map((n) => `${n}px`).join(' ');

const compile = (gl: WebGL2RenderingContext, type: number, source: string) => {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.warn('[snell-glass] shader failed to compile:', gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
};

// Until WebGL draws (or where it can't), a plain CSS glass stands in.
const FALLBACK = {
  light: {
    background:
      'linear-gradient(180deg, rgba(255,255,255,0.55) 0%, rgba(255,255,255,0.25) 50%, rgba(255,255,255,0.1) 100%)',
    boxShadow:
      'inset 0 1px 0 rgba(255,255,255,0.9), inset 0 0 0 1px rgba(255,255,255,0.55), 0 8px 28px rgba(0,0,0,0.12)'
  },
  dark: {
    background: 'linear-gradient(180deg, rgba(0,0,0,0.5) 0%, rgba(0,0,0,0.25) 50%, rgba(0,0,0,0.15) 100%)',
    boxShadow:
      'inset 0 1px 0 rgba(255,255,255,0.25), inset 0 0 0 1px rgba(255,255,255,0.14), 0 8px 28px rgba(0,0,0,0.3)'
  }
};
const fallbackBackground = (tone: 'light' | 'dark', tint: [number, number, number, number] | null) => {
  if (!tint || tint[3] <= 0) return FALLBACK[tone].background;
  const [r, g, b, a] = tint.map((n, i) => (i < 3 ? Math.round(n * 255) : n));
  const at = (k: number) => `rgba(${r},${g},${b},${(a * k).toFixed(3)})`;
  return `linear-gradient(180deg, ${at(0.7)} 0%, ${at(0.5)} 50%, ${at(0.4)} 100%)`;
};
const SHADOW = {
  light: '0 6px 22px rgba(0,0,0,0.12), 0 1px 3px rgba(0,0,0,0.08)',
  dark: '0 6px 22px rgba(0,0,0,0.32), 0 1px 3px rgba(0,0,0,0.2)'
};
// A group's shapes merge, so their shadow is drawn from the canvas's alpha.
const GROUP_SHADOW = {
  light: 'drop-shadow(0 6px 11px rgba(0,0,0,0.12)) drop-shadow(0 1px 1.5px rgba(0,0,0,0.08))',
  dark: 'drop-shadow(0 6px 11px rgba(0,0,0,0.32)) drop-shadow(0 1px 1.5px rgba(0,0,0,0.2))'
};

// Inline styles the glass may change on an element, restored on destroy.
const STYLE_PROPS = [
  'position',
  'isolation',
  'background',
  'box-shadow',
  'backdrop-filter',
  '-webkit-backdrop-filter',
  'border-radius',
  'scale'
] as const;
type StyleProp = (typeof STYLE_PROPS)[number];

type Shape = { el: HTMLElement; x: number; y: number; w: number; h: number; corners: Corners };

const createSurface = (element: HTMLElement, initial: GlassGroupOptions, isGroup: boolean): Glass => {
  let options: GlassGroupOptions = { ...initial };
  let o = resolve(options);
  const reducedMotion =
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  // --- Inline styles we touch, per element, so destroy puts them all back.
  const saved = new Map<HTMLElement, Record<StyleProp, string>>();
  const save = (el: HTMLElement) => {
    if (saved.has(el)) return;
    const record = {} as Record<StyleProp, string>;
    for (const prop of STYLE_PROPS) record[prop] = el.style.getPropertyValue(prop);
    saved.set(el, record);
  };
  const restore = (el: HTMLElement, props: readonly StyleProp[] = STYLE_PROPS) => {
    const record = saved.get(el);
    if (!record) return;
    for (const prop of props) el.style.setProperty(prop, record[prop]);
  };

  // --- Group members: re-read when the DOM inside the group changes.
  let members: HTMLElement[] = [];
  let membersDirty = true;
  const memberObserver = isGroup
    ? new MutationObserver(() => {
        membersDirty = true;
      })
    : null;
  memberObserver?.observe(element, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-glass-shape', 'class'] });
  const readMembers = () => {
    if (!isGroup) return [element];
    if (membersDirty) {
      membersDirty = false;
      const next = [...element.querySelectorAll<HTMLElement>(o.shapes)];
      if (next.length > MAX_SHAPES && members.length <= MAX_SHAPES)
        console.warn(`[snell-glass] a glass group draws at most ${MAX_SHAPES} shapes; the rest are skipped.`);
      for (const el of members) if (!next.includes(el)) restore(el);
      members = next.slice(0, MAX_SHAPES);
      for (const el of members) save(el);
      applyRadius();
      applyFallback(!ready);
    }
    return members;
  };

  // --- DOM: a canvas behind the children, and a CSS stand-in until it draws.
  save(element);
  // A radius option shapes the element(s) too, so shadows and clipping match the glass.
  const applyRadius = () => {
    for (const el of isGroup ? members : [element]) {
      if (o.radius != null) el.style.borderRadius = radiusCss(o.radius);
      else restore(el, ['border-radius']);
    }
  };
  if (getComputedStyle(element).position === 'static') element.style.position = 'relative';
  element.style.isolation = 'isolate';
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.setAttribute('data-snell-surface', isGroup ? 'group' : '');
  canvas.style.cssText =
    'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:-1;border-radius:inherit;';
  element.prepend(canvas);

  // --- Tone: fixed, or picked from what's behind (eased in the shader).
  let tone: 'light' | 'dark' = o.tone === 'dark' ? 'dark' : 'light';
  let toneMix = tone === 'dark' ? 1 : 0;
  let reportedTone: 'light' | 'dark' | null = null;
  const reportTone = () => {
    if (reportedTone === tone) return;
    reportedTone = tone;
    element.setAttribute('data-glass-tone', tone);
    options.onToneChange?.(tone);
  };
  registerGlassLook(element, {
    tone: () => tone,
    tint: () => o.tint,
    shapes: isGroup ? () => members : undefined
  });

  let ready = false;
  let running = true;
  let raf = 0;

  const applyFallback = (on: boolean) => {
    const tint = parseColour(o.tint);
    if (isGroup) {
      for (const el of members) {
        if (on) {
          el.style.background = fallbackBackground(tone, tint);
          el.style.boxShadow = FALLBACK[tone].boxShadow;
          el.style.setProperty('backdrop-filter', 'blur(6px) saturate(1.4)');
          el.style.setProperty('-webkit-backdrop-filter', 'blur(6px) saturate(1.4)');
        } else {
          restore(el, ['background', 'box-shadow', 'backdrop-filter', '-webkit-backdrop-filter']);
        }
      }
      canvas.style.filter = on ? 'none' : GROUP_SHADOW[tone];
      return;
    }
    element.style.background = on ? fallbackBackground(tone, tint) : 'transparent';
    element.style.boxShadow = on ? FALLBACK[tone].boxShadow : SHADOW[tone];
    const filter = on ? 'blur(6px) saturate(1.4)' : 'none';
    element.style.setProperty('backdrop-filter', filter);
    element.style.setProperty('-webkit-backdrop-filter', filter);
  };
  readMembers();
  applyRadius();
  applyFallback(true);
  reportTone();

  const restoreDom = () => {
    canvas.remove();
    memberObserver?.disconnect();
    unregisterGlassLook(element);
    element.removeAttribute('data-glass-tone');
    for (const el of saved.keys()) restore(el);
  };

  const fallbackFor = (reason: FallbackReason) => queueMicrotask(() => running && options.onFallback?.(reason));

  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false });
  const fail = (reason: FallbackReason): Glass => {
    fallbackFor(reason);
    return {
      element,
      ready: false,
      get tone() {
        return tone;
      },
      set: (next) => {
        options = { ...options, ...next };
        o = resolve(options);
        if (o.tone !== 'auto') tone = o.tone;
        membersDirty = true;
        readMembers();
        applyRadius();
        applyFallback(true);
        reportTone();
      },
      render: () => {},
      destroy: () => {
        running = false;
        restoreDom();
      }
    };
  };
  if (!gl) return fail('no-webgl2');

  const vs = compile(gl, gl.VERTEX_SHADER, VERT);
  const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
  const program = gl.createProgram();
  if (!vs || !fs || !program) return fail('shader');
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return fail('shader');

  const backdropTex = gl.createTexture()!;
  const blurA = gl.createTexture()!;
  const blurB = gl.createTexture()!;
  const fboA = gl.createFramebuffer()!;
  const fboB = gl.createFramebuffer()!;
  let capture = document.createElement('canvas');
  let captureCtx = capture.getContext('2d', CAPTURE_CONTEXT);
  if (!captureCtx) return fail('no-webgl2');

  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const loc = {
    tex: uniform('uTex'),
    sharp: uniform('uSharp'),
    size: uniform('uSize'),
    buf: uniform('uBufSize'),
    pad: uniform('uPad'),
    canvas: uniform('uCanvas'),
    pass: uniform('uPass'),
    sigma: uniform('uSigma'),
    taps: uniform('uTaps'),
    frost: uniform('uFrost'),
    bezel: uniform('uBezel'),
    profile: uniform('uProfile'),
    depth: uniform('uDepth'),
    dpr: uniform('uDpr'),
    tone: uniform('uTone'),
    light: uniform('uLight'),
    ior: uniform('uIor'),
    dispersion: uniform('uDispersion'),
    saturation: uniform('uSaturation'),
    wash: uniform('uWash'),
    shine: uniform('uShine'),
    tint: uniform('uTint'),
    press: uniform('uPress'),
    pressAt: uniform('uPressAt'),
    pressR: uniform('uPressR'),
    shape: uniform('uShape'),
    corner: uniform('uCorner'),
    count: uniform('uCount'),
    merge: uniform('uMerge')
  };
  const shapeData = new Float32Array(MAX_SHAPES * 4);
  const cornerData = new Float32Array(MAX_SHAPES * 4);

  const bindLinear = (unit: number, tex: WebGLTexture) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  };

  const allocTarget = (tex: WebGLTexture, fbo: WebGLFramebuffer, w: number, h: number) => {
    bindLinear(0, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  };

  gl.disable(gl.BLEND);
  gl.useProgram(program);
  gl.uniform1i(loc.tex, 0);
  gl.uniform1i(loc.sharp, 1);

  // --- Press feedback (interactive): which element is held, and how far in.
  let pressed: HTMLElement | null = null;
  let pressTarget = 0;
  let press = 0;
  let pressBase = 1;
  let pressBaseCss = '';
  let pressScaled: HTMLElement | null = null;
  const onPress = (event: PointerEvent) => {
    if (!o.interactive || (event.pointerType === 'mouse' && event.button !== 0)) return;
    const target = event.target instanceof Element ? event.target : null;
    const el = isGroup ? (target?.closest<HTMLElement>(o.shapes) ?? null) : element;
    if (!el || (isGroup && !members.includes(el))) return;
    if (pressScaled && pressScaled !== el) pressScaled.style.scale = pressBaseCss;
    if (pressScaled !== el) {
      save(el);
      pressBaseCss = el.style.scale;
      const base = parseFloat((el.style.scale || '1').split(/\s+/)[0]);
      pressBase = Number.isFinite(base) && base > 0 ? base : 1;
      pressScaled = el;
    }
    pressed = el;
    pressTarget = 1;
  };
  const onRelease = () => {
    pressed = null;
    pressTarget = 0;
  };
  element.addEventListener('pointerdown', onPress);
  window.addEventListener('pointerup', onRelease);
  window.addEventListener('pointercancel', onRelease);

  const lightBase = () => {
    const a = (o.lightAngle * Math.PI) / 180;
    return [Math.sin(a), -Math.cos(a)] as const;
  };
  let [lightX, lightY] = lightBase();
  let bufW = 0;
  let bufH = 0;
  let smallFrames = 0;
  let lastEaseAt = 0;
  let lastFrameAt = 0;
  let lastSignature = '';
  let lastLiveAt = 0;
  let captureVersion = 0;
  let probedVersion = -1;
  let lastProbeAt = 0;
  let lastBlurKey = '';
  let lastDrawKey = '';
  let lastTone = '';

  // `fresh`: someone just moved things (a manual render), so drop this frame's
  // shared measurements instead of reusing what earlier glasses saw.
  const render = (fresh = false) => {
    if (!running || gl.isContextLost() || o.paused) return;
    const now = performance.now();
    const dt = lastFrameAt ? Math.min(100, now - lastFrameAt) : 16;
    lastFrameAt = now;

    // Ease the press before measuring, so a scaled element is measured as drawn.
    const pressMs = pressTarget > press ? PRESS_IN_MS : PRESS_OUT_MS;
    press += (pressTarget - press) * (1 - Math.exp(-dt / pressMs));
    if (pressTarget === 0 && press < 0.002) press = 0;
    if (pressScaled) {
      const grow = reducedMotion ? 1 : o.pressScale;
      if (press === 0) {
        pressScaled.style.scale = pressBaseCss;
        pressScaled = null;
      } else if (grow !== 1) {
        pressScaled.style.scale = String(pressBase * (1 + (grow - 1) * press));
      }
    }

    resetFrameCache(fresh);
    const rect = element.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2 || !captureCtx) return;
    if (rect.bottom <= 0 || rect.right <= 0 || rect.top >= window.innerHeight || rect.left >= window.innerWidth) return;

    const computed = getComputedStyle(element);
    // Undo the element's own `scale` (a squash while it moves): the glass is sized
    // by its unscaled box and the canvas scales along with the element.
    const [ownSx = 1, ownSy = ownSx] = (element.style.scale || '1').split(/\s+/).map(Number);
    const sx = Number.isFinite(ownSx) && ownSx > 0 ? ownSx : 1;
    const sy = Number.isFinite(ownSy) && ownSy > 0 ? ownSy : 1;
    const [originX = 0, originY = 0] = computed.transformOrigin.split(' ').map(parseFloat);
    const cssW = rect.width / sx;
    const cssH = rect.height / sy;
    const boxLeft = rect.left - originX * (1 - sx);
    const boxTop = rect.top - originY * (1 - sy);
    const dpr = Math.min(window.devicePixelRatio || 1, Math.max(0.5, o.maxDpr));
    const glassW = Math.max(1, Math.round(cssW * dpr));
    const glassH = Math.max(1, Math.round(cssH * dpr));
    const scaleX = glassW / cssW;
    const scaleY = glassH / cssH;

    // --- Shapes, in glass px from the element's unscaled top-left.
    const shapes: Shape[] = [];
    for (const el of readMembers()) {
      let x: number;
      let y: number;
      let w: number;
      let h: number;
      let corners: Corners;
      if (el === element) {
        x = 0;
        y = 0;
        w = glassW;
        h = glassH;
        corners = (o.radius != null ? asCorners(o.radius) : cssCorners(computed, cssW, cssH)).map(
          (r) => r * scaleX
        ) as Corners;
      } else {
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        x = ((r.left - rect.left) / sx) * scaleX;
        y = ((r.top - rect.top) / sy) * scaleY;
        w = (r.width / sx) * scaleX;
        h = (r.height / sy) * scaleY;
        // Radii are in the member's layout px; its own scale applies to them too.
        const layoutW = el.offsetWidth || r.width;
        const layoutH = el.offsetHeight || r.height;
        const k = (r.width / layoutW / sx) * scaleX;
        corners = (o.radius != null ? asCorners(o.radius) : cssCorners(getComputedStyle(el), layoutW, layoutH)).map(
          (c) => c * k
        ) as Corners;
      }
      const limit = Math.min(w, h) / 2;
      shapes.push({ el, x, y, w, h, corners: corners.map((c) => clamp(c, 0, limit)) as Corners });
    }

    const frost = clamp(o.frost, 0, 1);
    const padCss = Math.max(PAD_CSS, Math.ceil(2 * o.blur) + 4);
    const padX = Math.round(padCss * scaleX);
    const padY = Math.round(padCss * scaleY);
    const needW = glassW + padX * 2;
    const needH = glassH + padY * 2;

    // Grow at once; shrink only after the glass has stayed small for a while.
    const tooSmall = needW > bufW || needH > bufH || canvas.width < glassW || canvas.height < glassH;
    const tooBig = needW < bufW / 2 || needH < bufH / 2;
    smallFrames = tooBig ? smallFrames + 1 : 0;
    if (tooSmall || smallFrames > SHRINK_AFTER_FRAMES) {
      // A growing glass gets headroom, so it reallocates a few times, not every frame.
      const maxW = window.innerWidth * dpr + padX * 2;
      const maxH = window.innerHeight * dpr + padY * 2;
      const roomW = tooSmall && bufW ? Math.min(maxW, needW * 2.2) : needW;
      const roomH = tooSmall && bufH ? Math.min(maxH, needH * 2.2) : needH;
      bufW = stepUp(Math.max(needW, roomW), ALLOC_STEP);
      bufH = stepUp(Math.max(needH, roomH), ALLOC_STEP);
      allocTarget(blurA, fboA, bufW, bufH);
      allocTarget(blurB, fboB, bufW, bufH);
      smallFrames = 0;
      lastBlurKey = '';
      lastSignature = '';
      // The canvas only covers the glass, anchored top-left; the shader draws the shape.
      canvas.width = bufW - padX * 2;
      canvas.height = bufH - padY * 2;
      canvas.style.width = `${canvas.width / dpr}px`;
      canvas.style.height = `${canvas.height / dpr}px`;
      canvas.style.borderRadius = '0';
      lastDrawKey = '';
    }

    // A group with nothing to draw: clear once and wait.
    if (shapes.length === 0) {
      if (lastDrawKey !== 'empty') {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        lastDrawKey = 'empty';
      }
      return;
    }

    // Mostly-frosted glass is mostly blur: half resolution looks the same at a
    // quarter of the repaint and upload cost.
    const captureScale = frost > 0.5 ? 0.5 : 1;
    const capW = Math.max(1, Math.round(bufW * captureScale));
    const capH = Math.max(1, Math.round(bufH * captureScale));
    if (capture.width !== capW || capture.height !== capH) {
      capture.width = capW;
      capture.height = capH;
    }
    // Capture the whole allocated area, not just the glass: while the glass grows
    // inside it, the capture stays valid.
    const padCssX = padX / scaleX;
    const padCssY = padY / scaleY;
    const scope = o.backdrop ?? document.body;
    const backdrop = collectBackdrop(
      element,
      scope,
      o.background,
      boxLeft - padCssX,
      boxTop - padCssY,
      bufW / scaleX,
      bufH / scaleY
    );
    const signature = `${capW}x${capH}|${bufW}x${bufH}|${padX},${padY}|${backdrop.signature}`;
    const recapture =
      signature !== lastSignature || (backdrop.live && now - lastLiveAt >= o.liveInterval);
    if (recapture) {
      paintBackdrop(captureCtx, backdrop, scaleX * captureScale, scaleY * captureScale);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      bindLinear(0, backdropTex);
      try {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, capture);
      } catch (error) {
        // A tainted source slipped through: start over with a clean canvas.
        console.warn('[snell-glass] backdrop upload failed:', error);
        capture = document.createElement('canvas');
        captureCtx = capture.getContext('2d', CAPTURE_CONTEXT);
        lastSignature = '';
        return;
      }
      lastSignature = signature;
      if (backdrop.live) lastLiveAt = now;
      captureVersion++;
    }

    // --- Tone. 'auto' reads how bright the capture is under the shapes.
    if (o.tone === 'auto') {
      if (probedVersion !== captureVersion && now - lastProbeAt >= TONE_PROBE_MS) {
        probedVersion = captureVersion;
        lastProbeAt = now;
        let x0 = Infinity;
        let y0 = Infinity;
        let x1 = -Infinity;
        let y1 = -Infinity;
        for (const s of shapes) {
          x0 = Math.min(x0, s.x);
          y0 = Math.min(y0, s.y);
          x1 = Math.max(x1, s.x + s.w);
          y1 = Math.max(y1, s.y + s.h);
        }
        const luma = measureLuma(
          capture,
          (padX + x0) * captureScale,
          (padY + y0) * captureScale,
          (x1 - x0) * captureScale,
          (y1 - y0) * captureScale
        );
        if (luma != null) {
          if (lastTone === '') tone = luma < (TONE_TO_DARK + TONE_TO_LIGHT) / 2 ? 'dark' : 'light';
          else if (tone === 'light' && luma < TONE_TO_DARK) tone = 'dark';
          else if (tone === 'dark' && luma > TONE_TO_LIGHT) tone = 'light';
        }
      }
      const goal = tone === 'dark' ? 1 : 0;
      // The first reading snaps; later switches ease.
      toneMix = lastTone === '' ? goal : toneMix + (goal - toneMix) * (1 - Math.exp(-dt / (TONE_EASE_MS / 3)));
      if (Math.abs(goal - toneMix) < 0.002) toneMix = goal;
    } else {
      tone = o.tone;
      toneMix = tone === 'dark' ? 1 : 0;
    }
    if (tone !== lastTone) {
      lastTone = tone;
      if (ready) applyFallback(false);
      reportTone();
    }

    // Ease the light toward the pointer, keeping some of the base direction.
    const ease = now - lastEaseAt > 8;
    if (ease) lastEaseAt = now;
    const follow = reducedMotion ? 0 : clamp(o.lightFollow, 0, 1);
    const [baseX, baseY] = lightBase();
    let targetX = baseX;
    let targetY = baseY;
    if (follow > 0 && Number.isFinite(pointer.x)) {
      const dx = pointer.x - (boxLeft + cssW / 2);
      const dy = pointer.y - (boxTop + cssH / 2);
      const len = Math.hypot(dx, dy);
      if (len > 1) {
        targetX = baseX * (1 - follow) + (dx / len) * follow;
        targetY = baseY * (1 - follow) + (dy / len) * follow;
      }
    }
    if (ease) {
      lightX += (targetX - lightX) * LIGHT_EASE;
      lightY += (targetY - lightY) * LIGHT_EASE;
    }
    if (Math.hypot(lightX, lightY) < 0.05) lightY -= 0.1;

    // The press glow sits under the pointer, and spans the pressed shape.
    let pressX = 0;
    let pressY = 0;
    let pressR = 1;
    if (press > 0) {
      pressX = ((pointer.x - rect.left) / sx) * scaleX;
      pressY = ((pointer.y - rect.top) / sy) * scaleY;
      const held = shapes.find((s) => s.el === (pressed ?? pressScaled)) ?? shapes[0];
      pressR = Math.max(held.w, held.h) * 0.6;
    }

    const tint = parseColour(o.tint);
    const sigmaPx = o.blur * dpr;
    const taps = Math.max(3, Math.min(MAX_TAPS, Math.ceil((2 * sigmaPx) / 1.25)));
    const blurRows = Math.min(bufH - padY * 2, stepUp(glassH, BLUR_ROWS_STEP));
    const blurKey = `${captureVersion}|${bufW}x${bufH}|${padX},${padY}|${glassW}|${blurRows}|${sigmaPx.toFixed(3)}|${taps}`;
    const shapesKey = shapes
      .map((s) => `${s.x.toFixed(1)},${s.y.toFixed(1)},${s.w.toFixed(1)},${s.h.toFixed(1)},${s.corners.map((c) => c.toFixed(1)).join(',')}`)
      .join(';');
    const drawKey = [
      blurKey,
      glassW,
      glassH,
      frost.toFixed(4),
      lightX.toFixed(3),
      lightY.toFixed(3),
      shapesKey,
      toneMix.toFixed(3),
      tint?.join(','),
      press.toFixed(3),
      press > 0 ? `${pressX.toFixed(1)},${pressY.toFixed(1)}` : '',
      isGroup ? o.merge : '',
      o.bezelProfile,
      o.ior,
      o.dispersion,
      o.depth,
      o.bezel,
      o.wash,
      o.saturation,
      o.shine
    ].join('|');
    if (drawKey === lastDrawKey) return;
    const reblur = frost > 0 && blurKey !== lastBlurKey;

    shapeData.fill(0);
    cornerData.fill(0);
    shapes.forEach((s, i) => {
      shapeData.set([s.x + s.w / 2, s.y + s.h / 2, s.w / 2, s.h / 2], i * 4);
      cornerData.set(s.corners, i * 4);
    });

    gl.useProgram(program);
    gl.uniform2f(loc.size, glassW, glassH);
    gl.uniform2f(loc.buf, bufW, bufH);
    gl.uniform2f(loc.pad, padX, padY);
    gl.uniform2f(loc.canvas, canvas.width, canvas.height);
    gl.uniform1f(loc.sigma, sigmaPx);
    gl.uniform1i(loc.taps, taps);
    gl.uniform1f(loc.frost, frost);
    gl.uniform1f(loc.bezel, o.bezel * dpr);
    gl.uniform1i(loc.profile, PROFILE_ID[o.bezelProfile] ?? 0);
    gl.uniform1f(loc.depth, o.depth * dpr);
    gl.uniform1f(loc.dpr, dpr);
    gl.uniform1f(loc.tone, toneMix);
    gl.uniform2f(loc.light, lightX, lightY);
    gl.uniform1f(loc.ior, Math.max(1, o.ior));
    gl.uniform1f(loc.dispersion, o.dispersion);
    gl.uniform1f(loc.saturation, o.saturation);
    gl.uniform1f(loc.wash, o.wash);
    gl.uniform1f(loc.shine, o.shine);
    gl.uniform4f(loc.tint, tint?.[0] ?? 0, tint?.[1] ?? 0, tint?.[2] ?? 0, tint?.[3] ?? 0);
    gl.uniform1f(loc.press, press);
    gl.uniform2f(loc.pressAt, pressX, pressY);
    gl.uniform1f(loc.pressR, pressR);
    gl.uniform4fv(loc.shape, shapeData);
    gl.uniform4fv(loc.corner, cornerData);
    gl.uniform1i(loc.count, shapes.length);
    gl.uniform1f(loc.merge, isGroup ? Math.max(0, o.merge) * dpr : 0);

    // The final pass only reads the blur inside the glass (refraction pulls
    // inward), so the passes are scissored to the glass plus the blur's reach.
    if (reblur) {
      const reach = Math.min(padY, Math.ceil(2 * sigmaPx) + 2);
      const rowsBottom = bufH - padY - blurRows;
      gl.viewport(0, 0, bufW, bufH);
      gl.enable(gl.SCISSOR_TEST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fboA);
      gl.scissor(padX - 2, Math.max(0, rowsBottom - reach), glassW + 4, blurRows + reach * 2);
      gl.uniform1f(loc.pass, 0);
      bindLinear(0, backdropTex);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fboB);
      gl.scissor(padX - 2, Math.max(0, rowsBottom - 2), glassW + 4, blurRows + 4);
      gl.uniform1f(loc.pass, 1);
      bindLinear(0, blurA);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.SCISSOR_TEST);
      lastBlurKey = blurKey;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform1f(loc.pass, 2);
    bindLinear(0, blurB);
    bindLinear(1, backdropTex);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    lastDrawKey = drawKey;

    if (!ready) {
      ready = true;
      applyFallback(false);
      options.onReady?.();
    }
  };

  // Off-screen glass does no per-frame work at all (no layout reads), unless a
  // press is still easing out. render() called by hand still always draws.
  let onScreen = true;
  const visibility =
    typeof IntersectionObserver === 'undefined'
      ? null
      : new IntersectionObserver(
          (entries) => {
            onScreen = entries[entries.length - 1]?.isIntersecting ?? true;
          },
          { rootMargin: '64px' }
        );
  visibility?.observe(element);

  const frame = () => {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    if (onScreen || press > 0 || pressScaled) render();
  };

  // A lost context (GPU reset, too many contexts on the page): show the CSS glass.
  const onLost = () => {
    ready = false;
    applyFallback(true);
    fallbackFor('context-lost');
  };
  canvas.addEventListener('webglcontextlost', onLost);

  retainScene();
  retainPointer();
  raf = requestAnimationFrame(frame);

  return {
    element,
    get ready() {
      return ready;
    },
    get tone() {
      return tone;
    },
    set: (next) => {
      const prev = o;
      options = { ...options, ...next };
      o = resolve(options);
      if (o.shapes !== prev.shapes) membersDirty = true;
      if (o.radius !== prev.radius) applyRadius();
      if (o.tint !== prev.tint && !ready) applyFallback(true);
    },
    render: () => render(true),
    destroy: () => {
      if (!running) return;
      running = false;
      cancelAnimationFrame(raf);
      visibility?.disconnect();
      canvas.removeEventListener('webglcontextlost', onLost);
      element.removeEventListener('pointerdown', onPress);
      window.removeEventListener('pointerup', onRelease);
      window.removeEventListener('pointercancel', onRelease);
      releaseScene();
      releasePointer();
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      gl.deleteTexture(backdropTex);
      gl.deleteTexture(blurA);
      gl.deleteTexture(blurB);
      gl.deleteFramebuffer(fboA);
      gl.deleteFramebuffer(fboB);
      restoreDom();
    }
  };
};

/** Turns an element into liquid glass. Its children stay on top of the glass. */
export const createGlass = (element: HTMLElement, options: GlassOptions = {}): Glass =>
  createSurface(element, options, false);

/**
 * Turns the shapes inside a container (by default its `[data-glass-shape]`
 * descendants) into one sheet of liquid glass: shapes that come within `merge`
 * px of each other melt together, and pull apart again as they move.
 * The container itself draws nothing; give it no background.
 */
export const createGlassGroup = (element: HTMLElement, options: GlassGroupOptions = {}): Glass =>
  createSurface(element, options, true);

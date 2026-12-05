import {
  CPU_CAPTURE,
  collectBackdrop,
  paintBackdrop,
  registerGlassTone,
  releaseScene,
  resetFrameCache,
  retainScene
} from './backdrop';
import { FRAG, VERT } from './shader';

export type GlassOptions = {
  /** 'light' washes the top with white; 'dark' with a smoky tint. Default 'light'. */
  tone?: 'light' | 'dark';
  /** Corner radius in CSS px. Default: the element's own border-radius (animations included). */
  radius?: number;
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
  /** Strength of the top-down white (or dark) wash, 0..~1.5. Default 0.35. */
  wash?: number;
  /** Colour saturation of what's seen through the glass. Default 1.1. */
  saturation?: number;
  /** Strength of the rim light and sheen. Default 1. */
  shine?: number;
  /** How much the light turns toward the pointer, 0..1. Default 0.8 (0 with reduced motion). */
  lightFollow?: number;
  /** Stops rendering and keeps the last frame. */
  paused?: boolean;
  /** Only things inside this element are seen through the glass. Default document.body. */
  backdrop?: Element | null;
  /** Colour under everything. Default: the page background. */
  background?: string;
  /** How often (ms) a live source under the glass (canvas, video) is re-captured. Default 33. */
  liveInterval?: number;
};

export type Glass = {
  readonly element: HTMLElement;
  /** True once WebGL drew its first frame (false where WebGL2 is unavailable). */
  readonly ready: boolean;
  /** Changes options; takes effect on the next frame. */
  set: (options: Partial<GlassOptions>) => void;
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
  tone: 'light' as const,
  frost: 0,
  blur: 9,
  ior: 1.5,
  dispersion: 0.14,
  depth: 50,
  bezel: 36,
  wash: 0.35,
  saturation: 1.1,
  shine: 1,
  lightFollow: 0.8,
  liveInterval: 33
};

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
const LIGHT_DIR: [number, number] = [-0.55, -0.85];
const LIGHT_EASE = 0.12;

// One shared pointer listener; every glass reads the last position.
const pointer = { x: NaN, y: NaN, users: 0 };
const onPointerMove = (event: PointerEvent) => {
  pointer.x = event.clientX;
  pointer.y = event.clientY;
};
const retainPointer = () => {
  if (pointer.users++ === 0) window.addEventListener('pointermove', onPointerMove, { passive: true });
};
const releasePointer = () => {
  if (--pointer.users === 0) window.removeEventListener('pointermove', onPointerMove);
};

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
const SHADOW = {
  light: '0 6px 22px rgba(0,0,0,0.12), 0 1px 3px rgba(0,0,0,0.08)',
  dark: '0 6px 22px rgba(0,0,0,0.32), 0 1px 3px rgba(0,0,0,0.2)'
};

/** Turns an element into liquid glass. Its children stay on top of the glass. */
export const createGlass = (element: HTMLElement, initial: GlassOptions = {}): Glass => {
  let options: GlassOptions = { ...initial };
  const reducedMotion =
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  // --- DOM: a canvas behind the children, and a CSS stand-in until it draws.
  const saved = {
    position: element.style.position,
    isolation: element.style.isolation,
    background: element.style.background,
    boxShadow: element.style.boxShadow,
    backdropFilter: element.style.backdropFilter,
    webkitBackdropFilter: element.style.getPropertyValue('-webkit-backdrop-filter'),
    borderRadius: element.style.borderRadius
  };
  // A radius option shapes the element too, so its shadow and clipping match the glass.
  const applyRadius = () => {
    element.style.borderRadius = options.radius != null ? `${options.radius}px` : saved.borderRadius;
  };
  applyRadius();
  if (getComputedStyle(element).position === 'static') element.style.position = 'relative';
  element.style.isolation = 'isolate';
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.setAttribute('data-snell-surface', '');
  canvas.style.cssText =
    'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:-1;border-radius:inherit;';
  element.prepend(canvas);

  const tone = () => options.tone ?? DEFAULTS.tone;
  registerGlassTone(element, tone);
  const applyFallback = (on: boolean) => {
    const t = tone();
    element.style.background = on ? FALLBACK[t].background : 'transparent';
    element.style.boxShadow = on ? FALLBACK[t].boxShadow : SHADOW[t];
    const filter = on ? 'blur(6px) saturate(1.4)' : 'none';
    element.style.backdropFilter = filter;
    element.style.setProperty('-webkit-backdrop-filter', filter);
  };
  applyFallback(true);

  let ready = false;
  let running = true;
  let raf = 0;

  const restoreDom = () => {
    canvas.remove();
    element.style.position = saved.position;
    element.style.isolation = saved.isolation;
    element.style.background = saved.background;
    element.style.boxShadow = saved.boxShadow;
    element.style.backdropFilter = saved.backdropFilter;
    element.style.setProperty('-webkit-backdrop-filter', saved.webkitBackdropFilter);
    element.style.borderRadius = saved.borderRadius;
  };

  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false });
  const fail = (): Glass => ({
    element,
    ready: false,
    set: (next) => {
      options = { ...options, ...next };
      applyRadius();
      applyFallback(true);
    },
    render: () => {},
    destroy: () => {
      running = false;
      restoreDom();
    }
  });
  if (!gl) return fail();

  const vs = compile(gl, gl.VERTEX_SHADER, VERT);
  const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
  const program = gl.createProgram();
  if (!vs || !fs || !program) return fail();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return fail();

  const backdropTex = gl.createTexture()!;
  const blurA = gl.createTexture()!;
  const blurB = gl.createTexture()!;
  const fboA = gl.createFramebuffer()!;
  const fboB = gl.createFramebuffer()!;
  let capture = document.createElement('canvas');
  let captureCtx = capture.getContext('2d', CAPTURE_CONTEXT);
  if (!captureCtx) return fail();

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
    radius: uniform('uRadius'),
    depth: uniform('uDepth'),
    dpr: uniform('uDpr'),
    tone: uniform('uTone'),
    light: uniform('uLight'),
    ior: uniform('uIor'),
    dispersion: uniform('uDispersion'),
    saturation: uniform('uSaturation'),
    wash: uniform('uWash'),
    shine: uniform('uShine')
  };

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

  let lightX = LIGHT_DIR[0];
  let lightY = LIGHT_DIR[1];
  let bufW = 0;
  let bufH = 0;
  let smallFrames = 0;
  let lastEaseAt = 0;
  let lastSignature = '';
  let lastLiveAt = 0;
  let captureVersion = 0;
  let lastBlurKey = '';
  let lastDrawKey = '';
  let lastTone = '';

  const render = () => {
    if (!running || gl.isContextLost() || options.paused) return;
    resetFrameCache();
    const rect = element.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2 || !captureCtx) return;
    if (rect.bottom <= 0 || rect.right <= 0 || rect.top >= window.innerHeight || rect.left >= window.innerWidth) return;

    const o = { ...DEFAULTS, ...options };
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
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const glassW = Math.max(1, Math.round(cssW * dpr));
    const glassH = Math.max(1, Math.round(cssH * dpr));
    const scaleX = glassW / cssW;
    const scaleY = glassH / cssH;
    const frost = Math.min(1, Math.max(0, o.frost));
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
    const now = performance.now();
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

    // Ease the light toward the pointer, keeping some of the top-left bias.
    const ease = now - lastEaseAt > 8;
    if (ease) lastEaseAt = now;
    const follow = reducedMotion ? 0 : Math.min(1, Math.max(0, o.lightFollow));
    let targetX = LIGHT_DIR[0];
    let targetY = LIGHT_DIR[1];
    if (follow > 0 && Number.isFinite(pointer.x)) {
      const dx = pointer.x - (boxLeft + cssW / 2);
      const dy = pointer.y - (boxTop + cssH / 2);
      const len = Math.hypot(dx, dy);
      if (len > 1) {
        targetX = LIGHT_DIR[0] * (1 - follow) + (dx / len) * follow;
        targetY = LIGHT_DIR[1] * (1 - follow) + (dy / len) * follow;
      }
    }
    if (ease) {
      lightX += (targetX - lightX) * LIGHT_EASE;
      lightY += (targetY - lightY) * LIGHT_EASE;
    }
    if (Math.hypot(lightX, lightY) < 0.05) lightY -= 0.1;

    const sigmaPx = o.blur * dpr;
    const taps = Math.max(3, Math.min(MAX_TAPS, Math.ceil((2 * sigmaPx) / 1.25)));
    const blurRows = Math.min(bufH - padY * 2, stepUp(glassH, BLUR_ROWS_STEP));
    const blurKey = `${captureVersion}|${bufW}x${bufH}|${padX},${padY}|${glassW}|${blurRows}|${sigmaPx.toFixed(3)}|${taps}`;
    // Computed border-radius can stay a percentage (50% for a circle): resolve it
    // against the box. Elliptical radii ("40px 20px") use the first value.
    const cssRadius = computed.borderTopLeftRadius.split(' ')[0] ?? '';
    const cssRadiusPx = cssRadius.endsWith('%')
      ? (parseFloat(cssRadius) / 100) * Math.min(cssW, cssH)
      : parseFloat(cssRadius);
    const cornerCss = o.radius ?? (Number.isFinite(cssRadiusPx) && cssRadiusPx > 0 ? cssRadiusPx : 0);
    const drawKey = [
      blurKey,
      glassW,
      glassH,
      frost.toFixed(4),
      lightX.toFixed(3),
      lightY.toFixed(3),
      cornerCss.toFixed(2),
      o.tone,
      o.ior,
      o.dispersion,
      o.depth,
      o.bezel,
      o.wash,
      o.saturation,
      o.shine
    ].join('|');
    if (o.tone !== lastTone) {
      lastTone = o.tone;
      if (ready) applyFallback(false);
    }
    if (drawKey === lastDrawKey) return;
    const reblur = frost > 0 && blurKey !== lastBlurKey;

    gl.useProgram(program);
    gl.uniform2f(loc.size, glassW, glassH);
    gl.uniform2f(loc.buf, bufW, bufH);
    gl.uniform2f(loc.pad, padX, padY);
    gl.uniform2f(loc.canvas, canvas.width, canvas.height);
    gl.uniform1f(loc.sigma, sigmaPx);
    gl.uniform1i(loc.taps, taps);
    gl.uniform1f(loc.frost, frost);
    gl.uniform1f(loc.bezel, o.bezel * dpr);
    gl.uniform1f(loc.radius, cornerCss * dpr);
    gl.uniform1f(loc.depth, o.depth * dpr);
    gl.uniform1f(loc.dpr, dpr);
    gl.uniform1f(loc.tone, o.tone === 'dark' ? 1 : 0);
    gl.uniform2f(loc.light, lightX, lightY);
    gl.uniform1f(loc.ior, Math.max(1, o.ior));
    gl.uniform1f(loc.dispersion, o.dispersion);
    gl.uniform1f(loc.saturation, o.saturation);
    gl.uniform1f(loc.wash, o.wash);
    gl.uniform1f(loc.shine, o.shine);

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
    }
  };

  const frame = () => {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    render();
  };

  // A lost context (GPU reset, too many contexts on the page): show the CSS glass.
  const onLost = () => {
    ready = false;
    applyFallback(true);
  };
  canvas.addEventListener('webglcontextlost', onLost);

  retainScene();
  retainPointer();
  raf = requestAnimationFrame(frame);

  const glass: Glass = {
    element,
    get ready() {
      return ready;
    },
    set: (next) => {
      const radiusChanged = 'radius' in next && next.radius !== options.radius;
      options = { ...options, ...next };
      if (radiusChanged) applyRadius();
    },
    render,
    destroy: () => {
      if (!running) return;
      running = false;
      cancelAnimationFrame(raf);
      canvas.removeEventListener('webglcontextlost', onLost);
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
  return glass;
};

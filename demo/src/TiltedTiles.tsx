import { useEffect, useRef } from 'react';

type TiltedTilesProps = {
  /** Image sources tiled across the plane. */
  images: string[];
  columns?: number;
  tilesPerColumn?: number;
  /** Tile width / height. */
  tileAspect?: number;
  /** Space between tiles, px on the plane. */
  gap?: number;
  /** Corner radius, px on the plane. */
  radius?: number;
  perspective?: number;
  rotateX?: number;
  rotateY?: number;
  rotateZ?: number;
  offsetX?: number;
  /** Plane size as a fraction of the container. */
  planeWidth?: number;
  planeHeight?: number;
  /** Head start for alternating columns, as a fraction of a tile. */
  stagger?: number;
  /** Seconds for a column to travel one loop. */
  duration?: number;
  /** Max degrees the pointer adds to the tilt. */
  parallax?: number;
  /** Height of the top fade, as a fraction of the container. */
  fadeTop?: number;
  /** Colour behind the plane and of the fade, as [r, g, b] 0..255. */
  background?: [number, number, number];
  className?: string;
};

const DEG = Math.PI / 180;
const SPRITE_W = 448;

const VERT = `#version 300 es
in vec2 aCorner;
in vec3 aTile;
uniform mat3 uRot;
uniform vec2 uView;
uniform vec2 uOrigin;
uniform float uPersp;
uniform vec2 uSize;
out vec2 vLocal;
out vec2 vUv;
flat out float vLayer;
void main() {
  vec3 P = uRot * vec3(aTile.xy + aCorner * uSize, 0.0);
  // CSS perspective: screen = origin + P.xy * d / (d - z). Put the divide in w
  // so the GPU interpolates the texture perspective-correctly.
  float w = (uPersp - P.z) / uPersp;
  vec2 s = uOrigin * w + P.xy;
  gl_Position = vec4(s.x / uView.x * 2.0 - w, w - s.y / uView.y * 2.0, 0.0, w);
  vLocal = aCorner * uSize;
  vUv = aCorner + 0.5;
  vLayer = aTile.z;
}`;

const FRAG = `#version 300 es
precision highp float;
precision highp sampler2DArray;
uniform sampler2DArray uTex;
uniform vec2 uSize;
uniform float uRadius;
uniform vec3 uBg;
uniform float uFade;
uniform float uDpr;
uniform float uViewH;
in vec2 vLocal;
in vec2 vUv;
flat in float vLayer;
out vec4 outColor;
void main() {
  // Rounded-rect SDF in plane px, antialiased by its screen-space footprint.
  vec2 q = abs(vLocal) - (uSize * 0.5 - uRadius);
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRadius;
  float a = clamp(0.5 - d / max(fwidth(d), 1e-4), 0.0, 1.0);
  vec3 c = texture(uTex, vec3(vUv, vLayer)).rgb;
  float y = uViewH - gl_FragCoord.y / uDpr;
  c = mix(uBg, c, smoothstep(0.0, uFade, y));
  outColor = vec4(c * a, a);
}`;

/**
 * A tilted wall of image columns scrolling past, in the spirit of React Bits
 * Pro's Tilted Tiles. Rendered with WebGL2 into a <canvas> rather than built
 * from 3D CSS: the glass repaints the page under it with Canvas 2D, which places
 * 2D transforms exactly but can't flatten a perspective plane, while a canvas is
 * a live source it reads directly. preserveDrawingBuffer keeps the frame
 * readable after it's shown.
 */
export const TiltedTiles = ({
  images,
  columns = 9,
  tilesPerColumn = 5,
  tileAspect = 600 / 760,
  gap = 14,
  radius = 18,
  perspective = 1400,
  rotateX = 40,
  rotateY = 14,
  rotateZ = -20,
  offsetX = -30,
  planeWidth = 1.9,
  planeHeight = 2.4,
  stagger = 0.35,
  duration = 32,
  parallax = 6,
  fadeTop = 0.2,
  background = [26, 26, 26],
  className
}: TiltedTilesProps) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const [bgR, bgG, bgB] = background;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !images.length) return;
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true });
    if (!gl) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const bg = [bgR / 255, bgG / 255, bgB / 255] as const;

    const shader = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      return s;
    };
    const program = gl.createProgram()!;
    gl.attachShader(program, shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(program);
    gl.useProgram(program);
    const u = (name: string) => gl.getUniformLocation(program, name);
    const loc = {
      rot: u('uRot'), view: u('uView'), origin: u('uOrigin'), persp: u('uPersp'), size: u('uSize'),
      radius: u('uRadius'), bg: u('uBg'), fade: u('uFade'), dpr: u('uDpr'), viewH: u('uViewH'), tex: u('uTex')
    };

    // One quad, instanced per tile.
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const corners = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]), gl.STATIC_DRAW);
    const aCorner = gl.getAttribLocation(program, 'aCorner');
    gl.enableVertexAttribArray(aCorner);
    gl.vertexAttribPointer(aCorner, 2, gl.FLOAT, false, 0, 0);
    const tilesBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, tilesBuf);
    const aTile = gl.getAttribLocation(program, 'aTile');
    gl.enableVertexAttribArray(aTile);
    gl.vertexAttribPointer(aTile, 3, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(aTile, 1);
    let instances = new Float32Array(3 * 256);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    // Images go in a texture array (one layer each, mipmapped, so no bleeding).
    let layers = 0;
    const texture = gl.createTexture();
    const spriteH = Math.round(SPRITE_W / tileAspect);
    let disposed = false;
    Promise.all(
      images.map(
        (src) =>
          new Promise<HTMLImageElement>((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = reject;
            img.src = src;
          })
      )
    ).then((loaded) => {
      if (disposed) return;
      const sprite = document.createElement('canvas');
      sprite.width = SPRITE_W;
      sprite.height = spriteH;
      const g = sprite.getContext('2d')!;
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.floor(Math.log2(SPRITE_W)) + 1, gl.RGBA8, SPRITE_W, spriteH, loaded.length);
      loaded.forEach((img, i) => {
        // Cover-fit into the tile's shape.
        const s = Math.max(SPRITE_W / img.naturalWidth, spriteH / img.naturalHeight);
        const dw = img.naturalWidth * s;
        const dh = img.naturalHeight * s;
        g.clearRect(0, 0, SPRITE_W, spriteH);
        g.drawImage(img, (SPRITE_W - dw) / 2, (spriteH - dh) / 2, dw, dh);
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, SPRITE_W, spriteH, 1, gl.RGBA, gl.UNSIGNED_BYTE, sprite);
      });
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      // The plane is seen at a steep angle: anisotropic filtering keeps it sharp.
      const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
      if (aniso) {
        const max = gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number;
        gl.texParameterf(gl.TEXTURE_2D_ARRAY, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, max));
      }
      layers = loaded.length;
    });

    let w = 1;
    let h = 1;
    let dpr = 1;
    const resize = () => {
      const r = canvas.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = Math.max(1, r.width);
      h = Math.max(1, r.height);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    const tilt = { x: 0, y: 0, tx: 0, ty: 0 };
    const host = canvas.parentElement ?? canvas;
    const onMove = (e: PointerEvent) => {
      const r = host.getBoundingClientRect();
      tilt.tx = ((e.clientX - r.left) / r.width - 0.5) * 2;
      tilt.ty = ((e.clientY - r.top) / r.height - 0.5) * 2;
    };
    const onLeave = () => {
      tilt.tx = 0;
      tilt.ty = 0;
    };
    host.addEventListener('pointermove', onMove);
    host.addEventListener('pointerleave', onLeave);

    let visible = true;
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
    });
    io.observe(canvas);

    const start = performance.now();
    let last = start;
    let raf = 0;
    let drewStill = false;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!visible || (reduced && drewStill)) return;
      tilt.x += (tilt.tx - tilt.x) * Math.min(1, dt * 4);
      tilt.y += (tilt.ty - tilt.y) * Math.min(1, dt * 4);

      // R = Rx · Ry · Rz, as CSS composes rotateX() rotateY() rotateZ().
      const ax = (rotateX - tilt.y * parallax) * DEG;
      const ay = (rotateY + tilt.x * parallax) * DEG;
      const az = rotateZ * DEG;
      const cx = Math.cos(ax), sx = Math.sin(ax);
      const cy = Math.cos(ay), sy = Math.sin(ay);
      const cz = Math.cos(az), sz = Math.sin(az);
      // Only the plane's x and y axes matter (it has no thickness).
      const m00 = cy * cz, m01 = -cy * sz;
      const m10 = sz * cx + sy * cz * sx, m11 = cz * cx - sy * sz * sx;
      const m20 = sz * sx - sy * cz * cx, m21 = cz * sx + sy * sz * cx;

      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(bg[0], bg[1], bg[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!layers) return;

      const pw = w * planeWidth;
      const ph = h * planeHeight;
      const colW = (pw - gap * (columns - 1)) / columns;
      const tileH = colW / tileAspect;
      const pitch = tileH + gap;
      const loop = pitch * tilesPerColumn;
      const t = reduced ? 0 : (now - start) / 1000;
      let n = 0;
      for (let c = 0; c < columns; c++) {
        const dir = c % 2 ? -1 : 1;
        const shift = ((((t / duration) * loop * dir + (c % 2) * stagger * pitch) % loop) + loop) % loop;
        const uc = -pw / 2 + c * (colW + gap) + colW / 2;
        const first = Math.floor((-ph / 2 - shift) / pitch) - 1;
        const lastRow = Math.ceil((ph / 2 - shift) / pitch) + 1;
        for (let i = first; i <= lastRow; i++) {
          const vc = i * pitch + shift + tileH / 2;
          // Skip anything at or behind the eye.
          if (m20 * uc + m21 * vc > perspective * 0.85) continue;
          if (n * 3 + 3 > instances.length) {
            const grown = new Float32Array(instances.length * 2);
            grown.set(instances);
            instances = grown;
          }
          // Each column steps through the images from its own offset.
          const ring = (i % tilesPerColumn + tilesPerColumn) % tilesPerColumn;
          instances[n * 3] = uc;
          instances[n * 3 + 1] = vc;
          instances[n * 3 + 2] = (c * 3 + ring * 5) % layers;
          n++;
        }
      }

      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, tilesBuf);
      gl.bufferData(gl.ARRAY_BUFFER, instances.subarray(0, n * 3), gl.DYNAMIC_DRAW);
      gl.uniformMatrix3fv(loc.rot, false, [m00, m10, m20, m01, m11, m21, 0, 0, 1]);
      gl.uniform2f(loc.view, w, h);
      gl.uniform2f(loc.origin, w / 2 + offsetX, h / 2);
      gl.uniform1f(loc.persp, perspective);
      gl.uniform2f(loc.size, colW, tileH);
      gl.uniform1f(loc.radius, Math.min(radius, colW / 2, tileH / 2));
      gl.uniform3f(loc.bg, bg[0], bg[1], bg[2]);
      gl.uniform1f(loc.fade, h * fadeTop);
      gl.uniform1f(loc.dpr, canvas.width / w);
      gl.uniform1f(loc.viewH, h);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
      gl.uniform1i(loc.tex, 0);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
      drewStill = true;
    };
    raf = requestAnimationFrame(draw);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      observer.disconnect();
      io.disconnect();
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerleave', onLeave);
      gl.deleteTexture(texture);
      gl.deleteBuffer(corners);
      gl.deleteBuffer(tilesBuf);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
    };
  }, [images, columns, tilesPerColumn, tileAspect, gap, radius, perspective, rotateX, rotateY, rotateZ, offsetX, planeWidth, planeHeight, stagger, duration, parallax, fadeTop, bgR, bgG, bgB]);

  return <canvas ref={ref} className={className} aria-hidden />;
};

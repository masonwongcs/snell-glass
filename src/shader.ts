// One full-screen triangle; the fragment shader does all the work.
export const VERT = `#version 300 es
void main() {
  vec2 corner = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(corner, 0.0, 1.0);
}
`;

/** Most shapes one surface (a glass group) can draw. */
export const MAX_SHAPES = 16;

// The glass is modelled as a slab with a flat top and a rounded bezel.
// Passes 0 and 1 blur the captured backdrop (a separable gaussian) for frost.
// Pass 2 bends each pixel's view ray through the bezel with Snell's law, so the
// middle stays nearly undistorted and the bending is all in the rounded edge.
// Lighting is a fresnel sheen, a hairline rim and a second inner reflection,
// all brightest on the side facing the light.
//
// The silhouette is one or more rounded boxes (each with its own four corner
// radii), joined with a smooth minimum so nearby shapes melt into each other.
// A single glass is one box the size of its canvas.
export const FRAG = `#version 300 es
precision highp float;
#define MAX_SHAPES ${MAX_SHAPES}
uniform sampler2D uTex;
uniform sampler2D uSharp;
uniform vec2 uSize;
uniform vec2 uBufSize;
uniform vec2 uPad;
// Size of the output canvas. It can be bigger than the glass (sized in steps,
// anchored top-left), so rows are measured from its top.
uniform vec2 uCanvas;
uniform float uPass;
uniform float uSigma;
uniform int uTaps;
uniform float uFrost;
uniform float uBezel;
uniform int uProfile;
uniform float uDepth;
uniform float uDpr;
// 0 = light, 1 = dark; fractions blend (tone: 'auto' eases between them).
uniform float uTone;
uniform vec2 uLight;
uniform float uIor;
uniform float uDispersion;
uniform float uSaturation;
uniform float uWash;
uniform float uShine;
// rgb, strength
uniform vec4 uTint;
// Press feedback: strength 0..1, where (glass px, top-down) and how wide.
uniform float uPress;
uniform vec2 uPressAt;
uniform float uPressR;
// Shapes in glass px, top-down: centre.xy, half size.zw; corners tl, tr, br, bl.
uniform vec4 uShape[MAX_SHAPES];
uniform vec4 uCorner[MAX_SHAPES];
uniform int uCount;
uniform float uMerge;
out vec4 outColor;

float sdRoundBox4(vec2 p, vec2 b, vec4 r) {
  float rr = p.x > 0.0 ? (p.y > 0.0 ? r.z : r.y) : (p.y > 0.0 ? r.w : r.x);
  vec2 q = abs(p) - b + rr;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - rr;
}

float smin(float a, float b, float k) {
  if (k <= 0.0) return min(a, b);
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

float sceneDist(vec2 p) {
  float d = 1e9;
  for (int i = 0; i < MAX_SHAPES; i++) {
    if (i >= uCount) break;
    d = smin(d, sdRoundBox4(p - uShape[i].xy, uShape[i].zw, uCorner[i]), uMerge);
  }
  return d;
}

// Per pixel, a blend over the nearby shapes of their local corner radius (so a
// box with mixed corners has no seam) and of how far down each one the pixel is.
void sceneLocal(vec2 p, out float rad, out float yN) {
  float soft = max(uMerge * 0.5, 1.0);
  float wsum = 0.0;
  rad = 0.0;
  yN = 0.0;
  for (int i = 0; i < MAX_SHAPES; i++) {
    if (i >= uCount) break;
    vec2 c = uShape[i].xy;
    vec2 h = max(uShape[i].zw, vec2(1.0));
    vec4 r = uCorner[i];
    float di = sdRoundBox4(p - c, h, r);
    float w = exp(-max(di, 0.0) / soft) + 1e-6;
    vec2 f = smoothstep(-1.0, 1.0, (p - c) / h);
    float rl = mix(mix(r.x, r.y, f.x), mix(r.w, r.z, f.x), f.y);
    rad += rl * w;
    yN += clamp((p.y - (c.y - h.y)) / (2.0 * h.y), 0.0, 1.0) * w;
    wsum += w;
  }
  rad /= wsum;
  yN /= wsum;
}

vec3 sampleAt(sampler2D tex, vec2 topDown) {
  vec2 uv = vec2(topDown.x, uBufSize.y - topDown.y) / uBufSize;
  return texture(tex, uv).rgb;
}

vec3 blur(vec2 topDown, vec2 axis) {
  float stepPx = (2.0 * uSigma) / float(uTaps);
  vec3 acc = vec3(0.0);
  float wsum = 0.0;
  for (int i = -uTaps; i <= uTaps; i++) {
    float x = float(i) * stepPx;
    float w = exp(-(x * x) / (2.0 * uSigma * uSigma));
    acc += sampleAt(uTex, topDown + axis * x) * w;
    wsum += w;
  }
  return acc / wsum;
}

// Slope of the bezel's height profile at s = 1 - t (s = 1 at the rim, 0 where it goes flat).
float bezelSlope(float s) {
  if (uProfile == 1) {
    // Circular: a quarter round.
    return min(s * inversesqrt(max(1.0 - s * s, 1e-4)), 10.0);
  }
  if (uProfile == 2) {
    // Chamfer: one straight facet, so the whole edge shifts by the same amount.
    return s > 0.0 ? 0.9 : 0.0;
  }
  // Squircle: h(t) = (1 - (1 - t)^4)^(1/4).
  float s3 = s * s * s;
  return min(s3 * pow(max(1.0 - s3 * s, 1e-4), -0.75), 10.0);
}

void main() {
  if (uPass < 1.5) {
    vec2 topDown = vec2(gl_FragCoord.x, uBufSize.y - gl_FragCoord.y);
    outColor = vec4(blur(topDown, uPass < 0.5 ? vec2(1.0, 0.0) : vec2(0.0, 1.0)), 1.0);
    return;
  }

  vec2 glassPx = vec2(gl_FragCoord.x, uCanvas.y - gl_FragCoord.y);
  float d = sceneDist(glassPx);
  float cover = clamp(0.5 - d, 0.0, 1.0);
  if (cover <= 0.0) {
    outColor = vec4(0.0);
    return;
  }
  float rad;
  float yN;
  sceneLocal(glassPx, rad, yN);

  // Outward direction of the silhouette, from the distance field.
  float e = 0.5;
  vec2 grad = vec2(
    sceneDist(glassPx + vec2(e, 0.0)) - sceneDist(glassPx - vec2(e, 0.0)),
    sceneDist(glassPx + vec2(0.0, e)) - sceneDist(glassPx - vec2(0.0, e))
  );
  vec2 out2 = length(grad) > 1e-5 ? normalize(grad) : vec2(0.0, -1.0);

  float bezel = max(min(uBezel, rad), 1.0);
  float t = clamp(-d / bezel, 0.0, 1.0);
  float slope = bezelSlope(1.0 - t);
  vec3 n = normalize(vec3(out2 * slope * (uDepth / bezel) * 0.65, 1.0));

  // A ray looking straight down bends at the curved top (Snell's law) and lands
  // on the page uDepth below. On a convex bezel it is pulled toward the middle.
  vec3 r = refract(vec3(0.0, 0.0, -1.0), n, 1.0 / uIor);
  vec2 shift = r.xy / max(-r.z, 0.25) * uDepth;
  float reach = bezel * 2.0;
  if (length(shift) > reach) shift = normalize(shift) * reach;

  // Red bends less than blue: split the channels along the same ray.
  vec2 at = glassPx + uPad;
  vec3 sharp = vec3(
    sampleAt(uSharp, at + shift * (1.0 + uDispersion)).r,
    sampleAt(uSharp, at + shift).g,
    sampleAt(uSharp, at + shift * (1.0 - uDispersion)).b
  );
  // Frost fades between the sharp page and the blur (always made at the full
  // radius), so easing it never needs a fresh blur. The rim keeps some detail.
  vec3 soft = uFrost > 0.001 ? sampleAt(uTex, at + shift) : sharp;
  float edge = 1.0 - smoothstep(0.0, 1.0, t);
  vec3 col = mix(soft, sharp, mix(1.0, 0.15 * edge, uFrost));

  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(luma), col, uSaturation);

  // Tint: the colour, lit by what's behind, so the content still reads through it.
  if (uTint.a > 0.0) {
    vec3 tinted = uTint.rgb * (0.72 + 0.4 * luma) + 0.12 * (col - vec3(luma));
    col = mix(col, clamp(tinted, 0.0, 1.0), clamp(uTint.a, 0.0, 1.0));
  }

  // Vertical wash: white at the top fading toward the bottom (light), or a
  // smoky tint (dark), so a label on the glass stays readable. A tinted glass
  // washes with a pale version of its tint instead of plain white.
  float y = yN;
  float tintA = clamp(uTint.a, 0.0, 1.0);
  vec3 washLight = mix(vec3(1.0), mix(vec3(1.0), uTint.rgb, 0.55), tintA);
  vec3 washDark = mix(vec3(0.02), uTint.rgb * 0.18, tintA);
  float lightWash = (0.2 + 0.06 * uFrost + 0.78 * pow(1.0 - y, 0.85)) * uWash * (1.0 - 0.45 * tintA);
  vec3 lightCol = mix(col, washLight, clamp(lightWash, 0.0, 1.0));
  vec3 darkCol = mix(col, washDark, clamp((0.25 + 0.5 * pow(1.0 - y, 1.3)) * uWash, 0.0, 1.0));
  col = mix(lightCol, darkCol, uTone);

  // Lighting. uLight points from the glass toward the light (it can follow the pointer).
  float shine = uShine * (1.0 + 0.6 * uPress);
  vec2 lightDir = normalize(uLight);
  float fres = pow(1.0 - n.z, 2.0);
  float facing = dot(out2, lightDir);
  float key = pow(max(facing, 0.0), 2.0);
  float fill = pow(max(-facing, 0.0), 2.0) * 0.12;
  float light = mix(1.0, 0.55, uTone) * shine;
  col += vec3(fres * (key + fill) * 0.3 * light);
  col += vec3(fres * pow(max(facing, 0.0), 18.0) * 0.35 * light);
  // Hairline rim: bright all round, brightest on the side facing the light.
  float line = exp(-max(-d, 0.0) / (0.6 * uDpr));
  float lit = 0.5 + 0.5 * facing;
  float rim = mix(mix(0.25, 0.8, lit * lit), mix(0.08, 0.45, lit * lit), uTone) * shine;
  col = mix(col, vec3(1.0), clamp(line * rim, 0.0, 1.0));
  // Thick glass catches a second, softer reflection a few px inside the rim,
  // with a faint dark seam between the two. Only on the lit side.
  float inset = -d / uDpr;
  float band = exp(-pow((inset - 6.0) / 3.0, 2.0));
  float seam = exp(-pow((inset - 2.6) / 1.2, 2.0));
  col = mix(col, vec3(1.0), clamp(band * pow(max(facing, 0.0), 1.5) * mix(0.2, 0.1, uTone) * shine, 0.0, 1.0));
  col *= 1.0 - seam * mix(0.10, 0.18, uTone) * (1.0 - 0.5 * lit);

  // Press: a soft glow that blooms from the touch point.
  if (uPress > 0.001) {
    vec2 dp = (glassPx - uPressAt) / max(uPressR, 1.0);
    float glow = exp(-dot(dp, dp) * 1.6) * uPress;
    col = mix(col, vec3(1.0), clamp(glow * mix(0.22, 0.14, uTone), 0.0, 1.0));
  }

  outColor = vec4(clamp(col, 0.0, 1.0) * cover, cover);
}
`;

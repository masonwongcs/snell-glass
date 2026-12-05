// One full-screen triangle; the fragment shader does all the work.
export const VERT = `#version 300 es
void main() {
  vec2 corner = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(corner, 0.0, 1.0);
}
`;

// The glass is modelled as a slab with a flat top and a rounded bezel.
// Passes 0 and 1 blur the captured backdrop (a separable gaussian) for frost.
// Pass 2 bends each pixel's view ray through the bezel with Snell's law, so the
// middle stays nearly undistorted and the bending is all in the rounded edge.
// Lighting is a fresnel sheen, a hairline rim and a second inner reflection,
// all brightest on the side facing the light.
export const FRAG = `#version 300 es
precision highp float;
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
uniform float uRadius;
uniform float uDepth;
uniform float uDpr;
uniform float uTone;
uniform vec2 uLight;
uniform float uIor;
uniform float uDispersion;
uniform float uSaturation;
uniform float uWash;
uniform float uShine;
out vec4 outColor;

float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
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

void main() {
  if (uPass < 1.5) {
    vec2 topDown = vec2(gl_FragCoord.x, uBufSize.y - gl_FragCoord.y);
    outColor = vec4(blur(topDown, uPass < 0.5 ? vec2(1.0, 0.0) : vec2(0.0, 1.0)), 1.0);
    return;
  }

  vec2 glassPx = vec2(gl_FragCoord.x, uCanvas.y - gl_FragCoord.y);
  vec2 c = glassPx - uSize * 0.5;
  vec2 halfSize = uSize * 0.5;
  float rad = min(min(halfSize.x, halfSize.y), uRadius);
  float d = sdRoundBox(c, halfSize, rad);
  float cover = clamp(0.5 - d, 0.0, 1.0);
  if (cover <= 0.0) {
    outColor = vec4(0.0);
    return;
  }

  // Outward direction of the silhouette, from the distance field.
  float e = 0.5;
  vec2 grad = vec2(
    sdRoundBox(c + vec2(e, 0.0), halfSize, rad) - sdRoundBox(c - vec2(e, 0.0), halfSize, rad),
    sdRoundBox(c + vec2(0.0, e), halfSize, rad) - sdRoundBox(c - vec2(0.0, e), halfSize, rad)
  );
  vec2 out2 = length(grad) > 1e-5 ? normalize(grad) : vec2(0.0, -1.0);

  // Squircle bezel: h(t) = (1 - (1 - t)^4)^(1/4), t = 0 at the rim, 1 where the top goes flat.
  float bezel = max(min(uBezel, rad), 1.0);
  float t = clamp(-d / bezel, 0.0, 1.0);
  float s = 1.0 - t;
  float s3 = s * s * s;
  float slope = min(s3 * pow(max(1.0 - s3 * s, 1e-4), -0.75), 10.0);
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

  // Vertical wash: white at the top fading toward the bottom (light), or a
  // smoky tint (dark), so a label on the glass stays readable.
  float y = clamp(glassPx.y / uSize.y, 0.0, 1.0);
  if (uTone < 0.5) {
    col = mix(col, vec3(1.0), clamp((0.2 + 0.06 * uFrost + 0.78 * pow(1.0 - y, 0.85)) * uWash, 0.0, 1.0));
  } else {
    col = mix(col, vec3(0.02), clamp((0.25 + 0.5 * pow(1.0 - y, 1.3)) * uWash, 0.0, 1.0));
  }

  // Lighting. uLight points from the glass toward the light (it can follow the pointer).
  vec2 lightDir = normalize(uLight);
  float fres = pow(1.0 - n.z, 2.0);
  float facing = dot(out2, lightDir);
  float key = pow(max(facing, 0.0), 2.0);
  float fill = pow(max(-facing, 0.0), 2.0) * 0.12;
  float light = (uTone < 0.5 ? 1.0 : 0.55) * uShine;
  col += vec3(fres * (key + fill) * 0.3 * light);
  col += vec3(fres * pow(max(facing, 0.0), 18.0) * 0.35 * light);
  // Hairline rim: bright all round, brightest on the side facing the light.
  float line = exp(-max(-d, 0.0) / (0.6 * uDpr));
  float lit = 0.5 + 0.5 * facing;
  float rim = (uTone < 0.5 ? mix(0.25, 0.8, lit * lit) : mix(0.08, 0.45, lit * lit)) * uShine;
  col = mix(col, vec3(1.0), clamp(line * rim, 0.0, 1.0));
  // Thick glass catches a second, softer reflection a few px inside the rim,
  // with a faint dark seam between the two. Only on the lit side.
  float inset = -d / uDpr;
  float band = exp(-pow((inset - 6.0) / 3.0, 2.0));
  float seam = exp(-pow((inset - 2.6) / 1.2, 2.0));
  col = mix(col, vec3(1.0), clamp(band * pow(max(facing, 0.0), 1.5) * (uTone < 0.5 ? 0.2 : 0.1) * uShine, 0.0, 1.0));
  col *= 1.0 - seam * (uTone < 0.5 ? 0.10 : 0.18) * (1.0 - 0.5 * lit);

  outColor = vec4(clamp(col, 0.0, 1.0) * cover, cover);
}
`;

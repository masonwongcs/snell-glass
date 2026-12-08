# snell-glass

The Apple-style **liquid glass effect** for the web, in React or plain JS: real refraction through a curved bezel (Snell's law), chromatic dispersion and a rim
light that follows the pointer, **over content that moves**, in every browser with WebGL2, **Safari included**.

- Not a blur: `backdrop-filter` can only blur and tint.
- Not Chrome-only: SVG displacement inside `backdrop-filter` only works in Chromium.
- Not a snapshot: html2canvas-style captures go stale the moment anything behind the glass moves.

What you get: refraction with a squircle, circular or chamfered edge; frost; tints; a light/dark tone that can pick
itself from what's behind; press feedback; per-corner radii; ready-made presets; and **groups** whose shapes melt
into each other like liquid as they come close. See the [changelog](./CHANGELOG.md) for what's new.

**[Live demo →](https://www.masonwongcs.com/snell-glass)**

https://github.com/user-attachments/assets/53aa628f-6401-4615-80dd-155d5bba9f44

```bash
npm i snell-glass
```

## Usage

### Vanilla

```ts
import { createGlass } from 'snell-glass';

const glass = createGlass(document.querySelector('.pill')!, { ior: 1.5, depth: 50 });

glass.set({ frost: 1 }); // every option can change at any time, and frost animates
glass.destroy();
```

### React

```tsx
import { SnellGlass } from 'snell-glass/react';

export const Island = () => (
  <SnellGlass className="island" wash={0.85} radius={999}>
    Now playing
  </SnellGlass>
);
```

The element keeps its children on top; the glass is drawn behind them.

## Options

| Option         | Default          | What it does                                                                     |
| -------------- | ---------------- | -------------------------------------------------------------------------------- |
| `preset`       |                  | Start from a look: `'nav'`, `'button'`, `'card'`, `'lens'`, `'panel'` (your options win) |
| `tone`         | `'light'`        | `'light'` washes with white, `'dark'` with a smoky tint, `'auto'` picks by what's behind |
| `tint`         |                  | Any CSS colour to tint the glass with; its alpha is the strength                 |
| `radius`       | CSS radius       | Corner radius in px, or `[tl, tr, br, bl]`; omit to follow `border-radius`       |
| `ior`          | `1.5`            | Index of refraction. `1` = no bending                                            |
| `depth`        | `50`             | Slab thickness in px: how far the edge reaches for what it shows                 |
| `bezel`        | `36`             | Width of the rounded edge in px, where all the bending happens                   |
| `bezelProfile` | `'squircle'`     | Edge shape: `'squircle'`, `'circle'` (quarter round) or `'chamfer'` (one facet)  |
| `dispersion`   | `0.14`           | Red/blue split at the edge                                                       |
| `frost`        | `0`              | `0` clear → `1` frosted; fractions blend, so it animates                        |
| `blur`         | `9`              | Frost blur radius in px                                                          |
| `wash`         | `0.35`           | Strength of the top-down tint, for labels on the glass                           |
| `saturation`   | `1.1`            | Saturation of what's seen through the glass                                      |
| `shine`        | `1`              | Rim light and sheen strength                                                     |
| `lightAngle`   | `-33`            | Where the light comes from, degrees clockwise from straight up                   |
| `lightFollow`  | `0.8`            | How much the light turns toward the pointer (0 with reduced motion)              |
| `interactive`  | `false`          | Presses glow from the touch point, brighten the rim and grow the glass slightly  |
| `pressScale`   | `1.05`           | How much a pressed glass grows (CSS `scale`); `1` to keep its size               |
| `paused`       | `false`          | Stop rendering, keep the last frame                                              |
| `backdrop`     | `document.body`  | Only content inside this element is seen through the glass                       |
| `background`   | page background  | Colour under everything                                                          |
| `liveInterval` | `33`             | ms between re-captures of live sources (canvas, video)                           |
| `maxDpr`       | `2`              | Highest device pixel ratio rendered at; lower it for big glass on weak GPUs      |
| `onReady`      |                  | Called once the WebGL glass has drawn its first frame                            |
| `onFallback`   |                  | Called with `'no-webgl2'`, `'shader'` or `'context-lost'` when the CSS glass shows instead |
| `onToneChange` |                  | Called with `'light'` or `'dark'` when the tone in use changes (and once at start) |

The handle also has `glass.tone`, the tone in use, and the element gets `data-glass-tone="light|dark"`, so labels
can follow `tone: 'auto'` in CSS:

```css
.pill[data-glass-tone='dark'] { color: white; }
```

### Presets

| Preset   | Settings                                                         |
| -------- | ---------------------------------------------------------------- |
| `nav`    | `wash: 0.85, depth: 44, bezel: 30`                               |
| `button` | `wash: 0.6, depth: 36, bezel: 24, interactive: true`             |
| `card`   | `tone: 'dark', wash: 0.95, radius: 32`                           |
| `lens`   | `wash: 0.05, depth: 90, bezel: 110, dispersion: 0.24, radius: 999` |
| `panel`  | `frost: 0.85, blur: 12, wash: 0.4`                               |

### Groups: glass that merges

A group draws several shapes as one sheet of glass. When two shapes come within `merge` px of each other they melt
together, and they pull apart like liquid as they move (CSS transitions included).

```tsx
import { SnellGlassGroup } from 'snell-glass/react';

<SnellGlassGroup className="toolbar" merge={24} interactive>
  <button data-glass-shape>Back</button>
  <button data-glass-shape>Library</button>
  <button data-glass-shape className={open ? 'apart' : ''}>Search</button>
</SnellGlassGroup>;
```

```ts
import { createGlassGroup } from 'snell-glass';

const group = createGlassGroup(document.querySelector('.toolbar')!, { merge: 24 });
```

Every option above works on a group, plus `merge` (px, default `20`, `0` = never merge) and `shapes` (selector,
default `'[data-glass-shape]'`). Each shape takes its corners from its own `border-radius`. The container draws
nothing itself: give it no background, and keep the shapes inside its box. A group draws up to 16 shapes.

## What the glass can see

**Read this before you ship.** WebGL can't read what the browser has already drawn, so snell-glass repaints what's
behind each glass itself, into a texture, only when it changes. It does **not** see arbitrary DOM: an element that
isn't on the list below is invisible through the glass, and you'll see only the page background where it should
be.

| Behind the glass                                          | Seen?                     | What to do                                                                 |
| --------------------------------------------------------- | ------------------------- | -------------------------------------------------------------------------- |
| `<img>`, same-origin or `blob:` / `data:`                 | Automatically             | Nothing                                                                    |
| `<img>` from another origin                               | Only with CORS            | Add `crossorigin="anonymous"`; the host must send `Access-Control-Allow-Origin` |
| `<canvas>` (2D)                                           | Automatically, live       | Nothing                                                                    |
| `<canvas>` (WebGL / WebGL2)                               | Automatically, live       | Create the context with `preserveDrawingBuffer: true`                      |
| `<video>`                                                 | Automatically, live       | Same-origin, or CORS as for images                                         |
| An element's background colour or `linear-gradient()`     | When tagged               | Add `data-glass-box` to that element                                       |
| Text                                                      | When tagged               | Add `data-glass-text` to the element (or a container) holding it           |
| Another glass underneath                                  | Automatically             | Drawn as a frosted stand-in of its shape (each shape of a group); tag its label to show the words |
| `background-image: url(…)`, radial/conic gradients        | No                        | Use an `<img>` / `<canvas>`, or a [custom painter](#custom-painters)        |
| Borders, `box-shadow`, SVG, icon fonts                    | No                        | A custom painter, or accept that they don't show                            |
| CSS filters other than `brightness()`, blend modes        | Ignored                   | Drawn unfiltered                                                            |
| DOM in 3D perspective (`rotateX` / `rotateY` beyond a tilt) | No                     | Render it to a `<canvas>` instead (the demo's tilted wall does this)       |
| Anything else (plain `div`s, buttons, form fields…)       | No                        | Tag it, paint it, or leave it out                                           |

Everything that is drawn lands at its real on-screen position: 2D transforms (rotate, scale, skew), a gentle 3D
tilt, opacity, `brightness()`, its own `border-radius` and any ancestor's `overflow` clipping are all applied, and
CSS or Web Animations running inside a tagged element are followed every frame.

Mark anything that shouldn't show through with `data-glass-ignore` (it skips the element and all of its children).
Only content inside the `backdrop` option (default `document.body`) is considered.

### Typical setup

```html
<!-- a hero behind a glass nav -->
<section data-glass-box class="hero">          <!-- its background colour / gradient -->
  <h1 data-glass-text>Glass that bends light.</h1>
  <p data-glass-text>Real refraction over content that moves.</p>
  <img src="/poster.jpg" alt="" />               <!-- same-origin: works as is -->
  <canvas id="particles"></canvas>               <!-- live, works as is -->
</section>
```

`data-glass-text` on a container draws all the text inside it, so tag a section's heading block once rather than
every line. Images, canvases, videos and `data-glass-box` fills inside it (a code block, a callout) are drawn
under that text. Glass over a big, mostly-plain page costs little; the price is paid per tagged element that sits
behind a glass.

### Troubleshooting

- **The glass shows only the page colour.** Whatever is behind it isn't on the list above. Tag it
  (`data-glass-box`, `data-glass-text`), or check the browser console for CORS errors on images.
- **Something is drawn in the wrong place for one frame while it moves.** You're moving it (or the glass) from your
  own `requestAnimationFrame`; call `glass.render()` right after, and register your loop before the glass mounts.
- **A WebGL canvas shows up blank.** Create its context with `preserveDrawingBuffer: true`.
- **No refraction at all, just a frosted CSS panel.** WebGL2 isn't available (or the context was lost); this is the
  built-in fallback. `onFallback(reason)` tells you which. Browsers allow about 16 WebGL contexts per page and every
  glass (or group) uses one: past that, the oldest lose theirs. Use a group for clusters of shapes.
- **Labels are hard to read with `tone: 'auto'`.** The tone flips, but your text colour doesn't: style it from
  `[data-glass-tone='dark']` on the element, or use `onToneChange`.
- **Part of a group's shape is cut off.** Group shapes are drawn on the group container's canvas, so a shape (or a
  bridge between shapes) outside the container's box is clipped. Make the container cover where shapes can go.

### Custom painters

```ts
import { registerPainter } from 'snell-glass';

const unregister = registerPainter({
  selector: '.chart',
  live: true, // it animates: re-capture on the live clock
  signature: (el) => el.dataset.version ?? '', // or: redraw when this string changes
  paint: ({ ctx, element, rect }) => {
    // ctx is already in page (viewport CSS px) coordinates
    drawMyChart(ctx, element, rect);
  }
});
```

## Animating the element

The glass follows its element every frame. If you move or resize the element yourself in a
`requestAnimationFrame` callback, call `glass.render()` right after, so the glass lands in the same frame instead
of the next one.

Shapes in a group are followed the same way: move them with CSS (transitions included) or by hand and the joins
form and break as they go.

With `interactive`, a pressed glass grows through the CSS `scale` property. If you animate `scale` on that element
yourself, set `pressScale: 1` so the two don't fight; the glow still shows.

## Performance

- The page structure is indexed once (and on DOM changes), not per frame.
- Each frame measures each element and reads its computed style at most once, shared by every glass on screen.
- Nothing is repainted, uploaded or blurred unless what's behind the glass changed.
- Blur passes are scissored to the glass; clear glass skips them.
- GPU buffers grow and shrink in steps, so resizing glass doesn't reallocate every frame (important in Safari).
- Glass that's scrolled out of view does no work at all each frame (an `IntersectionObserver` wakes it).
- `tone: 'auto'` reads an 8×8 average of the capture, at most every 150 ms and only after it changed.
- A group draws all its shapes in one pass on one canvas, so ten merged buttons cost one glass, not ten.
- `maxDpr` caps the resolution; `1` on a big frosted panel quarters the pixel work on a retina screen.

## Support

Any browser with WebGL2: Safari 15+, Chrome, Edge, Firefox. Without WebGL2, the element gets a CSS glass
(`backdrop-filter` blur and tint) instead.

## For AI agents

[AGENTS.md](./AGENTS.md) is a compact, rule-first version of this page for coding agents adding snell-glass to a
project. It ships in the npm package, so it's also at `node_modules/snell-glass/AGENTS.md`.

## Demo

Source and issues: [github.com/masonwongcs/snell-glass](https://github.com/masonwongcs/snell-glass)

```bash
pnpm install
pnpm dev        # http://localhost:5199
pnpm build:demo # static site in demo/dist
```

## License

MIT

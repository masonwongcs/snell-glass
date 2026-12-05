# snell-glass

The Apple-style **liquid glass effect** for the web, in React or plain JS: real refraction through a curved bezel (Snell's law), chromatic dispersion and a rim
light that follows the pointer, **over content that moves**, in every browser with WebGL2, **Safari included**.

- Not a blur: `backdrop-filter` can only blur and tint.
- Not Chrome-only: SVG displacement inside `backdrop-filter` only works in Chromium.
- Not a snapshot: html2canvas-style captures go stale the moment anything behind the glass moves.

**[Live demo →](https://www.masonwongcs.com/snell-glass)**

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

| Option         | Default          | What it does                                                          |
| -------------- | ---------------- | --------------------------------------------------------------------- |
| `tone`         | `'light'`        | `'light'` washes the top with white, `'dark'` with a smoky tint       |
| `radius`       | CSS radius       | Corner radius in px; omit to follow `border-radius` (animations too)  |
| `ior`          | `1.5`            | Index of refraction. `1` = no bending                                 |
| `depth`        | `50`             | Slab thickness in px: how far the edge reaches for what it shows      |
| `bezel`        | `36`             | Width of the rounded edge in px, where all the bending happens        |
| `dispersion`   | `0.14`           | Red/blue split at the edge                                            |
| `frost`        | `0`              | `0` clear → `1` frosted; fractions blend, so it animates             |
| `blur`         | `9`              | Frost blur radius in px                                               |
| `wash`         | `0.35`           | Strength of the top-down tint, for labels on the glass                |
| `saturation`   | `1.1`            | Saturation of what's seen through the glass                           |
| `shine`        | `1`              | Rim light and sheen strength                                          |
| `lightFollow`  | `0.8`            | How much the light turns toward the pointer (0 with reduced motion)   |
| `paused`       | `false`          | Stop rendering, keep the last frame                                   |
| `backdrop`     | `document.body`  | Only content inside this element is seen through the glass            |
| `background`   | page background  | Colour under everything                                               |
| `liveInterval` | `33`             | ms between re-captures of live sources (canvas, video)                |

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
| Another glass underneath                                  | Automatically             | Drawn as a frosted stand-in of its shape; tag its label to show the words  |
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
  built-in fallback.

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

## Performance

- The page structure is indexed once (and on DOM changes), not per frame.
- Each frame reads each element's computed style at most once.
- Nothing is repainted, uploaded or blurred unless what's behind the glass changed.
- Blur passes are scissored to the glass; clear glass skips them.
- GPU buffers grow and shrink in steps, so resizing glass doesn't reallocate every frame (important in Safari).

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

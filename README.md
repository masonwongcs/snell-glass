# snell-glass

Liquid glass for the web: real refraction through a curved bezel (Snell's law), chromatic dispersion and a rim
light that follows the pointer, **over content that moves**, in every browser with WebGL2, **Safari included**.

- Not a blur: `backdrop-filter` can only blur and tint.
- Not Chrome-only: SVG displacement inside `backdrop-filter` only works in Chromium.
- Not a snapshot: html2canvas-style captures go stale the moment anything behind the glass moves.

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

WebGL can't read what the browser composited, so snell-glass repaints what's behind each glass into a texture,
only when it changes. It draws, at their real on-screen positions (2D transforms, gentle 3D tilt, opacity,
`brightness()` and overflow clipping included):

- `<img>`: same-origin, `blob:`/`data:`, or `crossorigin="anonymous"` from a host that allows CORS
- `<canvas>` and `<video>`: live, re-captured every `liveInterval` ms
- `[data-glass-box]`: the element's background colour, `linear-gradient()` layers and border radius
- `[data-glass-text]`: the text inside, word by word where the browser laid it out
- anything you teach it with a painter

Mark anything that shouldn't show through with `data-glass-ignore`.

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

## Demo

```bash
pnpm install
pnpm dev        # http://localhost:5199
pnpm build:demo # static site in demo/dist
```

## License

MIT

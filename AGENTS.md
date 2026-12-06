# snell-glass: guide for coding agents

Liquid glass (real refraction, dispersion, rim light) for any element, in any browser with WebGL2. This file is the
rule-first summary for agents adding it to a project. Human docs: README.md.

Use it when someone asks for liquid glass, Apple / iOS 26 style glass, a glass lens or magnifier, or refraction
that `backdrop-filter` can't do.

## The one rule that matters

**The glass only shows what snell-glass knows how to draw.** It can't read the browser's rendering, so it repaints
the content behind each glass itself. Plain DOM is invisible to it unless you tag it. If you add a glass and don't
tag what's behind it, the glass will show only the page background colour. That's not a bug.

Before you finish, look at what sits behind every glass you add, and handle each thing with the table below.

| Content behind the glass                          | Action                                                                  |
| ------------------------------------------------- | ----------------------------------------------------------------------- |
| `<img>` same-origin / `blob:` / `data:`           | none                                                                    |
| `<img>` cross-origin                              | add `crossorigin="anonymous"` (host must allow CORS), else it's skipped |
| `<canvas>` 2D, `<video>`                          | none (re-captured live)                                                 |
| `<canvas>` WebGL                                  | create the context with `{ preserveDrawingBuffer: true }`               |
| element background colour / `linear-gradient()`   | add `data-glass-box` to that element                                    |
| text                                              | add `data-glass-text` to the text element or a container of it          |
| `background-image: url()`, radial/conic gradient  | not drawn: use `<img>`/`<canvas>` or `registerPainter`                  |
| borders, shadows, SVG, icon fonts                 | not drawn: `registerPainter`, or accept it                              |
| DOM in 3D perspective                             | not drawn: render it to a `<canvas>`                                    |
| content that must NOT show through                | add `data-glass-ignore` (skips the element and its subtree)             |

Tagging a whole article with `data-glass-text` is fine: images and `data-glass-box` fills nested inside it are
still drawn, under its text.

A glass never captures its own element or children (they sit on top of it), so tagging them only matters to other glasses.
Another glass underneath shows as a frosted stand-in of its shape (light or dark by its `tone`), not refracted; tag
its label with `data-glass-text` if the words should show through too.

## Install and use

```bash
npm i snell-glass
```

React (`react` >= 17 is an optional peer dependency):

```tsx
import { SnellGlass, SnellGlassGroup } from 'snell-glass/react';

<SnellGlass className="nav" preset="nav" radius={999}>…children render on top…</SnellGlass>;
// props: every option below, plus `as` (element type, default 'div') and normal HTML attributes.
// ref gives the Glass handle: { element, ready, tone, set, render, destroy }.

<SnellGlassGroup merge={24}>
  <button data-glass-shape>Back</button>
  <button data-glass-shape>Next</button>
</SnellGlassGroup>;
```

Vanilla:

```ts
import { createGlass, createGlassGroup } from 'snell-glass';

const glass = createGlass(element, { ior: 1.5 }); // element keeps its children; the glass is drawn behind them
const group = createGlassGroup(container, { merge: 24 }); // its [data-glass-shape] descendants merge
glass.set({ frost: 1 }); // any option, any time
glass.destroy(); // on unmount
```

The element needs a size (width/height from CSS or content). Its own CSS `border-radius` is used unless you pass
`radius`. Don't give it an opaque background: the glass is the background. SSR is safe: nothing runs until mount.

## Options (all optional)

`preset` 'nav' | 'button' | 'card' | 'lens' | 'panel' (explicit options override it) · `tone` 'light' | 'dark' |
'auto' (auto picks by the brightness behind; the element gets `data-glass-tone` for label CSS) · `tint` CSS colour,
alpha = strength · `radius` px or `[tl, tr, br, bl]` · `ior` 1.5 (1 = no bending) · `depth` 50 · `bezel` 36 ·
`bezelProfile` 'squircle' | 'circle' | 'chamfer' · `dispersion` 0.14 · `frost` 0..1 (animatable) · `blur` 9 ·
`wash` 0.35 (raise to ~0.85 for readable labels on busy content) · `saturation` 1.1 · `shine` 1 · `lightAngle` -33
(degrees clockwise from up) · `lightFollow` 0.8 · `interactive` false (press glow and grow) · `pressScale` 1.05 ·
`paused` false · `backdrop` element (default `document.body`; only content inside it is drawn) · `background`
colour under everything (default: the page background) · `liveInterval` 33 ms · `maxDpr` 2 · callbacks `onReady()`,
`onFallback(reason)`, `onToneChange(tone)`.

Starting points: use the presets: `preset="nav"` for a navigation bar / pill, `"button"` for a pressable button
(add `tint` for a coloured one), `"card"` for a floating dark card, `"lens"` for a magnifier, `"panel"` for a
frosted panel.

## Merging glass (groups)

For shapes that should melt together (a toolbar whose buttons join and split), use a group instead of separate
glasses: `<SnellGlassGroup merge={24}>` (or `createGlassGroup(container, { merge: 24 })`) and mark each shape
inside with `data-glass-shape`. The container needs a size but no background; the shapes must sit inside its box.
Up to 16 shapes. All the options above apply, plus `merge` (px, default 20) and `shapes` (selector).

## Moving things

- The glass follows its element every frame by itself (CSS transitions and animations included).
- If you move the element (or content behind it) from your own `requestAnimationFrame` loop, call `glass.render()`
  right after the move, and start your loop before the glass mounts, so both land in the same frame.
- Text or boxes animated with CSS/Web Animations inside a tagged element are re-drawn every frame while they run.

## Custom content

```ts
import { registerPainter, invalidateBackdrop } from 'snell-glass';

registerPainter({
  selector: '.chart',
  live: true, // re-capture on the live clock (for animated content); or use `signature`
  signature: (el) => el.dataset.version ?? '', // redraw only when this string changes
  paint: ({ ctx, element, rect }) => {
    /* Canvas 2D, viewport CSS px coordinates */
  }
});
invalidateBackdrop(); // force a re-capture after a change the glass can't detect
```

## Checklist before you're done

1. Every glass has a size and no opaque background.
2. Everything that should show through it is an image, a canvas, a video, or tagged (`data-glass-box`,
   `data-glass-text`), or has a painter.
3. Cross-origin images have `crossorigin="anonymous"`, and WebGL canvases have `preserveDrawingBuffer`.
4. In React, the component unmounts cleanly (SnellGlass handles `destroy`); in vanilla, call `destroy()`.
5. Without WebGL2 the element falls back to a CSS `backdrop-filter` glass, so text on it should still be legible.
6. With `tone: 'auto'`, label colours follow `[data-glass-tone]` (or `onToneChange`), or they'll be unreadable on
   one of the tones.
7. Many glasses close together (a toolbar, a segmented control) are one `SnellGlassGroup`, not separate glasses:
   browsers allow ~16 WebGL contexts per page, and a group uses one. Its container covers where its shapes can go.

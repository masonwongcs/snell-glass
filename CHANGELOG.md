# Changelog

All notable changes to snell-glass. The format follows [Keep a Changelog](https://keepachangelog.com/), and the
project uses [semantic versioning](https://semver.org/).

## [Unreleased]

## [0.2.0] - 2026-12-06

### Added

- **Glass groups**: `createGlassGroup(container, options)` and `<SnellGlassGroup>`. Shapes marked
  `data-glass-shape` inside the container are drawn as one sheet of glass and melt together when they come within
  `merge` px (default 20), then pull apart as they move. Up to 16 shapes, one WebGL context, one pass. Other
  glasses see each shape as its own frosted stand-in.
- `tint`: any CSS colour; its alpha is the strength. It colours the wash and the CSS fallback too.
- `tone: 'auto'`: picks light or dark from the brightness behind the glass and eases between them. The element
  gets `data-glass-tone="light|dark"`, the handle has `glass.tone`, and `onToneChange(tone)` reports changes.
- `interactive` and `pressScale`: a press glows from the touch point, brightens the rim and grows the glass
  (default 1.05×, not with reduced motion). In a group, the pressed shape grows.
- `preset`: `'nav'`, `'button'`, `'card'`, `'lens'` and `'panel'`. Options you pass override the preset's.
  `PRESETS` is exported.
- `radius` takes one value per corner, `[tl, tr, br, bl]`, and all four CSS corner radii are now read when it's
  omitted.
- `bezelProfile`: `'squircle'` (the previous look, still the default), `'circle'` or `'chamfer'`.
- `lightAngle`: where the light comes from, in degrees clockwise from straight up (default -33, as before).
- `maxDpr`: the highest device pixel ratio rendered at (default 2, as before).
- `onReady()` and `onFallback(reason)` callbacks; `reason` is `'no-webgl2'`, `'shader'` or `'context-lost'`.
- New types: `GlassGroupOptions`, `GlassPreset`, `BezelProfile`, `Corners`, `FallbackReason`.

### Changed

- Glass scrolled out of view does no per-frame work (no layout reads) until it comes back.
- Glasses on screen together share one set of measurements per frame: each element behind them is measured and
  its styles read once per frame, not once per glass (3 glasses: about a third of the layout reads).
- An option passed as `undefined` no longer hides the default or the preset's value.
- A tone change is a smooth blend in the shader rather than a switch, so `tone: 'auto'` never pops.

## [0.1.4] - 2026-12-05

### Changed

- Smooth glass in Firefox: the capture is CPU-backed there, and each live canvas or video under several glasses is
  read back once per frame and shared.

## [0.1.3] - 2026-12-05

### Added

- Another glass underneath shows through as a frosted stand-in of its shape, light or dark by its `tone`.

## [0.1.2] - 2026-12-05

### Fixed

- Fills (`data-glass-box`) and media nested inside a `data-glass-text` container are drawn, under its text.

## [0.1.1] - 2026-12-05

- First published release.

[Unreleased]: https://github.com/masonwongcs/snell-glass/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/masonwongcs/snell-glass/compare/v0.1.4...v0.2.0
[0.1.4]: https://github.com/masonwongcs/snell-glass/compare/v0.1.3...v0.1.4
[0.1.3]: https://github.com/masonwongcs/snell-glass/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/masonwongcs/snell-glass/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/masonwongcs/snell-glass/releases/tag/v0.1.1

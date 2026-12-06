import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import type { BezelProfile } from 'snell-glass';
import { SnellGlass, SnellGlassGroup, type Glass } from 'snell-glass/react';

import { Draggable } from './Draggable';
import { HeroCanvas, type HeroCanvasHandle } from './HeroCanvas';
import { Lens } from './Lens';
import { VelocityRow } from './ScrollVelocity';
import { SplitText } from './SplitText';
import { TiltedTiles } from './TiltedTiles';
import { loadPosters, type Poster } from './posters';

const usePosters = () => {
  const [posters, setPosters] = useState<Poster[]>([]);
  useEffect(() => {
    let alive = true;
    loadPosters().then((list) => alive && setPosters(list));
    return () => {
      alive = false;
    };
  }, []);
  return posters;
};

const REPO = 'https://github.com/masonwongcs/snell-glass';

const GitHubIcon = () => (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden fill="currentColor">
    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
  </svg>
);

// ---------------------------------------------------------------- nav

const Nav = () => (
  <header className="nav-wrap">
    <SnellGlass as="nav" className="nav" wash={0.9} depth={40} bezel={28}>
      <a className="brand" href="#top">
        <span className="brand-dot" aria-hidden />
        snell-glass
      </a>
      <div className="nav-links">
        <a href="#live">Live</a>
        <a href="#playground">Playground</a>
        <a href="#compare">Compare</a>
        <a href="#features">Features</a>
        <a href="#start">Get started</a>
      </div>
      <a className="nav-github" href={REPO} target="_blank" rel="noreferrer" aria-label="snell-glass on GitHub">
        <GitHubIcon />
      </a>
      <a className="nav-cta" href="#start">
        npm i snell-glass
      </a>
    </SnellGlass>
  </header>
);

// ---------------------------------------------------------------- hero

// Hero intro timeline (ms after mount): the lens grows in at the centre (750 ms), a beat,
// then the eyebrow, the headline letter by letter, the description, and only
// then does the lens leave the centre and show its "Drag me" label.
const INTRO = { lens: 150, eyebrow: 1000, title: 1100, lede: 1600, release: 2000 };

const Hero = () => {
  const areaRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLElement>(null);
  const beamsRef = useRef<HeroCanvasHandle>(null);
  return (
    <section className="hero" id="top" ref={areaRef}>
      <HeroCanvas ref={beamsRef} />
      {/* Intro: the lens grows in first, then the copy follows it in. */}
      <div className="hero-copy" data-glass-text>
        <p className="eyebrow reveal" style={{ animationDelay: `${INTRO.eyebrow}ms` }}>
          WebGL · Snell&rsquo;s law · Safari, Chrome, Firefox
        </p>
        <SplitText ref={titleRef} lines={['Glass that', 'bends light.']} delay={INTRO.title} />
        <p className="lede reveal" style={{ animationDelay: `${INTRO.lede}ms` }}>
          Liquid glass for the web with real refraction, chromatic dispersion and a lit rim, over content that moves.
          Not a blur. Not a snapshot. Not Chrome-only.
        </p>
      </div>
      <Lens
        size={240}
        bounds={areaRef}
        track={titleRef}
        introDelay={INTRO.lens}
            releaseDelay={INTRO.release}
        onFrame={(lens) => beamsRef.current?.draw(lens)}
      />
    </section>
  );
};

// ---------------------------------------------------------------- live marquee

const Live = ({ posters }: { posters: Poster[] }) => {
  const [frost, setFrost] = useState(false);
  const [frostAmount, setFrostAmount] = useState(0);
  // Ease the frost so the toggle shows off that it animates.
  useEffect(() => {
    let raf = 0;
    const step = () => {
      setFrostAmount((f) => {
        const next = f + ((frost ? 1 : 0) - f) * 0.14;
        if (Math.abs(next - (frost ? 1 : 0)) < 0.004) return frost ? 1 : 0;
        raf = requestAnimationFrame(step);
        return next;
      });
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [frost]);

  const row = posters.length ? [...posters, ...posters] : [];
  return (
    <section className="live" id="live">
      <div className="section-head" data-glass-text>
        <p className="eyebrow">Live, not a snapshot</p>
        <h2>Everything moving underneath stays in focus.</h2>
        <p className="section-sub">
          The page under the glass is repainted only when it changes: images, canvases, video, gradients and text, at
          their real positions, 3D tilt and clipping included.
        </p>
      </div>
      <div className="marquee" aria-hidden>
        <VelocityRow className="marquee-track" velocity={70} skew={12}>
          {row.map((p, i) => (
            <img key={i} src={p.src} alt="" className="marquee-poster" />
          ))}
        </VelocityRow>
        <VelocityRow className="marquee-track" velocity={-55} skew={12}>
          {row
            .slice()
            .reverse()
            .map((p, i) => (
              <img key={i} src={p.src} alt="" className="marquee-poster" />
            ))}
        </VelocityRow>
        <div className="marquee-overlay">
          <SnellGlass className="island" wash={0.85} depth={44} bezel={30} frost={frostAmount}>
            <span className="island-dot" />
            <span>Refracting live</span>
            <span className="island-meta">60 fps</span>
          </SnellGlass>
          <SnellGlass className="tile" tone="dark" wash={0.95} radius={34} depth={56} bezel={40} frost={frostAmount}>
            <p className="tile-kicker">Now showing</p>
            <p className="tile-title">Series 07</p>
            <button type="button" className="tile-btn" onClick={() => setFrost((f) => !f)}>
              {frost ? 'Make it clear' : 'Frost it'}
            </button>
          </SnellGlass>
        </div>
      </div>
    </section>
  );
};

// ---------------------------------------------------------------- playground

type Values = typeof INITIAL;

type Knob = {
  key: keyof Values;
  label: string;
  min: number;
  max: number;
  step: number;
  hint: string;
  /** Only shown when this returns true. */
  when?: (s: Extras) => boolean;
};

type Extras = {
  tone: 'light' | 'dark' | 'auto';
  tint: string | null;
  profile: BezelProfile;
  interactive: boolean;
  perCorner: boolean;
};

const KNOBS: Knob[] = [
  { key: 'ior', label: 'Refraction (IOR)', min: 1, max: 2.4, step: 0.01, hint: '1 is air, glass is ~1.5' },
  { key: 'depth', label: 'Thickness', min: 0, max: 140, step: 1, hint: 'px of glass the edge looks through' },
  { key: 'bezel', label: 'Bezel', min: 4, max: 120, step: 1, hint: 'width of the rounded edge' },
  { key: 'dispersion', label: 'Dispersion', min: 0, max: 0.5, step: 0.01, hint: 'rainbow split at the edge' },
  { key: 'frost', label: 'Frost', min: 0, max: 1, step: 0.01, hint: 'clear → frosted, animatable' },
  { key: 'blur', label: 'Frost blur', min: 2, max: 24, step: 0.5, hint: 'gaussian sigma, px' },
  { key: 'wash', label: 'White wash', min: 0, max: 1.4, step: 0.01, hint: 'top-down tint for labels' },
  {
    key: 'tintAlpha',
    label: 'Tint strength',
    min: 0.05,
    max: 1,
    step: 0.01,
    hint: 'the tint colour’s alpha',
    when: (s) => s.tint != null
  },
  { key: 'shine', label: 'Rim light', min: 0, max: 2, step: 0.01, hint: 'brightness of the rim and sheen' },
  { key: 'lightAngle', label: 'Light angle', min: -180, max: 180, step: 1, hint: 'degrees clockwise from up' },
  { key: 'lightFollow', label: 'Light follow', min: 0, max: 1, step: 0.01, hint: 'how much it turns to your pointer' },
  { key: 'radius', label: 'Corner radius', min: 0, max: 200, step: 1, hint: 'px, or omit for CSS', when: (s) => !s.perCorner },
  { key: 'tl', label: 'Top left', min: 0, max: 200, step: 1, hint: '', when: (s) => s.perCorner },
  { key: 'tr', label: 'Top right', min: 0, max: 200, step: 1, hint: '', when: (s) => s.perCorner },
  { key: 'br', label: 'Bottom right', min: 0, max: 200, step: 1, hint: '', when: (s) => s.perCorner },
  { key: 'bl', label: 'Bottom left', min: 0, max: 200, step: 1, hint: '', when: (s) => s.perCorner },
  { key: 'width', label: 'Width', min: 120, max: 640, step: 1, hint: '' },
  { key: 'height', label: 'Height', min: 80, max: 420, step: 1, hint: '' }
];

const INITIAL = {
  ior: 1.5,
  depth: 60,
  bezel: 44,
  dispersion: 0.16,
  frost: 0,
  blur: 9,
  wash: 0.25,
  tintAlpha: 0.6,
  shine: 1,
  lightAngle: -33,
  lightFollow: 0.8,
  radius: 56,
  tl: 80,
  tr: 16,
  br: 80,
  bl: 16,
  width: 440,
  height: 260
};

const INITIAL_EXTRAS: Extras = { tone: 'light', tint: null, profile: 'squircle', interactive: false, perCorner: false };

// Tint swatches, as "r g b" so the strength can be added as alpha.
const TINTS: { name: string; rgb: string | null }[] = [
  { name: 'None', rgb: null },
  { name: 'Blue', rgb: '10 132 255' },
  { name: 'Red', rgb: '255 59 48' },
  { name: 'Green', rgb: '52 199 89' },
  { name: 'Purple', rgb: '175 82 222' }
];

const PRESETS: { name: string; values: Partial<Values>; extras?: Partial<Extras> }[] = [
  {
    name: 'Lens',
    values: { ior: 1.62, depth: 90, bezel: 110, dispersion: 0.24, frost: 0, wash: 0.05, radius: 200, width: 300, height: 300 }
  },
  {
    name: 'Island',
    values: { ior: 1.5, depth: 44, bezel: 30, dispersion: 0.14, frost: 0, wash: 0.85, radius: 200, width: 360, height: 84 }
  },
  {
    name: 'Button',
    values: { ior: 1.5, depth: 36, bezel: 24, dispersion: 0.14, wash: 0.6, tintAlpha: 0.7, radius: 200, width: 260, height: 72 },
    extras: { tint: '10 132 255', interactive: true }
  },
  {
    name: 'Panel',
    values: { ior: 1.45, depth: 56, bezel: 40, dispersion: 0.12, frost: 0.85, blur: 12, wash: 0.4, radius: 32, width: 520, height: 320 }
  },
  {
    name: 'Smoke',
    values: { ior: 1.55, depth: 64, bezel: 48, dispersion: 0.2, frost: 0.3, wash: 0.7, radius: 44, width: 440, height: 240 },
    extras: { tone: 'dark' }
  },
  {
    name: 'Auto',
    values: { wash: 0.7, radius: 200, width: 360, height: 96 },
    extras: { tone: 'auto' }
  }
];

const Segmented = <T extends string | boolean>({
  label,
  options,
  value,
  onChange
}: {
  label: string;
  options: { value: T; label: string; swatch?: string }[];
  value: T;
  onChange: (value: T) => void;
}) => (
  <div className="pg-field">
    <span className="pg-field-label">{label}</span>
    <div className="pg-tone" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button
          key={String(option.value)}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          aria-label={option.swatch ? option.label : undefined}
          title={option.swatch ? option.label : undefined}
          className={option.swatch ? 'pg-swatch' : undefined}
          style={option.swatch ? { background: option.swatch } : undefined}
          onClick={() => onChange(option.value)}
        >
          {option.swatch ? null : option.label}
        </button>
      ))}
    </div>
  </div>
);

// Settings float over the stage and fold away to a single pill.
// The body stays mounted so it can animate; it's inert while folded. Lenis
// smooth-scrolls the page, so the body opts out to scroll on its own.
const SettingsPanel = ({
  open,
  onToggle,
  children
}: {
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) => (
  <div className={`pg-panel${open ? ' is-open' : ''}`}>
    <button type="button" className="pg-panel-head" aria-expanded={open} onClick={onToggle}>
      <span>Settings</span>
      <svg className="pg-chevron" viewBox="0 0 12 12" width="12" height="12" aria-hidden>
        <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    </button>
    <div className="pg-panel-fold" inert={!open}>
      <div className="pg-panel-body" data-lenis-prevent>
        {children}
      </div>
    </div>
  </div>
);

type Mode = 'glass' | 'merge';

const ModeSwitch = ({ mode, setMode }: { mode: Mode; setMode: (mode: Mode) => void }) => (
  <Segmented
    label="Mode"
    value={mode}
    onChange={setMode}
    options={[
      { value: 'glass', label: 'One glass' },
      { value: 'merge', label: 'Merge two' }
    ]}
  />
);

const CodeBlock = ({ code }: { code: string }) => {
  const [copied, setCopied] = useState(false);
  return (
    <div className="pg-code">
      <pre>
        <code>{code}</code>
      </pre>
      <button
        type="button"
        onClick={() => {
          navigator.clipboard?.writeText(code);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1200);
        }}
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
};

const TINT_OPTIONS = TINTS.map((t) => ({
  value: t.rgb ?? 'none',
  label: t.name,
  swatch: t.rgb ? `rgb(${t.rgb})` : 'repeating-linear-gradient(135deg, #fff 0 4px, #ddd 4px 8px)'
}));

const TONE_OPTIONS = [
  { value: 'light' as const, label: 'Light' },
  { value: 'dark' as const, label: 'Dark' },
  { value: 'auto' as const, label: 'Auto' }
];

// ---- one glass

type GlassModeProps = {
  v: Values;
  setV: React.Dispatch<React.SetStateAction<Values>>;
  x: Extras;
  setX: React.Dispatch<React.SetStateAction<Extras>>;
  open: boolean;
  setOpen: (open: boolean) => void;
  modeSwitch: ReactNode;
};

const GlassMode = ({ v, setV, x, setX, open, setOpen, modeSwitch }: GlassModeProps) => {
  const [shownTone, setShownTone] = useState<'light' | 'dark'>('light');
  const glassRef = useRef<Glass | null>(null);
  const setExtra = <K extends keyof Extras>(key: K, value: Extras[K]) => setX((prev) => ({ ...prev, [key]: value }));

  const tint = x.tint ? `rgb(${x.tint} / ${v.tintAlpha})` : undefined;
  const radius: number | [number, number, number, number] = x.perCorner ? [v.tl, v.tr, v.br, v.bl] : v.radius;
  const labelTone = x.tone === 'auto' ? shownTone : x.tone;

  const code = useMemo(() => {
    const props = [
      x.tone !== 'light' ? `tone="${x.tone}"` : null,
      tint ? `tint="${tint}"` : null,
      `ior={${v.ior}}`,
      `depth={${v.depth}}`,
      `bezel={${v.bezel}}`,
      x.profile !== 'squircle' ? `bezelProfile="${x.profile}"` : null,
      `dispersion={${v.dispersion}}`,
      v.frost > 0 ? `frost={${v.frost}}` : null,
      v.frost > 0 && v.blur !== 9 ? `blur={${v.blur}}` : null,
      `wash={${v.wash}}`,
      v.shine !== 1 ? `shine={${v.shine}}` : null,
      v.lightAngle !== -33 ? `lightAngle={${v.lightAngle}}` : null,
      v.lightFollow !== 0.8 ? `lightFollow={${v.lightFollow}}` : null,
      x.interactive ? 'interactive' : null,
      `radius={${Array.isArray(radius) ? `[${radius.join(', ')}]` : radius}}`
    ].filter(Boolean);
    return `<SnellGlass\n  ${props.join('\n  ')}\n>\n  …\n</SnellGlass>`;
  }, [v, x, tint, radius]);

  return (
    <>
      <div className="pg-center">
        <Draggable className="pg-drag" onMove={() => glassRef.current?.render()}>
          <SnellGlass
            ref={glassRef}
            className="pg-glass"
            tone={x.tone}
            tint={tint}
            ior={v.ior}
            depth={v.depth}
            bezel={v.bezel}
            bezelProfile={x.profile}
            dispersion={v.dispersion}
            frost={v.frost}
            blur={v.blur}
            wash={v.wash}
            shine={v.shine}
            lightAngle={v.lightAngle}
            lightFollow={v.lightFollow}
            interactive={x.interactive}
            radius={radius}
            onToneChange={setShownTone}
            style={{ width: v.width, height: v.height }}
          >
            <span className={`pg-label ${labelTone}`}>snell-glass</span>
          </SnellGlass>
        </Draggable>
      </div>
      <p className="pg-hint">Drag the glass · double-click to centre{x.interactive ? ' · press it' : ''}</p>
      <SettingsPanel open={open} onToggle={() => setOpen(!open)}>
        {modeSwitch}
        <div className="pg-presets">
          {PRESETS.map((preset) => (
            <button
              key={preset.name}
              type="button"
              onClick={() => {
                setV({ ...INITIAL, ...preset.values });
                setX({ ...INITIAL_EXTRAS, ...preset.extras });
              }}
            >
              {preset.name}
            </button>
          ))}
        </div>
        <Segmented label="Tone" value={x.tone} onChange={(value) => setExtra('tone', value)} options={TONE_OPTIONS} />
        <Segmented
          label="Tint"
          value={x.tint ?? 'none'}
          onChange={(value) => setExtra('tint', value === 'none' ? null : value)}
          options={TINT_OPTIONS}
        />
        <Segmented
          label="Bezel profile"
          value={x.profile}
          onChange={(value) => setExtra('profile', value)}
          options={[
            { value: 'squircle', label: 'Squircle' },
            { value: 'circle', label: 'Circle' },
            { value: 'chamfer', label: 'Chamfer' }
          ]}
        />
        <Segmented
          label="Press"
          value={x.interactive}
          onChange={(value) => setExtra('interactive', value)}
          options={[
            { value: false, label: 'Static' },
            { value: true, label: 'Interactive' }
          ]}
        />
        <Segmented
          label="Corners"
          value={x.perCorner}
          onChange={(value) => setExtra('perCorner', value)}
          options={[
            { value: false, label: 'Uniform' },
            { value: true, label: 'Per corner' }
          ]}
        />
        {KNOBS.filter((knob) => !knob.when || knob.when(x)).map((knob) => (
          <label key={knob.key} className="knob">
            <span className="knob-row">
              <span>{knob.label}</span>
              <output>{v[knob.key]}</output>
            </span>
            <input
              type="range"
              min={knob.min}
              max={knob.max}
              step={knob.step}
              value={v[knob.key]}
              onChange={(e) => setV((prev) => ({ ...prev, [knob.key]: Number(e.target.value) }))}
            />
            {knob.hint && <span className="knob-hint">{knob.hint}</span>}
          </label>
        ))}
        <CodeBlock code={code} />
      </SettingsPanel>
    </>
  );
};

// ---- two glasses that merge

type Point = { x: number; y: number };

// Gap in px between two boxes (0 when they touch or overlap).
const gapBetween = (a: DOMRect, b: DOMRect) => {
  const dx = Math.max(0, Math.abs(a.left + a.width / 2 - (b.left + b.width / 2)) - (a.width + b.width) / 2);
  const dy = Math.max(0, Math.abs(a.top + a.height / 2 - (b.top + b.height / 2)) - (a.height + b.height) / 2);
  return Math.round(Math.hypot(dx, dy));
};

type MergeSettings = { merge: number; tint: string | null; tone: 'light' | 'dark' | 'auto' };

const MergeMode = ({
  s,
  setS,
  open,
  setOpen,
  modeSwitch
}: {
  s: MergeSettings;
  setS: React.Dispatch<React.SetStateAction<MergeSettings>>;
  open: boolean;
  setOpen: (open: boolean) => void;
  modeSwitch: ReactNode;
}) => {
  const layerRef = useRef<HTMLDivElement>(null);
  const pillRefs = useRef<(HTMLDivElement | null)[]>([]);
  const pos = useRef<Point[]>([]);
  const [gap, setGap] = useState(0);

  const measure = () => {
    const [a, b] = pillRefs.current;
    if (a && b) setGap(gapBetween(a.getBoundingClientRect(), b.getBoundingClientRect()));
  };

  const place = (animate = false) => {
    pillRefs.current.forEach((pill, i) => {
      if (!pill || !pos.current[i]) return;
      pill.classList.toggle('is-gliding', animate);
      pill.style.left = `${pos.current[i].x}px`;
      pill.style.top = `${pos.current[i].y}px`;
    });
    if (!animate) measure();
  };

  // Spread the two pills apart (or bring them together) around the stage centre.
  const arrange = (spread: number, animate: boolean) => {
    const layer = layerRef.current;
    if (!layer) return;
    const { width, height } = layer.getBoundingClientRect();
    pos.current = [
      { x: width / 2 - spread, y: height / 2 },
      { x: width / 2 + spread, y: height / 2 }
    ];
    place(animate);
  };

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    arrange(150, false);
    let drag: { i: number; dx: number; dy: number } | null = null;
    const onDown = (e: PointerEvent) => {
      const pill = (e.target as Element).closest<HTMLDivElement>('.mg-pill');
      const i = pill ? pillRefs.current.indexOf(pill) : -1;
      if (!pill || i < 0) return;
      pill.setPointerCapture(e.pointerId);
      pill.classList.remove('is-gliding');
      pill.classList.add('is-grabbed');
      drag = { i, dx: e.clientX - pos.current[i].x, dy: e.clientY - pos.current[i].y };
    };
    const onMove = (e: PointerEvent) => {
      if (!drag) return;
      const { width, height } = layer.getBoundingClientRect();
      pos.current[drag.i] = {
        x: Math.max(40, Math.min(width - 40, e.clientX - drag.dx)),
        y: Math.max(30, Math.min(height - 30, e.clientY - drag.dy))
      };
      place();
    };
    const onUp = () => {
      if (drag) pillRefs.current[drag.i]?.classList.remove('is-grabbed');
      drag = null;
    };
    layer.addEventListener('pointerdown', onDown);
    layer.addEventListener('pointermove', onMove);
    layer.addEventListener('pointerup', onUp);
    layer.addEventListener('pointercancel', onUp);
    layer.addEventListener('transitionend', measure);
    return () => {
      layer.removeEventListener('pointerdown', onDown);
      layer.removeEventListener('pointermove', onMove);
      layer.removeEventListener('pointerup', onUp);
      layer.removeEventListener('pointercancel', onUp);
      layer.removeEventListener('transitionend', measure);
    };
  }, []);

  const tintValue = s.tint ? `rgb(${s.tint} / 0.8)` : undefined;
  const merged = s.merge > 0 && gap < s.merge;
  const code = [
    '<SnellGlassGroup',
    `  merge={${s.merge}}`,
    s.tone !== 'light' ? `  tone="${s.tone}"` : null,
    tintValue ? `  tint="${tintValue}"` : null,
    '  interactive',
    '>',
    '  <button data-glass-shape>Like</button>',
    '  <button data-glass-shape>Share</button>',
    '</SnellGlassGroup>'
  ]
    .filter(Boolean)
    .join('\n');

  return (
    <>
      <div className="mg-layer" ref={layerRef}>
        <SnellGlassGroup
          className="mg-group"
          merge={s.merge}
          tone={s.tone}
          tint={tintValue}
          wash={tintValue ? 0.3 : 0.85}
          depth={40}
          bezel={30}
          interactive
        >
          {['Like', 'Share'].map((label, i) => (
            <div
              key={label}
              ref={(el) => {
                pillRefs.current[i] = el;
              }}
              data-glass-shape
              className={`mg-pill${tintValue ? ' is-tinted' : ''}`}
            >
              {label}
            </div>
          ))}
        </SnellGlassGroup>
      </div>
      <p className="pg-hint">
        Drag the pills together · gap {gap}px · {merged ? 'merged' : 'apart'}
      </p>
      <SettingsPanel open={open} onToggle={() => setOpen(!open)}>
        {modeSwitch}
        <span className="knob-hint">
          Shapes in one <code>SnellGlassGroup</code> melt together once they come within <code>merge</code> px.
        </span>
        <div className="pg-presets">
          <button type="button" onClick={() => arrange(75 + Math.max(4, s.merge * 0.3) / 2, true)}>
            Join
          </button>
          <button type="button" onClick={() => arrange(150, true)}>
            Pull apart
          </button>
        </div>
        <label className="knob">
          <span className="knob-row">
            <span>Merge distance</span>
            <output>{s.merge}</output>
          </span>
          <input
            type="range"
            min={0}
            max={80}
            step={1}
            value={s.merge}
            onChange={(e) => setS((prev) => ({ ...prev, merge: Number(e.target.value) }))}
          />
          <span className="knob-hint">0 never merges; higher reaches further and joins softer</span>
        </label>
        <Segmented label="Tone" value={s.tone} onChange={(tone) => setS((prev) => ({ ...prev, tone }))} options={TONE_OPTIONS} />
        <Segmented
          label="Tint"
          value={s.tint ?? 'none'}
          onChange={(value) => setS((prev) => ({ ...prev, tint: value === 'none' ? null : value }))}
          options={TINT_OPTIONS}
        />
        <CodeBlock code={code} />
      </SettingsPanel>
    </>
  );
};

// ---- the stage: one glass or two, settings in a panel over it

const Playground = ({ posters }: { posters: Poster[] }) => {
  const [mode, setMode] = useState<Mode>('glass');
  const modeSwitch = <ModeSwitch mode={mode} setMode={setMode} />;
  const [open, setOpen] = useState(
    () => typeof window === 'undefined' || window.matchMedia('(min-width: 861px)').matches
  );
  const [v, setV] = useState(INITIAL);
  const [x, setX] = useState(INITIAL_EXTRAS);
  const [mergeSettings, setMergeSettings] = useState<MergeSettings>({ merge: 28, tint: null, tone: 'light' });
  const tiles = useMemo(() => posters.map((p) => p.src), [posters]);

  return (
    <section className="playground" id="playground">
      <div className="section-head" data-glass-text>
        <p className="eyebrow">Playground</p>
        <h2>Every property is physical.</h2>
        <p className="section-sub">Tune the slab like a material, or drag two glasses together, then copy the props.</p>
      </div>
      <div className="pg">
        <div className="pg-stage">
          <TiltedTiles className="pg-tiles" images={tiles} />
          {mode === 'glass' ? (
            <GlassMode v={v} setV={setV} x={x} setX={setX} open={open} setOpen={setOpen} modeSwitch={modeSwitch} />
          ) : (
            <MergeMode s={mergeSettings} setS={setMergeSettings} open={open} setOpen={setOpen} modeSwitch={modeSwitch} />
          )}
        </div>
      </div>
    </section>
  );
};

// ---------------------------------------------------------------- compare

const Compare = () => (
  <section className="compare" id="compare">
    <div className="section-head" data-glass-text>
      <p className="eyebrow">Compare</p>
      <h2>A blur is not glass.</h2>
      <p className="section-sub">
        CSS <code>backdrop-filter</code> can blur and tint. SVG displacement filters can bend, but only in Chromium.
        snell-glass refracts in every browser with WebGL2.
      </p>
    </div>
    <div className="compare-row">
      <figure className="compare-card">
        <div className="compare-bg" data-glass-box>
          <p className="compare-word" data-glass-text>
            Glass
          </p>
        </div>
        <div className="compare-css" />
        <figcaption>CSS backdrop-filter: blur + tint</figcaption>
      </figure>
      <figure className="compare-card">
        <div className="compare-bg" data-glass-box>
          <p className="compare-word" data-glass-text>
            Glass
          </p>
        </div>
        <SnellGlass className="compare-glass" wash={0.1} depth={56} bezel={46} dispersion={0.2} radius={999} />
        <figcaption>snell-glass: refraction, dispersion, rim light</figcaption>
      </figure>
    </div>
  </section>
);

// ---------------------------------------------------------------- features

const Features = () => {
  const [split, setSplit] = useState(false);
  const [tone, setTone] = useState<'light' | 'dark'>('light');
  return (
    <section className="compare features" id="features">
      <div className="section-head" data-glass-text>
        <p className="eyebrow">More than a slab</p>
        <h2>Glass that behaves like liquid.</h2>
        <p className="section-sub">
          Groups merge, tints colour the light, presses glow, and <code>tone=&quot;auto&quot;</code> reads what&rsquo;s
          behind.
        </p>
      </div>
      <div className="compare-row features-row">
        <figure className="compare-card">
          <div className="feature-bg feature-paper" data-glass-box>
            <p className="feature-word" data-glass-text>
              Merge
            </p>
          </div>
          <SnellGlassGroup className="merge-bar" merge={26} wash={0.9} depth={40} bezel={28} interactive>
            <button type="button" data-glass-shape className="merge-pill" onClick={() => setSplit((v) => !v)}>
              {split ? 'Join' : 'Split'}
            </button>
            <span data-glass-shape className="merge-pill merge-wide">
              Library
            </span>
            <span data-glass-shape className={`merge-pill merge-dot${split ? ' is-split' : ''}`}>
              ⌕
            </span>
          </SnellGlassGroup>
          <figcaption>SnellGlassGroup · merge</figcaption>
        </figure>
        <figure className="compare-card">
          <div className="feature-bg feature-ink" data-glass-box>
            <p className="feature-word" data-glass-text>
              Tint
            </p>
          </div>
          <div className="tint-row">
            <SnellGlass as="button" className="tint-btn" preset="button" wash={0.25} tint="rgb(10 132 255 / 0.8)">
              Send
            </SnellGlass>
            <SnellGlass as="button" className="tint-btn" preset="button" wash={0.25} tint="rgb(255 69 58 / 0.8)">
              Delete
            </SnellGlass>
            <SnellGlass
              as="button"
              className="tint-btn tint-corner"
              preset="button"
              wash={0.25}
              tint="rgb(48 209 88 / 0.75)"
              radius={[26, 6, 26, 6]}
              bezelProfile="chamfer"
            >
              Chamfer
            </SnellGlass>
          </div>
          <figcaption>tint · interactive · radius per corner</figcaption>
        </figure>
        <figure className="compare-card">
          <div className="tone-bg">
            <p data-glass-box data-glass-text>Light</p>
            <p data-glass-box data-glass-text>Dark</p>
          </div>
          <SnellGlass className="tone-pill" tone="auto" wash={0.7} radius={999} onToneChange={setTone}>
            tone: {tone}
          </SnellGlass>
          <figcaption>tone=&quot;auto&quot;</figcaption>
        </figure>
      </div>
    </section>
  );
};

// ---------------------------------------------------------------- start

const VANILLA = `import { createGlass } from 'snell-glass';

const glass = createGlass(document.querySelector('.pill'), {
  ior: 1.5,
  depth: 50,
  frost: 0,
});

glass.set({ frost: 1 }); // animate it, it's just a number`;

const REACT = `import { SnellGlass, SnellGlassGroup } from 'snell-glass/react';

export const Island = () => (
  <SnellGlass className="island" preset="nav" radius={999}>
    Now playing
  </SnellGlass>
);

export const Send = () => (
  <SnellGlass as="button" preset="button" tint="rgb(10 132 255 / 0.7)">
    Send
  </SnellGlass>
);

// Shapes that melt together when they come close.
export const Toolbar = () => (
  <SnellGlassGroup className="toolbar" merge={24} tone="auto">
    <button data-glass-shape>Back</button>
    <button data-glass-shape>Search</button>
  </SnellGlassGroup>
);`;

const PAINTER = `import { registerPainter } from 'snell-glass';

// Teach the glass to draw anything it can't on its own.
registerPainter({
  selector: '.chart',
  live: true,
  paint: ({ ctx, element, rect }) => {
    drawMyChart(ctx, element, rect); // page coordinates
  },
});`;

const Start = () => (
  <section className="start" id="start">
    <div className="section-head" data-glass-text>
      <p className="eyebrow">Get started</p>
      <h2>One element. One line.</h2>
    </div>
    <div className="install">
      <code>npm i snell-glass</code>
      <a className="repo-link" href={REPO} target="_blank" rel="noreferrer">
        <GitHubIcon />
        View source on GitHub
      </a>
    </div>
    <div className="code-grid">
      <article className="code-card">
        <h3>Vanilla</h3>
        <pre>
          <code>{VANILLA}</code>
        </pre>
      </article>
      <article className="code-card">
        <h3>React</h3>
        <pre>
          <code>{REACT}</code>
        </pre>
      </article>
      <article className="code-card">
        <h3>Custom painters</h3>
        <pre>
          <code>{PAINTER}</code>
        </pre>
      </article>
    </div>
    <ul className="facts">
      <li>
        <strong>What it sees</strong>
        Images, canvas, video, CSS colours and linear gradients (<code>data-glass-box</code>), text (
        <code>data-glass-text</code>), and anything you register.
      </li>
      <li>
        <strong>Fast by default</strong>
        Repaints only when what&rsquo;s behind changes, scissored blur, buffers sized in steps, one style read per
        element per frame.
      </li>
      <li>
        <strong>Degrades gracefully</strong>
        No WebGL2? You get a CSS glass. Reduced motion? The light stops following the pointer.
      </li>
    </ul>
  </section>
);

// ---------------------------------------------------------------- app

export const App = () => {
  const posters = usePosters();
  return (
    <>
      <Nav />
      <main>
        <Hero />
        <Live posters={posters} />
        <Playground posters={posters} />
        <Compare />
        <Features />
        <Start />
      </main>
      <footer className="footer">
        <span>
          snell-glass · MIT ·{' '}
          <a href={REPO} target="_blank" rel="noreferrer">
            GitHub
          </a>
        </span>
        <span>Named after Willebrord Snellius, who worked out how light bends (1621).</span>
      </footer>
    </>
  );
};

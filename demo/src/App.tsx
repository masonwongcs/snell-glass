import { useEffect, useMemo, useRef, useState } from 'react';
import { SnellGlass, type Glass, type GlassOptions } from 'snell-glass/react';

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

type Knob = {
  key: keyof GlassOptions | 'width' | 'height';
  label: string;
  min: number;
  max: number;
  step: number;
  hint: string;
};

const KNOBS: Knob[] = [
  {
    key: 'ior',
    label: 'Refraction (IOR)',
    min: 1,
    max: 2.4,
    step: 0.01,
    hint: '1 is air, glass is ~1.5'
  },
  {
    key: 'depth',
    label: 'Thickness',
    min: 0,
    max: 140,
    step: 1,
    hint: 'px of glass the edge looks through'
  },
  {
    key: 'bezel',
    label: 'Bezel',
    min: 4,
    max: 120,
    step: 1,
    hint: 'width of the rounded edge'
  },
  {
    key: 'dispersion',
    label: 'Dispersion',
    min: 0,
    max: 0.5,
    step: 0.01,
    hint: 'rainbow split at the edge'
  },
  {
    key: 'frost',
    label: 'Frost',
    min: 0,
    max: 1,
    step: 0.01,
    hint: 'clear → frosted, animatable'
  },
  {
    key: 'blur',
    label: 'Frost blur',
    min: 2,
    max: 24,
    step: 0.5,
    hint: 'gaussian sigma, px'
  },
  {
    key: 'wash',
    label: 'White wash',
    min: 0,
    max: 1.4,
    step: 0.01,
    hint: 'top-down tint for labels'
  },
  {
    key: 'shine',
    label: 'Rim light',
    min: 0,
    max: 2,
    step: 0.01,
    hint: 'follows your pointer'
  },
  {
    key: 'radius',
    label: 'Corner radius',
    min: 0,
    max: 200,
    step: 1,
    hint: 'px, or omit for CSS'
  },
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
  shine: 1,
  radius: 56,
  width: 440,
  height: 260
};

const PRESETS: {
  name: string;
  values: Partial<typeof INITIAL>;
  tone: 'light' | 'dark';
}[] = [
  {
    name: 'Lens',
    values: {
      ior: 1.62,
      depth: 90,
      bezel: 110,
      dispersion: 0.24,
      frost: 0,
      wash: 0.05,
      radius: 200,
      width: 300,
      height: 300
    },
    tone: 'light'
  },
  {
    name: 'Island',
    values: {
      ior: 1.5,
      depth: 44,
      bezel: 30,
      dispersion: 0.14,
      frost: 0,
      wash: 0.85,
      radius: 200,
      width: 360,
      height: 84
    },
    tone: 'light'
  },
  {
    name: 'Panel',
    values: {
      ior: 1.45,
      depth: 56,
      bezel: 40,
      dispersion: 0.12,
      frost: 0.85,
      blur: 12,
      wash: 0.4,
      radius: 32,
      width: 520,
      height: 320
    },
    tone: 'light'
  },
  {
    name: 'Smoke',
    values: {
      ior: 1.55,
      depth: 64,
      bezel: 48,
      dispersion: 0.2,
      frost: 0.3,
      wash: 0.7,
      radius: 44,
      width: 440,
      height: 240
    },
    tone: 'dark'
  }
];

const Playground = ({ posters }: { posters: Poster[] }) => {
  const [v, setV] = useState(INITIAL);
  const [tone, setTone] = useState<'light' | 'dark'>('light');
  const [copied, setCopied] = useState(false);
  const glassRef = useRef<Glass | null>(null);

  const code = useMemo(() => {
    const props = [
      tone === 'dark' ? `tone="dark"` : null,
      `ior={${v.ior}}`,
      `depth={${v.depth}}`,
      `bezel={${v.bezel}}`,
      `dispersion={${v.dispersion}}`,
      v.frost > 0 ? `frost={${v.frost}}` : null,
      v.frost > 0 && v.blur !== 9 ? `blur={${v.blur}}` : null,
      `wash={${v.wash}}`,
      v.shine !== 1 ? `shine={${v.shine}}` : null,
      `radius={${v.radius}}`
    ].filter(Boolean);
    return `<SnellGlass\n  ${props.join('\n  ')}\n>\n  …\n</SnellGlass>`;
  }, [v, tone]);

  const tiles = useMemo(() => posters.map((p) => p.src), [posters]);
  return (
    <section className="playground" id="playground">
      <div className="section-head" data-glass-text>
        <p className="eyebrow">Playground</p>
        <h2>Every property is physical.</h2>
        <p className="section-sub">Tune the slab like a material, then copy the props.</p>
      </div>
      <div className="pg">
        <div className="pg-stage">
          <TiltedTiles className="pg-tiles" images={tiles} />
          <div className="pg-center">
            <Draggable className="pg-drag" onMove={() => glassRef.current?.render()}>
              <SnellGlass
                ref={glassRef}
                className="pg-glass"
                tone={tone}
                ior={v.ior}
                depth={v.depth}
                bezel={v.bezel}
                dispersion={v.dispersion}
                frost={v.frost}
                blur={v.blur}
                wash={v.wash}
                shine={v.shine}
                radius={v.radius}
                style={{
                  width: v.width,
                  height: v.height,
                  borderRadius: v.radius
                }}
              >
                <span className={`pg-label ${tone}`}>snell-glass</span>
              </SnellGlass>
            </Draggable>
            <p className="pg-hint">Drag the glass · double-click to centre</p>
          </div>
        </div>
        <aside className="pg-controls">
          <div className="pg-presets">
            {PRESETS.map((preset) => (
              <button
                key={preset.name}
                type="button"
                onClick={() => {
                  setV({ ...INITIAL, ...preset.values });
                  setTone(preset.tone);
                }}
              >
                {preset.name}
              </button>
            ))}
          </div>
          <div className="pg-tone" role="radiogroup" aria-label="Tone">
            {(['light', 'dark'] as const).map((t) => (
              <button key={t} type="button" role="radio" aria-checked={tone === t} onClick={() => setTone(t)}>
                {t}
              </button>
            ))}
          </div>
          {KNOBS.map((knob) => {
            const value = v[knob.key as keyof typeof INITIAL];
            return (
              <label key={knob.key} className="knob">
                <span className="knob-row">
                  <span>{knob.label}</span>
                  <output>{value}</output>
                </span>
                <input
                  type="range"
                  min={knob.min}
                  max={knob.max}
                  step={knob.step}
                  value={value}
                  onChange={(e) =>
                    setV((prev) => ({
                      ...prev,
                      [knob.key]: Number(e.target.value)
                    }))
                  }
                />
                {knob.hint && <span className="knob-hint">{knob.hint}</span>}
              </label>
            );
          })}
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
        </aside>
      </div>
    </section>
  );
};

// ---------------------------------------------------------------- compare

const COMPARE_TEXT =
  'Refraction bends what sits behind the edge of the glass, so lines curve, letters stretch and colour splits into a thin rainbow where the slab gets thin. A blur only smears.';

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
          <p data-glass-text>{COMPARE_TEXT}</p>
        </div>
        <div className="compare-css">backdrop-filter</div>
        <figcaption>CSS backdrop-filter: blur + tint</figcaption>
      </figure>
      <figure className="compare-card">
        <div className="compare-bg" data-glass-box>
          <p data-glass-text>{COMPARE_TEXT}</p>
        </div>
        <SnellGlass className="compare-glass" wash={0.12} depth={70} bezel={56} dispersion={0.2} radius={48}>
          snell-glass
        </SnellGlass>
        <figcaption>snell-glass: refraction, dispersion, rim light</figcaption>
      </figure>
    </div>
  </section>
);

// ---------------------------------------------------------------- start

const VANILLA = `import { createGlass } from 'snell-glass';

const glass = createGlass(document.querySelector('.pill'), {
  ior: 1.5,
  depth: 50,
  frost: 0,
});

glass.set({ frost: 1 }); // animate it, it's just a number`;

const REACT = `import { SnellGlass } from 'snell-glass/react';

export const Island = () => (
  <SnellGlass className="island" wash={0.85} radius={999}>
    Now playing
  </SnellGlass>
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

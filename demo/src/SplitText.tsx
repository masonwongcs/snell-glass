import { Fragment, forwardRef, type ElementType } from 'react';

type SplitTextProps = {
  /** One string per line. */
  lines: string[];
  as?: ElementType;
  className?: string;
  /** ms before the first letter moves. */
  delay?: number;
  /** ms between letters. */
  stagger?: number;
};

/**
 * A per-letter reveal, in the spirit of React Bits' SplitText but CSS-only: each
 * letter slides up and fades in, one after another. Words never break apart, and
 * screen readers get the plain text. Every letter is a real text node, so a
 * glass over the headline refracts the letters while they move.
 */
export const SplitText = forwardRef<HTMLElement, SplitTextProps>(function SplitText(
  { lines, as: Tag = 'h1', className, delay = 250, stagger = 32 },
  ref
) {
  let index = 0;
  return (
    <Tag ref={ref} className={['split', className].filter(Boolean).join(' ')} aria-label={lines.join(' ')}>
      {lines.map((line, l) => (
        <Fragment key={l}>
          {l > 0 && <br />}
          {line.split(' ').map((word, w) => (
            <Fragment key={w}>
              {w > 0 && ' '}
              <span className="split-word" aria-hidden>
                {[...word].map((char, c) => {
                  const i = index++;
                  return (
                    <span key={c} className="split-char" style={{ animationDelay: `${delay + i * stagger}ms` }}>
                      {char}
                    </span>
                  );
                })}
              </span>
            </Fragment>
          ))}
        </Fragment>
      ))}
    </Tag>
  );
});

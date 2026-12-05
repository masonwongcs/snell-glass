import {
  type CSSProperties,
  type ElementType,
  type ForwardedRef,
  type HTMLAttributes,
  type ReactNode,
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef
} from 'react';

import { createGlass, type Glass, type GlassOptions } from './glass';

// useLayoutEffect warns during server rendering; the glass only runs in the browser.
const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export type SnellGlassProps = GlassOptions &
  Omit<HTMLAttributes<HTMLElement>, 'children'> & {
    /** The element to render. Default 'div'. */
    as?: ElementType;
    children?: ReactNode;
    className?: string;
    style?: CSSProperties;
  };

const OPTION_KEYS = [
  'tone',
  'radius',
  'frost',
  'blur',
  'ior',
  'dispersion',
  'depth',
  'bezel',
  'wash',
  'saturation',
  'shine',
  'lightFollow',
  'paused',
  'backdrop',
  'background',
  'liveInterval'
] as const satisfies readonly (keyof GlassOptions)[];

const split = (props: SnellGlassProps) => {
  const options: GlassOptions = {};
  const rest: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(props)) {
    if ((OPTION_KEYS as readonly string[]).includes(key)) (options as Record<string, unknown>)[key] = value;
    else rest[key] = value;
  }
  return { options, rest };
};

/** Liquid glass as a React element. Options update live without re-creating the glass. */
export const SnellGlass = forwardRef(function SnellGlass(props: SnellGlassProps, ref: ForwardedRef<Glass | null>) {
  const { options, rest } = split(props);
  const { as: Tag = 'div', children, ...attrs } = rest as { as?: ElementType; children?: ReactNode };
  const elementRef = useRef<HTMLElement | null>(null);
  const glassRef = useRef<Glass | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useIsoLayoutEffect(() => {
    const element = elementRef.current;
    if (!element) return;
    const glass = createGlass(element, optionsRef.current);
    glassRef.current = glass;
    return () => {
      glass.destroy();
      glassRef.current = null;
    };
  }, []);

  // Every render passes the latest options; the glass reads them next frame.
  useIsoLayoutEffect(() => {
    glassRef.current?.set(options);
  });

  useImperativeHandle(ref, () => glassRef.current as Glass, []);

  return (
    <Tag ref={elementRef} {...attrs}>
      {children}
    </Tag>
  );
});

export type { Glass, GlassOptions };

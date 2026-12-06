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

import { createGlass, createGlassGroup, type Glass, type GlassGroupOptions, type GlassOptions } from './glass';

// useLayoutEffect warns during server rendering; the glass only runs in the browser.
const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

type ElementProps = Omit<HTMLAttributes<HTMLElement>, 'children'> & {
  /** The element to render. Default 'div'. */
  as?: ElementType;
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
};

export type SnellGlassProps = GlassOptions & ElementProps;
export type SnellGlassGroupProps = GlassGroupOptions & ElementProps;

const OPTION_KEYS = [
  'preset',
  'tone',
  'tint',
  'radius',
  'frost',
  'blur',
  'ior',
  'dispersion',
  'depth',
  'bezel',
  'bezelProfile',
  'wash',
  'saturation',
  'shine',
  'lightAngle',
  'lightFollow',
  'interactive',
  'pressScale',
  'paused',
  'backdrop',
  'background',
  'liveInterval',
  'maxDpr',
  'onReady',
  'onFallback',
  'onToneChange',
  'merge',
  'shapes'
] as const satisfies readonly (keyof GlassGroupOptions)[];

const split = (props: SnellGlassGroupProps) => {
  const options: GlassGroupOptions = {};
  const rest: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(props)) {
    if ((OPTION_KEYS as readonly string[]).includes(key)) (options as Record<string, unknown>)[key] = value;
    else rest[key] = value;
  }
  return { options, rest };
};

const useSurface = (
  props: SnellGlassGroupProps,
  ref: ForwardedRef<Glass | null>,
  create: (element: HTMLElement, options: GlassGroupOptions) => Glass
) => {
  const { options, rest } = split(props);
  const { as: Tag = 'div', children, ...attrs } = rest as { as?: ElementType; children?: ReactNode };
  const elementRef = useRef<HTMLElement | null>(null);
  const glassRef = useRef<Glass | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useIsoLayoutEffect(() => {
    const element = elementRef.current;
    if (!element) return;
    const glass = create(element, optionsRef.current);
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
};

/** Liquid glass as a React element. Options update live without re-creating the glass. */
export const SnellGlass = forwardRef(function SnellGlass(props: SnellGlassProps, ref: ForwardedRef<Glass | null>) {
  return useSurface(props, ref, createGlass);
});

/**
 * Several glass shapes that melt together when they come close. Mark each shape
 * inside it with `data-glass-shape` (or pass a `shapes` selector).
 */
export const SnellGlassGroup = forwardRef(function SnellGlassGroup(
  props: SnellGlassGroupProps,
  ref: ForwardedRef<Glass | null>
) {
  return useSurface(props, ref, createGlassGroup);
});

export type { Glass, GlassGroupOptions, GlassOptions };

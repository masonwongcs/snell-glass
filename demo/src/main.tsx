import 'lenis/dist/lenis.css';

import Lenis from 'lenis';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App';
import './styles.css';

// Smooth scrolling. Lenis is driven from our own frame loop, started before any
// glass mounts, so every frame Lenis scrolls first and the glasses (whose loops
// run after) capture the page at its new position instead of a frame behind.
if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const lenis = new Lenis({
    autoRaf: false,
    lerp: 0.1,
    // In-page links (#playground…) scroll smoothly too, clearing the fixed nav.
    anchors: { offset: -96 }
  });
  const frame = (time: number) => {
    lenis.raf(time);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

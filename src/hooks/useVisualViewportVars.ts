import { useEffect } from 'react';
import { viewportTopInClient } from '../utils/keyboardScroll.js';

/**
 * Publishes the area of the screen the on-screen keyboard leaves uncovered as the CSS variables
 * --visible-top and --visible-height, which global.css uses to keep modals inside it. The keyboard
 * only shrinks the visual viewport, so fixed elements and dvh units don't react to it on their own.
 * While pinch-zoomed the variables are removed, so zooming doesn't resize anything. Mount once, at the
 * app root.
 */
export function useVisualViewportVars() {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const { style } = document.documentElement;
    const clear = () => {
      style.removeProperty('--visible-top');
      style.removeProperty('--visible-height');
    };
    const update = () => {
      if (vv.scale > 1) { clear(); return; }
      style.setProperty('--visible-top', `${viewportTopInClient(vv.offsetTop, window.scrollY)}px`);
      style.setProperty('--visible-height', `${vv.height}px`);
    };

    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
      clear();
    };
  }, []);
}

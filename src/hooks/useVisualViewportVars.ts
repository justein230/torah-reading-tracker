import { useEffect } from 'react';

/**
 * Publishes the area of the screen the on-screen keyboard leaves uncovered as the CSS variables
 * --visible-top and --visible-height, which global.css uses to keep modals inside it. The keyboard
 * only shrinks the visual viewport, so fixed elements and dvh units don't react to it on their own.
 *
 * --visible-top is a CSS `top` for fixed elements, so it is `offsetTop` as is, not
 * viewportTopInClient(): iOS scrolls the document to pan for the keyboard and carries fixed elements
 * up with it, so they have to be moved down by the whole pan. (Android doesn't scroll the document,
 * where the two are the same.)
 *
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
      style.setProperty('--visible-top', `${vv.offsetTop}px`);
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

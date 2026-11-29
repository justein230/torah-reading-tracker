import { useEffect } from 'react';
import { revealDelta, visibleBottomEdge } from '../utils/keyboardScroll.js';

const NON_TEXT_INPUT_TYPES = new Set([
  'button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit',
]);

/** Whether focusing this element brings up the on-screen keyboard to type into it. */
export function isTextField(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement {
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return false;
  if (el.readOnly || el.disabled || el.inputMode === 'none') return false;
  return !(el instanceof HTMLInputElement && NON_TEXT_INPUT_TYPES.has(el.type));
}

/** The nearest ancestor that scrolls vertically, which is what has to move to reveal the field. */
function scrollParent(el: Element): HTMLElement | null {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === 'auto' || overflowY === 'scroll') return node;
  }
  return null;
}

/**
 * Top of the fixed bottom nav, when it can cover the field. It only overlaps the main page area, not
 * modals or drawers drawn above it, and a hidden nav (side-rail layout) has no height.
 */
function footerTop(field: Element): number | null {
  if (!field.closest('.mantine-AppShell-main')) return null;
  const rect = document.querySelector('footer')?.getBoundingClientRect();
  return rect && rect.height > 0 ? rect.top : null;
}

/** Scrolls the focused text field, if any, out from under the on-screen keyboard and bottom nav. */
function revealFocusedField() {
  const field = document.activeElement;
  if (!isTextField(field)) return;
  const scroller = scrollParent(field);
  if (!scroller) return;

  const vv             = window.visualViewport;
  const viewportTop    = vv?.offsetTop ?? 0;
  const viewportHeight = vv?.height ?? window.innerHeight;
  const visibleTop     = Math.max(scroller.getBoundingClientRect().top, viewportTop);
  const visibleBottom  = visibleBottomEdge(viewportTop, viewportHeight, footerTop(field));

  const delta = revealDelta(field.getBoundingClientRect(), visibleTop, visibleBottom);
  if (delta !== 0) scroller.scrollBy({ top: delta });
}

/**
 * Keeps the focused text field visible above the on-screen keyboard. The page body is pinned in place
 * (see global.css) and the keyboard only shrinks the visual viewport, so the browser's own
 * scroll-into-view thinks a field behind the keyboard is already on screen. This re-reveals the
 * field when the keyboard opens or resizes, when focus moves to another field, and on every
 * keystroke (so typing brings back a field the user scrolled away from). Mount once, at the app root.
 */
export function useKeepFocusedFieldVisible() {
  useEffect(() => {
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(revealFocusedField);
    };

    const vv = window.visualViewport;
    vv?.addEventListener('resize', schedule);
    document.addEventListener('focusin', schedule);
    document.addEventListener('input', schedule);
    return () => {
      cancelAnimationFrame(frame);
      vv?.removeEventListener('resize', schedule);
      document.removeEventListener('focusin', schedule);
      document.removeEventListener('input', schedule);
    };
  }, []);
}

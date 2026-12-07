import { useEffect } from 'react';
import { revealDelta, viewportTopInClient, visibleBottomEdge, visibleTopEdge } from '../utils/keyboardScroll.js';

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
 * The rect of the fixed AppShell header or bottom nav, when it can cover the field. Both overlay only
 * the main page area (not modals or drawers drawn above them), and a hidden one has no height.
 */
function shellBarRect(field: Element, selector: string): DOMRect | null {
  if (!field.closest('.mantine-AppShell-main')) return null;
  const rect = document.querySelector(selector)?.getBoundingClientRect();
  return rect && rect.height > 0 ? rect : null;
}

/** Height (px) of the screen's top safe area (status bar / camera cutout); 0 where there is none. */
function safeAreaTop(): number {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;padding-top:env(safe-area-inset-top,0px)';
  document.body.appendChild(probe);
  const inset = Number.parseFloat(getComputedStyle(probe).paddingTop) || 0;
  probe.remove();
  return inset;
}

/**
 * Scrolls the focused text field, if any, out from under the fixed header, the on-screen keyboard
 * and the bottom nav. The field's whole wrapper is revealed, so its label stays in view too.
 */
function revealFocusedField() {
  const field = document.activeElement;
  if (!isTextField(field)) return;
  const scroller = scrollParent(field);
  if (!scroller) return;

  const vv             = window.visualViewport;
  const viewportTop    = viewportTopInClient(vv?.offsetTop ?? 0, window.scrollY);
  const viewportHeight = vv?.height ?? window.innerHeight;
  const headerBottom   = shellBarRect(field, '.mantine-AppShell-header')?.bottom ?? null;
  const footerTop      = shellBarRect(field, '.mantine-AppShell-footer')?.top    ?? null;
  const visibleTop     = visibleTopEdge(viewportTop, scroller.getBoundingClientRect().top, headerBottom, safeAreaTop());
  const visibleBottom  = visibleBottomEdge(viewportTop, viewportHeight, footerTop);

  const target = field.closest('.mantine-InputWrapper-root') ?? field;
  const delta  = revealDelta(target.getBoundingClientRect(), visibleTop, visibleBottom);
  if (delta !== 0) scroller.scrollBy({ top: delta });
}

/**
 * How long (ms) after a field is focused or the keyboard opens the browser may still be panning the
 * page to show the field. iOS pans after the keyboard's resize event, lining the field up with the
 * keyboard's top edge, behind the bottom nav, so pans in this window are corrected too.
 */
export const SETTLE_MS = 1000;

/**
 * How long (ms) the visual viewport must go without resizing before the field is revealed for the new
 * size. Android reports an in-between size as the keyboard opens (e.g. 141px tall, then 496px 20ms
 * later); revealing for that one treats the field as taller than the visible area and pins it to the
 * top edge, under the header, where the real size then leaves it.
 */
export const RESIZE_QUIET_MS = 100;

/**
 * Keeps the focused text field visible above the on-screen keyboard. The page body is pinned in place
 * (see global.css) and the keyboard only shrinks the visual viewport, so the browser's own
 * scroll-into-view thinks a field behind the keyboard is already on screen, and doesn't know about the
 * fixed header and bottom nav. This re-reveals the field once the keyboard has finished opening or resizing, when the
 * browser pans the page to the field just after that, when focus moves to another field, and on every
 * keystroke (so typing brings back a field the user scrolled away from). Pans outside the settling
 * window are the user's own and are left alone. Mount once, at the app root.
 */
export function useKeepFocusedFieldVisible() {
  useEffect(() => {
    let frame = 0;
    let resizeTimer: ReturnType<typeof setTimeout> | undefined;
    let settleUntil = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(revealFocusedField);
    };
    const startSettling = () => {
      settleUntil = Date.now() + SETTLE_MS;
      schedule();
    };
    const onViewportResize = () => {
      settleUntil = Date.now() + SETTLE_MS;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(schedule, RESIZE_QUIET_MS);
    };
    const onViewportPan = () => {
      if (Date.now() < settleUntil) schedule();
    };

    const vv = window.visualViewport;
    vv?.addEventListener('resize', onViewportResize);
    vv?.addEventListener('scroll', onViewportPan);
    document.addEventListener('focusin', startSettling);
    document.addEventListener('input', schedule);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(resizeTimer);
      vv?.removeEventListener('resize', onViewportResize);
      vv?.removeEventListener('scroll', onViewportPan);
      document.removeEventListener('focusin', startSettling);
      document.removeEventListener('input', schedule);
    };
  }, []);
}

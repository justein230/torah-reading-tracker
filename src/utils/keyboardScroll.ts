/** Space (px) kept between a revealed field and the edge of the visible area. */
export const REVEAL_MARGIN = 12;

/**
 * How far to scroll (px; positive scrolls down) to bring a field spanning [top, bottom] into the
 * visible band [visibleTop, visibleBottom]. 0 when it is already fully visible with `margin` to spare.
 * Otherwise the field is centred in the band rather than pressed against its edge, so it doesn't end
 * up jammed under the header or just above the keyboard. A field taller than the band is aligned by
 * its top, so the part being typed into stays in view.
 */
export function revealDelta(
  field: { top: number; bottom: number },
  visibleTop: number,
  visibleBottom: number,
  margin = REVEAL_MARGIN,
): number {
  const above   = field.top - margin < visibleTop;
  const below   = field.bottom + margin > visibleBottom;
  const tooTall = field.bottom - field.top + 2 * margin > visibleBottom - visibleTop;

  if (tooTall)          return field.top - margin - visibleTop;
  if (above || below)   return (field.top + field.bottom) / 2 - (visibleTop + visibleBottom) / 2;
  return 0;
}

/**
 * Top of the visual viewport in the same coordinates as `getBoundingClientRect()`. The page body is
 * pinned (position: fixed), so all content moves with the layout viewport. Android pans the visual
 * viewport over it for the keyboard (`offsetTop` grows, `scrollY` stays 0). iOS WKWebView instead
 * scrolls the document by the same amount it reports as `offsetTop`, and moves the pinned content
 * with it, so the rects are already relative to what is on screen and the difference is 0.
 */
export function viewportTopInClient(offsetTop: number, scrollY: number): number {
  return offsetTop - scrollY;
}

/**
 * Top of the area the user can actually see: the lowest of the scroll container's top, the visual
 * viewport's top (which moves down when the browser pans the page for the keyboard) plus the screen's
 * top safe area (the status bar or camera cutout, which covers the page once the header is panned
 * away), and the bottom of the fixed header, which overlays the top of the scrolling page. A header
 * panned out of the visual viewport lies above its top and so doesn't count.
 */
export function visibleTopEdge(
  viewportTop: number,
  scrollerTop: number,
  headerBottom: number | null,
  safeAreaTop = 0,
): number {
  return Math.max(viewportTop + safeAreaTop, scrollerTop, headerBottom ?? -Infinity);
}

/**
 * Bottom of the area the user can actually see: the visual viewport's bottom (which rises above the
 * on-screen keyboard), or the top of the fixed bottom nav if that sits higher. A nav hidden behind
 * the keyboard is below the viewport bottom and so doesn't count.
 */
export function visibleBottomEdge(viewportTop: number, viewportHeight: number, footerTop: number | null): number {
  return Math.min(viewportTop + viewportHeight, footerTop ?? Infinity);
}

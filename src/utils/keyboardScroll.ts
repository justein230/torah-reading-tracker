/** Space (px) kept between a revealed field and the edge of the visible area. */
export const REVEAL_MARGIN = 12;

/**
 * How far to scroll (px; positive scrolls down) so a field spanning [top, bottom] sits inside the
 * visible band [visibleTop, visibleBottom] with `margin` to spare. 0 when it is already fully visible.
 * A field taller than the band is aligned by its top, so the part being typed into stays in view.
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

  if (above || tooTall) return field.top - margin - visibleTop;
  if (below)            return field.bottom + margin - visibleBottom;
  return 0;
}

/**
 * Top of the area the user can actually see: the lowest of the scroll container's top, the visual
 * viewport's top (which moves down when the browser pans the page for the keyboard) and the bottom of
 * the fixed header, which overlays the top of the scrolling page. A header panned out of the visual
 * viewport lies above its top and so doesn't count.
 */
export function visibleTopEdge(viewportTop: number, scrollerTop: number, headerBottom: number | null): number {
  return Math.max(viewportTop, scrollerTop, headerBottom ?? -Infinity);
}

/**
 * Bottom of the area the user can actually see: the visual viewport's bottom (which rises above the
 * on-screen keyboard), or the top of the fixed bottom nav if that sits higher. A nav hidden behind
 * the keyboard is below the viewport bottom and so doesn't count.
 */
export function visibleBottomEdge(viewportTop: number, viewportHeight: number, footerTop: number | null): number {
  return Math.min(viewportTop + viewportHeight, footerTop ?? Infinity);
}

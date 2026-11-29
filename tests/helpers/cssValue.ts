/**
 * How the DOM serializes `value` for the CSS property `prop` in `element.style`.
 *
 * Engines normalize inline styles (hex colors become rgb(), box-shadow parts are reordered,
 * 0 becomes 0px), and the exact form changes between jsdom versions. Comparing against this
 * instead of a hand-written string keeps a test asserting what the component set, not how
 * the current jsdom happens to print it.
 */
export function cssValue(prop: string, value: string): string {
  const probe = document.createElement('span');
  probe.style.setProperty(prop, value);
  return probe.style.getPropertyValue(prop);
}

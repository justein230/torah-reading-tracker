/* Side rail: on a phone whose screen has a wide left/right safe-area inset (the iPhone Duo's front
   screen keeps its camera, clock and signal in a column down the right edge), the primary nav moves out of
   the bottom bar and into that column, below the status cluster. Detected from the inset itself, so it
   stays off on every device without one. Sets <html data-side-rail> and --rail-w; layout lives in global.css. */
const MIN_RAIL_PX = 48;

/* A browser that keeps the page narrower than the screen (Safari on the Duo's front screen reserves a column
   for its own buttons): the layout viewport is much narrower than the screen. Normal phones never differ. */
const MIN_LETTERBOX_PX = 48;

/* Below this width the bottom bar (or the rail) replaces the top tab bar; see BottomNav.css. */
const NARROW_LAYOUT_PX = 768;

export interface ViewportMetrics {
  readonly innerWidth:   number;
  readonly innerHeight:  number;
  readonly screenWidth:  number;
  readonly screenHeight: number;
  readonly rightInset:   number;
}

export interface SideRailState {
  readonly letterboxed: boolean;
  readonly rail:        boolean;
}

export function sideRailState(m: ViewportMetrics): SideRailState {
  const narrow = m.innerWidth < NARROW_LAYOUT_PX;
  // iOS keeps screen.width/height in portrait terms whichever way the phone is held, so take the
  // screen's long side as its width in landscape and its short side in portrait.
  const landscape    = m.innerWidth > m.innerHeight;
  const screenWidth  = landscape ? Math.max(m.screenWidth, m.screenHeight) : Math.min(m.screenWidth, m.screenHeight);
  const letterboxed  = narrow && screenWidth - m.innerWidth >= MIN_LETTERBOX_PX;
  // When the browser letterboxes the page, the status column belongs to the browser, not the page.
  // Safari on the Duo still reports the column as a right inset for a moment mid-rotation; without
  // this check that passing value would switch the rail on.
  const rail = narrow && !letterboxed && m.rightInset >= MIN_RAIL_PX;
  return { letterboxed, rail };
}

function applySideRail(probe: HTMLElement): void {
  const root = document.documentElement;
  const rightInset = probe.getBoundingClientRect().width;
  const { letterboxed, rail } = sideRailState({
    innerWidth:   globalThis.innerWidth,
    innerHeight:  globalThis.innerHeight,
    screenWidth:  globalThis.screen.width,
    screenHeight: globalThis.screen.height,
    rightInset,
  });
  if (letterboxed) root.dataset['letterboxed'] = 'true';
  else delete root.dataset['letterboxed'];
  if (rail) {
    root.dataset['sideRail'] = 'true';
    root.style.setProperty('--rail-w', `${rightInset}px`);
  } else {
    delete root.dataset['sideRail'];
    root.style.removeProperty('--rail-w');
  }
}

export function initSideRail(): void {
  // A permanent, invisible element as wide as the right inset. Watching its size catches every change in
  // the inset whenever it lands: WKWebView reports 0 until after the first layout, and Safari settles the
  // value only after a rotation's resize event has already fired.
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;top:0;left:0;height:0;width:env(safe-area-inset-right,0px);visibility:hidden;pointer-events:none';
  document.body.appendChild(probe);
  const update = () => applySideRail(probe);
  update();
  new ResizeObserver(update).observe(probe);
  // The viewport can change without the inset changing (rotating while letterboxed, resizing a window).
  globalThis.addEventListener('resize', update);
}

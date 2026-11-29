import { fireEvent, render } from '@testing-library/react';
import { vi } from 'vitest';
import { isTextField, RESIZE_QUIET_MS, SETTLE_MS, useKeepFocusedFieldVisible } from '../../../src/hooks/useKeepFocusedFieldVisible.js';

function Probe() {
  useKeepFocusedFieldVisible();
  return null;
}

function rect(top: number, bottom: number): DOMRect {
  return { top, bottom, height: bottom - top, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) };
}

/** A visual viewport stand-in: 300px tall, as if the keyboard covers the rest of an 800px screen. */
function mockVisualViewport(height = 300) {
  const vv = Object.assign(new EventTarget(), { height, offsetTop: 0 });
  Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
  return vv;
}

function shellBar(className: string, top: number, bottom: number) {
  const bar = document.createElement('div');
  bar.className = className;
  bar.getBoundingClientRect = () => rect(top, bottom);
  return bar;
}

/**
 * Page-like DOM: a scrolling .mantine-AppShell-main that starts at the top of the screen, under a
 * fixed 0–100 header, holding the field, plus a bottom nav.
 */
function buildPage(fieldTop: number, { footerTop = 740, input = document.createElement('input') } = {}) {
  const main = document.createElement('div');
  main.className = 'mantine-AppShell-main';
  main.style.overflowY = 'auto';
  main.getBoundingClientRect = () => rect(0, 800);
  const scrollBy = vi.fn();
  main.scrollBy = scrollBy as unknown as typeof main.scrollBy;

  input.getBoundingClientRect = () => rect(fieldTop, fieldTop + 36);
  main.appendChild(input);

  document.body.append(
    shellBar('mantine-AppShell-header', 0, 100), main, shellBar('mantine-AppShell-footer', footerTop, 800),
  );
  return { input, main, scrollBy };
}

describe('useKeepFocusedFieldVisible', () => {
  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { cb(0); return 1; });
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });
  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
    Reflect.deleteProperty(window, 'visualViewport');
  });

  it('centres a field behind the keyboard once the keyboard has finished opening', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    const vv = mockVisualViewport();
    const { input, scrollBy } = buildPage(500);
    render(<Probe />);
    input.focus();
    scrollBy.mockClear();

    vv.dispatchEvent(new Event('resize'));
    expect(scrollBy).not.toHaveBeenCalled();
    vi.advanceTimersByTime(RESIZE_QUIET_MS);
    // field centre 518 − centre of the visible band 100–300
    expect(scrollBy).toHaveBeenCalledWith({ top: 318 });
  });

  it('ignores the in-between size Android reports while the keyboard opens', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    const vv = mockVisualViewport(800);
    const { input, scrollBy } = buildPage(600);
    render(<Probe />);
    input.focus();
    expect(scrollBy).not.toHaveBeenCalled();

    // The window shrinks to 500px for the keyboard, carrying the bottom nav up with it, but the visual
    // viewport first reports 141px: a 41px band under the header, too short for the field, which
    // would pin it to the top edge. The real size arrives 20ms later.
    document.querySelector('.mantine-AppShell-footer')!.getBoundingClientRect = () => rect(440, 500);
    vv.height = 141;
    vv.dispatchEvent(new Event('resize'));
    vi.advanceTimersByTime(20);
    vv.height = 500;
    vv.dispatchEvent(new Event('resize'));
    vi.advanceTimersByTime(RESIZE_QUIET_MS);

    // field centre 618 − centre of the visible band 100–440, once only
    expect(scrollBy).toHaveBeenCalledTimes(1);
    expect(scrollBy).toHaveBeenCalledWith({ top: 348 });
  });

  it('scrolls when a field is focused while the keyboard is already open', () => {
    mockVisualViewport();
    const { input, scrollBy } = buildPage(500);
    render(<Probe />);
    input.focus();
    expect(scrollBy).toHaveBeenCalledWith({ top: 318 });
  });

  it('scrolls back to the field on each keystroke', () => {
    mockVisualViewport();
    const { input, scrollBy } = buildPage(500);
    render(<Probe />);
    input.focus();
    scrollBy.mockClear();

    fireEvent.input(input, { target: { value: 'S' } });
    expect(scrollBy).toHaveBeenCalledTimes(1);
  });

  it('keeps the field above the bottom nav when the nav sits above the keyboard', () => {
    mockVisualViewport(700);
    const { input, scrollBy } = buildPage(620, { footerTop: 640 });
    render(<Probe />);
    input.focus();
    // field centre 638 − centre of the visible band 100–640
    expect(scrollBy).toHaveBeenCalledWith({ top: 268 });
  });

  it('leaves a visible field alone when iOS reports its own document scroll as the pan', () => {
    // iOS WKWebView scrolls the document by the pan it reports, and the pinned page moves with it, so
    // rects are already on-screen coordinates. Treating offsetTop as a pan would push the field away.
    const vv = mockVisualViewport();
    vv.offsetTop = 323;
    vi.stubGlobal('scrollY', 323);
    const { input, scrollBy } = buildPage(185);
    render(<Probe />);
    input.focus();
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it('scrolls a field hidden behind the fixed header down into view', () => {
    mockVisualViewport();
    const { input, scrollBy } = buildPage(50);
    render(<Probe />);
    input.focus();
    // field centre 68 − centre of the visible band 100–300
    expect(scrollBy).toHaveBeenCalledWith({ top: -132 });
  });

  it('brings back a field scrolled up past the header when typing', () => {
    mockVisualViewport();
    const { input, scrollBy } = buildPage(150);
    render(<Probe />);
    input.focus();
    expect(scrollBy).not.toHaveBeenCalled();

    input.getBoundingClientRect = () => rect(-200, -164);
    fireEvent.input(input, { target: { value: 'S' } });
    // field centre −182 − centre of the visible band 100–300
    expect(scrollBy).toHaveBeenCalledWith({ top: -382 });
  });

  it('reveals the whole field wrapper, so the label stays in view', () => {
    mockVisualViewport();
    const { input, main, scrollBy } = buildPage(150);
    const wrapper = document.createElement('div');
    wrapper.className = 'mantine-InputWrapper-root';
    wrapper.getBoundingClientRect = () => rect(90, 186); // label starts behind the header
    main.appendChild(wrapper);
    wrapper.appendChild(input);
    render(<Probe />);
    input.focus();
    // wrapper centre 138 − centre of the visible band 100–300
    expect(scrollBy).toHaveBeenCalledWith({ top: -62 });
  });

  it('ignores the header and bottom nav for fields outside the main page, such as in a modal', () => {
    mockVisualViewport();
    const { scrollBy } = buildPage(150);
    const modalBody = document.createElement('div');
    modalBody.style.overflowY = 'auto';
    modalBody.getBoundingClientRect = () => rect(0, 800);
    const modalScrollBy = vi.fn();
    modalBody.scrollBy = modalScrollBy as unknown as typeof modalBody.scrollBy;
    const input = document.createElement('input');
    input.getBoundingClientRect = () => rect(50, 86); // would be behind the header if it counted
    modalBody.appendChild(input);
    document.body.appendChild(modalBody);
    render(<Probe />);
    input.focus();
    expect(modalScrollBy).not.toHaveBeenCalled();
    expect(scrollBy).not.toHaveBeenCalled();
  });

  describe('iOS panning the page after the keyboard opens', () => {
    afterEach(() => vi.useRealTimers());

    /**
     * iOS slides the 800px page up by 500 so its bottom meets the keyboard: the visible band is now
     * 500–800 in page coordinates, with the bottom nav (740–800) on show and the field lined up with
     * the keyboard's top edge, behind the nav.
     */
    function panToBottom(vv: { offsetTop: number }, input: HTMLElement) {
      vv.offsetTop = 500;
      input.getBoundingClientRect = () => rect(750, 786);
      (vv as unknown as EventTarget).dispatchEvent(new Event('scroll'));
    }

    it('moves the field out from behind the bottom nav after a pan right after the keyboard opens', () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const vv = mockVisualViewport();
      const { input, scrollBy } = buildPage(150);
      render(<Probe />);
      input.focus();
      vv.dispatchEvent(new Event('resize'));
      expect(scrollBy).not.toHaveBeenCalled();

      vi.advanceTimersByTime(SETTLE_MS - 100);
      panToBottom(vv, input);
      // field centre 768 − centre of the visible band 500–740
      expect(scrollBy).toHaveBeenCalledWith({ top: 148 });
    });

    it('leaves later pans alone, since those are the user scrolling', () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const vv = mockVisualViewport();
      const { input, scrollBy } = buildPage(150);
      render(<Probe />);
      input.focus();
      vv.dispatchEvent(new Event('resize'));

      vi.advanceTimersByTime(SETTLE_MS + 100);
      panToBottom(vv, input);
      expect(scrollBy).not.toHaveBeenCalled();
    });
  });

  it('does not scroll a field that is already visible', () => {
    mockVisualViewport();
    const { input, scrollBy } = buildPage(150);
    render(<Probe />);
    input.focus();
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it('falls back to the window height without a visual viewport', () => {
    const { input, scrollBy } = buildPage(500);
    render(<Probe />);
    input.focus();
    expect(scrollBy).not.toHaveBeenCalled(); // jsdom's 768px window shows the field
  });

  it('ignores non-text inputs', () => {
    mockVisualViewport();
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    const { input, scrollBy } = buildPage(500, { input: checkbox });
    render(<Probe />);
    input.focus();
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it('stops listening on unmount', () => {
    const vv = mockVisualViewport();
    const { input, scrollBy } = buildPage(500);
    const { unmount } = render(<Probe />);
    unmount();
    input.focus();
    vv.dispatchEvent(new Event('resize'));
    expect(scrollBy).not.toHaveBeenCalled();
  });
});

describe('isTextField', () => {
  const input = (attrs: { type?: string; readOnly?: boolean; disabled?: boolean; inputMode?: string } = {}) => {
    const el = document.createElement('input');
    Object.assign(el, attrs);
    return el;
  };

  it('accepts text inputs and textareas', () => {
    expect(isTextField(input())).toBe(true);
    expect(isTextField(input({ type: 'search' }))).toBe(true);
    expect(isTextField(document.createElement('textarea'))).toBe(true);
  });

  it('rejects fields that bring up no keyboard', () => {
    expect(isTextField(input({ type: 'checkbox' }))).toBe(false);
    expect(isTextField(input({ readOnly: true }))).toBe(false);
    expect(isTextField(input({ disabled: true }))).toBe(false);
    expect(isTextField(input({ inputMode: 'none' }))).toBe(false);
    expect(isTextField(document.createElement('button'))).toBe(false);
    expect(isTextField(null)).toBe(false);
  });
});

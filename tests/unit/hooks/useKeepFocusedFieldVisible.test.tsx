import { fireEvent, render } from '@testing-library/react';
import { vi } from 'vitest';
import { isTextField, useKeepFocusedFieldVisible } from '../../../src/hooks/useKeepFocusedFieldVisible.js';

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

/** Page-like DOM: a scrolling .mantine-AppShell-main holding the field, and a bottom nav footer. */
function buildPage(fieldTop: number, { footerTop = 740, input = document.createElement('input') } = {}) {
  const main = document.createElement('div');
  main.className = 'mantine-AppShell-main';
  main.style.overflowY = 'auto';
  main.getBoundingClientRect = () => rect(60, 800);
  const scrollBy = vi.fn();
  main.scrollBy = scrollBy as unknown as typeof main.scrollBy;

  input.getBoundingClientRect = () => rect(fieldTop, fieldTop + 36);
  main.appendChild(input);

  const footer = document.createElement('footer');
  footer.getBoundingClientRect = () => rect(footerTop, 800);

  document.body.append(main, footer);
  return { input, scrollBy };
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

  it('scrolls a field behind the keyboard into view when the keyboard opens', () => {
    const vv = mockVisualViewport();
    const { input, scrollBy } = buildPage(500);
    render(<Probe />);
    input.focus();
    scrollBy.mockClear();

    vv.dispatchEvent(new Event('resize'));
    // field bottom 536 + 12 margin − visible bottom 300
    expect(scrollBy).toHaveBeenCalledWith({ top: 248 });
  });

  it('scrolls when a field is focused while the keyboard is already open', () => {
    mockVisualViewport();
    const { input, scrollBy } = buildPage(500);
    render(<Probe />);
    input.focus();
    expect(scrollBy).toHaveBeenCalledWith({ top: 248 });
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
    // field bottom 656 + 12 − nav top 640
    expect(scrollBy).toHaveBeenCalledWith({ top: 28 });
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

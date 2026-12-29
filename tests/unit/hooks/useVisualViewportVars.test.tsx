import { render } from '@testing-library/react';
import { useVisualViewportVars } from '../../../src/hooks/useVisualViewportVars.js';

function Probe() {
  useVisualViewportVars();
  return null;
}

function mockVisualViewport() {
  const vv = Object.assign(new EventTarget(), { height: 800, offsetTop: 0, scale: 1 });
  Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
  return vv;
}

const cssVar = (name: string) => document.documentElement.style.getPropertyValue(name);

describe('useVisualViewportVars', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(window, 'visualViewport');
  });

  it('tracks the visual viewport as the keyboard opens and pans it', () => {
    const vv = mockVisualViewport();
    render(<Probe />);
    expect(cssVar('--visible-height')).toBe('800px');

    vv.height = 450;
    vv.dispatchEvent(new Event('resize'));
    expect(cssVar('--visible-height')).toBe('450px');

    vv.offsetTop = 60;
    vv.dispatchEvent(new Event('scroll'));
    expect(cssVar('--visible-top')).toBe('60px');
  });

  it('offsets by the whole pan when iOS scrolls the document for the keyboard', () => {
    const vv = mockVisualViewport();
    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(313);
    render(<Probe />);

    Object.assign(vv, { offsetTop: 313, height: 384 });
    vv.dispatchEvent(new Event('resize'));
    expect(cssVar('--visible-top')).toBe('313px');
    expect(cssVar('--visible-height')).toBe('384px');
  });

  it('removes the variables while pinch-zoomed', () => {
    const vv = mockVisualViewport();
    render(<Probe />);

    Object.assign(vv, { scale: 2, height: 400 });
    vv.dispatchEvent(new Event('resize'));
    expect(cssVar('--visible-height')).toBe('');
    expect(cssVar('--visible-top')).toBe('');
  });

  it('removes the variables on unmount', () => {
    mockVisualViewport();
    render(<Probe />).unmount();
    expect(cssVar('--visible-height')).toBe('');
  });

  it('does nothing without a visual viewport', () => {
    render(<Probe />);
    expect(cssVar('--visible-height')).toBe('');
  });
});

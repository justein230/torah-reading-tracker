import { revealDelta, viewportTopInClient, visibleBottomEdge, visibleTopEdge } from '../../../src/utils/keyboardScroll.js';

describe('visibleTopEdge', () => {
  it('is the scroll container top when there is no header', () => {
    expect(visibleTopEdge(0, 40, null)).toBe(40);
  });

  it('stops at the bottom of the fixed header that overlays the scroll container', () => {
    expect(visibleTopEdge(0, 0, 106)).toBe(106);
  });

  it('follows the visual viewport when the browser pans the header out of view', () => {
    expect(visibleTopEdge(300, 0, 106)).toBe(300);
  });

  it('keeps clear of the status bar once the header is panned away', () => {
    expect(visibleTopEdge(0, -267, -267, 59)).toBe(59);
  });

  it('lets a header that sits below the status bar win over the safe area', () => {
    expect(visibleTopEdge(0, 0, 129, 59)).toBe(129);
  });
});

describe('viewportTopInClient', () => {
  it('is the pan offset when the document itself does not scroll (Android)', () => {
    expect(viewportTopInClient(300, 0)).toBe(300);
  });

  it('is 0 when iOS scrolls the document by the same amount it reports as the pan', () => {
    expect(viewportTopInClient(323, 323)).toBe(0);
  });
});

describe('revealDelta', () => {
  it('is 0 when the field is already visible with room to spare', () => {
    expect(revealDelta({ top: 100, bottom: 140 }, 0, 400, 12)).toBe(0);
  });

  it('centres a field hidden behind the keyboard in the visible area', () => {
    // field centre 520 − band centre 200
    expect(revealDelta({ top: 500, bottom: 540 }, 0, 400, 12)).toBe(320);
  });

  it('centres a field whose bottom margin is cut off', () => {
    expect(revealDelta({ top: 350, bottom: 395 }, 0, 400, 12)).toBe(172.5);
  });

  it('scrolls up (negative) to centre a field above the visible area', () => {
    // field centre 50 − band centre 230
    expect(revealDelta({ top: 30, bottom: 70 }, 60, 400, 12)).toBe(-180);
  });

  it('aligns the top of a field taller than the visible area', () => {
    expect(revealDelta({ top: 200, bottom: 700 }, 0, 400, 12)).toBe(188);
  });

  it('scrolls a too-tall field that starts above the area back to its top', () => {
    expect(revealDelta({ top: 20, bottom: 700 }, 50, 400, 12)).toBe(-42);
  });

  it('is 0 for a too-tall field whose top is already aligned', () => {
    expect(revealDelta({ top: 12, bottom: 700 }, 0, 400, 12)).toBe(0);
  });
});

describe('visibleBottomEdge', () => {
  it('is the visual viewport bottom when there is no footer', () => {
    expect(visibleBottomEdge(0, 350, null)).toBe(350);
  });

  it('accounts for a scrolled visual viewport', () => {
    expect(visibleBottomEdge(80, 350, null)).toBe(430);
  });

  it('stops at the bottom nav when it sits above the keyboard', () => {
    expect(visibleBottomEdge(0, 350, 290)).toBe(290);
  });

  it('ignores a bottom nav hidden behind the keyboard', () => {
    expect(visibleBottomEdge(0, 350, 780)).toBe(350);
  });
});

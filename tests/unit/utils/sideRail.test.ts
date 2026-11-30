import { sideRailState } from '../../../src/utils/sideRail.js';

// Sizes measured in Safari on the iPhone Duo's front screen (466x678 points). iOS reports screen.width/height
// in portrait terms in both orientations; Safari keeps an 84pt column for its own buttons.
const DUO_SCREEN = { screenWidth: 466, screenHeight: 678 };

describe('sideRailState', () => {
  describe('Safari on the iPhone Duo front screen', () => {
    it('is letterboxed with no rail in portrait', () => {
      expect(sideRailState({ ...DUO_SCREEN, innerWidth: 382, innerHeight: 580, rightInset: 0 }))
        .toEqual({ letterboxed: true, rail: false });
    });

    it('is still letterboxed in landscape, although screen.width stays the portrait width', () => {
      expect(sideRailState({ ...DUO_SCREEN, innerWidth: 594, innerHeight: 368, rightInset: 0 }))
        .toEqual({ letterboxed: true, rail: false });
    });

    it('keeps the rail off for the passing 84pt inset Safari reports while rotating back to portrait', () => {
      expect(sideRailState({ ...DUO_SCREEN, innerWidth: 382, innerHeight: 580, rightInset: 84 }))
        .toEqual({ letterboxed: true, rail: false });
    });
  });

  describe('the native app on the iPhone Duo front screen (page fills the screen)', () => {
    it('shows the rail when the status column is reported as a right inset', () => {
      expect(sideRailState({ ...DUO_SCREEN, innerWidth: 466, innerHeight: 678, rightInset: 84 }))
        .toEqual({ letterboxed: false, rail: true });
    });

    it('keeps the bottom bar until the inset is reported', () => {
      expect(sideRailState({ ...DUO_SCREEN, innerWidth: 466, innerHeight: 678, rightInset: 0 }))
        .toEqual({ letterboxed: false, rail: false });
    });
  });

  describe('other devices', () => {
    it('leaves an ordinary phone alone in portrait', () => {
      expect(sideRailState({ screenWidth: 393, screenHeight: 852, innerWidth: 393, innerHeight: 659, rightInset: 0 }))
        .toEqual({ letterboxed: false, rail: false });
    });

    it('ignores a notched phone\'s landscape inset once the page is wide enough for the top tab bar', () => {
      expect(sideRailState({ screenWidth: 393, screenHeight: 852, innerWidth: 852, innerHeight: 361, rightInset: 59 }))
        .toEqual({ letterboxed: false, rail: false });
    });

    it('ignores a right inset narrower than the rail needs', () => {
      expect(sideRailState({ screenWidth: 375, screenHeight: 667, innerWidth: 667, innerHeight: 375, rightInset: 47 }))
        .toEqual({ letterboxed: false, rail: false });
    });

    it('never letterboxes or shows the rail on a wide desktop window', () => {
      expect(sideRailState({ screenWidth: 1920, screenHeight: 1080, innerWidth: 1200, innerHeight: 900, rightInset: 0 }))
        .toEqual({ letterboxed: false, rail: false });
    });

    it('treats a narrow page within 48px of the screen width as filling the screen', () => {
      expect(sideRailState({ screenWidth: 430, screenHeight: 932, innerWidth: 383, innerHeight: 800, rightInset: 0 }))
        .toEqual({ letterboxed: false, rail: false });
    });
  });
});

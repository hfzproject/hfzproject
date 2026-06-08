/**
 * @jest-environment jsdom
 */

const { createThemeManager } = require('../src/theme');

describe('Theme Manager', () => {
  let themeManager;

  beforeEach(() => {
    document.body.className = '';
    themeManager = createThemeManager(document);
  });

  describe('initialization', () => {
    it('should start in dark mode', () => {
      expect(themeManager.getTheme()).toBe('dark');
    });

    it('should not have light-mode class initially', () => {
      expect(document.body.classList.contains('light-mode')).toBe(false);
    });
  });

  describe('toggle', () => {
    it('should switch to light mode on first toggle', () => {
      themeManager.toggle();
      expect(themeManager.getTheme()).toBe('light');
    });

    it('should add light-mode class when toggling to light', () => {
      themeManager.toggle();
      expect(document.body.classList.contains('light-mode')).toBe(true);
    });

    it('should switch back to dark mode on second toggle', () => {
      themeManager.toggle();
      themeManager.toggle();
      expect(themeManager.getTheme()).toBe('dark');
    });

    it('should remove light-mode class when toggling to dark', () => {
      themeManager.toggle();
      themeManager.toggle();
      expect(document.body.classList.contains('light-mode')).toBe(false);
    });

    it('should return isDark status after toggle', () => {
      expect(themeManager.toggle()).toBe(false); // now light
      expect(themeManager.toggle()).toBe(true);  // now dark
    });

    it('should cycle correctly through multiple toggles', () => {
      for (let i = 0; i < 10; i++) {
        themeManager.toggle();
        if (i % 2 === 0) {
          expect(themeManager.getTheme()).toBe('light');
        } else {
          expect(themeManager.getTheme()).toBe('dark');
        }
      }
    });
  });

  describe('setTheme', () => {
    it('should set to light mode', () => {
      themeManager.setTheme('light');
      expect(themeManager.getTheme()).toBe('light');
      expect(document.body.classList.contains('light-mode')).toBe(true);
    });

    it('should set to dark mode', () => {
      themeManager.setTheme('light');
      themeManager.setTheme('dark');
      expect(themeManager.getTheme()).toBe('dark');
      expect(document.body.classList.contains('light-mode')).toBe(false);
    });

    it('should be idempotent for same theme', () => {
      themeManager.setTheme('dark');
      themeManager.setTheme('dark');
      expect(themeManager.getTheme()).toBe('dark');
      expect(document.body.classList.contains('light-mode')).toBe(false);
    });

    it('should return isDark status', () => {
      expect(themeManager.setTheme('light')).toBe(false);
      expect(themeManager.setTheme('dark')).toBe(true);
    });
  });

  describe('getTheme', () => {
    it('should return "dark" when in dark mode', () => {
      expect(themeManager.getTheme()).toBe('dark');
    });

    it('should return "light" when in light mode', () => {
      themeManager.toggle();
      expect(themeManager.getTheme()).toBe('light');
    });
  });
});

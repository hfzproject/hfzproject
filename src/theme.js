/**
 * Theme toggle logic module.
 * Extracted from index.html for testability.
 */

function createThemeManager(document) {
  let isDark = true;

  function toggle() {
    isDark = !isDark;
    if (isDark) {
      document.body.classList.remove('light-mode');
    } else {
      document.body.classList.add('light-mode');
    }
    return isDark;
  }

  function getTheme() {
    return isDark ? 'dark' : 'light';
  }

  function setTheme(theme) {
    if (theme === 'light') {
      isDark = false;
      document.body.classList.add('light-mode');
    } else {
      isDark = true;
      document.body.classList.remove('light-mode');
    }
    return isDark;
  }

  return {
    toggle,
    getTheme,
    setTheme,
  };
}

module.exports = { createThemeManager };

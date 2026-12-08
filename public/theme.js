// Applies the look and the light/dark theme before the app renders (no flash).
// Kept as a separate file so the Content-Security-Policy does not need
// 'unsafe-inline' for scripts.
//
// Look: the site has one look, marked as data-skin="v2" on <html> (tokens in src/index.css,
// guide in TEMA-REHBERI.md). The attribute is also written in index.html; it is set here again
// so that it never depends on what an earlier version of this script stored on the device.
//
// Theme: every visitor starts in light mode; dark mode is used only after the visitor
// picks it with the toggle (saved under 'rango-theme').
(() => {
  // Page background per theme, for the browser's toolbar colour (--ink in src/index.css).
  const PAGE = { light: '#ffffff', dark: '#0e1013' };
  const root = document.documentElement;
  root.dataset.skin = 'v2';

  const apply = () => {
    let theme = 'light';
    try {
      theme = localStorage.getItem('rango-theme') === 'dark' ? 'dark' : 'light';
    } catch { /* storage blocked */ }
    root.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', PAGE[theme]);
  };
  try {
    // The old key stored the device's system theme automatically; it is not a choice the visitor made.
    localStorage.removeItem('hizmet-theme');
    // While the new look was being prepared, a device could preview it or go back with ?skin=...
    localStorage.removeItem('rango-skin');
  } catch { /* storage blocked */ }
  apply();
  window.addEventListener('storage', apply);
})();

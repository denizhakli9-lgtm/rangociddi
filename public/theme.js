// Applies the look ("skin") and the light/dark theme before the app renders (no flash).
// Kept as a separate file so the Content-Security-Policy does not need
// 'unsafe-inline' for scripts.
//
// Skin: 'classic' is the gold-and-cream design, 'v2' the neutral one with sector colours
// (tokens in src/index.css, guide in TEMA-REHBERI.md). DEFAULT_SKIN is what every visitor gets;
// switching the whole site to the new look is changing that one word to 'v2'.
// A device can preview the other look without affecting anyone else: open any page with
// ?skin=v2 (saved under 'rango-skin'), go back with ?skin=classic.
//
// Theme: every visitor starts in light mode; dark mode is used only after the visitor
// picks it with the toggle (saved under 'rango-theme').
(() => {
  const DEFAULT_SKIN = 'classic';
  // Page background per skin and theme, for the browser's toolbar colour.
  const PAGE = {
    classic: { light: '#f9f8f5', dark: '#0a0a0a' },
    v2: { light: '#ffffff', dark: '#0e1013' },
  };
  const root = document.documentElement;
  root.dataset.skinDefault = DEFAULT_SKIN;

  // ?skin=v2 / ?skin=classic stores the choice for this device; the default look needs no entry.
  try {
    const asked = new URLSearchParams(window.location.search).get('skin');
    if (asked === 'v2' || asked === 'classic') {
      if (asked === DEFAULT_SKIN) localStorage.removeItem('rango-skin');
      else localStorage.setItem('rango-skin', asked);
    }
  } catch { /* storage blocked */ }

  const apply = () => {
    let skin = DEFAULT_SKIN;
    let theme = 'light';
    try {
      const saved = localStorage.getItem('rango-skin');
      if (saved === 'v2' || saved === 'classic') skin = saved;
      theme = localStorage.getItem('rango-theme') === 'dark' ? 'dark' : 'light';
    } catch { /* storage blocked */ }
    root.dataset.skin = skin;
    root.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', PAGE[skin][theme]);
  };
  // The old key stored the device's system theme automatically; it is not a choice the visitor made.
  try { localStorage.removeItem('hizmet-theme'); } catch { /* storage blocked */ }
  apply();
  window.addEventListener('storage', apply);
})();

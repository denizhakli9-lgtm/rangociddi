import { useSyncExternalStore } from 'react';

export type Theme = 'light' | 'dark';
// Only an explicit choice is stored; without one every visit starts in light mode (public/theme.js).
const STORAGE_KEY = 'rango-theme';
// The status bar and the browser's toolbar colour follow the theme through this event.
const EVENT = 'rango:theme';

function read(): Theme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

/**
 * The page background of the theme in use, as "#rrggbb": the colour of the browser toolbar and
 * of the phone's status bar. Read from the stylesheet (--ink), so it follows the tokens; the
 * fallback values are the same two colours as in public/theme.js.
 */
export function pageColor(): string {
  const parts = getComputedStyle(document.documentElement).getPropertyValue('--ink').trim().split(/\s+/).map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return read() === 'dark' ? '#0e1013' : '#ffffff';
  return `#${parts.map((n) => n.toString(16).padStart(2, '0')).join('')}`;
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  // public/theme.js updates the document when another tab changes the theme.
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

function crossFade() {
  const root = document.documentElement;
  if (!window.matchMedia('(prefers-reduced-motion: no-preference)').matches) return;
  root.classList.add('theme-transition');
  window.setTimeout(() => root.classList.remove('theme-transition'), 450);
}

function syncToolbarColor() {
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', pageColor());
}

export function setTheme(theme: Theme) {
  crossFade();
  document.documentElement.dataset.theme = theme;
  syncToolbarColor();
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    /* storage unavailable: theme still applies for this visit */
  }
  window.dispatchEvent(new Event(EVENT));
}

export function useTheme(): [Theme, (theme: Theme) => void] {
  const theme = useSyncExternalStore(subscribe, read, () => 'light' as Theme);
  return [theme, setTheme];
}

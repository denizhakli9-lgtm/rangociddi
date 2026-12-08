import { useSyncExternalStore } from 'react';

export type Theme = 'light' | 'dark';
/**
 * The look of the whole interface. 'classic' is the gold-and-cream design; 'v2' is the neutral
 * design with sector colours (tokens in src/index.css). public/theme.js decides which one a
 * visit gets (its DEFAULT_SKIN, or this device's preview choice) before React starts.
 */
export type Skin = 'classic' | 'v2';

// Only an explicit choice is stored; without one every visit starts in light mode (public/theme.js).
const STORAGE_KEY = 'rango-theme';
const SKIN_STORAGE_KEY = 'rango-skin';
// One event for both: the status bar and the toolbar colour depend on the skin as well as the theme.
const EVENT = 'rango:theme';

function read(): Theme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

function readSkin(): Skin {
  return document.documentElement.dataset.skin === 'v2' ? 'v2' : 'classic';
}

/** The look every visitor gets when this device has no preview choice (DEFAULT_SKIN in public/theme.js). */
function defaultSkin(): Skin {
  return document.documentElement.dataset.skinDefault === 'v2' ? 'v2' : 'classic';
}

/** The look in use right now. */
export function currentSkin(): Skin {
  return readSkin();
}

/**
 * The page background of the look and theme in use, as "#rrggbb": the colour of the browser
 * toolbar and of the phone's status bar. Read from the stylesheet (--ink), so it follows the
 * tokens without a second colour table here.
 */
export function pageColor(): string {
  const parts = getComputedStyle(document.documentElement).getPropertyValue('--ink').trim().split(/\s+/).map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return read() === 'dark' ? '#0a0a0a' : '#f9f8f5';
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

/**
 * Previews a look on this device only (the same choice `?skin=` stores). Choosing the site's
 * default look clears the stored choice, so the device follows the site again.
 */
export function setSkin(skin: Skin) {
  crossFade();
  document.documentElement.dataset.skin = skin;
  syncToolbarColor();
  try {
    if (skin === defaultSkin()) localStorage.removeItem(SKIN_STORAGE_KEY);
    else localStorage.setItem(SKIN_STORAGE_KEY, skin);
  } catch {
    /* storage unavailable: the look still applies for this visit */
  }
  window.dispatchEvent(new Event(EVENT));
}

export function useTheme(): [Theme, (theme: Theme) => void] {
  const theme = useSyncExternalStore(subscribe, read, () => 'light' as Theme);
  return [theme, setTheme];
}

export function useSkin(): [Skin, (skin: Skin) => void] {
  const skin = useSyncExternalStore(subscribe, readSkin, () => 'classic' as Skin);
  return [skin, setSkin];
}

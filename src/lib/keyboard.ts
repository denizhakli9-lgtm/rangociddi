import { Capacitor } from '@capacitor/core';

/** Input types that do not bring up the on-screen keyboard (iOS shows a picker or nothing). */
const NO_KEYBOARD = new Set(['checkbox', 'radio', 'range', 'color', 'file', 'button', 'submit', 'reset', 'image', 'hidden', 'date', 'time', 'datetime-local', 'month', 'week']);

/** iOS: the keyboard is taken as open when the visual viewport is this much shorter than the layout viewport. */
const KEYBOARD_MIN_PX = 120;

/**
 * Android: the keyboard is taken as open when the WebView is this much shorter than with no field
 * focused. A keyboard is 200px or more even in landscape; the suggestion strip some keyboards show
 * with a hardware keyboard attached is well under this.
 */
const ANDROID_KEYBOARD_MIN_PX = 150;

/** Kept by initIOS (fit); read through keyboardVisibleHeight. */
let visibleHeight: number | null = null;
const visibleHeightListeners = new Set<() => void>();

/**
 * iOS app: height of the part of the screen above the on-screen keyboard while it is up, null
 * otherwise (keyboard down, Android, the website). For useSyncExternalStore with
 * subscribeKeyboardVisibleHeight: media queries keep the full screen height on iOS.
 */
export function keyboardVisibleHeight(): number | null {
  return visibleHeight;
}

export function subscribeKeyboardVisibleHeight(listener: () => void): () => void {
  visibleHeightListeners.add(listener);
  return () => {
    visibleHeightListeners.delete(listener);
  };
}

/** Does focusing this element bring up the on-screen keyboard? */
export function isTextField(el: Element | null): boolean {
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
  if (el instanceof HTMLInputElement) return !el.readOnly && !el.disabled && !NO_KEYBOARD.has(el.type);
  return el instanceof HTMLElement && el.isContentEditable;
}

/**
 * App only. While the on-screen keyboard is open, `kb-open` is set on <html> and src/index.css
 * hides the bars fixed or stuck to the bottom of the screen ([data-tabbar], [data-booking-bar],
 * [data-save-bar], [data-bulk-bar], [data-cookie-notice]); otherwise they ride on top of the
 * keyboard and cover the field being typed in.
 * - iOS: without the Keyboard plugin the WebView does not shrink, so the keyboard is seen from the
 *   visual viewport (or assumed on a phone as soon as a text field has focus).
 * - Android: Capacitor's SystemBars shrinks the whole WebView to the space above the keyboard
 *   (window.innerHeight drops), so the keyboard is seen from that drop.
 * Does nothing on the website: mobile browsers leave fixed bars behind the keyboard.
 * On iOS the visible part of the screen is published as well while the keyboard is up (see fit in
 * initIOS), so overlays can sit over it instead of reaching down behind the keyboard.
 */
export function initKeyboardBars(): void {
  const platform = Capacitor.getPlatform();
  if (platform === 'ios') initIOS();
  else if (platform === 'android') initAndroid();
}

/**
 * The bars come back when the keyboard is swiped away or the focused field is removed without a
 * blur event, so the visual viewport is watched as well. On an iPad a hardware keyboard may be
 * attached, so there the bars are hidden only once the visual viewport shows that the on-screen
 * keyboard is really up.
 *
 * Overlays fixed to the screen (Modal, the city question, the phone's full-screen chat) keep the
 * full height of the WebView too and reach down behind the keyboard. To show a field low in such
 * a sheet, WebKit pans the visible part of the page (the visual viewport, offsetTop > 0) and drags
 * the whole overlay up with it: its title goes under the status bar or off the screen and its
 * buttons stay behind the keyboard. So while the keyboard is up, the visible part is published on
 * <html> (html.kb-fit, --vvh: its height, --vv-top: how far the pan moved it down the screen) and
 * src/index.css lays the overlays marked data-vv-fit over exactly that part: a sheet then ends at
 * the keyboard and scrolls inside, with its title and buttons on screen.
 */
function initIOS(): void {
  const root = document.documentElement;
  const vv = window.visualViewport;
  let timer: number | undefined;
  // A phone always brings up the on-screen keyboard for a text field.
  const phone = Math.min(window.screen.width, window.screen.height) < 600;
  const keyboardUp = () => !!vv && vv.height * vv.scale < root.clientHeight - KEYBOARD_MIN_PX;

  const fit = () => {
    // Not while the page is pinch-zoomed: the visible part is then only a piece of the overlay.
    // Started by kb-open, but kept until the visual viewport is full height again: kb-open goes 80ms
    // after the blur, while the keyboard may still be sliding down with the page panned, and an
    // overlay back at full height would be dragged up off the screen for that moment.
    const on = !!vv && keyboardUp() && vv.scale < 1.01 && (root.classList.contains('kb-open') || root.classList.contains('kb-fit'));
    const was = root.classList.contains('kb-fit');
    if (on) {
      root.style.setProperty('--vvh', `${vv.height}px`);
      root.style.setProperty('--vv-top', `${vv.offsetTop}px`);
    } else if (was) {
      root.style.removeProperty('--vvh');
      root.style.removeProperty('--vv-top');
    }
    root.classList.toggle('kb-fit', on);
    const height = on ? Math.round(vv.height) : null;
    if (height !== visibleHeight) {
      visibleHeight = height;
      visibleHeightListeners.forEach((listener) => listener());
    }
    if (on && !was) revealInOverlay();
  };

  const check = (delay: number) => {
    window.clearTimeout(timer);
    // Moving focus from one field to the next fires focusout before focusin; waiting a moment
    // keeps the bars from flickering in between.
    timer = window.setTimeout(() => {
      if (!isTextField(document.activeElement)) root.classList.remove('kb-open');
      fit();
    }, delay);
  };

  document.addEventListener('focusin', (e) => {
    window.clearTimeout(timer);
    if (!isTextField(e.target as Element | null)) {
      // Focus moved on to something that brings up no keyboard (a modal giving focus back to the
      // button that opened it, say): the keyboard goes away, so a pending check must still run.
      check(80);
      return;
    }
    if (phone || keyboardUp()) root.classList.add('kb-open');
    // The keyboard stays up while focus moves to the next field (the arrows above the keyboard).
    if (root.classList.contains('kb-fit')) revealInOverlay();
    else fit();
  });
  document.addEventListener('focusout', () => check(80));
  // A tap elsewhere may close the keyboard without moving focus to another field.
  document.addEventListener('pointerdown', () => check(400), { passive: true });

  if (!vv) return;
  let sawKeyboard = false;
  vv.addEventListener('resize', () => {
    if (keyboardUp()) {
      sawKeyboard = true;
      if (isTextField(document.activeElement)) root.classList.add('kb-open');
    } else if (sawKeyboard) {
      sawKeyboard = false;
      root.classList.remove('kb-open');
    }
    fit();
  });
  // The pan changes as WebKit reveals the field and as the user drags the page.
  vv.addEventListener('scroll', fit);
}

/**
 * Once an overlay fits the visible part, its scrolling body is shorter and the field being typed
 * in may be left below the part of it that shows; it is scrolled back into view there. The
 * overlay already covers the visible part, so the page behind it does not move.
 */
function revealInOverlay(): void {
  requestAnimationFrame(() => {
    const el = document.activeElement;
    if (el instanceof HTMLElement && isTextField(el) && el.closest('[data-vv-fit]')) el.scrollIntoView({ block: 'nearest' });
  });
}

/**
 * The bars are hidden only once the WebView has really shrunk, not on focus alone: a field can
 * have focus with no keyboard (hardware keyboard, floating keyboard, focus set by the page), and
 * the back button hides the keyboard without blurring the field, so they come back as soon as
 * the height does.
 */
function initAndroid(): void {
  const root = document.documentElement;
  const landscape = () => window.screen.width > window.screen.height;
  // Height of the WebView with no keyboard, for the current orientation.
  let full = window.innerHeight;
  let fullLandscape = landscape();
  let timer: number | undefined;

  const update = () => {
    const h = window.innerHeight;
    const typing = isTextField(document.activeElement);
    if (landscape() !== fullLandscape) {
      // Rotated: the old height means nothing now. If the keyboard is up this undercounts until
      // it closes, which only leaves the bars visible meanwhile.
      fullLandscape = landscape();
      full = h;
    } else if (!typing) {
      // Follows real size changes too (split screen, foldables).
      full = h;
    } else {
      // The keyboard only ever makes the WebView shorter.
      full = Math.max(full, h);
    }
    const open = typing && h < full - ANDROID_KEYBOARD_MIN_PX;
    const wasOpen = root.classList.contains('kb-open');
    root.classList.toggle('kb-open', open);
    if (open && !wasOpen) revealFocusedField();
  };

  window.addEventListener('resize', update);
  // Some WebViews report the new screen size a moment after the resize event.
  window.screen.orientation?.addEventListener('change', () => window.setTimeout(update, 300));
  document.addEventListener('focusin', () => {
    window.clearTimeout(timer);
    update();
  });
  // Moving focus from one field to the next fires focusout before focusin; waiting a moment
  // keeps the bars from flickering in between.
  document.addEventListener('focusout', () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (!isTextField(document.activeElement)) root.classList.remove('kb-open');
    }, 80);
  });
}

/**
 * Blink scrolls the focused field into view when the WebView shrinks only if the field ends up
 * outside it; a field still inside but behind a bar is left there. Once the bars are hidden the
 * field is checked again, and centred if anything (a sticky header, the screen edge) still covers
 * its first line or a field shorter than the screen is cut off at the bottom.
 */
function revealFocusedField(): void {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const el = document.activeElement;
      if (!(el instanceof HTMLElement) || !isTextField(el)) return;
      const r = el.getBoundingClientRect();
      const x = r.left + Math.min(r.width / 2, 24);
      const y = r.top + Math.min(r.height / 2, 20);
      const hit = y >= 0 && y < window.innerHeight ? document.elementFromPoint(x, y) : null;
      const covered = !hit || !(hit === el || el.contains(hit));
      const cutOff = r.bottom > window.innerHeight && r.height < window.innerHeight;
      if (covered || cutOff) el.scrollIntoView({ block: 'center' });
    }),
  );
}

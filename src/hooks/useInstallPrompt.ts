import { useCallback, useEffect, useState } from 'react';

/**
 * Whether the app is running as an installed app, and how (or whether) it can
 * still be installed on this device.
 *
 * Push notifications never reach a browser tab on iOS, so installing is the
 * precondition for reminders arriving there. On every other device it simply
 * makes BudgetWise open like a normal app.
 *
 * The browser's one-tap install offer (`beforeinstallprompt`) fires once per
 * page load, usually before React mounts. It is caught by
 * public/boot/install-capture.js and kept on `window.__bwInstall`, so every
 * install button reads the same offer however late it mounts. (Before, each
 * button listened on its own, and the one in the phone's More sheet, which
 * only mounts when More opens, always missed it and never showed.)
 *
 * States:
 *   installed    — running as the installed app. Show nothing.
 *   prompt       — Chrome/Edge/Samsung offered install: one tap does it.
 *   ios-safari   — iPhone/iPad Safari: Share, then Add to Home Screen.
 *   ios-chrome   — Chrome/Edge on iPhone/iPad: Share in the address bar.
 *   ios-other    — another iOS browser: open the page in Safari first.
 *   mac-safari   — Safari 17+ on a Mac: File, then Add to Dock.
 *   android-menu — Android browser with no offer right now: browser menu.
 *   desktop-menu — Chrome/Edge on a computer with no offer: install icon/menu.
 *   unavailable  — browser that cannot install (e.g. Firefox on a computer).
 */
export type InstallState =
  | 'installed'
  | 'prompt'
  | 'ios-safari'
  | 'ios-chrome'
  | 'ios-other'
  | 'mac-safari'
  | 'android-menu'
  | 'desktop-menu'
  | 'unavailable';

/** The slice of BeforeInstallPromptEvent we use. Not in lib.dom yet. */
interface DeferredPrompt extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface InstallStore {
  event: DeferredPrompt | null;
  installed: boolean;
}

declare global {
  interface Window {
    __bwInstall?: InstallStore;
  }
}

const CHANGE = 'bw-install-change';

function store(): InstallStore {
  if (typeof window === 'undefined') return { event: null, installed: false };
  if (!window.__bwInstall) window.__bwInstall = { event: null, installed: false };
  return window.__bwInstall;
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  // The standards-track signal, honoured by Chrome, Edge, Android and the
  // apps Mac Safari makes with Add to Dock.
  if (window.matchMedia?.('(display-mode: standalone)').matches) return true;
  if (window.matchMedia?.('(display-mode: window-controls-overlay)').matches) return true;
  // iOS Safari sets this instead, only when launched from the home screen.
  return (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
}

type Platform = Exclude<InstallState, 'installed' | 'prompt'>;

export function detectPlatform(ua: string, touchPoints: number): Platform {
  // iPadOS 13+ reports itself as a Mac; the touch points give it away.
  const isIos = /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && touchPoints > 1);
  if (isIos) {
    if (/CriOS|EdgiOS/.test(ua)) return 'ios-chrome';
    if (/FxiOS|OPiOS|OPT\/|DuckDuckGo|GSA\//.test(ua)) return 'ios-other';
    return 'ios-safari';
  }
  if (/Android/i.test(ua)) return 'android-menu';
  const chromium = /Chrome\/|Chromium\/|Edg\//.test(ua);
  if (ua.includes('Macintosh') && !chromium && /Safari\//.test(ua) && !/Firefox\//.test(ua)) {
    // Add to Dock arrived in Safari 17 (macOS Sonoma).
    const v = Number(/Version\/(\d+)/.exec(ua)?.[1] ?? 0);
    return v >= 17 ? 'mac-safari' : 'unavailable';
  }
  if (chromium && !/Mobile/i.test(ua)) return 'desktop-menu';
  return 'unavailable';
}

export function useInstallPrompt() {
  const [installed, setInstalled] = useState(() => detectStandalone() || store().installed);
  const [hasOffer, setHasOffer] = useState(() => !!store().event);
  const [platform] = useState(() =>
    typeof navigator === 'undefined'
      ? ('unavailable' as Platform)
      : detectPlatform(navigator.userAgent, navigator.maxTouchPoints || 0),
  );

  useEffect(() => {
    const sync = () => {
      const s = store();
      setHasOffer(!!s.event);
      if (s.installed) setInstalled(true);
    };
    window.addEventListener(CHANGE, sync);
    sync(); // the offer may have arrived between first render and now

    // display-mode flips without a reload when the user installs from the
    // browser's own menu, which `appinstalled` does not always cover.
    const mq = window.matchMedia?.('(display-mode: standalone)');
    const onDisplayChange = (e: MediaQueryListEvent) => {
      if (e.matches) setInstalled(true);
    };
    mq?.addEventListener?.('change', onDisplayChange);

    return () => {
      window.removeEventListener(CHANGE, sync);
      mq?.removeEventListener?.('change', onDisplayChange);
    };
  }, []);

  const state: InstallState = installed ? 'installed' : hasOffer ? 'prompt' : platform;

  /** Fires the browser's install dialog. Only meaningful when state === 'prompt'. */
  const install = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    const s = store();
    const ev = s.event;
    if (!ev) return 'unavailable';
    // The event is single-use: clear it for every button before prompting.
    // If they say no, the buttons fall back to the menu steps.
    s.event = null;
    window.dispatchEvent(new Event(CHANGE));
    await ev.prompt();
    const { outcome } = await ev.userChoice;
    if (outcome === 'accepted') {
      s.installed = true;
      window.dispatchEvent(new Event(CHANGE));
    }
    return outcome;
  }, []);

  return { state, install, installed };
}

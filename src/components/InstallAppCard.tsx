import { t } from '@/i18n/app';
import { useState, type ReactNode } from 'react';
import { useInstallPrompt, type InstallState } from '@/hooks/useInstallPrompt';

/**
 * "Install the app" prompt, in three places:
 *
 *   sidebar — the desktop side menu (Mac, Windows). Hides for this visit on ×.
 *   sheet   — the phone's More sheet. No ×: this is where people go looking
 *             for it, so it stays until the app is installed.
 *   banner  — a slim bar at the top of the phone home page. "Not now" hides
 *             it for two weeks.
 *   auth    — the same bar on the sign-in page, on every screen size. Someone
 *             opening the new address for the first time is signed out there,
 *             so this is the first (often only) page they see.
 *
 * Renders NOTHING once the app is installed, and nothing in browsers that
 * cannot install at all (Firefox on a computer), because pointing at a button
 * the browser does not have is worse than saying nothing.
 *
 * Where the browser offers one-tap install (Chrome, Edge, Samsung Internet),
 * the button installs. Everywhere else (iPhone, iPad, Mac Safari, or Chrome
 * after the offer was used up) it opens the short steps for that browser.
 */
type Variant = 'sidebar' | 'sheet' | 'banner' | 'auth';

const BANNER_KEY = 'bw-install-banner-hidden-until';
const BANNER_SNOOZE_DAYS = 14;
// One answer for every copy on the page this visit (sidebar + More sheet).
const SESSION_KEY = 'bw-install-card-hidden';

function readFlag(storage: 'local' | 'session', key: string): string | null {
  try {
    return (storage === 'local' ? localStorage : sessionStorage).getItem(key);
  } catch {
    return null;
  }
}

function writeFlag(storage: 'local' | 'session', key: string, value: string) {
  try {
    (storage === 'local' ? localStorage : sessionStorage).setItem(key, value);
  } catch {
    /* storage disabled: hides for this screen only */
  }
}

function bannerSnoozed(): boolean {
  const until = Number(readFlag('local', BANNER_KEY) || 0);
  return until > Date.now();
}

const ShareIcon = () => (
  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-label={t("Share")} role="img" style={{ verticalAlign: '-2px', margin: '0 3px' }}>
    <path d="M12 16V4m0 0L8 8m4-4l4 4" />
    <path d="M4 14v5a2 2 0 002 2h12a2 2 0 002-2v-5" />
  </svg>
);

function isPhoneState(s: InstallState) {
  return s === 'ios-safari' || s === 'ios-chrome' || s === 'ios-other' || s === 'android-menu';
}

function title(s: InstallState, phone: boolean): string {
  if (s === 'mac-safari') return t('Add BudgetWise to your Dock');
  if (s === 'desktop-menu') return t('Install the BudgetWise app');
  if (s === 'prompt' && !phone) return t('Install the BudgetWise app');
  return t('Add BudgetWise to your home screen');
}

function copy(s: InstallState): string {
  if (s === 'ios-safari' || s === 'ios-chrome' || s === 'ios-other') {
    return t('Opens like a normal app, and it’s the only way reminders (like a bill due tomorrow) can reach your iPhone.');
  }
  if (s === 'mac-safari' || s === 'desktop-menu') {
    return t('Opens in its own window, like a normal app, without the browser around it.');
  }
  return t('Opens like a normal app, works offline, and lets us send you reminders.');
}

function steps(s: InstallState): ReactNode[] {
  switch (s) {
    case 'ios-safari':
      return [
        <>{t('Tap the Share button')}<ShareIcon />{t('in Safari. If you don’t see it, tap')} <strong>⋯</strong> {t('first.')}</>,
        <>{t('Scroll down and tap')} <strong>{t('Add to Home Screen')}</strong>.</>,
        <>{t('Tap')} <strong>{t('Add')}</strong>{t(', then open BudgetWise from your home screen.')}</>,
      ];
    case 'ios-chrome':
      return [
        <>{t('Tap the Share button')}<ShareIcon />{t('at the top, next to the address.')}</>,
        <>{t('Scroll down and tap')} <strong>{t('Add to Home Screen')}</strong>.</>,
        <>{t('Tap')} <strong>{t('Add')}</strong>{t(', then open BudgetWise from your home screen.')}</>,
      ];
    case 'ios-other':
      return [
        <>{t('Open this page in')} <strong>Safari</strong>.</>,
        <>{t('Tap the Share button')}<ShareIcon />{t('then')} <strong>{t('Add to Home Screen')}</strong>.</>,
        <>{t('Tap')} <strong>{t('Add')}</strong>{t(', then open BudgetWise from your home screen.')}</>,
      ];
    case 'mac-safari':
      return [
        <>{t('In the menu bar at the top of the screen, click')} <strong>{t('File')}</strong>.</>,
        <>{t('Click')} <strong>{t('Add to Dock')}</strong>{t(', then')} <strong>{t('Add')}</strong>.</>,
        <>{t('Open BudgetWise from your Dock or Launchpad.')}</>,
      ];
    case 'android-menu':
      return [
        <>{t('Tap your browser’s menu')} (<strong>⋮</strong> {t('or')} <strong>≡</strong>).</>,
        <>{t('Tap')} <strong>{t('Install app')}</strong> {t('or')} <strong>{t('Add to Home screen')}</strong>.</>,
        <>{t('Tap')} <strong>{t('Install')}</strong>{t('. If you see')} <strong>{t('Open in app')}</strong> {t('instead, it’s already installed.')}</>,
      ];
    case 'desktop-menu':
      return [
        <>{t('Click the install icon at the right end of the address bar.')}</>,
        <>{t('No icon? Open the browser menu')} <strong>⋮</strong> {t('and choose')} <strong>{t('Install BudgetWise')}</strong> {t('(in Chrome it’s under')} <strong>{t('Cast, save and share')}</strong>{t('; in Edge under')} <strong>{t('Apps')}</strong>).</>,
        <>{t('Click')} <strong>{t('Install')}</strong>{t('. If you see')} <strong>{t('Open in BudgetWise')}</strong> {t('instead, it’s already installed.')}</>,
      ];
    default:
      return [];
  }
}

export function InstallAppCard({ variant = 'sidebar' }: { variant?: Variant }) {
  const { state, install } = useInstallPrompt();
  const [hidden, setHidden] = useState(() =>
    variant === 'banner' || variant === 'auth'
      ? bannerSnoozed()
      : variant === 'sidebar'
        ? readFlag('session', SESSION_KEY) === '1'
        : false,
  );
  const [busy, setBusy] = useState(false);
  const [showSteps, setShowSteps] = useState(false);

  if (state === 'installed' || state === 'unavailable' || hidden) return null;

  const phone = isPhoneState(state) || (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 768px)').matches);

  const handleInstall = async () => {
    setBusy(true);
    try {
      await install();
    } finally {
      setBusy(false);
    }
  };

  const hide = () => {
    setHidden(true);
    if (variant === 'banner' || variant === 'auth') {
      writeFlag('local', BANNER_KEY, String(Date.now() + BANNER_SNOOZE_DAYS * 86400000));
    } else {
      writeFlag('session', SESSION_KEY, '1');
    }
  };

  const mainButton =
    state === 'prompt' ? (
      <button type="button" className="install-card-btn" onClick={() => void handleInstall()} disabled={busy}>
        {busy ? t('Installing…') : t('Install app')}
      </button>
    ) : (
      <button
        type="button"
        className="install-card-btn"
        onClick={() => setShowSteps((v) => !v)}
        aria-expanded={showSteps}
      >
        {showSteps ? t('Hide steps') : t('Show me how')}
      </button>
    );

  const stepList = showSteps && state !== 'prompt' && (
    <ol className="install-card-steps">
      {steps(state).map((s, i) => (
        <li key={i}>{s}</li>
      ))}
    </ol>
  );

  if (variant === 'banner' || variant === 'auth') {
    return (
      <div className={`install-banner${variant === 'auth' ? ' install-banner-auth' : ''}`} role="region" aria-label={t("Install BudgetWise")}>
        <div className="install-banner-row">
          <span className="install-banner-icon" aria-hidden="true">
            <img src="/icons/icon-192.png" alt="" width="36" height="36" />
          </span>
          <div className="install-banner-text">
            <strong>{title(state, phone)}</strong>
            <span>{copy(state)}</span>
          </div>
        </div>
        <div className="install-banner-actions">
          {mainButton}
          <button type="button" className="install-banner-later" onClick={hide}>
            {t('Not now')}
          </button>
        </div>
        {stepList}
      </div>
    );
  }

  return (
    <div className={`install-card${variant === 'sheet' ? ' install-card-sheet' : ''}`}>
      {variant === 'sidebar' && (
        <button type="button" className="install-card-close" aria-label={t("Hide install prompt")} onClick={hide}>
          &times;
        </button>
      )}

      <div className="install-card-head">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {phone ? (
            <>
              <rect x="5" y="2" width="14" height="20" rx="2" />
              <path d="M12 18h.01" />
            </>
          ) : (
            <>
              <rect x="2" y="4" width="20" height="13" rx="2" />
              <path d="M8 21h8M12 17v4" />
            </>
          )}
        </svg>
        <strong>{title(state, phone)}</strong>
      </div>

      <p className="install-card-copy">{copy(state)}</p>

      {mainButton}
      {stepList}
    </div>
  );
}

/**
 * Country ("market") test mode.
 *
 * BudgetWise runs in South Africa. To get ready for Canada, the USA and
 * Germany, the TEST COPY (any Vercel preview build) shows a small country
 * switch. Picking a country changes, on this device only:
 *   - the language (English, French for Canada, German for Germany),
 *   - the money shown (CAD, USD, EUR) and how numbers and dates look,
 *   - which SA-only parts are shown (Stokvel, Load shedding, SA categories),
 *   - the privacy consent screen and the bank-link wording.
 *
 * The LIVE app never shows the switch: `__MARKET_SWITCH__` is false in the
 * production build (see vite.config.ts), so getMarket() is always 'ZA' there
 * and the app behaves exactly as before.
 *
 * Nothing here writes to the database. Country and language are kept in
 * localStorage, and switching reloads the page so every screen picks them up.
 */

export type MarketCode = 'ZA' | 'US' | 'CA' | 'DE';
export type AppLang = 'en' | 'fr' | 'de';

export interface MarketInfo {
  code: MarketCode;
  flag: string;
  /** Country name in English, for the switch. */
  name: string;
  currency: string;
  /** Languages offered, first one is the default. */
  langs: AppLang[];
  /** Privacy law named on the consent screen. */
  privacyLaw: string;
  /** Bank-link provider planned for this country. */
  bankProvider: string;
}

export const MARKETS: Record<MarketCode, MarketInfo> = {
  ZA: {
    code: 'ZA',
    flag: '🇿🇦',
    name: 'South Africa',
    currency: 'ZAR',
    langs: ['en'],
    privacyLaw: 'POPIA',
    bankProvider: 'Stitch',
  },
  US: {
    code: 'US',
    flag: '🇺🇸',
    name: 'United States',
    currency: 'USD',
    langs: ['en'],
    privacyLaw: 'US state privacy laws (such as California’s CCPA)',
    bankProvider: 'Plaid',
  },
  CA: {
    code: 'CA',
    flag: '🇨🇦',
    name: 'Canada',
    currency: 'CAD',
    langs: ['en', 'fr'],
    privacyLaw: 'PIPEDA (and Quebec’s Law 25)',
    bankProvider: 'Plaid',
  },
  DE: {
    code: 'DE',
    flag: '🇩🇪',
    name: 'Germany',
    currency: 'EUR',
    langs: ['de', 'en'],
    privacyLaw: 'GDPR (DSGVO)',
    bankProvider: 'TrueLayer',
  },
};

export const MARKET_ORDER: MarketCode[] = ['ZA', 'US', 'CA', 'DE'];

export const LANG_NAMES: Record<AppLang, string> = {
  en: 'English',
  fr: 'Français',
  de: 'Deutsch',
};

/** The live app's own addresses. The switch never runs on these. */
const LIVE_HOSTS = ['budget-wise-react.vercel.app', 'budget-wise-ruby.vercel.app'];

/** True only in the test copy (preview builds and local dev). */
export const MARKET_SWITCH_ENABLED: boolean =
  typeof __MARKET_SWITCH__ !== 'undefined' &&
  __MARKET_SWITCH__ &&
  !(typeof window !== 'undefined' && LIVE_HOSTS.includes(window.location.hostname));

const MARKET_KEY = 'bw-test-market';
const LANG_KEY = 'bw-test-lang';

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function readMarket(): MarketCode {
  if (!MARKET_SWITCH_ENABLED || typeof window === 'undefined') return 'ZA';
  const raw = read(MARKET_KEY);
  return raw && raw in MARKETS ? (raw as MarketCode) : 'ZA';
}

const CURRENT_MARKET: MarketCode = readMarket();

function readLang(): AppLang {
  const langs = MARKETS[CURRENT_MARKET].langs;
  const raw = MARKET_SWITCH_ENABLED && typeof window !== 'undefined' ? read(LANG_KEY) : null;
  return raw && (langs as string[]).includes(raw) ? (raw as AppLang) : langs[0];
}

const CURRENT_LANG: AppLang = readLang();

export function getMarket(): MarketCode {
  return CURRENT_MARKET;
}

export function getMarketInfo(): MarketInfo {
  return MARKETS[CURRENT_MARKET];
}

export function getLang(): AppLang {
  return CURRENT_LANG;
}

/** South Africa: the live app and the default in the test copy. */
export function isSouthAfrica(): boolean {
  return CURRENT_MARKET === 'ZA';
}

/**
 * Locale for numbers and dates. In South Africa this is `undefined` (the
 * phone's own setting), which is exactly what the app used before.
 */
export function appLocale(): string | undefined {
  switch (CURRENT_MARKET) {
    case 'US':
      return 'en-US';
    case 'CA':
      return CURRENT_LANG === 'fr' ? 'fr-CA' : 'en-CA';
    case 'DE':
      return CURRENT_LANG === 'de' ? 'de-DE' : 'en-DE';
    default:
      return undefined;
  }
}

/** A percent the local way: 52% in English, 52 % in French and German. */
export function formatPct(n: number): string {
  return CURRENT_LANG === 'fr' || CURRENT_LANG === 'de' ? `${n}\u00a0%` : `${n}%`;
}

/**
 * A saved day (2026-12-17) shown the way people write dates in the test
 * country: Dec 17, 2026 (US), 17 déc. 2026 (French Canada), 17.12.2026
 * (Germany). South Africa keeps showing the saved day as before.
 */
export function formatDay(value: string | null | undefined): string {
  if (!value) return '';
  if (CURRENT_MARKET === 'ZA') return value;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!m) return value;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const opts: Intl.DateTimeFormatOptions =
    CURRENT_MARKET === 'DE'
      ? { day: '2-digit', month: '2-digit', year: 'numeric' }
      : { day: 'numeric', month: 'short', year: 'numeric' };
  return d.toLocaleDateString(appLocale(), opts);
}

/**
 * The currency a test country forces, or null in South Africa (where the
 * person's own saved currency is used, as before).
 */
export function marketCurrency(): string | null {
  return CURRENT_MARKET === 'ZA' ? null : MARKETS[CURRENT_MARKET].currency;
}

/** Pages that only make sense in South Africa. */
export const SA_ONLY_ROUTES = ['/dashboard/stokvel', '/dashboard/loadshedding'];

export function isRouteAvailableInMarket(path: string): boolean {
  return isSouthAfrica() || !SA_ONLY_ROUTES.includes(path);
}

export function setMarket(code: MarketCode): void {
  try {
    window.localStorage.setItem(MARKET_KEY, code);
    window.localStorage.removeItem(LANG_KEY);
  } catch {
    // Private browsing: nothing to keep, the reload shows South Africa.
  }
  window.location.reload();
}

export function setLang(lang: AppLang): void {
  try {
    window.localStorage.setItem(LANG_KEY, lang);
  } catch {
    // ignore
  }
  window.location.reload();
}

/**
 * Consent for a test country is kept on this device only, so trying the
 * German or Canadian screen never changes the real (South African) consent
 * saved on the account.
 */
const CONSENT_KEY_PREFIX = 'bw-test-consent-';
export const TEST_CONSENT_VERSION = '2026-12-test-1';

// Consent is saved per country, and per language where a country has two
// (French Canada), so each version shows its own consent screen once.
function consentKey(): string {
  return CONSENT_KEY_PREFIX + CURRENT_MARKET + (CURRENT_LANG === 'fr' ? '-fr' : '');
}

export function hasTestConsent(): boolean {
  return read(consentKey()) === TEST_CONSENT_VERSION;
}

export function saveTestConsent(): void {
  try {
    window.localStorage.setItem(consentKey(), TEST_CONSENT_VERSION);
  } catch {
    // ignore
  }
}

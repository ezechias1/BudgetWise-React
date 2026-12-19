/**
 * Country ("market") for the whole app.
 *
 * BudgetWise works in South Africa, the USA, Canada and Germany. The country
 * decides, for this person:
 *   - the language (English, English or French in Canada, German or English
 *     in Germany),
 *   - the money shown (ZAR, USD, CAD, EUR) and how numbers and dates look,
 *   - which South Africa-only parts are shown (Stokvel, Load shedding),
 *   - the privacy consent screen and the bank-link wording.
 *
 * Where the country comes from:
 *   1. Signed in: the country the person picked when they signed up (saved
 *      with their account). Accounts from before this, with no country, are
 *      South African. AuthContext keeps this device in step.
 *   2. Signed out: the country picked on the sign-in page, or a guess from
 *      the phone's time zone, or South Africa.
 *   3. Test copy only: the small country switch can override both, on this
 *      device, to look at another country's version.
 *
 * Nothing here writes to the database. The choice for this device is kept in
 * localStorage, and a change reloads the page so every screen picks it up.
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
    bankProvider: 'Salt Edge',
  },
};

export const MARKET_ORDER: MarketCode[] = ['ZA', 'US', 'CA', 'DE'];

export const LANG_NAMES: Record<AppLang, string> = {
  en: 'English',
  fr: 'Français',
  de: 'Deutsch',
};

/** The live app's own addresses. The test switch never runs on these. */
const LIVE_HOSTS = [
  'app.budgetwiseglobal.com',
  'budget-wise-react.vercel.app',
  'budget-wise-ruby.vercel.app',
];

/** True only in the test copy (preview builds and local dev). */
export const MARKET_SWITCH_ENABLED: boolean =
  typeof __MARKET_SWITCH__ !== 'undefined' &&
  __MARKET_SWITCH__ &&
  !(typeof window !== 'undefined' && LIVE_HOSTS.includes(window.location.hostname));

// Test switch (test copy only).
const MARKET_KEY = 'bw-test-market';
const LANG_KEY = 'bw-test-lang';
// The person's own country and language on this device.
const ACCOUNT_MARKET_KEY = 'bw-market';
const ACCOUNT_LANG_KEY = 'bw-lang';

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Private browsing: nothing kept, the app falls back to a guess.
  }
}

function isMarket(raw: string | null | undefined): raw is MarketCode {
  return !!raw && Object.prototype.hasOwnProperty.call(MARKETS, raw);
}

/**
 * The app's country for a saved sign-up country. Anything that isn't one of
 * our four countries (including blank, for accounts made before we asked)
 * counts as South Africa, where BudgetWise started.
 */
export function marketForCountry(country: string | null | undefined): MarketCode {
  const c = (country ?? '').trim().toUpperCase();
  return isMarket(c) ? c : 'ZA';
}

/** Time zones in our countries, for a first guess before sign-in. */
function guessFromTimeZone(): MarketCode | null {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    if (tz === 'Africa/Johannesburg') return 'ZA';
    if (tz === 'Europe/Berlin' || tz === 'Europe/Busingen') return 'DE';
    if (
      /^America\/(Toronto|Montreal|Vancouver|Edmonton|Winnipeg|Regina|Halifax|St_Johns|Moncton|Glace_Bay|Goose_Bay|Whitehorse|Yellowknife|Iqaluit|Dawson_Creek|Creston|Fort_Nelson|Swift_Current|Rankin_Inlet|Resolute|Cambridge_Bay|Inuvik|Atikokan|Blanc-Sablon)$/.test(tz)
    ) {
      return 'CA';
    }
    if (
      /^America\/(New_York|Chicago|Denver|Phoenix|Los_Angeles|Anchorage|Juneau|Sitka|Metlakatla|Yakutat|Nome|Adak|Boise|Detroit|Menominee|Indiana\/.+|Kentucky\/.+|North_Dakota\/.+)$/.test(tz) ||
      tz === 'Pacific/Honolulu'
    ) {
      return 'US';
    }
  } catch {
    // ignore
  }
  return null;
}

const TEST_OVERRIDE: boolean =
  MARKET_SWITCH_ENABLED && typeof window !== 'undefined' && isMarket(read(MARKET_KEY));

function readMarket(): MarketCode {
  if (typeof window === 'undefined') return 'ZA';
  if (TEST_OVERRIDE) return read(MARKET_KEY) as MarketCode;
  const saved = read(ACCOUNT_MARKET_KEY);
  if (isMarket(saved)) return saved;
  return guessFromTimeZone() ?? 'ZA';
}

const CURRENT_MARKET: MarketCode = readMarket();

function readLang(): AppLang {
  const langs = MARKETS[CURRENT_MARKET].langs as string[];
  if (typeof window === 'undefined') return langs[0] as AppLang;
  const picks = [
    TEST_OVERRIDE ? read(LANG_KEY) : null,
    read(ACCOUNT_LANG_KEY),
    // The phone's own language, if this country offers it and it is the
    // local one (French in Canada). An English phone in Germany still starts
    // in German; the language picker switches it.
    (() => {
      const p = (typeof navigator !== 'undefined' ? navigator.language : '').slice(0, 2).toLowerCase();
      return p === 'en' ? null : p;
    })(),
  ];
  const hit = picks.find((p) => p && langs.includes(p));
  return (hit ?? langs[0]) as AppLang;
}

const CURRENT_LANG: AppLang = readLang();

/** True when the test switch is showing another country on this device. */
export function isTestOverride(): boolean {
  return TEST_OVERRIDE;
}

/**
 * Keep this device in step with the signed-in person's country. Reloads once
 * when it changes (for example someone from Germany signing in on a phone
 * that last showed South Africa). Does nothing while the test switch is on.
 */
export function syncAccountMarket(country: string | null | undefined): void {
  if (typeof window === 'undefined') return;
  const market = marketForCountry(country);
  const before = read(ACCOUNT_MARKET_KEY);
  if (before !== market) {
    write(ACCOUNT_MARKET_KEY, market);
    if (before && isMarket(before)) write(ACCOUNT_LANG_KEY, null);
  }
  if (!TEST_OVERRIDE && market !== CURRENT_MARKET) window.location.reload();
}

/** The sign-in page's country choice (before there is an account). */
export function chooseCountry(code: MarketCode, lang?: AppLang): void {
  write(ACCOUNT_MARKET_KEY, code);
  write(ACCOUNT_LANG_KEY, lang ?? null);
  if (TEST_OVERRIDE) write(MARKET_KEY, null);
  window.location.reload();
}

/** The person's own language choice (Canada and Germany offer two). */
export function chooseLanguage(lang: AppLang): void {
  write(ACCOUNT_LANG_KEY, lang);
  if (TEST_OVERRIDE) write(LANG_KEY, lang);
  window.location.reload();
}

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

/** Test copy: stop overriding and show this account's own country again. */
export function clearTestMarket(): void {
  write(MARKET_KEY, null);
  write(LANG_KEY, null);
  window.location.reload();
}

export function setLang(lang: AppLang): void {
  // With a test country picked, the language belongs to that test view;
  // otherwise it is the person's own language choice.
  write(TEST_OVERRIDE ? LANG_KEY : ACCOUNT_LANG_KEY, lang);
  window.location.reload();
}

/**
 * Which consent wording a person agreed to, saved on their account. South
 * Africa keeps its POPIA version; the other countries have their own, so
 * moving country shows that country's consent screen once.
 */
export function consentVersionFor(market: MarketCode, zaVersion: string): string {
  return market === 'ZA' ? zaVersion : `${market}-2026-12-1`;
}

/**
 * Consent while the test switch shows another country is kept on this device only, so trying the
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

import { supabase } from '@/lib/supabase';

/**
 * Sends app errors to our own problem list (the Maintenance tab in Insight).
 *
 * Privacy: before anything leaves the phone, emails, tokens, ids, money
 * amounts and long numbers are replaced with placeholders. The database
 * scrubs the text again, so a slip here is caught there too.
 * Nothing here ever stops the app: every failure is swallowed.
 */

const APP_VERSION = (import.meta.env.VITE_APP_VERSION as string | undefined) ?? '0.1.0';
const MAX_PER_SESSION = 20;
const seen = new Set<string>();
let sent = 0;
let installed = false;

export function scrub(text: string, max = 2000): string {
  return text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/(Bearer\s+)?eyJ[A-Za-z0-9_-]{8,}(\.[A-Za-z0-9_-]+)*/g, '[token]')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '[id]')
    .replace(/(\b(R|ZAR|USD|EUR|CAD|GBP)\s?|[$€£]\s?)-?\d[\d,. ]*/g, '[amount] ')
    .replace(/\d{1,3}([ ,]\d{3})+([.,]\d{1,2})?/g, '[amount]')
    .replace(/\b\d+[.,]\d{2}\b/g, '[amount]')
    .replace(/\+?\d[\d -]{7,}\d/g, '[number]')
    .slice(0, max);
}

export function currentPage(): string {
  return window.location.pathname;
}

export function deviceLabel(): string {
  const ua = navigator.userAgent;
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android'
    : /Mac OS/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Other';
  const browser = /Edg\//.test(ua) ? 'Edge' : /CriOS|Chrome\//.test(ua) ? 'Chrome'
    : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Other';
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches ? ' app' : '';
  return `${os} ${browser}${standalone}`;
}

export function appVersion(): string {
  return APP_VERSION;
}

export function reportError(title: string, detail?: string, source: 'app' | 'server' = 'app') {
  try {
    const clean = scrub(String(title || 'Unknown error'), 300).trim();
    if (!clean) return;
    const key = `${source}|${clean}|${currentPage()}`;
    if (seen.has(key) || sent >= MAX_PER_SESSION) return;
    seen.add(key);
    sent += 1;
    void supabase
      .rpc('ops_log_error', {
        p_title: clean,
        p_detail: detail ? scrub(detail) : null,
        p_page: currentPage(),
        p_version: APP_VERSION,
        p_device: deviceLabel(),
        p_source: source,
      })
      .then(() => undefined, () => undefined);
  } catch {
    /* never let error reporting break the app */
  }
}

export function reportException(err: unknown, where?: string) {
  const e = err instanceof Error ? err : new Error(typeof err === 'string' ? err : 'Unknown error');
  const title = `${e.name && e.name !== 'Error' ? e.name + ': ' : ''}${e.message || 'Unknown error'}`;
  const stack = [where, e.stack].filter(Boolean).join('\n');
  reportError(title, stack);
}

// Browser noise we can't fix and shouldn't count.
const IGNORE = [/ResizeObserver loop/i, /^Script error\.?$/i, /Load failed$/i, /NetworkError when attempting/i, /Failed to fetch$/i];

// Vercel's speed-measuring script. It is not our code, it can't be fixed here,
// and it breaks on very old browsers without affecting the app.
const NOT_OURS = /\/_vercel\//;

export function isOutsideScript(err: unknown, filename?: string): boolean {
  if (filename) return NOT_OURS.test(filename);
  return err instanceof Error && NOT_OURS.test((err.stack ?? '').split('\n').slice(0, 3).join('\n'));
}

export function installErrorReporter() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('error', (ev) => {
    const msg = ev.message || (ev.error as Error | undefined)?.message || '';
    if (IGNORE.some((r) => r.test(msg))) return;
    if (isOutsideScript(ev.error, ev.filename)) return;
    reportException(ev.error ?? msg, ev.filename ? `${ev.filename}:${ev.lineno}:${ev.colno}` : undefined);
  });
  window.addEventListener('unhandledrejection', (ev) => {
    const reason = ev.reason as unknown;
    const msg = reason instanceof Error ? reason.message : String(reason ?? '');
    if (IGNORE.some((r) => r.test(msg))) return;
    if (isOutsideScript(reason)) return;
    reportException(reason, 'Unhandled promise');
  });
}

/**
 * Wraps fetch for the Supabase client: when the server answers with an
 * error (5xx, or 400 from the database/functions), log it as a server problem.
 * Our own reporting calls are skipped so a broken report can't loop.
 */
export function trackingFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const p = fetch(input, init);
  p.then((res) => {
    try {
      if (res.ok) return;
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      const path = url.pathname;
      if (/\/rpc\/ops_/.test(path)) return;
      const isDb = path.startsWith('/rest/v1/');
      const isFn = path.startsWith('/functions/v1/');
      if (!isDb && !isFn) return;
      if (res.status < 500 && !(res.status === 400 && (isDb || isFn))) return;
      const name = path
        .replace(/^\/rest\/v1\/(rpc\/)?/, '')
        .replace(/^\/functions\/v1\//, '')
        .split('/')[0];
      const what = isFn ? `Server function ${name}` : path.includes('/rpc/') ? `Database call ${name}` : `Database table ${name}`;
      const method = (init?.method || 'GET').toUpperCase();
      res.clone().text().then(
        (body) => reportError(`${what} failed (${res.status})`, `${method} ${path}\n${body.slice(0, 600)}`, 'server'),
        () => reportError(`${what} failed (${res.status})`, `${method} ${path}`, 'server'),
      );
    } catch {
      /* ignore */
    }
  }, () => undefined);
  return p;
}

import type React from 'react';
import { syncSummary } from '@/lib/bank-sync-summary';
import { getMarketInfo, isSouthAfrica, formatDay, MARKET_SWITCH_ENABLED, getMarket, getLang } from '@/lib/market';
import { t } from '@/i18n/app';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { ok, reportWriteFailure } from '@/lib/db';
import { useAuth } from '@/contexts/AuthContext';
import { useMode } from '@/contexts/ModeContext';
import { useUserSettings } from '@/hooks/useUserSettings';
import { formatCurrency, formatTotals } from '@/lib/format';
import {
  parseBankStatementCsv,
  type ParsedTransaction,
} from '@/lib/csv-import';
import { useCategories } from '@/hooks/useCategories';
import {
  useLinkedAccounts,
  type LinkedAccount,
} from '@/hooks/useLinkedAccounts';
import { LinkBankAccountFlow } from '@/components/LinkBankAccountFlow';
import { SaBankLinkDialog, SaBankSyncDialog } from '@/components/SaBankLinkDialog';
import { SA_LINK_BANKS, banklinkIdOf, callBanklink, type SaBankId, type SaBankLink } from '@/lib/banklink';

// ==========================================================================
// Ported from vanilla dashboard.html (#page-bank, line 1165) and js/app.js
// bank connection flows (loadLinkedAccounts, renderBankCards). Plaid and
// Salt Edge were never wired to working server-side pieces and have been
// removed — Stitch (South Africa) is the only live connection provider.
// Business-card linking (Stitch region picker, manual SA form, "is this a
// business card" checkbox) lives in LinkBankAccountFlow.tsx and is only
// rendered from the Trips tab now — regular Bank page users never travel
// for work and shouldn't see that option here.
// ==========================================================================

// ==========================================================================
// Bank connection kill switch.
//
// FALSE because no provider is actually wired up end to end. The connect
// flow calls the `stitch-link-initiate` edge function, and that function has
// never been deployed to the live project — the only stitch functions that
// exist there are the older `stitch-link-token` / `stitch-exchange-token`
// pair, which nothing in this codebase calls. `stitch-oauth-callback` and
// `stitch-sync-transactions` are undeployed too, so even a successful link
// would never sync. "Add Account" → region picker → South Africa therefore
// ended in an error alert every single time. Bank linking is the feature
// people judge a finance app on, so the page now says "coming soon" instead
// of failing at the last step.
//
// Flip back to true when ALL of these hold:
//   1. stitch-link-initiate, stitch-oauth-callback and
//      stitch-sync-transactions are deployed to the live Supabase project.
//   2. Stitch Connect credentials are configured on them and the OAuth
//      callback redirect is registered for the production domain.
//   3. A real account can be linked end to end and lands in linked_accounts
//      with provider = 'stitch'.
//
// Flipping it is the only change needed: the connect copy, the provider
// strip and LinkBankAccountFlow are all still here, untouched. Note this
// gate covers the Bank page only — the Trips tab renders its own
// LinkBankAccountFlow for business cards.
// ==========================================================================
const BANK_CONNECT_LIVE = false;

// Test copy only: South Africa links through Banklink, the USA and Canada
// through Plaid and Germany through Salt Edge, against each provider's free
// pretend banks. The live app keeps the switch above.
function bankConnectEnabled(): boolean {
  return BANK_CONNECT_LIVE || MARKET_SWITCH_ENABLED;
}

// Which provider fetches an account's transactions.
// Each linked bank's card in that bank's own colour, so people can tell
// accounts apart at a glance. Uses the colour the bank link gives us; for a
// bank without one, a steady colour picked from its name. Typed-in accounts
// keep the normal look.
function bankCardStyle(acc: LinkedAccount, isManual: boolean): React.CSSProperties {
  if (isManual) return {};
  const base = /^#[0-9a-fA-F]{6}$/.test(acc.brand_color || '') ? acc.brand_color! : colourFromName(acc.institution_name || '');
  return { background: `linear-gradient(135deg, ${base}, ${shade(base, -0.45)})` };
}

function colourFromName(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return hslToHex(h % 360, 55, 38);
}

function hslToHex(h: number, s: number, l: number): string {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(v * (1 + amount))));
  const r = ch((n >> 16) & 255), g = ch((n >> 8) & 255), b = ch(n & 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

function bankInitials(name?: string | null): string {
  const words = (name || 'Bank').replace(/\(.*?\)/g, '').trim().split(/\s+/).filter(Boolean);
  return (words.slice(0, 2).map((w) => w[0]).join('') || 'B').toUpperCase();
}

function providerFor(acc: LinkedAccount): 'plaid' | 'saltedge' | 'banklink' | 'stitch' {
  if (banklinkIdOf(acc.plaid_access_token)) return 'banklink';
  if ((acc.account_id || '').startsWith('se:')) return 'saltedge';
  if ((acc.plaid_access_token || '').startsWith('plaid:')) return 'plaid';
  if (getMarket() === 'US' || getMarket() === 'CA') return 'plaid';
  return 'stitch';
}

const PROVIDER_STRIP = [
  'Stitch',
  'Mono',
  'Belvo',
  'Basiq',
  'Setu',
  'Lean',
  'Brankas',
  'Moneytree',
];

// =============================================================================
// Main component
// =============================================================================
export default function BankPage() {
  const { user } = useAuth();
  const { mode } = useMode();
  const { currency } = useUserSettings();
  const {
    accounts: linkedAccounts,
    loading,
    primaryAccount,
    totalsByCurrency,
    setPrimary,
    refresh: loadLinkedAccounts,
  } = useLinkedAccounts();

  const fmt = useCallback(
    (n: number) => formatCurrency(n, currency),
    [currency]
  );

  // Stitch accounts sync automatically on a schedule (cron-driven, see
  // supabase/functions/stitch-sync-transactions) — there's no safe
  // client-invokable "sync now" action since that function is protected by
  // a server-only shared secret, not a user JWT. Manual/legacy accounts
  // still get the balance-entry "Update" flow below.
  const [syncing, setSyncing] = useState(false);
  const [firing, setFiring] = useState(false);
  const BANK_CONNECT_ENABLED = bankConnectEnabled();

  const runSync = useCallback(
    async (provider: 'plaid' | 'saltedge', connectionId?: string) => {
      setSyncing(true);
      try {
        const fn = provider === 'plaid' ? 'bank-plaid' : 'bank-saltedge';
        const { data, error } = await supabase.functions.invoke(fn, {
          body: { action: 'sync', mode, connection_id: connectionId },
        });
        if (error || data?.error) {
          alert(t('Could not sync: ') + (data?.error || error?.message || t('Please try again.')));
          return;
        }
        await loadLinkedAccounts();
        if (data?.link_failed) {
          alert(t('The bank link did not finish. Please try again.'));
          return;
        }
        alert(syncSummary(data));
      } finally {
        setSyncing(false);
      }
    },
    [mode, loadLinkedAccounts]
  );

  // South African banks (Banklink): when each was last updated, and whether
  // one needs a new sign-in. Also picks up a sign-in finished in another tab.
  const [saLinks, setSaLinks] = useState<SaBankLink[]>([]);
  const [saSync, setSaSync] = useState<{ linkId: string; name: string } | null>(null);
  const [saAgain, setSaAgain] = useState<{ linkId: string; bank: SaBankId } | null>(null);
  const loadSaLinks = useCallback(async () => {
    if (!MARKET_SWITCH_ENABLED || !isSouthAfrica()) return;
    try {
      let { links } = await callBanklink({ action: 'links' });
      if (links.some((l: SaBankLink) => l.waiting)) {
        const picked = await callBanklink({ action: 'status' });
        if (picked.links?.some((l: { state: string }) => l.state === 'linked')) await loadLinkedAccounts();
        ({ links } = await callBanklink({ action: 'links' }));
      }
      setSaLinks(links);
    } catch {
      // The cards still work without the "last updated" line.
    }
  }, [loadLinkedAccounts]);
  useEffect(() => {
    void loadSaLinks();
  }, [loadSaLinks]);
  const refreshSa = useCallback(() => {
    void loadLinkedAccounts();
    void callBanklink({ action: 'links' }).then((d) => setSaLinks(d.links), () => {});
  }, [loadLinkedAccounts]);

  const handleSync = async (acc: LinkedAccount) => {
    const provider = providerFor(acc);
    if (provider === 'banklink') {
      setSaSync({ linkId: banklinkIdOf(acc.plaid_access_token)!, name: acc.institution_name || t('Bank') });
      return;
    }
    if (provider === 'stitch') {
      alert(t("Stitch accounts sync automatically every 15–30 minutes."));
      return;
    }
    await runSync(provider);
  };

  // Back from Salt Edge's bank page: fetch the new accounts and payments.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!params.get('saltedge')) return;
    const failed = params.get('error_class');
    const connectionId = params.get('connection_id') || undefined;
    window.history.replaceState({}, '', window.location.pathname);
    if (failed) {
      alert(t('The bank link did not finish. Please try again.'));
      return;
    }
    runSync('saltedge', connectionId);
  }, [runSync]);

  const handleUpdateBalance = async (acc: LinkedAccount) => {
    if (!user) return;
    const newBalance = prompt('Enter updated balance:');
    if (newBalance === null || isNaN(parseFloat(newBalance))) return;
    // Silently failed before: a rejected update still refreshed the cards,
    // so the balance snapped back to the old figure with no explanation.
    const updated = await ok(
      supabase
        .from('linked_accounts')
        .update({
          balance_current: parseFloat(newBalance),
          balance_available: parseFloat(newBalance),
          last_synced: new Date().toISOString(),
        })
        .eq('id', acc.id)
        .eq('user_id', user.id),
      'update this balance',
    );
    if (!updated) return;
    await loadLinkedAccounts();
  };

  const handleRemove = async (acc: LinkedAccount) => {
    if (!user) return;
    if (!confirm(t("Remove this account? Transaction history will be kept."))) return;
    // Silently failed before: the delete discarded both its error and its
    // result, so a blocked removal left the account linked while the card
    // disappeared until the next visit. .select() returns the rows actually
    // deleted — none means nothing went.
    const { data, error } = await supabase
      .from('linked_accounts')
      .delete()
      .eq('id', acc.id)
      .eq('user_id', user.id)
      .select('id');
    if (error) {
      reportWriteFailure('remove this account', error.message);
      return;
    }
    if (!data || data.length === 0) {
      reportWriteFailure(
        'remove this account',
        'no matching account was removed. It may already have been unlinked.',
      );
      await loadLinkedAccounts();
      return;
    }
    // Last account of a Plaid bank gone: stop that bank's access and delete
    // its private key. Safe to call every time; it only acts on banks with
    // no accounts left.
    if (providerFor(acc) === 'plaid') {
      void supabase.functions.invoke('bank-plaid', { body: { action: 'forget' } });
    }
    if (providerFor(acc) === 'banklink') {
      void callBanklink({ action: 'forget' }).then(loadSaLinks, () => {});
    }
    await loadLinkedAccounts();
  };

  const hasAccounts = linkedAccounts.length > 0;

  // ===========================================================================
  // CSV bank statement import (manual "auto-import" while Stitch is pending)
  // ===========================================================================
  const csvInputRef = useRef<HTMLInputElement | null>(null);
  // 'business' = a company credit card statement — every imported row is
  // pre-marked business_expense:true (no per-row review popup, since
  // choosing this import type already answers the question for the whole
  // batch); still auto-tags to a trip by date normally. Personal/Family only.
  const [csvImportKind, setCsvImportKind] = useState<'personal' | 'business'>('personal');
  const [csvFileName, setCsvFileName] = useState<string>('');
  const [csvPreview, setCsvPreview] = useState<ParsedTransaction[]>([]);
  const [csvSkipped, setCsvSkipped] = useState(0);
  const [csvError, setCsvError] = useState<string | null>(null);
  const [csvImporting, setCsvImporting] = useState(false);
  const [csvProgress, setCsvProgress] = useState(0);
  const [csvSuccess, setCsvSuccess] = useState<number | null>(null);
  const [csvFailedRows, setCsvFailedRows] = useState<
    Array<{ row: number; description: string; error: string }>
  >([]);

  // Same list the rest of the app offers, so a category you made yourself is
  // selectable while correcting rows in the import preview. Keyed on the
  // current mode exactly as categoryOptionsForMode(mode) was.
  const { categories: csvCategoryOptions } = useCategories();

  const csvTotalAmount = useMemo(
    () => csvPreview.reduce((sum, t) => sum + t.amount, 0),
    [csvPreview]
  );

  const resetCsvState = () => {
    setCsvPreview([]);
    setCsvSkipped(0);
    setCsvError(null);
    setCsvSuccess(null);
    setCsvFailedRows([]);
    setCsvProgress(0);
    setCsvFileName('');
    if (csvInputRef.current) csvInputRef.current.value = '';
  };

  const handleCsvFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvError(null);
    setCsvSuccess(null);
    setCsvFailedRows([]);
    setCsvFileName(file.name);
    try {
      const text = await file.text();
      const result = parseBankStatementCsv(text, mode);
      if (result.transactions.length === 0) {
        setCsvPreview([]);
        setCsvSkipped(result.skippedCount);
        setCsvError(
          t("No expense rows found. Make sure the file has Date, Description, and Amount/Debit columns.")
        );
        return;
      }
      setCsvPreview(result.transactions);
      setCsvSkipped(result.skippedCount);
    } catch (err) {
      setCsvError(t("Could not read file: ") + (err as Error).message);
    }
  };

  const updatePreviewCategory = (index: number, category: string) => {
    setCsvPreview((prev) =>
      prev.map((t, i) => (i === index ? { ...t, category } : t))
    );
  };

  const removePreviewRow = (index: number) => {
    setCsvPreview((prev) => prev.filter((_, i) => i !== index));
  };

  const handleCsvImport = async () => {
    if (!user || csvPreview.length === 0) return;
    setCsvImporting(true);
    setCsvProgress(0);
    setCsvSuccess(null);
    setCsvFailedRows([]);

    const failed: Array<{ row: number; description: string; error: string }> = [];
    let successCount = 0;

    const isBusinessImport = csvImportKind === 'business' && mode !== 'business';
    for (let i = 0; i < csvPreview.length; i++) {
      const tx = csvPreview[i];
      const { error } = await supabase.from('expenses').insert({
        user_id: user.id,
        account_mode: mode,
        category: tx.category,
        description: tx.description,
        amount: tx.amount,
        date: tx.date,
        recurring: 'no',
        ...(isBusinessImport ? { business_expense: true } : {}),
      });
      if (error) {
        failed.push({
          row: i + 1,
          description: tx.description,
          error: error.message,
        });
      } else {
        successCount++;
      }
      setCsvProgress(i + 1);
    }

    setCsvImporting(false);
    setCsvSuccess(successCount);
    setCsvFailedRows(failed);
  };

  // =============================================================================
  // Render
  // =============================================================================
  return (
    <section className="page active" id="page-bank">
      <div className="page-header">
        <div>
          <h1>
            {t('Bank Connect')} <span className="beta-tag">{t('Beta')}</span>
          </h1>
          <p className="page-subtitle">
            {BANK_CONNECT_ENABLED
              ? isSouthAfrica()
                ? t('Link your bank, then press Sync to bring in new payments')
                : t('Link your bank for automatic expense tracking')
              : t('Add an account manually or import a CSV statement — automatic bank links are coming soon')}
          </p>
        </div>
        <div className="header-actions">
          {/* No provider is wired while BANK_CONNECT_ENABLED is false, so the
              "Add Account" picker is hidden via a prop rather than CSS —
              "Add Manually" and CSV import are real and stay available. */}
          <LinkBankAccountFlow
            mode={mode}
            isBusinessCard={false}
            onLinked={refreshSa}
            country={getMarket()}
            language={getLang()}
            showConnect={BANK_CONNECT_ENABLED}
          />
          {MARKET_SWITCH_ENABLED && linkedAccounts.some((a) => providerFor(a) === 'plaid') && (
            // Test copy only: make Plaid's fake bank send its "new payments"
            // message, to test instant updates and the phone alert.
            <button
              className="btn btn-secondary"
              disabled={firing}
              onClick={async () => {
                setFiring(true);
                try {
                  const { data, error } = await supabase.functions.invoke('bank-plaid', {
                    body: { action: 'sandbox_fire' },
                  });
                  alert(
                    error || data?.error
                      ? t('Could not send the test update: ') + (data?.error || error?.message)
                      : t('Test update sent. New payments should appear in a few seconds.')
                  );
                } finally {
                  setFiring(false);
                }
              }}
            >
              {firing ? t('Sending...') : t('Test: bank update')}
            </button>
          )}
        </div>
      </div>

      {/* Persistent "not live yet" notice.
          The fuller explanation lives in the empty state below, but that only
          renders when the user has no accounts — so anyone who already added
          one manually (common in Personal mode) never saw it, and had no way
          to know automatic linking isn't available. Shown in every mode. */}
      {!BANK_CONNECT_ENABLED && hasAccounts && (
        <div className="bank-coming-soon-note" role="status">
          <strong>{t('Automatic bank connections aren’t live yet.')}</strong>{' '}
          {t('We’re still working through provider approvals. For now, add accounts manually or import a CSV statement from your bank — both work fully.')}
        </div>
      )}

      {saSync && (
        <SaBankSyncDialog
          linkId={saSync.linkId}
          bankName={saSync.name}
          onClose={() => setSaSync(null)}
          onSynced={refreshSa}
          onSignIn={() => {
            const l = saLinks.find((x) => x.id === saSync.linkId);
            setSaSync(null);
            if (l) setSaAgain({ linkId: l.id, bank: l.bank });
          }}
        />
      )}
      {saAgain && (
        <SaBankLinkDialog mode={mode} again={saAgain} onClose={() => setSaAgain(null)} onLinked={refreshSa} />
      )}

      {/* Total Balance Banner */}
      {hasAccounts && (
        <div className="bank-balance-banner" id="bankBalanceBanner">
          <div className="balance-label">{t("Total Balance")}</div>
          <div className="balance-amount" id="totalBankBalance">
            {formatTotals(totalsByCurrency, currency)}
          </div>
          <div className="balance-sub" id="bankAccountCount">
            {linkedAccounts.length}{' '}{t("account")}
            {linkedAccounts.length !== 1 ? 's' : ''}{' '}{t("linked")}
            {primaryAccount && (
              <span style={{ marginLeft: 8, color: '#10b981' }}>
                {t("· Main:")}{' '}{primaryAccount.institution_name} ****{primaryAccount.mask}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Bank Cards Grid */}
      <div className="bank-cards-grid" id="bankCardsGrid">
        {linkedAccounts.map((acc) => {
          let cardType = 'checking';
          if (acc.account_subtype === 'savings') cardType = 'savings-card';
          else if (
            acc.account_subtype === 'credit card' ||
            acc.account_type === 'credit'
          )
            cardType = 'credit';

          const mask = acc.mask || '****';
          const dots = `\u2022\u2022\u2022\u2022  \u2022\u2022\u2022\u2022  \u2022\u2022\u2022\u2022  ${mask}`;
          // Typed-in accounts get "Update"; linked bank accounts get "Sync".
          const isManual =
            acc.plaid_access_token === 'manual' || (acc.account_id || '').startsWith('manual-');

          const isPrimary = acc.is_primary === true;
          const saLink = saLinks.find((l) => l.id === banklinkIdOf(acc.plaid_access_token));

          return (
            <div
              className={'bank-card ' + cardType}
              key={acc.id}
              style={{ ...bankCardStyle(acc, isManual), ...(isPrimary ? { border: '2px solid #10b981' } : {}) }}
            >
              <div className="bank-card-top">
                <span className="bank-card-institution">
                  {!isManual && (
                    acc.logo && /^data:image\//.test(acc.logo) ? (
                      <img className="bank-card-logo" src={acc.logo} alt="" />
                    ) : (
                      <span className="bank-card-logo bank-card-initials" aria-hidden="true">
                        {bankInitials(acc.institution_name)}
                      </span>
                    )
                  )}
                  {acc.institution_name || t("Bank")}
                  {isPrimary && (
                    <span
                      style={{
                        marginLeft: 8,
                        fontSize: '0.65rem',
                        fontWeight: 700,
                        background: 'rgba(16,185,129,0.2)',
                        color: '#10b981',
                        padding: '2px 8px',
                        borderRadius: 6,
                        verticalAlign: 'middle',
                      }}
                    >
                      {t("★ Main")}
                    </span>
                  )}
                </span>
                <span className="bank-card-type">{acc.account_subtype}</span>
              </div>
              <div className="bank-card-number">{dots}</div>
              {saLink && (
                <div className="bank-card-updated">
                  {saLink.status === 'needs_login'
                    ? t('Not updating: your bank needs you to sign in again')
                    : saLink.last_day
                      ? t('Updated {day}', { day: formatDay(saLink.last_day) })
                      : t('Not updated yet')}
                </div>
              )}
              <div className="bank-card-bottom">
                <div>
                  <div className="bank-card-balance-label">
                    {acc.account_type === 'credit' ? t("Balance Owed") : t("Available")}
                  </div>
                  <div className="bank-card-balance">
                    {formatCurrency(acc.balance_current || 0, acc.currency_code || currency)}
                  </div>
                </div>
                <div className="bank-card-actions">
                  {saLink?.status === 'needs_login' && (
                    <button className="btn-sync" onClick={() => setSaAgain({ linkId: saLink.id, bank: saLink.bank })}>
                      {t('Sign in again')}
                    </button>
                  )}
                  {isManual ? (
                    <button
                      className="btn-update-balance"
                      data-id={acc.id}
                      onClick={() => handleUpdateBalance(acc)}
                    >
                      {t("Update")}
                    </button>
                  ) : (
                    <button
                      className="btn-sync"
                      data-id={acc.id}
                      onClick={() => handleSync(acc)}
                      disabled={syncing}
                    >
                      {t("Sync")}
                    </button>
                  )}
                  {!isPrimary && (
                    <button
                      className="btn-set-primary"
                      onClick={() => setPrimary(acc.id)}
                    >
                      {t("★ Set Main")}
                    </button>
                  )}
                  <button
                    className="btn-remove"
                    data-id={acc.id}
                    onClick={() => handleRemove(acc)}
                  >
                    {t("Remove")}
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Empty state / How it works */}
      {!hasAccounts && !loading && (
        <div id="bankEmptyState" className="bank-connect-grid">
          <div className="chart-card full-width bank-hero-card">
            <div className="bank-hero">
              <svg
                viewBox="0 0 24 24"
                width="56"
                height="56"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                opacity="0.6"
              >
                <path d="M3 21h18M3 10h18M5 6l7-3 7 3M4 10v11m16-11v11M8 14v3m4-3v3m4-3v3" />
              </svg>
              {BANK_CONNECT_ENABLED ? (
                <>
                  <h3>{t("Connect Your Bank Account")}</h3>
                  <p>
                    {isSouthAfrica()
                      ? t("Link your bank so you don't have to type in your spending. Works with FNB, Standard Bank, Nedbank and Capitec.")
                      : t("Link your bank so your card payments come in by themselves. Available for banks in the USA, Canada and Germany.")}
                  </p>
                </>
              ) : (
                <>
                  <h3>
                    {t('Connect Your Bank Account')}{' '}
                    <span className="beta-tag">{t('Coming Soon')}</span>
                  </h3>
                  <p>
                    {isSouthAfrica()
                      ? t('Automatic bank connections are not available yet. We are still working through provider approvals, and we would rather say so here than send you to a bank login that cannot finish.')
                      : t('Automatic bank connections for {country} will come through {provider}. They are not set up yet, so there is no bank login to try.', {
                          country: t(getMarketInfo().name),
                          provider: getMarketInfo().bankProvider,
                        })}
                  </p>
                  <p>
                    {t('What works today: Add Manually at the top of this page to add an account and keep its balance up to date, or Import CSV Bank Statement below to bring in transactions from your bank’s own download.')}
                  </p>
                </>
              )}
            </div>
            {!BANK_CONNECT_ENABLED && (
              <p
                style={{
                  textAlign: 'center',
                  fontSize: '0.7rem',
                  textTransform: 'uppercase',
                  letterSpacing: 1,
                  opacity: 0.4,
                  margin: '20px 0 -12px',
                }}
              >
                {t('Providers we plan to support')}
              </p>
            )}
            <div className="bank-providers-strip">
              {(isSouthAfrica() ? (BANK_CONNECT_ENABLED ? SA_LINK_BANKS.map((b) => b.name) : PROVIDER_STRIP) : [getMarketInfo().bankProvider]).map((p) => (
                <span key={p}>{p}</span>
              ))}
            </div>
          </div>

          <div className="chart-card full-width bank-info-card">
            <h3>{BANK_CONNECT_ENABLED ? t('How It Works') : t('How It Will Work')}</h3>
            {!BANK_CONNECT_ENABLED && (
              <p style={{ fontSize: '0.85rem', opacity: 0.55, margin: '4px 0 0' }}>
                {t('Linking will take three steps once connections are switched on. None of it is live yet.')}
              </p>
            )}
            <div className="bank-steps">
              <div className="bank-step">
                <div className="bank-step-num">1</div>
                <div>
                  <strong>{isSouthAfrica() ? t('Choose your bank') : t('Choose Region')}</strong>
                  <p>{isSouthAfrica() ? t('Press Add Account and pick your bank') : t('Select your region to connect with the right banking provider')}</p>
                </div>
              </div>
              <div className="bank-step">
                <div className="bank-step-num">2</div>
                <div>
                  <strong>{t('Link Your Bank')}</strong>
                  <p>{t('Securely log in to your bank through an encrypted portal')}</p>
                </div>
              </div>
              <div className="bank-step">
                <div className="bank-step-num">3</div>
                <div>
                  <strong>{t('Payments Come In')}</strong>
                  <p>{t('Payments made after you link are added to your expenses. Older ones wait for you to check them first.')}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          CSV bank statement import section — manual "auto-import" for SA
          while we wait on Stitch Connect API approval.
          ===================================================================== */}
      <div
        className="chart-card full-width"
        id="csvImportCard"
        style={{ marginTop: 24 }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
            marginBottom: 12,
          }}
        >
          <div>
            <h3 style={{ margin: 0 }}>
              {t('Import CSV Bank Statement')}{' '}
              <span className="beta-tag">{t('Beta')}</span>
            </h3>
            <p
              style={{
                margin: '4px 0 0',
                fontSize: '0.85rem',
                opacity: 0.6,
              }}
            >
              {isSouthAfrica()
                ? t("Upload a CSV from FNB, Capitec, Standard Bank, Absa, Nedbank, TymeBank or Bidvest. We auto-detect columns and categorize each transaction.")
                : t('Upload a CSV statement from your bank. We auto-detect columns and categorize each transaction.')}
            </p>
            {mode !== 'business' && (
              <div className="csv-import-kind-toggle">
                <button
                  type="button"
                  className={csvImportKind === 'personal' ? 'active' : ''}
                  onClick={() => setCsvImportKind('personal')}
                >
                  {t('My Own Statement')}
                </button>
                <button
                  type="button"
                  className={csvImportKind === 'business' ? 'active' : ''}
                  onClick={() => setCsvImportKind('business')}
                >
                  {t('Business Credit Card Statement')}
                </button>
              </div>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              ref={csvInputRef}
              type="file"
              accept=".csv,text/csv"
              onChange={handleCsvFile}
              style={{ display: 'none' }}
              id="csvFileInput"
            />
            <button
              type="button"
              className="btn-primary btn-sm"
              onClick={() => csvInputRef.current?.click()}
              disabled={csvImporting}
            >
              {csvPreview.length > 0 ? t("Choose Different File") : t("Choose CSV File")}
            </button>
            {(csvPreview.length > 0 || csvError || csvSuccess !== null) && (
              <button
                type="button"
                className="btn-sm"
                onClick={resetCsvState}
                disabled={csvImporting}
                style={{
                  background: 'transparent',
                  border: '1px solid currentColor',
                  opacity: 0.6,
                  borderRadius: 6,
                  padding: '6px 12px',
                }}
              >
                {t("Clear")}
              </button>
            )}
          </div>
        </div>

        {csvFileName && (
          <p style={{ fontSize: '0.8rem', opacity: 0.6, marginBottom: 8 }}>
            {t("File:")}{' '}<strong>{csvFileName}</strong>
            {csvSkipped > 0 && (
              <>
                {' — '}
                {csvSkipped}{' '}{t("row")}{csvSkipped !== 1 ? 's' : ''}{' '}{t("skipped (credits, empty, or zero-amount)")}
              </>
            )}
          </p>
        )}

        {csvError && (
          <div
            className="alert"
            style={{
              background: 'rgba(239, 68, 68, 0.1)',
              border: '1px solid rgba(239, 68, 68, 0.3)',
              color: '#ef4444',
              padding: 12,
              borderRadius: 8,
              fontSize: '0.85rem',
              marginBottom: 12,
            }}
          >
            {csvError}
          </div>
        )}

        {csvSuccess !== null && (
          <div
            className="alert"
            style={{
              background: 'rgba(16, 185, 129, 0.1)',
              border: '1px solid rgba(16, 185, 129, 0.3)',
              color: '#10b981',
              padding: 12,
              borderRadius: 8,
              fontSize: '0.9rem',
              marginBottom: 12,
            }}
          >
            <strong>
              {t("Imported")}{' '}{csvSuccess}{' '}{t("transaction")}{csvSuccess !== 1 ? 's' : ''}.
            </strong>{' '}
            <Link to="/dashboard/expenses" className="btn-link">
              {t("View in Expenses")}
            </Link>
            {csvFailedRows.length > 0 && (
              <div style={{ marginTop: 8, color: '#ef4444' }}>
                <strong>
                  {csvFailedRows.length}{' '}{t("row")}
                  {csvFailedRows.length !== 1 ? 's' : ''}{' '}{t("failed:")}
                </strong>
                <ul style={{ margin: '6px 0 0 20px', fontSize: '0.8rem' }}>
                  {csvFailedRows.slice(0, 10).map((f) => (
                    <li key={f.row}>
                      {t("Row")}{' '}{f.row} — {f.description}: {f.error}
                    </li>
                  ))}
                  {csvFailedRows.length > 10 && (
                    <li>{t("…and")}{' '}{csvFailedRows.length - 10}{' '}{t("more")}</li>
                  )}
                </ul>
              </div>
            )}
          </div>
        )}

        {csvPreview.length > 0 && csvSuccess === null && (
          <>
            <div
              style={{
                overflowX: 'auto',
                border: '1px solid rgba(128,128,128,0.2)',
                borderRadius: 8,
              }}
            >
              <table
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  fontSize: '0.85rem',
                }}
              >
                <thead>
                  <tr
                    style={{
                      background: 'rgba(128,128,128,0.08)',
                      textAlign: 'left',
                    }}
                  >
                    <th style={{ padding: '8px 10px' }}>{t("Date")}</th>
                    <th style={{ padding: '8px 10px' }}>{t("Description")}</th>
                    <th style={{ padding: '8px 10px' }}>{t("Category")}</th>
                    <th style={{ padding: '8px 10px', textAlign: 'right' }}>
                      {t("Amount")}
                    </th>
                    <th style={{ padding: '8px 10px', width: 32 }}></th>
                  </tr>
                </thead>
                <tbody>
                  {csvPreview.slice(0, 20).map((tx, i) => (
                    <tr
                      key={i}
                      style={{
                        borderTop: '1px solid rgba(128,128,128,0.15)',
                      }}
                    >
                      <td style={{ padding: '6px 10px', whiteSpace: 'nowrap' }}>
                        {formatDay(tx.date)}
                      </td>
                      <td
                        style={{
                          padding: '6px 10px',
                          maxWidth: 280,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                        title={tx.description}
                      >
                        {tx.description}
                      </td>
                      <td style={{ padding: '6px 10px' }}>
                        <select
                          className="quick-input"
                          value={tx.category}
                          onChange={(e) =>
                            updatePreviewCategory(i, e.target.value)
                          }
                          style={{
                            padding: '4px 6px',
                            fontSize: '0.8rem',
                            minWidth: 140,
                          }}
                        >
                          {csvCategoryOptions.map((c) => (
                            <option key={c.value} value={c.value}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td
                        style={{
                          padding: '6px 10px',
                          textAlign: 'right',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {fmt(tx.amount)}
                      </td>
                      <td style={{ padding: '6px 10px' }}>
                        <button
                          type="button"
                          onClick={() => removePreviewRow(i)}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            opacity: 0.5,
                            cursor: 'pointer',
                            fontSize: '1rem',
                          }}
                          aria-label={t("Remove row")}
                        >
                          ×
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginTop: 12,
                flexWrap: 'wrap',
                gap: 12,
              }}
            >
              <div style={{ fontSize: '0.85rem', opacity: 0.8 }}>
                {csvPreview.length > 20 && (
                  <span>
                    {t("Showing first 20 of")}{' '}{csvPreview.length}{' '}{t("rows.")}{' '}
                  </span>
                )}
                <strong>{csvPreview.length}</strong>{' '}{t("transaction")}
                {csvPreview.length !== 1 ? 's' : ''}{' '}{t("· Total")}{' '}
                <strong>{fmt(csvTotalAmount)}</strong>
                {csvImportKind === 'business' && mode !== 'business' && (
                  <div style={{ marginTop: 4, opacity: 0.6 }}>
                    {t("Every row will be marked Business immediately — no review needed.")}
                  </div>
                )}
              </div>
              <button
                type="button"
                className="btn-primary"
                onClick={handleCsvImport}
                disabled={csvImporting || csvPreview.length === 0}
              >
                {csvImporting
                  ? `Importing ${csvProgress} / ${csvPreview.length}...`
                  : (csvPreview.length === 1 ? t("Import 1 Transaction") : t("Import {length} Transactions", { length: csvPreview.length }))}
              </button>
            </div>

            {csvImporting && (
              <div
                style={{
                  marginTop: 12,
                  height: 6,
                  background: 'rgba(128,128,128,0.15)',
                  borderRadius: 3,
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    height: '100%',
                    width: `${
                      (csvProgress / Math.max(csvPreview.length, 1)) * 100
                    }%`,
                    background: 'var(--accent, #10b981)',
                    transition: 'width 120ms linear',
                  }}
                />
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

import { syncSummary } from '@/lib/bank-sync-summary';
import { t } from '@/i18n/app';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import type { Mode } from '@/types';
import { SaBankLinkDialog } from '@/components/SaBankLinkDialog';
import { MARKET_SWITCH_ENABLED, type MarketCode, type AppLang } from '@/lib/market';

// Extracted from BankPage.tsx so the same "link a bank account" flow can be
// reused from the Trips tab for business cards, without regular Bank-page
// users (who never travel for work) seeing a business-card checkbox that
// doesn't apply to them. isBusinessCard is now fixed per caller instead of
// a user-togglable checkbox: BankPage always passes false, the Trips tab's
// Business Cards section always passes true.

interface RegionOption {
  provider: string;
  ready: boolean;
  manual?: boolean;
  flag: string;
  title: string;
  providerLabel: string;
  banks: string;
}

// Stitch is the only real, live connection provider — this app is
// South-Africa-focused and Plaid/Salt Edge never had working server-side
// pieces (their edge functions don't exist). The rest stay as decorative
// "coming soon" placeholders.
// Test copy only: Plaid (USA, Canada) and Salt Edge (Germany), against each
// provider's free fake banks. They read "Coming Soon" on the live app.
const TEST_REGIONS: RegionOption[] = [
  {
    provider: 'plaid-us',
    ready: MARKET_SWITCH_ENABLED,
    flag: '🇺🇸',
    title: t("United States"),
    providerLabel: 'Powered by Plaid',
    banks: 'Chase, Bank of America, Wells Fargo, Citi, Capital One',
  },
  {
    provider: 'plaid-ca',
    ready: MARKET_SWITCH_ENABLED,
    flag: '🇨🇦',
    title: t("Canada"),
    providerLabel: 'Powered by Plaid',
    banks: 'RBC, TD, Scotiabank, BMO, CIBC',
  },
  {
    provider: 'plaid-sandbox',
    ready: MARKET_SWITCH_ENABLED,
    flag: '🧪',
    title: t("Plaid test bank"),
    providerLabel: 'Test copy only, no login',
    banks: 'First Platypus Bank (made-up data)',
  },
  {
    provider: 'saltedge',
    ready: MARKET_SWITCH_ENABLED,
    flag: '🇩🇪',
    title: t("Germany"),
    providerLabel: 'Powered by Salt Edge',
    banks: 'Sparkasse, Deutsche Bank, Commerzbank, ING, DKB',
  },
];

const REGIONS: RegionOption[] = [
  {
    provider: 'stitch',
    ready: true,
    flag: '🇿🇦',
    title: t("South Africa"),
    providerLabel: 'Powered by Stitch',
    banks: 'FNB, Capitec, Standard Bank, Absa, Nedbank, TymeBank, Bidvest',
  },
  {
    provider: 'mono',
    ready: false,
    flag: '🇳🇬 🇬🇭 🇰🇪',
    title: t("Nigeria, Ghana & Kenya"),
    providerLabel: 'Powered by Mono',
    banks: 'GTBank, Access, Zenith, Ecobank, M-Pesa',
  },
  {
    provider: 'belvo',
    ready: false,
    flag: '🇧🇷 🇲🇽 🇨🇴',
    title: t("Brazil, Mexico & Colombia"),
    providerLabel: 'Powered by Belvo',
    banks: 'Nubank, BBVA, Bancolombia, Itau',
  },
  {
    provider: 'basiq',
    ready: false,
    flag: '🇦🇺 🇳🇿',
    title: t("Australia & New Zealand"),
    providerLabel: 'Powered by Basiq',
    banks: 'CommBank, ANZ, Westpac, ASB',
  },
  {
    provider: 'setu',
    ready: false,
    flag: '🇮🇳',
    title: t("India"),
    providerLabel: 'Powered by Setu',
    banks: 'SBI, HDFC, ICICI, Axis, Kotak, PNB, UPI',
  },
  {
    provider: 'lean',
    ready: false,
    flag: '🇦🇪 🇸🇦 🇧🇭 🇴🇲 🇰🇼 🇶🇦',
    title: t("Middle East"),
    providerLabel: 'Powered by Lean Technologies',
    banks: 'Emirates NBD, Al Rajhi, FAB, Mashreq, KFH',
  },
  {
    provider: 'brankas',
    ready: false,
    flag: '🇸🇬 🇵🇭 🇮🇩 🇹🇭 🇻🇳',
    title: t("Southeast Asia"),
    providerLabel: 'Powered by Brankas',
    banks: 'DBS, BDO, BCA, GCash, GrabPay, OVO',
  },
  {
    provider: 'moneytree',
    ready: false,
    flag: '🇯🇵 🇰🇷 🇹🇼 🇭🇰',
    title: t("East Asia"),
    providerLabel: 'Powered by Moneytree',
    banks: 'MUFG, Mizuho, SMBC, Shinhan, Cathay, HSBC HK',
  },
  {
    provider: 'mono-ext',
    ready: false,
    flag: '🇹🇿 🇺🇬 🇷🇼 🇪🇬 🇲🇦 🇨🇮',
    title: t("Rest of Africa"),
    providerLabel: 'Powered by Mono',
    banks: 'M-Pesa, Equity Bank, CIB Egypt, Attijariwafa, Ecobank',
  },
];

interface SABank {
  name: string;
  full: string;
  color: string;
  initial: string;
}

// Verbatim from dashboard.html lines 1303-1327.
const SA_BANKS: SABank[] = [
  { name: 'FNB', full: 'First National Bank', color: '#009639', initial: 'F' },
  { name: 'Capitec', full: 'Capitec Bank', color: '#0033a0', initial: 'C' },
  {
    name: 'Standard Bank',
    full: 'The Standard Bank of SA',
    color: '#0038a8',
    initial: 'S',
  },
  { name: 'Absa', full: 'Absa Group Limited', color: '#af0028', initial: 'A' },
  { name: 'Nedbank', full: 'Nedbank Group', color: '#009946', initial: 'N' },
  // TymeBank and Bidvest confirmed live on Mono's SA institution coverage
  // (verified against their real API), so they belong here alongside the
  // big five rather than forcing those customers to pick "Other".
  { name: 'TymeBank', full: 'TymeBank', color: '#ffcb05', initial: 'T' },
  { name: 'Bidvest', full: 'Bidvest Bank', color: '#00539f', initial: 'B' },
];

interface Props {
  mode: Mode;
  isBusinessCard: boolean;
  /**
   * Show the "Add Account" button that opens the provider/region picker.
   * Defaults to true. BankPage passes false while BANK_CONNECT_ENABLED is
   * off, because no provider is actually wired — the Stitch edge functions
   * were never deployed, so the flow leads to a bank login that cannot
   * complete. "Add Manually" is unaffected and always renders.
   */
  showConnect?: boolean;
  onLinked: () => void;
  /** The person's country, so their own region shows first. */
  country?: MarketCode;
  language?: AppLang;
}

// Plaid Link's script, loaded only when someone opens it.
type PlaidHandler = { open: () => void; destroy: () => void };
type PlaidApi = {
  create: (cfg: {
    token: string;
    onSuccess: (publicToken: string, metadata: { institution?: { name?: string } | null }) => void;
    onExit?: (err: unknown) => void;
  }) => PlaidHandler;
};
let plaidScript: Promise<PlaidApi> | null = null;
function loadPlaid(): Promise<PlaidApi> {
  const w = window as unknown as { Plaid?: PlaidApi };
  if (w.Plaid) return Promise.resolve(w.Plaid);
  if (!plaidScript) {
    plaidScript = new Promise((resolve, reject) => {
      const el = document.createElement('script');
      el.src = 'https://cdn.plaid.com/link/v2/stable/link-initialize.js';
      el.async = true;
      el.onload = () => (w.Plaid ? resolve(w.Plaid) : reject(new Error('Plaid did not load')));
      el.onerror = () => {
        plaidScript = null;
        reject(new Error('Plaid did not load'));
      };
      document.head.appendChild(el);
    });
  }
  return plaidScript;
}

export function LinkBankAccountFlow({
  mode,
  isBusinessCard,
  onLinked,
  showConnect = true,
  country = 'ZA',
  language = 'en',
}: Props) {
  const { user } = useAuth();
  const [connecting, setConnecting] = useState(false);
  const [showRegionModal, setShowRegionModal] = useState(false);
  const [showSAModal, setShowSAModal] = useState(false);
  // South Africa on the test copy: straight to the bank list (Banklink).
  const [showSaLink, setShowSaLink] = useState(false);
  const useBanklink = MARKET_SWITCH_ENABLED && country === 'ZA' && !isBusinessCard;
  const [regionSearch, setRegionSearch] = useState('');
  const [saSearch, setSaSearch] = useState('');
  const [selectedSABank, setSelectedSABank] = useState<string>('');
  const [saAccountName, setSaAccountName] = useState('');
  const [saAccountType, setSaAccountType] = useState('cheque');
  const [saBalance, setSaBalance] = useState('');
  const regionDialog = useDialogA11y(showRegionModal);
  const saDialog = useDialogA11y(showSAModal);

  // Stitch's hosted Link flow: get a consent URL from our edge function
  // (user-JWT authenticated) and redirect. The OAuth callback function does
  // the token exchange + linked_accounts insert server-side, then redirects
  // back with ?stitch_linked=1 — see the effect below.
  const openStitchLink = useCallback(async () => {
    if (!user) return;
    setConnecting(true);
    try {
      const { data, error } = await supabase.functions.invoke('stitch-link-initiate', {
        body: { mode, isBusinessCard },
      });
      if (error || !data?.authorize_url) {
        alert(
          t("Error connecting to Stitch: ") +
            (data?.error || error?.message || t("Please try again."))
        );
        return;
      }
      window.location.href = data.authorize_url;
    } catch (err) {
      alert(t("Connection error: ") + (err as Error).message);
    } finally {
      setConnecting(false);
    }
  }, [user, mode, isBusinessCard]);

  // Handle the Stitch OAuth callback redirect — the account itself was
  // already inserted server-side, so this just refreshes the caller's list.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!params.get('stitch_linked')) return;
    window.history.replaceState({}, '', window.location.pathname);
    onLinked();
  }, [onLinked]);

  // Plaid (USA, Canada): get a Link token from our edge function, open
  // Plaid's window, then hand the result back to the edge function, which
  // saves the accounts and pulls the payments.
  const openPlaidLink = useCallback(
    async (plaidCountry: 'US' | 'CA') => {
      if (!user) return;
      setConnecting(true);
      try {
        const { data, error } = await supabase.functions.invoke('bank-plaid', {
          body: { action: 'link_token', country: plaidCountry, language },
        });
        if (error || !data?.link_token) {
          alert(t("Could not open the bank link: ") + (data?.error || error?.message || t("Please try again.")));
          setConnecting(false);
          return;
        }
        const Plaid = await loadPlaid();
        const handler = Plaid.create({
          token: data.link_token,
          onSuccess: async (publicToken, metadata) => {
            const res = await supabase.functions.invoke('bank-plaid', {
              body: {
                action: 'exchange',
                public_token: publicToken,
                institution_name: metadata?.institution?.name || '',
                mode,
                language,
              },
            });
            setConnecting(false);
            handler.destroy();
            if (res.error || res.data?.error) {
              alert(t("Could not save the bank link: ") + (res.data?.error || res.error?.message || ''));
              return;
            }
            onLinked();
            const any = Number(res.data?.expenses_added || 0) + Number(res.data?.income_added || 0) + Number(res.data?.pending_added || 0);
            alert(
              t("Bank linked.") +
                ' ' +
                (any > 0
                  ? syncSummary(res.data)
                  : t('Payments can take a minute to arrive. Press Sync on the account to fetch them.'))
            );
          },
          onExit: () => {
            setConnecting(false);
            handler.destroy();
          },
        });
        handler.open();
      } catch (err) {
        setConnecting(false);
        alert(t("Connection error: ") + (err as Error).message);
      }
    },
    [user, mode, language, onLinked]
  );

  // Test copy only: link Plaid's made-up bank without Plaid's window.
  const linkPlaidSandbox = useCallback(async () => {
    if (!user) return;
    setConnecting(true);
    try {
      const { data, error } = await supabase.functions.invoke('bank-plaid', {
        body: { action: 'sandbox_item', mode, language },
      });
      if (error || data?.error) {
        alert(t("Could not link the test bank: ") + (data?.error || error?.message || ''));
        return;
      }
      onLinked();
      alert(t("Test bank linked.") + '\n\n' + syncSummary(data));
    } finally {
      setConnecting(false);
    }
  }, [user, mode, onLinked]);

  // Salt Edge (Germany): open Salt Edge's own page. It sends the person back
  // to the Bank page, which then fetches the accounts and payments.
  const openSaltEdge = useCallback(async () => {
    if (!user) return;
    setConnecting(true);
    try {
      const { data, error } = await supabase.functions.invoke('bank-saltedge', {
        body: { action: 'connect', mode, language },
      });
      if (error || !data?.connect_url) {
        alert(t("Could not open the bank link: ") + (data?.error || error?.message || t("Please try again.")));
        return;
      }
      window.location.href = data.connect_url;
    } catch (err) {
      alert(t("Connection error: ") + (err as Error).message);
    } finally {
      setConnecting(false);
    }
  }, [user, mode, language]);

  const handleRegionClick = (r: RegionOption) => {
    if (!r.ready) {
      alert(
        t("This region is coming soon! We are working on integrating ") +
          r.title +
          t(". Stay tuned.")
      );
      return;
    }
    setShowRegionModal(false);
    if (r.provider === 'stitch') openStitchLink();
    else if (r.provider === 'plaid-us') openPlaidLink('US');
    else if (r.provider === 'plaid-ca') openPlaidLink('CA');
    else if (r.provider === 'saltedge') openSaltEdge();
    else if (r.provider === 'plaid-sandbox') linkPlaidSandbox();
  };

  // The person's own region first. Outside South Africa, Stitch reads
  // "Coming Soon" there, since it only serves South African banks.
  const allRegions = useMemo(() => {
    const own: Record<string, string> = { US: 'plaid-us', CA: 'plaid-ca', DE: 'saltedge', ZA: 'stitch' };
    const list = [...TEST_REGIONS.filter((r) => MARKET_SWITCH_ENABLED || r.provider !== 'plaid-sandbox'), ...REGIONS].map((r) =>
      r.provider === 'stitch' && country !== 'ZA' ? { ...r, ready: false } : r
    );
    const first = list.filter((r) => r.provider === own[country]);
    return [...first, ...list.filter((r) => r.provider !== own[country])];
  }, [country]);

  const handleSASubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !selectedSABank) return;
    const bal = parseFloat(saBalance) || 0;
    const { error } = await supabase.from('linked_accounts').insert({
      user_id: user.id,
      plaid_access_token: 'manual',
      account_id: 'manual-' + Date.now(),
      account_name: saAccountName || selectedSABank,
      account_type: saAccountType === 'credit' ? 'credit' : 'depository',
      account_subtype: saAccountType,
      institution_name: selectedSABank,
      mask: '****',
      balance_current: bal,
      balance_available: bal,
      currency_code: 'ZAR',
      last_synced: new Date().toISOString(),
      account_mode: mode,
      is_business: isBusinessCard,
    });
    if (error) {
      alert(t("Error adding account: ") + error.message);
      return;
    }
    setShowSAModal(false);
    setSelectedSABank('');
    setSaAccountName('');
    setSaAccountType('cheque');
    setSaBalance('');
    onLinked();
  };

  const filteredRegions = useMemo(() => {
    const q = regionSearch.trim().toLowerCase();
    if (!q) return allRegions;
    return allRegions.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        r.banks.toLowerCase().includes(q) ||
        r.providerLabel.toLowerCase().includes(q)
    );
  }, [regionSearch, allRegions]);

  const filteredSABanks = useMemo(() => {
    const q = saSearch.trim().toLowerCase();
    if (!q) return SA_BANKS;
    return SA_BANKS.filter(
      (b) =>
        b.name.toLowerCase().includes(q) || b.full.toLowerCase().includes(q)
    );
  }, [saSearch]);

  return (
    <>
      <button type="button" className="btn-export" onClick={() => setShowSAModal(true)}>
        {t("Add Manually")}
      </button>
      {showConnect && (
        <button
          type="button"
          className="btn-primary btn-sm"
          onClick={() => (useBanklink ? setShowSaLink(true) : setShowRegionModal(true))}
          disabled={connecting}
        >
          <svg
            viewBox="0 0 24 24"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M12 5v14m-7-7h14" />
          </svg>
          {connecting ? t("Connecting...") : t("Add Account")}
        </button>
      )}

      {showSaLink && (
        <SaBankLinkDialog mode={mode} onClose={() => setShowSaLink(false)} onLinked={onLinked} />
      )}

      {/* Region Selector Modal */}
      {showRegionModal && (
        <div
          className="modal-overlay"
          id="regionModal"
          {...regionDialog}
          role="dialog"
          aria-modal="true"
          aria-labelledby="select-region-title"
        >
          <div className="modal">
            <div className="modal-header">
              <h2 id="select-region-title">{t("Select Your Region")}</h2>
              <button
                className="modal-close"
                onClick={() => setShowRegionModal(false)}
              >
                ×
              </button>
            </div>
            <p
              style={{
                color: 'inherit', opacity: 0.4,
                marginBottom: 16,
                fontSize: '0.85rem',
              }}
            >
              {t("Choose your region or search for your bank.")}
            </p>
            <div className="bank-search-wrap" style={{ marginBottom: 16 }}>
              <svg
                viewBox="0 0 24 24"
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                style={{
                  position: 'absolute',
                  left: 12,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  opacity: 0.3,
                }}
              >
                <circle cx="11" cy="11" r="8" />
                <path d="M21 21l-4.35-4.35" />
              </svg>
              <input
                type="text"
                className="quick-input"
                placeholder={t("Search for your bank...")}
                style={{ paddingLeft: 36, width: '100%' }}
                value={regionSearch}
                onChange={(e) => setRegionSearch(e.target.value)}
              />
            </div>
            {regionSearch && filteredRegions.length === 0 && (
              <p
                className="bank-search-result"
                style={{
                  color: 'inherit', opacity: 0.5,
                  fontSize: '0.8rem',
                  marginBottom: 12,
                }}
              >
                {t("No regions matched \"")}{regionSearch}".
              </p>
            )}
            <div className="region-grid">
              {filteredRegions.map((r) => (
                <button
                  key={r.provider}
                  className={
                    'region-card ' + (r.ready ? 'region-ready' : 'region-soon')
                  }
                  data-provider={r.provider}
                  onClick={() => handleRegionClick(r)}
                >
                  <span
                    className={
                      'region-status ' + (r.ready ? 'ready' : 'soon')
                    }
                  >
                    {r.ready ? (r.manual ? t("Manual Entry") : t("Ready")) : t("Coming Soon")}
                  </span>
                  <div className="region-flag">{r.flag}</div>
                  <strong>{r.title}</strong>
                  <span className="region-provider">{r.providerLabel}</span>
                  <span className="region-banks">{r.banks}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SA Bank Modal */}
      {showSAModal && (
        <div
          className="modal-overlay"
          id="saBankModal"
          {...saDialog}
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-sa-bank-title"
        >
          <div className="modal">
            <div className="modal-header">
              <h2 id="add-sa-bank-title">{t("Add South African Bank")}</h2>
              <button
                className="modal-close"
                onClick={() => {
                  setShowSAModal(false);
                  setSelectedSABank('');
                }}
              >
                ×
              </button>
            </div>
            <p
              style={{
                color: 'inherit', opacity: 0.4,
                marginBottom: 16,
                fontSize: '0.85rem',
              }}
            >
              {t("Select your bank, then enter your account details.")}
            </p>
            <div className="bank-search-wrap" style={{ marginBottom: 12 }}>
              <svg
                viewBox="0 0 24 24"
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                style={{
                  position: 'absolute',
                  left: 12,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  opacity: 0.3,
                }}
              >
                <circle cx="11" cy="11" r="8" />
                <path d="M21 21l-4.35-4.35" />
              </svg>
              <input
                type="text"
                className="quick-input"
                placeholder={t("Search SA banks...")}
                style={{ paddingLeft: 36, width: '100%' }}
                value={saSearch}
                onChange={(e) => setSaSearch(e.target.value)}
              />
            </div>
            <div className="sa-bank-list">
              {filteredSABanks.map((b) => (
                <button
                  key={b.name}
                  className={
                    'sa-bank-btn' +
                    (selectedSABank === b.name ? ' selected' : '')
                  }
                  data-bank={b.name}
                  onClick={() => setSelectedSABank(b.name)}
                  type="button"
                >
                  <span
                    className="sa-bank-logo"
                    style={{ background: b.color }}
                  >
                    {b.initial}
                  </span>
                  <span className="sa-bank-name">{b.name}</span>
                  <span className="sa-bank-full">{b.full}</span>
                </button>
              ))}
            </div>

            {selectedSABank && (
              <form onSubmit={handleSASubmit} style={{ marginTop: 20 }}>
                <div className="field">
                  <label>{t("Account Name")}</label>
                  <input
                    type="text"
                    value={saAccountName}
                    onChange={(e) => setSaAccountName(e.target.value)}
                    placeholder={t("e.g. My Cheque Account")}
                  />
                </div>
                <div className="field">
                  <label>{t("Account Type")}</label>
                  <select
                    value={saAccountType}
                    onChange={(e) => setSaAccountType(e.target.value)}
                  >
                    <option value="cheque">{t("Cheque / Current")}</option>
                    <option value="savings">{t("Savings")}</option>
                    <option value="credit">{t("Credit Card")}</option>
                  </select>
                </div>
                <div className="field">
                  <label>{t("Current Balance (ZAR)")}</label>
                  <input
                    type="number"
                    step="0.01"
                    value={saBalance}
                    onChange={(e) => setSaBalance(e.target.value)}
                    placeholder="0.00"
                  />
                </div>
                <button
                  type="submit"
                  className="btn-primary"
                  style={{ width: '100%', marginTop: 12 }}
                >
                  {t("Add Account")}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}

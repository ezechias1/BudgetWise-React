import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import {
  LANG_NAMES,
  MARKETS,
  MARKET_ORDER,
  chooseLanguage,
  getLang,
  getMarket,
  isTestOverride,
  syncAccountMarket,
  type AppLang,
  type MarketCode,
} from '@/lib/market';
import { t } from '@/i18n/app';

/**
 * Account page: the person's country and, where the country has two, their
 * language. The country is saved on the account (it sets the money, the
 * language and the privacy screen, and it's what Insight counts). The
 * language is kept on this device.
 */
export function CountrySettings() {
  const { user } = useAuth();
  const market = getMarket();
  const lang = getLang();
  const langs = MARKETS[market].langs;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const changeCountry = async (code: MarketCode) => {
    if (!user || code === market) return;
    const ok = window.confirm(
      t('Change your country to {country}? BudgetWise will switch to that country’s money and language. Amounts you already entered keep the same numbers; they are not converted.', {
        country: t(MARKETS[code].name),
      }),
    );
    if (!ok) return;
    setSaving(true);
    setError('');
    const { error: authError } = await supabase.auth.updateUser({ data: { country: code } });
    if (authError) {
      setSaving(false);
      setError(t('Couldn’t change your country. Please try again.'));
      return;
    }
    // Keep the settings copy in step too (Insight reads either).
    await supabase.from('user_settings').update({ country: code }).eq('user_id', user.id);
    setSaving(false);
    syncAccountMarket(code);
  };

  return (
    <div className="chart-card full-width">
      <h3>{t('Country and language')}</h3>
      <div className="account-details">
        <div className="account-row">
          <label className="account-label" htmlFor="acct-country">{t('Country')}</label>
          <span className="account-value">
            <select
              id="acct-country"
              className="auth-select"
              value={market}
              disabled={saving || isTestOverride()}
              onChange={(e) => void changeCountry(e.target.value as MarketCode)}
            >
              {MARKET_ORDER.map((code) => (
                <option key={code} value={code}>
                  {MARKETS[code].flag} {t(MARKETS[code].name)}
                </option>
              ))}
            </select>
          </span>
        </div>
        {langs.length > 1 && (
          <div className="account-row">
            <label className="account-label" htmlFor="acct-lang">{t('Language')}</label>
            <span className="account-value">
              <select
                id="acct-lang"
                className="auth-select"
                value={lang}
                onChange={(e) => chooseLanguage(e.target.value as AppLang)}
              >
                {langs.map((l) => (
                  <option key={l} value={l}>
                    {LANG_NAMES[l]}
                  </option>
                ))}
              </select>
            </span>
          </div>
        )}
        {error && <p className="feedback-error">{error}</p>}
      </div>
    </div>
  );
}

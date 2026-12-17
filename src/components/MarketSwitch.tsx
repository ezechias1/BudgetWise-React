import { useState } from 'react';
import {
  LANG_NAMES,
  MARKETS,
  MARKET_ORDER,
  MARKET_SWITCH_ENABLED,
  getLang,
  getMarketInfo,
  setLang,
  setMarket,
} from '@/lib/market';

/**
 * The country switch for the TEST COPY only (never in the live app).
 *
 * A small flag button in the corner. Tapping it lets you see BudgetWise as
 * someone in South Africa, the USA, Canada or Germany would: language, money,
 * dates, consent screen and the SA-only parts. Your choice is kept on this
 * device. The switch itself stays in English on purpose, so you can always
 * find your way back.
 */
export function MarketSwitch() {
  const [open, setOpen] = useState(false);
  if (!MARKET_SWITCH_ENABLED) return null;

  const current = getMarketInfo();
  const lang = getLang();

  return (
    <div className="market-switch">
      {open && (
        <div className="market-switch-panel" role="dialog" aria-label="Test country">
          <p className="market-switch-title">Test copy: pick a country</p>
          <div className="market-switch-grid">
            {MARKET_ORDER.map((code) => {
              const m = MARKETS[code];
              return (
                <button
                  key={code}
                  type="button"
                  className={`market-switch-btn${code === current.code ? ' active' : ''}`}
                  aria-pressed={code === current.code}
                  onClick={() => (code === current.code ? setOpen(false) : setMarket(code))}
                >
                  <span aria-hidden="true">{m.flag}</span> {m.name}
                </button>
              );
            })}
          </div>
          {current.langs.length > 1 && (
            <>
              <p className="market-switch-title">Language</p>
              <div className="market-switch-grid">
                {current.langs.map((l) => (
                  <button
                    key={l}
                    type="button"
                    className={`market-switch-btn${l === lang ? ' active' : ''}`}
                    aria-pressed={l === lang}
                    onClick={() => (l === lang ? setOpen(false) : setLang(l))}
                  >
                    {LANG_NAMES[l]}
                  </button>
                ))}
              </div>
            </>
          )}
          <p className="market-switch-note">
            Only on this device. Nothing is saved to your account. Money shows in{' '}
            {current.currency}.
          </p>
        </div>
      )}
      <button
        type="button"
        className="market-switch-pill"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span aria-hidden="true">{current.flag}</span>
        <span>TEST · {current.code}{current.langs.length > 1 ? ` · ${lang.toUpperCase()}` : ''}</span>
      </button>
    </div>
  );
}

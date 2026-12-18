import { Fragment, useState, type ReactNode } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { usePilotSettings } from '@/hooks/usePilotSettings';
import { POPIA_CONSENT_VERSION } from '@/lib/features';
import { consentVersionFor, getMarket, hasTestConsent, isTestOverride, saveTestConsent, type MarketCode } from '@/lib/market';
import { t } from '@/i18n/app';

interface ConsentText {
  lead: string;
  facts: Array<[string, string]>;
  small: string;
  agree: string;
}

/**
 * What the consent screen says in each country. South Africa keeps the POPIA
 * wording it had before. The other three are for the country test copy and
 * name that country's privacy law. These are plain-language notices, not
 * legal advice: a lawyer in each country should check them before launch.
 */
function consentText(market: MarketCode): ConsentText {
  const keep: [string, string] = [
    'What we keep',
    'Your name and email, the income, bills, expenses and savings you type in, and your settings.',
  ];
  const why: [string, string] = [
    'Why',
    'To work out how much is safe to spend, remind you about bills and show your progress.',
  ];
  const who: [string, string] = [
    'Who can see it',
    'You, plus anyone you add to a Family household for the shared family pages.',
  ];
  const choices: [string, string] = [
    'Your choices',
    'You can change or delete anything you add. To remove everything, go to Account and choose Purge Entire Account.',
  ];
  const small = 'BudgetWise gives information to help you plan. It isn’t financial advice.';
  switch (market) {
    case 'US':
      return {
        lead: 'Before you start, here is what we keep about you and why.',
        facts: [
          keep,
          why,
          who,
          ['Where it’s stored', 'On servers in Ireland run by our database provider, Supabase.'],
          ['We never sell it', 'We don’t sell or share your information for advertising.'],
          [
            'Your choices',
            'You can see, change or delete anything you add. To remove everything, go to Account and choose Purge Entire Account. Depending on your state, you may have more rights, and you can ask us about them.',
          ],
        ],
        small,
        agree: 'I understand and agree that BudgetWise can use my information this way.',
      };
    case 'CA':
      return {
        lead: 'Before you start, here is what we keep about you and why. Canada’s privacy law (PIPEDA, and Law 25 in Quebec) says you should know this.',
        facts: [
          keep,
          why,
          who,
          [
            'Where it’s stored',
            'On servers in Ireland run by our database provider, Supabase. This means your information is kept outside Canada.',
          ],
          [
            'Your choices',
            'You can see, change or delete anything you add, and take back your consent at any time. To remove everything, go to Account and choose Purge Entire Account.',
          ],
        ],
        small,
        agree: 'I understand and agree that BudgetWise can use my information this way.',
      };
    case 'DE':
      return {
        lead: 'Before you start, here is what we keep about you and why. The EU’s data protection law (GDPR) says you should know this.',
        facts: [
          keep,
          why,
          who,
          [
            'Where it’s stored',
            'On servers in Ireland, inside the EU, run by our database provider, Supabase.',
          ],
          [
            'Your rights',
            'You can see, correct, download or delete your data, and take back your consent at any time. To remove everything, go to Account and choose Purge Entire Account. You can also complain to a data protection authority.',
          ],
        ],
        small,
        agree: 'I agree that BudgetWise can use my information this way.',
      };
    default:
      return {
        lead: 'Before you start, here is what we keep about you and why. South Africa’s privacy law (POPIA) says you should know this.',
        facts: [
          keep,
          why,
          who,
          ['Where it’s stored', 'On servers run by our database provider, Supabase.'],
          choices,
        ],
        small,
        agree: 'I understand and agree that BudgetWise can use my information this way.',
      };
  }
}

/**
 * Privacy consent (POPIA in South Africa, and each new country's law). Shown once (and again if the wording's version
 * changes) before the dashboard. The person ticks the box themselves; the
 * app only records which version they agreed to and when.
 */
export function ConsentGate({ children }: { children: ReactNode }) {
  const { signOut } = useAuth();
  const { ready, settings, update } = usePilotSettings();
  const [agreed, setAgreed] = useState(false);
  const [saving, setSaving] = useState(false);
  // Each country has its own consent wording, saved on the account. While
  // the test copy's switch shows another country, consent is kept on this
  // device only, so the account's real consent never changes.
  const market = getMarket();
  const testView = isTestOverride() && market !== 'ZA';
  const version = consentVersionFor(market, POPIA_CONSENT_VERSION);
  const [testAgreed, setTestAgreed] = useState(() => testView && hasTestConsent());

  if (testView) {
    if (testAgreed) return <>{children}</>;
  } else {
    if (!ready) return <div className="page active" aria-busy="true" />;
    if (settings.consentVersion === version) return <>{children}</>;
  }

  const text = consentText(market);

  const accept = async () => {
    if (testView) {
      saveTestConsent();
      setTestAgreed(true);
      return;
    }
    setSaving(true);
    // Saved on this device even if the database write fails, so the person
    // isn't stuck; the next successful save records it in the database.
    await update({ consentVersion: version, consentAt: new Date().toISOString() });
    setSaving(false);
  };

  return (
    <section className="page active pilot-consent" aria-labelledby="consent-title">
      <div className="chart-card pilot-panel">
        <h1 id="consent-title">{t('Your information and BudgetWise')}</h1>
        <p className="pilot-lead">{t(text.lead)}</p>
        <dl className="pilot-facts">
          {text.facts.map(([title, body]) => (
            <Fragment key={title}>
              <dt>{t(title)}</dt>
              <dd>{t(body)}</dd>
            </Fragment>
          ))}
        </dl>
        <p className="pilot-small">{t(text.small)}</p>
        <label className="pilot-check">
          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
          <span>{t(text.agree)}</span>
        </label>
        <div className="pilot-actions">
          <button
            type="button"
            className="btn-primary"
            disabled={!agreed || saving}
            onClick={() => void accept()}
          >
            {saving ? t('Saving…') : t('Continue')}
          </button>
          <button type="button" className="btn-link" onClick={() => void signOut()}>
            {t('Not now, sign me out')}
          </button>
        </div>
      </div>
    </section>
  );
}

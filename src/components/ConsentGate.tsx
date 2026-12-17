import { useState, type ReactNode } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { usePilotSettings } from '@/hooks/usePilotSettings';
import { POPIA_CONSENT_VERSION } from '@/lib/features';

/**
 * POPIA consent for the pilot. Shown once (and again if the wording's version
 * changes) before the dashboard. The person ticks the box themselves; the
 * app only records which version they agreed to and when.
 */
export function ConsentGate({ children }: { children: ReactNode }) {
  const { signOut } = useAuth();
  const { ready, settings, update } = usePilotSettings();
  const [agreed, setAgreed] = useState(false);
  const [saving, setSaving] = useState(false);

  if (!ready) return <div className="page active" aria-busy="true" />;
  if (settings.consentVersion === POPIA_CONSENT_VERSION) return <>{children}</>;

  const accept = async () => {
    setSaving(true);
    // Saved on this device even if the database write fails, so the person
    // isn't stuck; the next successful save records it in the database.
    await update({ consentVersion: POPIA_CONSENT_VERSION, consentAt: new Date().toISOString() });
    setSaving(false);
  };

  return (
    <section className="page active pilot-consent" aria-labelledby="consent-title">
      <div className="chart-card pilot-panel">
        <h1 id="consent-title">Your information and BudgetWise</h1>
        <p className="pilot-lead">
          Before you start, here is what we keep about you and why. South Africa’s privacy law (POPIA)
          says you should know this.
        </p>
        <dl className="pilot-facts">
          <dt>What we keep</dt>
          <dd>
            Your name and email, the income, bills, expenses and savings you type in, and your
            settings.
          </dd>
          <dt>Why</dt>
          <dd>To work out how much is safe to spend, remind you about bills and show your progress.</dd>
          <dt>Who can see it</dt>
          <dd>
            You, plus anyone you add to a Family household for the shared family pages.
          </dd>
          <dt>Where it’s stored</dt>
          <dd>On servers run by our database provider, Supabase.</dd>
          <dt>Your choices</dt>
          <dd>
            You can change or delete anything you add. To remove everything, go to Account and choose
            Purge Entire Account.
          </dd>
        </dl>
        <p className="pilot-small">
          BudgetWise gives information to help you plan. It isn’t financial advice.
        </p>
        <label className="pilot-check">
          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
          <span>I understand and agree that BudgetWise can use my information this way.</span>
        </label>
        <div className="pilot-actions">
          <button
            type="button"
            className="btn-primary"
            disabled={!agreed || saving}
            onClick={() => void accept()}
          >
            {saving ? 'Saving…' : 'Continue'}
          </button>
          <button type="button" className="btn-link" onClick={() => void signOut()}>
            Not now, sign me out
          </button>
        </div>
      </div>
    </section>
  );
}

import { t } from '@/i18n/app';
import { useState, type ReactNode } from 'react';
import { useMode } from '@/contexts/ModeContext';
import { usePilotSettings } from '@/hooks/usePilotSettings';
import { useUserSettings } from '@/hooks/useUserSettings';
import { useBills } from '@/hooks/useBills';
import { BillForm } from './BillForm';
import { PaydayPicker } from './PaydayPicker';
import { formatCurrency } from '@/lib/format';
import { amountProblem, parseAmount } from '@/lib/money-input';
import { useSingleFlight } from '@/hooks/useSingleFlight';

/**
 * Short setup after consent: income and payday, main bills, savings target.
 * Three steps, each skippable; "Skip setup" finishes straight away. Shown
 * once per account (onboarding_done_at), never in Business mode.
 */
export function PilotOnboarding({ children }: { children: ReactNode }) {
  const { mode } = useMode();
  const pilot = usePilotSettings();
  const settings = useUserSettings();
  const { bills, available: billsAvailable, addBill } = useBills();
  const [step, setStep] = useState(0);
  const [income, setIncome] = useState('');
  const [payday, setPayday] = useState<number | null>(null);
  const [goal, setGoal] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const once = useSingleFlight();

  if (mode === 'business' || !pilot.ready || pilot.settings.onboardingDoneAt) return <>{children}</>;

  const finish = async () => {
    await pilot.update({ onboardingDoneAt: new Date().toISOString() });
  };

  const saveStep1 = () => once(step1);
  const step1 = async () => {
    setError('');
    if (saving) return;
    const value = parseAmount(income) ?? 0;
    if (income.trim() && amountProblem(income, { allowZero: true }))
      return setError(amountProblem(income, { allowZero: true }));
    setSaving(true);
    if (income.trim()) {
      const res = await settings.updateSettings({ income: value });
      if (res.error) {
        setSaving(false);
        return setError(t("Couldn't save your income: {error}", { error: res.error }));
      }
    }
    if (payday) await pilot.update({ paydayDay: payday });
    setSaving(false);
    setStep(1);
  };

  const saveStep3 = () => once(step3);
  const step3 = async () => {
    setError('');
    if (saving) return;
    const value = parseAmount(goal) ?? 0;
    if (goal.trim() && amountProblem(goal, { allowZero: true })) return setError(amountProblem(goal, { allowZero: true }));
    setSaving(true);
    if (goal.trim()) {
      const res = await settings.updateSettings({ savings_goal: value });
      if (res.error) {
        setSaving(false);
        return setError(t("Couldn't save your target: {error}", { error: res.error }));
      }
    }
    await finish();
    setSaving(false);
  };

  return (
    <section className="page active pilot-onboarding" aria-labelledby="onb-title">
      <div className="chart-card pilot-panel">
        <p className="pilot-step">{t("Step")}{' '}{step + 1}{' '}{t("of 3")}</p>

        {step === 0 && (
          <>
            <h1 id="onb-title">{t("What comes in each month?")}</h1>
            <p className="pilot-lead">{t("Your take-home pay after tax, and the day it lands.")}</p>
            <div className="field">
              <label htmlFor="onb-income">{t("Take-home pay")}</label>
              <input
                id="onb-income"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                maxLength={16}
                placeholder={settings.income ? String(settings.income) : 'e.g. 18000'}
                value={income}
                onChange={(e) => setIncome(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="onb-payday">{t("Payday")}</label>
              <PaydayPicker id="onb-payday" value={payday ?? pilot.settings.paydayDay} onChange={setPayday} />
            </div>
          </>
        )}

        {step === 1 && (
          <>
            <h1 id="onb-title">{t("Which bills go off every month?")}</h1>
            <p className="pilot-lead">{t("Rent, car, phone, insurance. Add the big ones now, the rest later.")}</p>
            {!billsAvailable ? (
              <p className="pilot-small">{t("Bills will be ready soon. You can add them later on the Bills page.")}</p>
            ) : (
              <>
                {bills.length > 0 && (
                  <ul className="pilot-bill-list">
                    {bills.map((b) => (
                      <li key={b.id}>
                        {b.name} · {formatCurrency(Number(b.amount), settings.currency)}
                      </li>
                    ))}
                  </ul>
                )}
                <BillForm submitLabel="Add bill" onSubmit={addBill} takenNames={bills.map((b) => b.name)} />
              </>
            )}
          </>
        )}

        {step === 2 && (
          <>
            <h1 id="onb-title">{t("How much do you want to save each month?")}</h1>
            <p className="pilot-lead">{t("We keep this aside before showing what’s safe to spend. Leave it empty if you’re not sure.")}</p>
            <div className="field">
              <label htmlFor="onb-goal">{t("Monthly savings target")}</label>
              <input
                id="onb-goal"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                maxLength={16}
                placeholder={settings.savingsGoal ? String(settings.savingsGoal) : 'e.g. 1000'}
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
              />
            </div>
          </>
        )}

        {error && <p className="auth-error" role="alert">{error}</p>}

        <div className="pilot-actions">
          {step === 0 && (
            <button type="button" className="btn-primary" disabled={saving} onClick={() => void saveStep1()}>
              {t("Next")}
            </button>
          )}
          {step === 1 && (
            <button type="button" className="btn-primary" onClick={() => setStep(2)}>
              {t("Next")}
            </button>
          )}
          {step === 2 && (
            <button type="button" className="btn-primary" disabled={saving} onClick={() => void saveStep3()}>
              {saving ? t("Saving…") : t("Done")}
            </button>
          )}
          {step > 0 && (
            <button type="button" className="btn-link" onClick={() => setStep(step - 1)}>
              {t("Back")}
            </button>
          )}
          <button type="button" className="btn-link" onClick={() => void finish()}>
            {t("Skip setup")}
          </button>
        </div>
      </div>
    </section>
  );
}

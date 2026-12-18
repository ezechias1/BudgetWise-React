import { t } from '@/i18n/app';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { appVersion, currentPage, deviceLabel } from '@/lib/errorReporter';

type Tab = 'problem' | 'feedback';
type Kind = 'idea' | 'praise' | 'other';

const ERRORS: Record<string, string> = {
  too_short: t('Please write a little more so we can find it.'),
  too_many: t("You've sent a lot today. Please try again tomorrow."),
  empty: t('Pick a star rating or write a message.'),
  signed_out: t('Please sign in again, then send it.'),
};

/**
 * "Report a problem" and "Send feedback" on the Help page. Reports go to the
 * Maintenance tab in Insight, feedback to its Feedback inbox. We only send
 * what the person types, the screen name, the app version and the device type.
 */
export function FeedbackBox() {
  const [tab, setTab] = useState<Tab>('problem');
  const [text, setText] = useState('');
  const [kind, setKind] = useState<Kind>('idea');
  const [rating, setRating] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (window.location.hash === '#report') {
      document.getElementById('report')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  const reset = (next: Tab) => {
    setTab(next);
    setError(null);
    setDone(null);
  };

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const common = { p_page: currentPage(), p_version: appVersion(), p_device: deviceLabel() };
      const { data, error: rpcError } =
        tab === 'problem'
          ? await supabase.rpc('ops_report_problem', { p_text: text, ...common })
          : await supabase.rpc('ops_send_feedback', { p_kind: kind, p_rating: rating, p_text: text || null, ...common });
      const res = data as { ok?: boolean; error?: string } | null;
      if (rpcError || !res?.ok) {
        setError(ERRORS[res?.error ?? ''] ?? t("That didn't send. Please try again in a moment."));
        return;
      }
      setText('');
      setRating(null);
      setDone(tab === 'problem' ? t('Thanks. We got your report and will look at it.') : t('Thanks for telling us. We read every message.'));
    } finally {
      setBusy(false);
    }
  };

  const canSend = tab === 'problem' ? text.trim().length >= 5 : text.trim().length > 0 || rating !== null;

  return (
    <div className="help-section feedback-box" id="report">
      <h2 className="help-section-title">{t("Report a problem or send feedback")}</h2>
      <div className="feedback-tabs" role="tablist" aria-label={t("What would you like to send?")}>
        <button type="button" role="tab" aria-selected={tab === 'problem'}
          className={tab === 'problem' ? 'active' : ''} onClick={() => reset('problem')}>
          {t('Report a problem')}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'feedback'}
          className={tab === 'feedback' ? 'active' : ''} onClick={() => reset('feedback')}>
          {t('Send feedback')}
        </button>
      </div>

      {tab === 'feedback' && (
        <>
          <div className="feedback-kinds" role="radiogroup" aria-label={t("Type of feedback")}>
            {(['idea', 'praise', 'other'] as Kind[]).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={kind === k}
                className={kind === k ? 'active' : ''} onClick={() => setKind(k)}>
                {k === 'idea' ? t('An idea') : k === 'praise' ? t('Something I like') : t('Something else')}
              </button>
            ))}
          </div>
          <div className="feedback-stars" role="radiogroup" aria-label={t("How do you rate BudgetWise?")}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" role="radio" aria-checked={rating === n}
                aria-label={n > 1 ? t('{n} stars', { n }) : t('1 star')}
                className={rating !== null && n <= rating ? 'on' : ''}
                onClick={() => setRating(rating === n ? null : n)}>
                ★
              </button>
            ))}
          </div>
        </>
      )}

      <div className="field">
        <label htmlFor="feedbackText">
          {tab === 'problem' ? t('What went wrong? What were you trying to do?') : t('Your message (optional)')}
        </label>
        <textarea id="feedbackText" rows={4} maxLength={2000} value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={tab === 'problem' ? t('For example: the Bills page shows nothing after I add a bill.') : t('Tell us what you think.')} />
      </div>
      <p className="feedback-note">
        {t("Please don't include passwords, card numbers or bank details. We remove emails and amounts automatically. We also send the screen you were on, the app version and your device type.")}
      </p>
      {error && <p className="feedback-error" role="alert">{error}</p>}
      {done && <p className="feedback-done" role="status">{done}</p>}
      <button type="button" className="btn-primary" disabled={!canSend || busy} onClick={send}>
        {busy ? t('Sending…') : tab === 'problem' ? t('Send report') : t('Send feedback')}
      </button>
    </div>
  );
}

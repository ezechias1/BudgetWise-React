import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '@/i18n/app';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import { syncSummary } from '@/lib/bank-sync-summary';
import { MARKET_SWITCH_ENABLED } from '@/lib/market';
import { SA_LINK_BANKS, banklinkError, callBanklink, syncBanklink, type SaBankId, type SyncEvent } from '@/lib/banklink';
import type { Mode } from '@/types';

/**
 * Link a South African bank, or sign in again on one that needs it.
 *
 * The person picks a bank here, signs in on Banklink's own page in a new tab,
 * and this window notices when they are done. Nothing depends on Banklink
 * sending them back, so a closed tab is not a lost link.
 */
interface LinkProps {
  mode: Mode;
  /** Set to sign in again on a bank that is already linked. */
  again?: { linkId: string; bank: SaBankId };
  onClose: () => void;
  onLinked: () => void;
}

type Step = 'pick' | 'opening' | 'ready' | 'done' | 'failed';

export function SaBankLinkDialog({ mode, again, onClose, onLinked }: LinkProps) {
  const dialog = useDialogA11y();
  const [bank, setBank] = useState<SaBankId | null>(again?.bank ?? null);
  const [step, setStep] = useState<Step>('pick');
  const [page, setPage] = useState<{ url: string; linkId: string } | null>(null);
  const [opened, setOpened] = useState(false);
  const [message, setMessage] = useState('');
  const checking = useRef(false);
  const chosen = SA_LINK_BANKS.find((b) => b.id === bank);

  const start = async () => {
    if (!bank) return;
    setStep('opening');
    setMessage('');
    setOpened(false);
    try {
      const made = await callBanklink({ action: 'connect', bank, mode, link_id: again?.linkId });
      setPage({ url: made.url, linkId: made.link_id });
      setStep('ready');
    } catch (e) {
      setMessage((e as Error).message);
      setStep('failed');
    }
  };

  const check = useCallback(async () => {
    if (!page || checking.current) return;
    checking.current = true;
    try {
      const s = await callBanklink({ action: 'status', link_id: page.linkId });
      if (s.state === 'linked') {
        setMessage(syncSummary(s));
        setStep('done');
        onLinked();
      } else if (s.state === 'expired') {
        setMessage(t('That bank page is closed or too old. Please start again.'));
        setStep('failed');
      } else if (s.last_error) {
        setMessage(
          s.last_error === 'bank_login_failed'
            ? t('The bank did not accept that login. You can try again on the bank page.')
            : banklinkError(s.last_error)
        );
      }
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      checking.current = false;
    }
  }, [page, onLinked]);

  // Look every 5 seconds, only while this tab is on screen.
  useEffect(() => {
    if (step !== 'ready' || !opened) return;
    const look = () => {
      if (document.visibilityState === 'visible') void check();
    };
    const timer = window.setInterval(look, 5000);
    document.addEventListener('visibilitychange', look);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, [step, opened, check]);

  const close = () => {
    // Not opened yet: close the bank page too. Once opened, leave it, because
    // the person may still be busy there; the Bank page picks it up later.
    if (step === 'ready' && page && !opened) void callBanklink({ action: 'cancel', link_id: page.linkId }).catch(() => {});
    onClose();
  };

  return (
    <div className="modal-overlay" {...dialog} role="dialog" aria-modal="true" aria-labelledby="sa-link-title">
      <div className="modal">
        <div className="modal-header">
          <h2 id="sa-link-title">
            {step === 'done' ? t('Bank linked') : again ? t('Sign in to {bank} again', { bank: chosen?.name || '' }) : t('Link your bank')}
          </h2>
          <button className="modal-close" onClick={close} aria-label={t('Close')}>×</button>
        </div>

        {(step === 'pick' || step === 'opening') && (
          <>
            {!again && (
              <div className="sa-bank-list">
                {SA_LINK_BANKS.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    className={'sa-bank-btn' + (bank === b.id ? ' selected' : '')}
                    aria-pressed={bank === b.id}
                    onClick={() => setBank(b.id)}
                  >
                    <span className="sa-bank-logo" style={{ background: b.color }} aria-hidden="true">{b.initial}</span>
                    <span className="sa-bank-name">{b.name}</span>
                    {b.note && <span className="sa-bank-full">{t(b.note)}</span>}
                  </button>
                ))}
              </div>
            )}
            <ul className="sa-link-facts">
              <li>{t('BudgetWise reads your balances and payments. It can’t move your money.')}</li>
              <li>{t('You sign in on a page from Banklink, our bank link partner. BudgetWise never sees your bank login.')}</li>
              <li>{t('Banklink keeps your login locked, so BudgetWise can update when you press Sync. Remove the bank to stop.')}</li>
            </ul>
            <button className="btn-primary" style={{ width: '100%' }} disabled={!bank || step === 'opening'} onClick={start}>
              {step === 'opening' ? t('Getting the bank page...') : t('Continue')}
            </button>
          </>
        )}

        {step === 'ready' && page && (
          <>
            <p>
              {opened
                ? t('Finish signing in on the {bank} page, then come back here.', { bank: chosen?.name || '' })
                : t('Your {bank} sign-in page is ready. It opens in a new tab.', { bank: chosen?.name || '' })}
            </p>
            {bank === 'capitec' && (
              <p>
                {t('Capitec shows a code to scan each time. On the bank page you can tick “Skip the QR code next time”, then you only approve in the Capitec app.')}
              </p>
            )}
            {MARKET_SWITCH_ENABLED && (
              <p className="sa-link-test">
                {t('Test copy: this is a pretend bank. Use the login')} <code>user_good</code>
                {bank === 'capitec' ? '.' : <>{' '}{t('and the password')} <code>test</code>.</>}
              </p>
            )}
            <a
              className="btn-primary sa-link-open"
              href={page.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setOpened(true)}
            >
              {opened ? t('Open the bank page again') : t('Open {bank} sign-in', { bank: chosen?.name || '' })}
            </a>
            {opened && !message && <p className="sa-link-wait" role="status">{t('Waiting for you to finish...')}</p>}
            {message && <p className="sa-link-problem" role="alert">{message}</p>}
          </>
        )}

        {(step === 'done' || step === 'failed') && (
          <>
            <p style={{ whiteSpace: 'pre-line' }} role={step === 'failed' ? 'alert' : 'status'}>{message}</p>
            <button className="btn-primary" style={{ width: '100%' }} onClick={step === 'done' ? onClose : () => setStep('pick')}>
              {step === 'done' ? t('Done') : t('Try again')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

const STAGE_TEXT: Record<string, string> = {
  signing_in: 'Signing in to your bank...',
  awaiting_approval: 'Open your banking app and approve the sign-in.',
  awaiting_qr_scan: 'Scan this code with your Capitec app.',
  qr_expired: 'That code is too old.',
  fetching: 'Reading your payments...',
  decrypting: 'Almost done...',
};

/** Fetches one bank's new payments and shows each step while it happens. */
export function SaBankSyncDialog({
  linkId, bankName, onClose, onSynced, onSignIn,
}: { linkId: string; bankName: string; onClose: () => void; onSynced: () => void; onSignIn: () => void }) {
  const dialog = useDialogA11y();
  const [event, setEvent] = useState<SyncEvent>({ stage: 'preparing' });
  const started = useRef(false);
  const finished = !!event.state;
  const needsLogin = event.state === 'error' && ['bank_login_failed', 'choice_required', 'profile_not_found', 'kid_mismatch'].includes(event.code || '');

  useEffect(() => {
    if (started.current) return; // never two paid fetches for one press
    started.current = true;
    void syncBanklink(linkId, (e) => {
      if (e.stage !== 'still_working') setEvent(e);
    }).then((e) => {
      setEvent(e);
      onSynced();
    });
  }, [linkId, onSynced]);

  return (
    <div className="modal-overlay" {...dialog} role="dialog" aria-modal="true" aria-labelledby="sa-sync-title">
      <div className="modal">
        <div className="modal-header">
          <h2 id="sa-sync-title">{t('Update {bank}', { bank: bankName })}</h2>
          {finished && <button className="modal-close" onClick={onClose} aria-label={t('Close')}>×</button>}
        </div>
        <p style={{ whiteSpace: 'pre-line' }} role="status">
          {event.state === 'done'
            ? syncSummary(event)
            : event.state === 'error'
              ? banklinkError(event.code)
              : t(STAGE_TEXT[event.stage || ''] || 'Getting ready...')}
        </p>
        {event.state === 'done' && Number(event.accounts_failed || 0) > 0 && (
          <p className="sa-link-problem">{t('One of your accounts could not be read this time. Its old numbers are kept. Try again later.')}</p>
        )}
        {!finished && event.image && /^data:image\/(png|jpeg);base64,/.test(event.image) && (
          <img className="sa-link-qr" src={event.image} alt={t('Capitec code to scan')} />
        )}
        {finished && (
          <button className="btn-primary" style={{ width: '100%' }} onClick={needsLogin ? onSignIn : onClose}>
            {needsLogin ? t('Sign in again') : t('Done')}
          </button>
        )}
      </div>
    </div>
  );
}

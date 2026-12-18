import { useState, type FormEvent } from 'react';
import { api, modeLabel, niceDate, type FoundUser } from '../lib/api';
import { useT } from '../lib/i18n';

type Confirm = { kind: 'grant' | 'revoke' | 'delete' } | null;

export function Tools() {
  const { t } = useT();
  const [email, setEmail] = useState('');
  const [user, setUser] = useState<FoundUser | null>(null);
  const [searched, setSearched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [typed, setTyped] = useState('');

  async function find(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(''); setDone(''); setConfirm(null);
    try { setUser(await api.findUser(email.trim())); setSearched(true); }
    catch (err) { setError((err as Error).message); setUser(null); }
    setBusy(false);
  }

  async function act() {
    if (!user || !confirm) return;
    setBusy(true); setError('');
    try {
      if (confirm.kind === 'delete') {
        await api.deleteUser(user.id);
        setDone(t('tools.doneDelete', { email: user.email }));
        setUser(null); setSearched(false); setEmail('');
      } else {
        await api.setPro(user.id, confirm.kind === 'grant');
        setDone(t(confirm.kind === 'grant' ? 'tools.doneGrant' : 'tools.doneRevoke', { email: user.email }));
        setUser(await api.findUser(user.email));
      }
    } catch (err) { setError((err as Error).message); }
    setConfirm(null); setTyped(''); setBusy(false);
  }

  return (
    <div className="page narrow">
      <h1>{t('tools.title')}</h1>
      <p className="muted">{t('tools.sub')}</p>

      <form onSubmit={find} className="row">
        <label className="field grow">
          <span>{t('common.email')}</span>
          <input type="email" required value={email} onChange={e => setEmail(e.target.value)} autoComplete="off" spellCheck={false} />
        </label>
        <button className="btn primary" disabled={busy}>{t('tools.find')}</button>
      </form>

      {error && <p className="error" role="alert">{error}</p>}
      {done && <p className="ok" role="status">{done}</p>}
      {searched && !user && !error && <p className="muted">{t('tools.none')}</p>}

      {user && (
        <div className="card">
          <div className="card-head">
            <strong className="mono">{user.email}</strong>
            <span className={`badge ${user.is_pro ? 'pro' : ''}`}>{user.is_pro ? t('growth.pro') : t('growth.free')}</span>
          </div>
          <dl className="facts">
            <div><dt>{t('tools.mode')}</dt><dd>{modeLabel(user.mode)}</dd></div>
            <div><dt>{t('tools.joined')}</dt><dd>{niceDate(user.created_at)}</dd></div>
            <div><dt>{t('tools.lastSignIn')}</dt><dd>{niceDate(user.last_sign_in_at)}</dd></div>
            {user.is_pro && <div><dt>{t('tools.proUntil')}</dt><dd>{user.subscription_end ? niceDate(user.subscription_end) : t('tools.noEnd')}</dd></div>}
          </dl>
          {user.staff && <p className="muted">{t('tools.staff')}</p>}

          {!user.staff && !confirm && (
            <div className="actions">
              {user.is_pro
                ? <button className="btn" onClick={() => setConfirm({ kind: 'revoke' })}>{t('tools.takePro')}</button>
                : <button className="btn" onClick={() => setConfirm({ kind: 'grant' })}>{t('tools.givePro')}</button>}
              <button className="btn danger" onClick={() => setConfirm({ kind: 'delete' })}>{t('tools.delete')}</button>
            </div>
          )}

          {confirm && (
            <div className="confirm" role="group" aria-label={t('tools.confirm')}>
              {confirm.kind === 'delete' ? (
                <>
                  <p><b>{t('tools.deleteQ', { email: user.email })}</b> {t('tools.deleteWarn')}</p>
                  <label className="field">
                    <span>{t('tools.typeDelete')}</span>
                    <input value={typed} onChange={e => setTyped(e.target.value)} autoComplete="off" />
                  </label>
                </>
              ) : (
                <p>{t('tools.confirmFor', { action: confirm.kind === 'grant' ? t('tools.givePro') : t('tools.takePro'), email: user.email })}</p>
              )}
              <div className="actions">
                <button className={`btn ${confirm.kind === 'delete' ? 'danger' : 'primary'}`} disabled={busy || (confirm.kind === 'delete' && typed !== 'DELETE')} onClick={act}>
                  {busy ? t('common.working') : t('common.yes')}
                </button>
                <button className="btn ghost" onClick={() => { setConfirm(null); setTyped(''); }}>{t('common.cancel')}</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

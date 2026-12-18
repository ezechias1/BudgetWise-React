import { useState, type FormEvent } from 'react';
import { api, MODE_LABEL, niceDate, type FoundUser } from '../lib/api';

type Confirm = { kind: 'grant' | 'revoke' | 'delete' } | null;

export function Tools() {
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
        const r = await api.deleteUser(user.id);
        setDone(`${r.result}: ${user.email}`);
        setUser(null); setSearched(false); setEmail('');
      } else {
        const r = await api.setPro(user.id, confirm.kind === 'grant');
        setDone(`${r.result}: ${user.email}`);
        setUser(await api.findUser(user.email));
      }
    } catch (err) { setError((err as Error).message); }
    setConfirm(null); setTyped(''); setBusy(false);
  }

  return (
    <div className="page narrow">
      <h1>Tools</h1>
      <p className="muted">Find an account by its exact email to give Pro, take Pro away, or delete it.</p>

      <form onSubmit={find} className="row">
        <label className="field grow">
          <span>Email</span>
          <input type="email" required value={email} onChange={e => setEmail(e.target.value)} autoComplete="off" spellCheck={false} />
        </label>
        <button className="btn primary" disabled={busy}>Find</button>
      </form>

      {error && <p className="error" role="alert">{error}</p>}
      {done && <p className="ok" role="status">{done}</p>}
      {searched && !user && !error && <p className="muted">No account with that email.</p>}

      {user && (
        <div className="card">
          <div className="card-head">
            <strong className="mono">{user.email}</strong>
            <span className={`badge ${user.is_pro ? 'pro' : ''}`}>{user.is_pro ? 'Pro' : 'Free'}</span>
          </div>
          <dl className="facts">
            <div><dt>Mode</dt><dd>{MODE_LABEL[user.mode] ?? user.mode}</dd></div>
            <div><dt>Joined</dt><dd>{niceDate(user.created_at)}</dd></div>
            <div><dt>Last sign-in</dt><dd>{niceDate(user.last_sign_in_at)}</dd></div>
            {user.is_pro && <div><dt>Pro until</dt><dd>{user.subscription_end ? niceDate(user.subscription_end) : 'No end date'}</dd></div>}
          </dl>
          {user.staff && <p className="muted">This is an Insight account, so it can't be changed here.</p>}

          {!user.staff && !confirm && (
            <div className="actions">
              {user.is_pro
                ? <button className="btn" onClick={() => setConfirm({ kind: 'revoke' })}>Take Pro away</button>
                : <button className="btn" onClick={() => setConfirm({ kind: 'grant' })}>Give Pro for 30 days</button>}
              <button className="btn danger" onClick={() => setConfirm({ kind: 'delete' })}>Delete account</button>
            </div>
          )}

          {confirm && (
            <div className="confirm" role="group" aria-label="Confirm">
              {confirm.kind === 'delete' ? (
                <>
                  <p><b>Delete {user.email}?</b> This removes the account and all its data for good. It can't be undone.</p>
                  <label className="field">
                    <span>Type DELETE to confirm</span>
                    <input value={typed} onChange={e => setTyped(e.target.value)} autoComplete="off" />
                  </label>
                </>
              ) : (
                <p><b>{confirm.kind === 'grant' ? 'Give Pro for 30 days' : 'Take Pro away'}</b> for {user.email}?</p>
              )}
              <div className="actions">
                <button className={`btn ${confirm.kind === 'delete' ? 'danger' : 'primary'}`} disabled={busy || (confirm.kind === 'delete' && typed !== 'DELETE')} onClick={act}>
                  {busy ? 'Working…' : 'Yes, do it'}
                </button>
                <button className="btn ghost" onClick={() => { setConfirm(null); setTyped(''); }}>Cancel</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

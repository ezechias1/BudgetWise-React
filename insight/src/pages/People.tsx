import { useEffect, useState, type FormEvent } from 'react';
import { api, niceDate, type Person } from '../lib/api';

export function People() {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [temp, setTemp] = useState<{ email: string; pw: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [removing, setRemoving] = useState<Person | null>(null);

  const load = () => api.people().then(setPeople).catch(e => setError((e as Error).message));
  useEffect(() => { load(); }, []);

  async function add(e: FormEvent) {
    e.preventDefault();
    const clean = email.trim().toLowerCase();
    setBusy(true); setError(''); setNotice(''); setTemp(null); setCopied(false);
    try {
      const r = await api.addPerson(clean);
      if (r.already) setNotice(`${clean} can already sign in.`);
      else if (r.existing) setNotice(`${clean} already has a BudgetWise account, so they can sign in to Insight with their usual password. They'll set up a 6-digit code the first time.`);
      else if (r.temp_password) setTemp({ email: clean, pw: r.temp_password });
      setEmail('');
      await load();
    } catch (err) { setError((err as Error).message); }
    setBusy(false);
  }

  async function remove() {
    if (!removing) return;
    setBusy(true); setError('');
    try { await api.removePerson(removing.id); setNotice(`${removing.email} can no longer sign in to Insight.`); await load(); }
    catch (err) { setError((err as Error).message); }
    setRemoving(null); setBusy(false);
  }

  async function copy() {
    if (!temp) return;
    try { await navigator.clipboard.writeText(temp.pw); setCopied(true); } catch { /* select manually */ }
  }

  return (
    <div className="page narrow">
      <h1>People</h1>
      <p className="muted">Only the people listed here can sign in to Insight. Everyone needs a 6-digit code from an authenticator app.</p>

      <form onSubmit={add} className="row">
        <label className="field grow">
          <span>Add someone by email</span>
          <input type="email" required value={email} onChange={e => setEmail(e.target.value)} autoComplete="off" spellCheck={false} />
        </label>
        <button className="btn primary" disabled={busy}>{busy ? 'Adding…' : 'Add'}</button>
      </form>

      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="ok" role="status">{notice}</p>}

      {temp && (
        <div className="card temp" role="status">
          <p><b>{temp.email}</b> can now sign in. Send them this temporary password yourself. It is shown once only, and they'll choose their own when they sign in.</p>
          <div className="temp-row">
            <code className="mono">{temp.pw}</code>
            <button className="btn" type="button" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
          </div>
          <button className="link" type="button" onClick={() => setTemp(null)}>I've saved it, hide it</button>
        </div>
      )}

      <ul className="people">
        {people === null && <li className="muted">Loading…</li>}
        {people?.map(p => (
          <li key={p.id} className="person">
            <div>
              <strong className="mono">{p.email}</strong>
              <div className="tags">
                {p.founder && <span className="badge pro">Founder</span>}
                {p.you && <span className="badge">You</span>}
                <span className={`badge ${p.code_set_up ? 'good' : 'warn'}`}>{p.code_set_up ? 'Code set up' : 'Code not set up yet'}</span>
                {p.must_change_password && <span className="badge warn">Hasn't signed in yet</span>}
              </div>
              <p className="fine">Last sign-in: {niceDate(p.last_sign_in_at)}</p>
            </div>
            {!p.founder && !p.you && (
              removing?.id === p.id ? (
                <div className="actions">
                  <button className="btn danger" disabled={busy} onClick={remove}>Remove access</button>
                  <button className="btn ghost" onClick={() => setRemoving(null)}>Cancel</button>
                </div>
              ) : (
                <button className="btn ghost" onClick={() => setRemoving(p)}>Remove</button>
              )
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

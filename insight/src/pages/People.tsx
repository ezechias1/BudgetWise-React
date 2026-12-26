import { useEffect, useState, type FormEvent } from 'react';
import { api, niceDate, type Person } from '../lib/api';
import { useT } from '../lib/i18n';

export function People() {
  const { t } = useT();
  const [people, setPeople] = useState<Person[] | null>(null);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [removing, setRemoving] = useState<Person | null>(null);
  // Only the founder invites people. He's the one who confirms them.
  const iAmFounder = !!people?.some(p => p.you && p.founder);

  const load = () => api.people().then(setPeople).catch(e => setError((e as Error).message));
  useEffect(() => { load(); }, []);

  async function add(e: FormEvent) {
    e.preventDefault();
    const clean = email.trim().toLowerCase();
    setBusy(true); setError(''); setNotice('');
    try {
      await api.invite(clean);
      setNotice(t('people.invited', { email: clean }));
      setEmail('');
      await load();
    } catch (err) {
      const code = (err as Error).message;
      setError(code === 'already' ? t('people.already', { email: clean }) : code === 'bad_email' ? t('people.badEmail')
        : code === 'network' ? t('err.network') : t('people.sendFail'));
    }
    setBusy(false);
  }

  async function remove() {
    if (!removing) return;
    setBusy(true); setError('');
    try { await api.removePerson(removing.id); setNotice(t('people.removed', { email: removing.email })); await load(); }
    catch (err) { setError((err as Error).message); }
    setRemoving(null); setBusy(false);
  }

  return (
    <div className="page narrow">
      <h1>{t('people.title')}</h1>
      <p className="muted">{t('people.subInvite')}</p>

      {iAmFounder ? (
        <form onSubmit={add} className="row">
          <label className="field grow">
            <span>{t('people.addLabel')}</span>
            <input type="email" required value={email} onChange={e => setEmail(e.target.value)} autoComplete="off" spellCheck={false} />
          </label>
          <button className="btn primary" disabled={busy}>{busy ? t('common.adding') : t('people.invite')}</button>
        </form>
      ) : people && <p className="fine">{t('people.inviteOnly')}</p>}

      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="ok" role="status">{notice}</p>}

      <ul className="people">
        {people === null && <li className="muted">{t('common.loading')}</li>}
        {people?.map(p => (
          <li key={p.id} className="person">
            <div>
              {p.name && <strong>{p.name}</strong>} <span className={p.name ? 'mono muted' : 'mono'}>{p.email}</span>
              <div className="tags">
                {p.founder && <span className="badge pro">{t('people.founder')}</span>}
                {p.you && <span className="badge">{t('people.you')}</span>}
                {p.pending && <span className="badge warn">{t('people.pending')}</span>}
                {p.code_set_up && <span className="badge good">{t('people.codeSet')}</span>}
                {p.must_change_password && <span className="badge warn">{t('people.notSignedIn')}</span>}
              </div>
              <p className="fine">{t('people.lastSignIn', { date: niceDate(p.last_sign_in_at) })}</p>
            </div>
            {iAmFounder && !p.founder && !p.you && (
              removing?.id === p.id ? (
                <div className="actions">
                  <button className="btn danger" disabled={busy} onClick={remove}>{t('people.removeAccess')}</button>
                  <button className="btn ghost" onClick={() => setRemoving(null)}>{t('common.cancel')}</button>
                </div>
              ) : (
                <button className="btn ghost" onClick={() => setRemoving(p)}>{t('common.remove')}</button>
              )
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

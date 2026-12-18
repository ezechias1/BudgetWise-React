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
      if (r.already) setNotice(t('people.already', { email: clean }));
      else if (r.existing) setNotice(t('people.existing', { email: clean }));
      else if (r.temp_password) setTemp({ email: clean, pw: r.temp_password });
      setEmail('');
      await load();
    } catch (err) { setError((err as Error).message); }
    setBusy(false);
  }

  async function remove() {
    if (!removing) return;
    setBusy(true); setError('');
    try { await api.removePerson(removing.id); setNotice(t('people.removed', { email: removing.email })); await load(); }
    catch (err) { setError((err as Error).message); }
    setRemoving(null); setBusy(false);
  }

  async function copy() {
    if (!temp) return;
    try { await navigator.clipboard.writeText(temp.pw); setCopied(true); } catch { /* select manually */ }
  }

  return (
    <div className="page narrow">
      <h1>{t('people.title')}</h1>
      <p className="muted">{t('people.sub')}</p>

      <form onSubmit={add} className="row">
        <label className="field grow">
          <span>{t('people.addLabel')}</span>
          <input type="email" required value={email} onChange={e => setEmail(e.target.value)} autoComplete="off" spellCheck={false} />
        </label>
        <button className="btn primary" disabled={busy}>{busy ? t('common.adding') : t('common.add')}</button>
      </form>

      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="ok" role="status">{notice}</p>}

      {temp && (
        <div className="card temp" role="status">
          <p>{t('people.temp', { email: temp.email })}</p>
          <div className="temp-row">
            <code className="mono">{temp.pw}</code>
            <button className="btn" type="button" onClick={copy}>{copied ? t('people.copied') : t('people.copy')}</button>
          </div>
          <button className="link" type="button" onClick={() => setTemp(null)}>{t('people.hideTemp')}</button>
        </div>
      )}

      <ul className="people">
        {people === null && <li className="muted">{t('common.loading')}</li>}
        {people?.map(p => (
          <li key={p.id} className="person">
            <div>
              <strong className="mono">{p.email}</strong>
              <div className="tags">
                {p.founder && <span className="badge pro">{t('people.founder')}</span>}
                {p.you && <span className="badge">{t('people.you')}</span>}
                <span className={`badge ${p.code_set_up ? 'good' : 'warn'}`}>{p.code_set_up ? t('people.codeSet') : t('people.codeNotSet')}</span>
                {p.must_change_password && <span className="badge warn">{t('people.notSignedIn')}</span>}
              </div>
              <p className="fine">{t('people.lastSignIn', { date: niceDate(p.last_sign_in_at) })}</p>
            </div>
            {!p.founder && !p.you && (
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

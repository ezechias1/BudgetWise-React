import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, niceDate, type PilotPerson, type PilotStep } from '../lib/api';
import { ago, useT, type Key } from '../lib/i18n';

const STEPS: PilotStep[] = ['consent', 'setup', 'income', 'expense', 'bill', 'alerts', 'returned'];

export function Pilot() {
  const { t } = useT();
  const [people, setPeople] = useState<PilotPerson[] | null>(null);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [removing, setRemoving] = useState<string | null>(null);

  const load = useCallback(() => api.pilot().then(setPeople).catch(e => setError((e as Error).message)), []);
  useEffect(() => { load(); }, [load]);

  async function add(e: FormEvent) {
    e.preventDefault();
    const clean = email.trim().toLowerCase();
    setBusy(true); setError(''); setNotice('');
    try {
      const r = await api.pilotAdd(clean);
      if (!r.ok) setError(t('pilot.notFound'));
      else { setNotice(r.already ? t('pilot.already', { email: clean }) : t('pilot.added', { email: clean })); setEmail(''); await load(); }
    } catch (err) { setError((err as Error).message); }
    setBusy(false);
  }

  async function remove(p: PilotPerson) {
    setBusy(true); setError('');
    try { await api.pilotRemove(p.user_id); setNotice(t('pilot.removed', { email: p.email })); await load(); }
    catch (err) { setError((err as Error).message); }
    setRemoving(null); setBusy(false);
  }

  return (
    <div className="page wide">
      <div className="page-head">
        <div>
          <h1>{t('pilot.title')}</h1>
          <p className="muted">{t('pilot.sub')}</p>
        </div>
        {people && <span className="badge pro big">{t('pilot.count', { n: people.length })}</span>}
      </div>

      <form onSubmit={add} className="row narrow-row">
        <label className="field grow">
          <span>{t('pilot.addLabel')}</span>
          <input type="email" required value={email} onChange={e => setEmail(e.target.value)} autoComplete="off" spellCheck={false} />
        </label>
        <button className="btn primary" disabled={busy}>{busy ? t('common.adding') : t('common.add')}</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="ok" role="status">{notice}</p>}

      {people === null && !error && <p className="muted">{t('common.loading')}</p>}
      {people && people.length === 0 && <p className="empty">{t('pilot.empty')}</p>}

      <ul className="pilots">
        {people?.map(p => {
          const done = STEPS.filter(s => p.steps[s]).length;
          return (
            <li key={p.user_id} className="pilot">
              <div className="pilot-head">
                <strong className="mono">{p.email}</strong>
                <span className="fine nomargin">{t('pilot.progress', { done, total: STEPS.length })}</span>
              </div>
              <div className="progress" aria-hidden="true"><span style={{ width: `${(done / STEPS.length) * 100}%` }} /></div>
              <ol className="steps">
                {STEPS.map(s => (
                  <li key={s} className={p.steps[s] ? 'done' : ''}>
                    <span className="tick" aria-hidden="true">{p.steps[s] ? '✓' : ''}</span>
                    <span>{t(`pilot.step.${s}` as Key)}</span>
                    <span className="sr-only">{p.steps[s] ? '✓' : '✗'}</span>
                  </li>
                ))}
              </ol>
              <div className="pilot-foot">
                <span className="fine nomargin">
                  {t('pilot.joined', { date: niceDate(p.joined) })} · {p.last_seen ? t('pilot.lastSeen', { date: ago(p.last_seen) }) : t('pilot.notSeen')} · {p.days_used === 1 ? t('pilot.day1') : t('pilot.days', { n: p.days_used })}
                </span>
                {removing === p.user_id ? (
                  <span className="actions">
                    <span className="fine nomargin">{t('pilot.removeQ')}</span>
                    <button className="btn small danger" disabled={busy} onClick={() => remove(p)}>{t('common.remove')}</button>
                    <button className="btn small ghost" onClick={() => setRemoving(null)}>{t('common.cancel')}</button>
                  </span>
                ) : (
                  <button className="btn small ghost" onClick={() => setRemoving(p.user_id)}>{t('common.remove')}</button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="fine">{t('pilot.fine')}</p>
    </div>
  );
}

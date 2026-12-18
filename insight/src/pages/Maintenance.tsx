import { useCallback, useEffect, useState } from 'react';
import { api, niceDate, screenName, type Health, type Problem, type ProblemStatus } from '../lib/api';
import { ago, num, useT, type Key } from '../lib/i18n';

type Filter = 'open' | ProblemStatus | 'all';

export function Maintenance() {
  const { t } = useT();
  const [health, setHealth] = useState<Health | null>(null);
  const [problems, setProblems] = useState<Problem[] | null>(null);
  const [filter, setFilter] = useState<Filter>('open');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true); setError('');
    try {
      const [h, p] = await Promise.all([api.health(), api.problems()]);
      setHealth(h); setProblems(p);
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }, []);

  useEffect(() => {
    load();
    const id = window.setInterval(() => { if (!document.hidden) load(); }, 120_000);
    return () => window.clearInterval(id);
  }, [load]);

  const shown = (problems ?? []).filter(p =>
    filter === 'all' ? true : filter === 'open' ? p.status !== 'fixed' : p.status === filter);

  const filters: { id: Filter; label: string; n?: number }[] = [
    { id: 'open', label: t('mt.filter.open'), n: problems?.filter(p => p.status !== 'fixed').length },
    { id: 'new', label: t('mt.status.new'), n: problems?.filter(p => p.status === 'new').length },
    { id: 'fixing', label: t('mt.status.fixing'), n: problems?.filter(p => p.status === 'fixing').length },
    { id: 'fixed', label: t('mt.status.fixed'), n: problems?.filter(p => p.status === 'fixed').length },
    { id: 'all', label: t('common.all'), n: problems?.length },
  ];

  return (
    <div className="page wide">
      <div className="page-head">
        <div>
          <h1>{t('mt.title')}</h1>
          <p className="muted">{t('mt.sub')}</p>
        </div>
        <div className="head-side">
          {health && <span className="fine nomargin">{t('common.updated', { time: ago(health.generated_at) })}</span>}
          <button className="btn small" onClick={load} disabled={busy}>{busy ? t('common.loading') : t('common.refresh')}</button>
        </div>
      </div>

      {error && <p className="error" role="alert">{error}</p>}

      {health && (
        <>
          <div className="tiles four">
            <Count label={t('mt.count.new')} n={health.open_new} tone={health.open_new ? 'warn' : ''} />
            <Count label={t('mt.count.fixing')} n={health.open_fixing} />
            <Count label={t('mt.count.fixed')} n={health.fixed_7d} tone="good" />
            <Count label={t('mt.count.seen')} n={health.seen_24h} />
          </div>

          <h2>{t('mt.health')}</h2>
          <div className="health">
            {health.checks.map(c => {
              const state = c.last_ok === null ? 'idle' : c.last_ok ? 'good' : 'bad';
              return (
                <div key={c.name} className={`hcard ${state}`}>
                  <div className="hcard-top">
                    <span className={`led ${state}`} aria-hidden="true" />
                    <strong>{label(t, `mt.check.${c.name}`, c.name)}</strong>
                    <span className="hstate">{state === 'idle' ? t('mt.noCheck') : state === 'good' ? t('mt.ok') : t('mt.bad')}</span>
                  </div>
                  <p className="fine nomargin">{t('mt.checks24', { ok: c.ok_24h, fail: c.fail_24h })}</p>
                  <p className="fine nomargin">{t('mt.lastCheck', { time: ago(c.last_at) })}</p>
                </div>
              );
            })}
            <div className="hcard">
              <div className="hcard-top">
                <span className={`led ${health.db_bytes > 400e6 ? 'bad' : 'good'}`} aria-hidden="true" />
                <strong>{t('mt.db')}</strong>
                <span className="hstate mono">{num(Math.round(health.db_bytes / 1e6))} MB</span>
              </div>
              <div className="bar meter"><span className="fill country" style={{ width: `${Math.min(100, health.db_bytes / 5e6)}%` }} /></div>
              <p className="fine nomargin">{t('mt.dbNote')}</p>
            </div>
          </div>

          <h2>{t('mt.jobs')}</h2>
          <ul className="jobs">
            {health.jobs.map(j => {
              const state = !j.active ? 'idle' : j.last_status === 'failed' ? 'bad' : j.last_status ? 'good' : 'idle';
              return (
                <li key={j.name}>
                  <span className={`led ${state}`} aria-hidden="true" />
                  <span className="job-name">{label(t, `mt.job.${j.name}`, j.name)}</span>
                  <span className="fine nomargin">
                    {!j.active ? t('mt.jobPaused') : j.last_at ? t('mt.jobLast', { time: ago(j.last_at) }) : t('mt.jobNever')}
                    {j.fails_7d > 0 && <> · <span className="warn-text">{t('mt.jobFails', { n: j.fails_7d })}</span></>}
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}

      <div className="filters" role="tablist" aria-label={t('mt.title')}>
        {filters.map(f => (
          <button key={f.id} role="tab" aria-selected={filter === f.id} className="chip" onClick={() => setFilter(f.id)}>
            {f.label}{f.n !== undefined && <span className="chip-n">{f.n}</span>}
          </button>
        ))}
      </div>

      {problems === null && !error && <p className="muted">{t('common.loading')}</p>}
      {problems && shown.length === 0 && <p className="empty">{t('mt.empty')}</p>}
      <ul className="problems">
        {shown.map(p => <ProblemRow key={p.id} p={p} onChanged={load} />)}
      </ul>
      <p className="fine">{t('mt.privacy')}</p>
    </div>
  );
}

function label(t: (k: Key) => string, key: string, fallback: string) {
  const s = t(key as Key);
  return s === key ? fallback : s;
}

function Count({ label: l, n, tone = '' }: { label: string; n: number; tone?: string }) {
  return (
    <div className={`tile ${tone}`}>
      <span className="tile-label">{l}</span>
      <span className="tile-value">{num(n)}</span>
    </div>
  );
}

function ProblemRow({ p, onChanged }: { p: Problem; onChanged: () => void }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState(p.status_note ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  async function set(status: ProblemStatus) {
    setBusy(true); setError('');
    try { await api.setProblemStatus(p.id, status, note); onChanged(); }
    catch (e) { setError((e as Error).message); }
    setBusy(false);
  }
  async function del() {
    setBusy(true); setError('');
    try { await api.deleteProblem(p.id); onChanged(); }
    catch (e) { setError((e as Error).message); setBusy(false); }
  }

  return (
    <li className={`problem ${p.status}`}>
      <button className="problem-head" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <span className={`status-pill ${p.status}`}>{t(`mt.status.${p.status}` as Key)}</span>
        <span className="problem-title">{p.title}</span>
        <span className="problem-meta">
          <span className={`src ${p.source}`}>{t(`mt.src.${p.source}` as Key)}</span>
          <span>{p.count === 1 ? t('mt.once') : t('mt.times', { n: num(p.count) })}</span>
          {p.users_affected > 0 && <span>{p.users_affected === 1 ? t('mt.person') : t('mt.people', { n: p.users_affected })}</span>}
          <span>{ago(p.last_seen)}</span>
        </span>
      </button>
      {open && (
        <div className="problem-body">
          {p.came_back > 0 && <p className="warn-text">{t('mt.cameBack', { n: p.came_back })}</p>}
          <dl className="facts">
            <div><dt>{t('mt.firstSeen')}</dt><dd>{niceDate(p.first_seen)}</dd></div>
            <div><dt>{t('mt.lastSeen')}</dt><dd>{niceDate(p.last_seen)}</dd></div>
            {p.page && <div><dt>{t('mt.page')}</dt><dd>{screenName(p.page)} <span className="muted mono small">{p.page}</span></dd></div>}
            {p.app_version && <div><dt>{t('mt.version')}</dt><dd className="mono">{p.app_version}</dd></div>}
            {p.device && <div><dt>{t('mt.device')}</dt><dd>{p.device}</dd></div>}
          </dl>
          {p.detail && <pre className="detail">{p.detail}</pre>}
          <label className="field">
            <span>{t('mt.note')}</span>
            <input value={note} maxLength={300} onChange={e => setNote(e.target.value)} />
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          {confirmDelete ? (
            <div className="confirm">
              <p>{t('mt.deleteQ')}</p>
              <div className="actions">
                <button className="btn danger" disabled={busy} onClick={del}>{t('common.delete')}</button>
                <button className="btn ghost" onClick={() => setConfirmDelete(false)}>{t('common.cancel')}</button>
              </div>
            </div>
          ) : (
            <div className="actions">
              {p.status !== 'fixing' && <button className="btn" disabled={busy} onClick={() => set('fixing')}>{t('mt.markFixing')}</button>}
              {p.status !== 'fixed' && <button className="btn primary" disabled={busy} onClick={() => set('fixed')}>{t('mt.markFixed')}</button>}
              {p.status !== 'new' && <button className="btn" disabled={busy} onClick={() => set('new')}>{t('mt.markNew')}</button>}
              <button className="btn ghost" disabled={busy} onClick={() => setConfirmDelete(true)}>{t('common.delete')}</button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

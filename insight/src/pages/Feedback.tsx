import { useCallback, useEffect, useState } from 'react';
import { api, niceDate, screenName, type FeedbackData, type FeedbackItem } from '../lib/api';
import { num, useT, type Key } from '../lib/i18n';

type Filter = 'all' | FeedbackItem['status'];

export function Feedback() {
  const { t } = useT();
  const [data, setData] = useState<FeedbackData | null>(null);
  const [filter, setFilter] = useState<Filter>('new');
  const [error, setError] = useState('');

  const load = useCallback(() => api.feedback().then(setData).catch(e => setError((e as Error).message)), []);
  useEffect(() => { load(); }, [load]);

  async function set(id: number, status: FeedbackItem['status']) {
    try { await api.setFeedbackStatus(id, status); await load(); } catch (e) { setError((e as Error).message); }
  }

  const items = (data?.items ?? []).filter(i => filter === 'all' || i.status === filter);
  const maxStar = Math.max(1, ...Object.values(data?.stars ?? {}));

  return (
    <div className="page narrow">
      <h1>{t('fb.title')}</h1>
      <p className="muted">{t('fb.sub')}</p>
      {error && <p className="error" role="alert">{error}</p>}

      {data && (
        <div className="card rating-card">
          <div>
            <span className="tile-label">{t('fb.average')}</span>
            <div className="big-rating">
              <span className="mono">{data.average !== null ? data.average.toLocaleString(undefined, { minimumFractionDigits: 1 }) : '–'}</span>
              <Stars n={Math.round(data.average ?? 0)} />
            </div>
            <span className="fine nomargin">{data.ratings ? t('fb.ratings', { n: num(data.ratings) }) : t('fb.noRatings')}</span>
          </div>
          <ul className="star-bars">
            {[5, 4, 3, 2, 1].map(s => {
              const n = data.stars[String(s)] ?? 0;
              return (
                <li key={s}>
                  <span className="mono">{s}★</span>
                  <span className="bar"><span className="fill star" style={{ width: `${(n / maxStar) * 100}%` }} /></span>
                  <span className="mono n">{n}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="filters" role="tablist" aria-label={t('fb.title')}>
        {(['new', 'read', 'done', 'all'] as Filter[]).map(f => (
          <button key={f} role="tab" aria-selected={filter === f} className="chip" onClick={() => setFilter(f)}>
            {f === 'all' ? t('common.all') : t(`fb.status.${f}` as Key)}
            <span className="chip-n">{(data?.items ?? []).filter(i => f === 'all' || i.status === f).length}</span>
          </button>
        ))}
      </div>

      {!data && !error && <p className="muted">{t('common.loading')}</p>}
      {data && items.length === 0 && <p className="empty">{t('fb.empty')}</p>}
      <ul className="feedback-list">
        {items.map(i => (
          <li key={i.id} className={`fb ${i.status}`}>
            <div className="fb-top">
              <span className={`kind ${i.kind}`}>{t(`fb.kind.${i.kind}` as Key)}</span>
              {i.rating && <Stars n={i.rating} label={t('fb.stars', { n: i.rating })} />}
              <span className="fine nomargin push">{niceDate(i.created_at)}</span>
            </div>
            <p className={i.message ? 'fb-msg' : 'fb-msg muted'}>{i.message ?? t('fb.ratingOnly')}</p>
            <p className="fine nomargin">{[screenName(i.page), i.device, i.app_version].filter(Boolean).join(' · ')}</p>
            <div className="actions">
              {i.status !== 'read' && <button className="btn small" onClick={() => set(i.id, 'read')}>{t('fb.markRead')}</button>}
              {i.status !== 'done' && <button className="btn small" onClick={() => set(i.id, 'done')}>{t('fb.markDone')}</button>}
              {i.status !== 'new' && <button className="btn small ghost" onClick={() => set(i.id, 'new')}>{t('fb.markNew')}</button>}
            </div>
          </li>
        ))}
      </ul>
      <p className="fine">{t('fb.problems')}</p>
    </div>
  );
}

function Stars({ n, label }: { n: number; label?: string }) {
  return (
    <span className="stars" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {[1, 2, 3, 4, 5].map(i => <span key={i} className={i <= n ? 'on' : ''}>★</span>)}
    </span>
  );
}

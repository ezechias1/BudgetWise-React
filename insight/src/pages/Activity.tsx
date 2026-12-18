import { useEffect, useState } from 'react';
import { api, niceDate, screenName, type Activity as Data } from '../lib/api';
import { locale, num, useT } from '../lib/i18n';

export function Activity() {
  const { t } = useT();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');

  useEffect(() => { api.activity().then(setData).catch(e => setError((e as Error).message)); }, []);

  if (error) return <div className="page wide"><p className="error" role="alert">{error}</p></div>;

  const max = Math.max(1, ...(data?.by_day.flatMap(d => [d.active, d.signups]) ?? [1]));
  const topViews = Math.max(1, ...(data?.pages.map(p => p.views) ?? [1]));

  return (
    <div className="page wide">
      <h1>{t('act.title')}</h1>
      <p className="muted">{t('act.sub')}</p>

      {!data ? <p className="muted pad">{t('common.loading')}</p> : (
        <>
          <div className="tiles six">
            <Tile label={t('act.today')} n={data.active_today} />
            <Tile label={t('act.7d')} n={data.active_7d} />
            <Tile label={t('act.30d')} n={data.active_30d} />
            <Tile label={t('act.accounts')} n={data.people} />
            <Tile label={t('act.stopped')} n={data.stopped} tone={data.stopped ? 'warn' : ''} />
            <Tile label={t('act.cameBack')} n={data.came_back} tone="good" />
          </div>
          <p className="fine">{data.tracking_since ? t('act.since', { date: niceDate(data.tracking_since) }) : t('act.notYet')}</p>

          <h2>{t('act.chart')}</h2>
          <div className="legend">
            <span><i className="sw active" /> {t('act.active')}</span>
            <span><i className="sw signups" /> {t('act.signups')}</span>
          </div>
          <div className="dual" role="img" aria-label={t('act.chartLabel')}>
            {data.by_day.map(d => {
              const day = new Date(d.day + 'T12:00:00').toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
              return (
                <div key={d.day} className="dual-col" title={`${day}: ${t('act.active')} ${d.active}, ${t('act.signups')} ${d.signups}`}>
                  <span className="b active" style={{ height: `${(d.active / max) * 100}%` }} />
                  <span className="b signups" style={{ height: `${(d.signups / max) * 100}%` }} />
                </div>
              );
            })}
          </div>
          <div className="axis fine nomargin">
            <span>{new Date(data.by_day[0]?.day + 'T12:00:00').toLocaleDateString(locale(), { day: 'numeric', month: 'short' })}</span>
            <span>{t('act.today')}</span>
          </div>

          <h2>{t('act.features')}</h2>
          {data.pages.length === 0 ? <p className="empty">{t('act.noScreens')}</p> : (
            <table className="table">
              <thead><tr><th scope="col">{t('act.screen')}</th><th scope="col" className="num">{t('act.opens')}</th><th scope="col" className="num">{t('act.people')}</th></tr></thead>
              <tbody>
                {data.pages.map(p => (
                  <tr key={p.page}>
                    <th scope="row">
                      <span className="screen-name">{screenName(p.page)}</span>
                      <span className="bar thin"><span className="fill country" style={{ width: `${(p.views / topViews) * 100}%` }} /></span>
                    </th>
                    <td className="num mono">{num(p.views)}</td>
                    <td className="num mono">{num(p.people)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="fine">{t('act.fine')}</p>
        </>
      )}
    </div>
  );
}

function Tile({ label, n, tone = '' }: { label: string; n: number; tone?: string }) {
  return (
    <div className={`tile ${tone}`}>
      <span className="tile-label">{label}</span>
      <span className="tile-value">{num(n)}</span>
    </div>
  );
}

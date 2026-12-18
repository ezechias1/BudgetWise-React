import { useCallback, useEffect, useRef, useState } from 'react';
import { api, countryName, flag, modeLabel, type Stats } from '../lib/api';
import { num, useT } from '../lib/i18n';
import type { GrowthJar } from '../jar/GrowthJar';

const LAST_KEY = 'insight-last-total';
const GOALS = [10, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000];
const nextGoal = (n: number) => GOALS.find(g => g > n) ?? Math.ceil((n + 1) / 100000) * 100000;

function useMedia(q: string) {
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setM(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [q]);
  return m;
}

export function Growth() {
  const { t } = useT();
  const host = useRef<HTMLDivElement>(null);
  const jarRef = useRef<GrowthJar | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState('');
  const [count, setCount] = useState(0);
  const [split, setSplit] = useState(false);
  const [paused, setPaused] = useState(false);
  const [toast, setToast] = useState('');
  const [noGl, setNoGl] = useState(false);
  const reduced = useMedia('(prefers-reduced-motion: reduce)');
  const lite = useMedia('(max-width: 760px), (pointer: coarse)') || (navigator.hardwareConcurrency ?? 8) <= 4;

  const toggleSplit = useCallback(() => {
    setSplit(s => { jarRef.current?.setSplit(!s); return !s; });
  }, []);

  // Build the jar once, then load the numbers into it.
  useEffect(() => {
    let cancelled = false;
    let jar: GrowthJar | null = null;
    let timer = 0;

    (async () => {
      let first: Stats;
      try { first = await api.stats(); } catch (e) { if (!cancelled) setError((e as Error).message); return; }
      if (cancelled) return;
      setStats(first);

      const mod = await import('../jar/GrowthJar');
      if (cancelled || !host.current) return;
      if (!mod.webglAvailable()) { setNoGl(true); setCount(first.total); return; }

      const last = Number(localStorage.getItem(LAST_KEY));
      const seenBefore = localStorage.getItem(LAST_KEY) !== null && Number.isFinite(last);
      const drops = seenBefore ? Math.max(0, first.total - last) : Math.min(first.new_this_week, 12);
      const celebrateAbove = seenBefore ? last : first.total - Math.min(drops, 12);

      try {
        jar = new mod.GrowthJar(host.current, {
          lite,
          onCount: setCount,
          onTap: toggleSplit,
          onCelebrate: g => { setToast(t('growth.reached', { n: num(g) })); window.setTimeout(() => setToast(''), 5000); },
        });
      } catch { setNoGl(true); setCount(first.total); return; }
      jarRef.current = jar;
      jar.setBands(first.by_mode.personal, first.by_mode.family, first.by_mode.business);
      const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      jar.start(first.total, drops, celebrateAbove, !calm);
      if (calm) { jar.setPaused(true); setPaused(true); setCount(first.total); } else jar.startLoop();
      localStorage.setItem(LAST_KEY, String(first.total));

      // Check for new sign-ups every minute while the page is open.
      timer = window.setInterval(async () => {
        if (document.hidden) return;
        try {
          const s = await api.stats();
          if (cancelled) return;
          setStats(s);
          jar?.setBands(s.by_mode.personal, s.by_mode.family, s.by_mode.business);
          jar?.update(s.total, !jar.isPaused());
          if (jar?.isPaused()) setCount(s.total);
          localStorage.setItem(LAST_KEY, String(s.total));
        } catch { /* keep showing the last numbers */ }
      }, 60_000);
    })();

    return () => { cancelled = true; window.clearInterval(timer); jar?.dispose(); jarRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function togglePause() {
    const j = jarRef.current;
    if (!j) return;
    const p = !paused;
    j.setPaused(p);
    setPaused(p);
    if (p && stats) setCount(stats.total);
  }

  function preview() {
    const s = stats;
    if (!s || !jarRef.current) return;
    const passed = [...GOALS].reverse().find(g => g <= s.total) ?? 10;
    jarRef.current.celebrate(passed);
    setPaused(false);
  }

  if (error) return <div className="page"><p className="error" role="alert">{error}</p></div>;

  const total = stats?.total ?? 0;
  const goal = nextGoal(total);
  const modes = stats ? (['personal', 'family', 'business'] as const).map(k => ({ k, n: stats.by_mode[k] })) : [];
  const maxDay = Math.max(1, ...(stats?.last_30_days.map(d => d.count) ?? [1]));

  return (
    <div className="growth">
      <section className="stage" aria-label={t('growth.jarStage')}>
        <div
          ref={host}
          className="jar-host"
          role="img"
          aria-label={stats ? t('growth.jar', { n: num(total), goal: num(goal) }) : t('growth.jarLoading')}
        />
        {noGl && <FlatJar total={total} />}
        <div className="stage-top">
          <div className="big-count" aria-live="polite">
            <span className="num">{num(count)}</span>
            <span className="unit">{t('growth.users')}</span>
          </div>
          <p className="muted to-go">{stats ? t('growth.toGo', { n: num(goal - total), goal: num(goal) }) : t('common.loading')}</p>
        </div>
        <div className="stage-controls">
          <button className="chip" aria-pressed={split} onClick={toggleSplit}>{split ? t('growth.hideSplit') : t('growth.showSplit')}</button>
          {!noGl && <button className="chip" onClick={togglePause}>{paused ? t('growth.play') : t('growth.pause')}</button>}
          {!noGl && <button className="chip ghost" onClick={preview}>{t('growth.preview')}</button>}
          {!split && !noGl && <p className="hint">{reduced && paused ? t('growth.motionOff') : t('growth.drag')}</p>}
        </div>
        {toast && <div className="toast" role="status">{toast}</div>}
      </section>

      <aside className="panel">
        <div className="tiles">
          <Tile label={t('growth.thisWeek')} value={stats?.new_this_week} />
          <Tile label={t('growth.today')} value={stats?.new_today} />
          <Tile label={t('growth.pro')} value={stats?.pro} />
        </div>

        {split && stats ? (
          <div className="split">
            <h2>{t('growth.byMode')}</h2>
            <ul className="bars">
              {modes.map(({ k, n }) => (
                <li key={k}>
                  <span className={`dot ${k}`} aria-hidden="true" />
                  <span className="name">{modeLabel(k)}</span>
                  <span className="bar"><span className={`fill ${k}`} style={{ width: `${total ? (n / total) * 100 : 0}%` }} /></span>
                  <span className="n">{n}</span>
                </li>
              ))}
            </ul>

            <h2>{t('growth.freePro')}</h2>
            <div className="freepro">
              <span className="fp free" style={{ flexGrow: Math.max(stats.free, 0.0001) }}>{t('growth.free')} {stats.free}</span>
              <span className="fp pro" style={{ flexGrow: Math.max(stats.pro, 0.0001) }}>{t('growth.pro')} {stats.pro}</span>
            </div>

            <h2>{t('growth.countries')}</h2>
            <ul className="bars countries">
              {stats.by_country.map(c => (
                <li key={c.code}>
                  <span className="flag" aria-hidden="true">{flag(c.code) || '·'}</span>
                  <span className="name">{countryName(c.code)}</span>
                  <span className="bar"><span className="fill country" style={{ width: `${total ? (c.count / total) * 100 : 0}%` }} /></span>
                  <span className="n">{c.count}</span>
                </li>
              ))}
            </ul>
            <p className="fine">{t('growth.fineMode')}</p>
          </div>
        ) : (
          <div className="split-hint">
            <p>{t('growth.splitHint')}</p>
          </div>
        )}

        {stats && (
          <div className="days">
            <h2>{t('growth.signups30')}</h2>
            <div className="spark" role="img" aria-label={t('growth.spark', { n: maxDay })}>
              {stats.last_30_days.map(d => (
                <span key={d.day} title={`${d.day}: ${d.count}`} style={{ height: `${(d.count / maxDay) * 100}%` }} className={d.count ? '' : 'zero'} />
              ))}
            </div>
          </div>
        )}
        <p className="fine">{t('growth.fine')}</p>
      </aside>
    </div>
  );
}

function Tile({ label, value }: { label: string; value?: number }) {
  return (
    <div className="tile">
      <span className="tile-label">{label}</span>
      <span className="tile-value">{value === undefined ? '–' : num(value)}</span>
    </div>
  );
}

function FlatJar({ total }: { total: number }) {
  const top = total <= 100 ? 100 : GOALS.find(g => g >= total) ?? total;
  return (
    <div className="flat-jar" aria-hidden="true">
      <div className="flat-fill" style={{ height: `${Math.min(100, (total / top) * 100)}%` }} />
    </div>
  );
}


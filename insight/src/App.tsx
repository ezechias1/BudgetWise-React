import { lazy, Suspense, useEffect, useState } from 'react';
import { ApprovePage, Gate, InvitePage, JarMark } from './auth/Gate';
import { configured } from './lib/supabase';
import { LangProvider, LangSwitch, useT, type Key } from './lib/i18n';

const Growth = lazy(() => import('./pages/Growth').then(m => ({ default: m.Growth })));
const Activity = lazy(() => import('./pages/Activity').then(m => ({ default: m.Activity })));
const Maintenance = lazy(() => import('./pages/Maintenance').then(m => ({ default: m.Maintenance })));
const Feedback = lazy(() => import('./pages/Feedback').then(m => ({ default: m.Feedback })));
const Pilot = lazy(() => import('./pages/Pilot').then(m => ({ default: m.Pilot })));
const Tools = lazy(() => import('./pages/Tools').then(m => ({ default: m.Tools })));
const People = lazy(() => import('./pages/People').then(m => ({ default: m.People })));

const TABS = ['growth', 'activity', 'maintenance', 'feedback', 'pilot', 'tools', 'people'] as const;
type Tab = (typeof TABS)[number];

function readTab(): Tab {
  const h = window.location.hash.replace('#', '');
  return ((TABS as readonly string[]).includes(h) ? h : 'growth') as Tab;
}

export default function App() {
  return (
    <LangProvider>
      <Root />
    </LangProvider>
  );
}

// Links from emails: #invite=<token> (partner) and #approve=<token> (founder).
// Read once, then taken out of the address bar so they aren't left in history.
const emailLink = (() => {
  const m = window.location.hash.match(/^#(invite|approve)=([A-Za-z0-9_-]{43})$/);
  if (m) window.history.replaceState(null, '', window.location.pathname);
  return m ? { kind: m[1] as 'invite' | 'approve', token: m[2] } : null;
})();

function Root() {
  const { t } = useT();
  if (!configured) return <main className="gate"><p className="error">{t('common.missing')}</p></main>;
  if (emailLink?.kind === 'invite') return <InvitePage token={emailLink.token} />;
  if (emailLink?.kind === 'approve') return <ApprovePage token={emailLink.token} />;
  return <Gate>{(email, signOut) => <Shell email={email} signOut={signOut} />}</Gate>;
}

function Shell({ email, signOut }: { email: string; signOut: () => void }) {
  const { t } = useT();
  const [tab, setTab] = useState<Tab>(readTab);
  useEffect(() => {
    const on = () => setTab(readTab());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  return (
    <div className="shell">
      <header className="top">
        <div className="brand"><JarMark /> <span>Insight</span></div>
        <nav aria-label={t('common.pages')}>
          {TABS.map(id => (
            <a key={id} href={`#${id}`} aria-current={tab === id ? 'page' : undefined}>{t(`tab.${id}` as Key)}</a>
          ))}
        </nav>
        <div className="who">
          <LangSwitch />
          <span className="muted mono who-email">{email}</span>
          <button className="btn ghost small" onClick={signOut}>{t('common.signOut')}</button>
        </div>
      </header>
      <main>
        <Suspense fallback={<p className="muted page">{t('common.loading')}</p>}>
          {tab === 'growth' && <Growth />}
          {tab === 'activity' && <Activity />}
          {tab === 'maintenance' && <Maintenance />}
          {tab === 'feedback' && <Feedback />}
          {tab === 'pilot' && <Pilot />}
          {tab === 'tools' && <Tools />}
          {tab === 'people' && <People />}
        </Suspense>
      </main>
    </div>
  );
}

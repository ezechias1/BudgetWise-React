import { lazy, Suspense, useEffect, useState } from 'react';
import { Gate, JarMark } from './auth/Gate';
import { configured } from './lib/supabase';

const Growth = lazy(() => import('./pages/Growth').then(m => ({ default: m.Growth })));
const Tools = lazy(() => import('./pages/Tools').then(m => ({ default: m.Tools })));
const People = lazy(() => import('./pages/People').then(m => ({ default: m.People })));

type Tab = 'growth' | 'tools' | 'people';
const TABS: { id: Tab; label: string }[] = [
  { id: 'growth', label: 'Growth' },
  { id: 'tools', label: 'Tools' },
  { id: 'people', label: 'People' },
];

function readTab(): Tab {
  const h = window.location.hash.replace('#', '');
  return (TABS.some(t => t.id === h) ? h : 'growth') as Tab;
}

export default function App() {
  if (!configured) return <main className="gate"><p className="error">Insight is missing its settings.</p></main>;
  return <Gate>{(email, signOut) => <Shell email={email} signOut={signOut} />}</Gate>;
}

function Shell({ email, signOut }: { email: string; signOut: () => void }) {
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
        <nav aria-label="Pages">
          {TABS.map(t => (
            <a key={t.id} href={`#${t.id}`} aria-current={tab === t.id ? 'page' : undefined}>{t.label}</a>
          ))}
        </nav>
        <div className="who">
          <span className="muted mono who-email">{email}</span>
          <button className="btn ghost small" onClick={signOut}>Sign out</button>
        </div>
      </header>
      <main>
        <Suspense fallback={<p className="muted page">Loading…</p>}>
          {tab === 'growth' && <Growth />}
          {tab === 'tools' && <Tools />}
          {tab === 'people' && <People />}
        </Suspense>
      </main>
    </div>
  );
}

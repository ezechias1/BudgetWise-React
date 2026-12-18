import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { supabase } from '../lib/supabase';
import { api } from '../lib/api';

type Step =
  | { kind: 'loading' }
  | { kind: 'signin'; note?: string }
  | { kind: 'newpass' }
  | { kind: 'enroll'; factorId: string; qr: string; secret: string }
  | { kind: 'verify'; factorId: string }
  | { kind: 'in'; email: string };

/**
 * The only way in: email + password, then (first time) a new password,
 * then the 6-digit code from an authenticator app. Nothing else on the site
 * loads until every step is done.
 */
export function Gate({ children }: { children: (email: string, signOut: () => void) => ReactNode }) {
  const [step, setStep] = useState<Step>({ kind: 'loading' });
  const busyRef = useRef(false);

  const signOut = useCallback(async (note?: string) => {
    await supabase.auth.signOut();
    setStep({ kind: 'signin', note });
  }, []);

  /** Works out which step this login is on. Called after every change. */
  const route = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { setStep({ kind: 'signin' }); return; }

      const me = await api.whoami().catch(() => null);
      if (!me) { await signOut('Could not check your account. Please try again.'); return; }
      if (!me.staff) { await signOut('This account does not have access to Insight.'); return; }
      if (me.must_change_password) { setStep({ kind: 'newpass' }); return; }

      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aal?.currentLevel === 'aal2') { setStep({ kind: 'in', email: session.user.email ?? '' }); return; }

      const { data: factors } = await supabase.auth.mfa.listFactors();
      const verified = factors?.totp?.find(f => f.status === 'verified');
      if (verified) { setStep({ kind: 'verify', factorId: verified.id }); return; }

      // First time: clear any half-finished setup, then start a fresh one.
      for (const f of factors?.all ?? []) {
        if (f.factor_type === 'totp' && f.status !== 'verified') await supabase.auth.mfa.unenroll({ factorId: f.id });
      }
      const { data: enr, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Insight' });
      if (error || !enr) { await signOut('Could not start the code setup. Please try again.'); return; }
      setStep({ kind: 'enroll', factorId: enr.id, qr: enr.totp.qr_code, secret: enr.totp.secret });
    } finally {
      busyRef.current = false;
    }
  }, [signOut]);

  useEffect(() => {
    route();
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') setStep(s => (s.kind === 'signin' ? s : { kind: 'signin' }));
    });
    return () => data.subscription.unsubscribe();
  }, [route]);

  if (step.kind === 'in') return <>{children(step.email, () => signOut())}</>;

  return (
    <main className="gate">
      <div className="gate-card">
        <div className="brand"><JarMark /> <span>Insight</span></div>
        {step.kind === 'loading' && <p className="muted" role="status">Checking…</p>}
        {step.kind === 'signin' && <SignIn note={step.note} onDone={route} />}
        {step.kind === 'newpass' && <NewPassword onDone={route} onCancel={() => signOut()} />}
        {step.kind === 'enroll' && <Enroll step={step} onDone={route} onCancel={() => signOut()} />}
        {step.kind === 'verify' && <Verify factorId={step.factorId} onDone={route} onCancel={() => signOut()} />}
      </div>
      <p className="gate-foot">Private. Only invited people can sign in.</p>
    </main>
  );
}

export function JarMark() {
  return (
    <svg width="22" height="22" viewBox="0 0 32 32" aria-hidden="true">
      <path d="M11 6h10v3l-1 1v13a4 4 0 0 1-4 4h0a4 4 0 0 1-4-4V10l-1-1z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <path d="M13 17h6v6a3 3 0 0 1-6 0z" fill="currentColor" />
    </svg>
  );
}

function SignIn({ note, onDone }: { note?: string; onDone: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(note ?? '');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) { setError(error.name === 'AuthRetryableFetchError' || error.status === 0 ? 'Could not reach the server. Check your connection and try again.' : 'That email and password do not match.'); return; }
    onDone();
  }

  return (
    <form onSubmit={submit} className="stack">
      <h1>Sign in</h1>
      <label className="field">
        <span>Email</span>
        <input type="email" name="email" id="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} />
      </label>
      <label className="field">
        <span>Password</span>
        <input type="password" name="password" id="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn primary" disabled={busy}>{busy ? 'Signing in…' : 'Continue'}</button>
    </form>
  );
}

function NewPassword({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (pw.length < 12) { setError('Use at least 12 characters.'); return; }
    if (pw !== pw2) { setError('The two passwords are not the same.'); return; }
    setBusy(true); setError('');
    const { error } = await supabase.auth.updateUser({ password: pw });
    if (error) { setBusy(false); setError(/same/i.test(error.message) ? 'Pick a password you have not used here before.' : 'Could not save the new password.'); return; }
    try { await api.passwordChanged(); } catch (err) { setBusy(false); setError((err as Error).message); return; }
    setBusy(false);
    onDone();
  }

  return (
    <form onSubmit={submit} className="stack">
      <h1>Choose your password</h1>
      <p className="muted">You signed in with a temporary password. Pick your own to carry on.</p>
      <label className="field">
        <span>New password</span>
        <input type="password" autoComplete="new-password" required minLength={12} value={pw} onChange={e => setPw(e.target.value)} />
      </label>
      <label className="field">
        <span>Type it again</span>
        <input type="password" autoComplete="new-password" required minLength={12} value={pw2} onChange={e => setPw2(e.target.value)} />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save password'}</button>
      <button type="button" className="btn ghost" onClick={onCancel}>Sign out</button>
    </form>
  );
}

function CodeInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="field">
      <span>6-digit code</span>
      <input
        className="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required
        value={value} onChange={e => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
        autoFocus
      />
    </label>
  );
}

async function check(factorId: string, code: string): Promise<string> {
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
  if (!error) return '';
  return /invalid|expired/i.test(error.message) ? 'That code did not work. Wait for a new one and try again.' : 'Could not check the code. Please try again.';
}

function Enroll({ step, onDone, onCancel }: { step: { factorId: string; qr: string; secret: string }; onDone: () => void; onCancel: () => void }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showKey, setShowKey] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    const msg = await check(step.factorId, code);
    setBusy(false);
    if (msg) { setError(msg); setCode(''); return; }
    onDone();
  }

  return (
    <form onSubmit={submit} className="stack">
      <h1>Set up your 6-digit code</h1>
      <p className="muted">Open an authenticator app (Google Authenticator, Microsoft Authenticator or 1Password) and scan this. You will need a code from it every time you sign in.</p>
      <img className="qr" src={step.qr} alt="QR code to add Insight to your authenticator app" width={180} height={180} />
      {showKey
        ? <p className="secret"><span className="muted">Or type this key:</span> <code>{step.secret}</code></p>
        : <button type="button" className="link" onClick={() => setShowKey(true)}>Can't scan? Show the key</button>}
      <CodeInput value={code} onChange={setCode} />
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn primary" disabled={busy || code.length !== 6}>{busy ? 'Checking…' : 'Turn on the code'}</button>
      <button type="button" className="btn ghost" onClick={onCancel}>Sign out</button>
    </form>
  );
}

function Verify({ factorId, onDone, onCancel }: { factorId: string; onDone: () => void; onCancel: () => void }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    const msg = await check(factorId, code);
    setBusy(false);
    if (msg) { setError(msg); setCode(''); return; }
    onDone();
  }

  return (
    <form onSubmit={submit} className="stack">
      <h1>Enter your code</h1>
      <p className="muted">Open your authenticator app and type the 6-digit code for Insight.</p>
      <CodeInput value={code} onChange={setCode} />
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn primary" disabled={busy || code.length !== 6}>{busy ? 'Checking…' : 'Sign in'}</button>
      <button type="button" className="btn ghost" onClick={onCancel}>Use a different account</button>
    </form>
  );
}

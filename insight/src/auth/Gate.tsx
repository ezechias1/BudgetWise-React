import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { supabase } from '../lib/supabase';
import { api, type ApprovalCheck } from '../lib/api';
import { LangSwitch, locale, tr, useT } from '../lib/i18n';

type Step =
  | { kind: 'loading' }
  | { kind: 'signin'; note?: string }
  | { kind: 'newpass' }
  | { kind: 'enroll'; factorId: string; qr: string; secret: string }
  | { kind: 'verify'; factorId: string }
  | { kind: 'wait'; account: boolean }
  | { kind: 'in'; email: string };

/**
 * The only way in: email + password, then a second step. For the founder,
 * the 6-digit code from his authenticator app. For partners, the founder
 * himself: he gets an email and taps Confirm (once per device every 7 days).
 * Nothing else on the site loads until every step is done, and the database
 * checks the same rule on every call.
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
      if (!me) { await signOut(tr('gate.errCheck')); return; }
      if (me.pending && me.approvals) { setStep({ kind: 'wait', account: true }); return; }
      if (!me.staff) { await signOut(tr('gate.noAccess')); return; }
      if (me.must_change_password) { setStep({ kind: 'newpass' }); return; }

      if (me.verified) { setStep({ kind: 'in', email: session.user.email ?? '' }); return; }

      // Partners: the founder confirms by email instead of a code.
      if (me.approvals && !me.founder) { setStep({ kind: 'wait', account: false }); return; }

      const { data: factors } = await supabase.auth.mfa.listFactors();
      const verified = factors?.totp?.find(f => f.status === 'verified');
      if (verified) { setStep({ kind: 'verify', factorId: verified.id }); return; }

      // First time: clear any half-finished setup, then start a fresh one.
      for (const f of factors?.all ?? []) {
        if (f.factor_type === 'totp' && f.status !== 'verified') await supabase.auth.mfa.unenroll({ factorId: f.id });
      }
      const { data: enr, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Insight' });
      if (error || !enr) { await signOut(tr('gate.errSetup')); return; }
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

  const { t } = useT();
  if (step.kind === 'in') return <>{children(step.email, () => signOut())}</>;

  return (
    <main className="gate">
      <div className="gate-card">
        <div className="gate-head"><div className="brand"><JarMark /> <span>Insight</span></div><LangSwitch compact /></div>
        {step.kind === 'loading' && <p className="muted" role="status">{t('gate.checking')}</p>}
        {step.kind === 'signin' && <SignIn note={step.note} onDone={route} />}
        {step.kind === 'newpass' && <NewPassword onDone={route} onCancel={() => signOut()} />}
        {step.kind === 'enroll' && <Enroll step={step} onDone={route} onCancel={() => signOut()} />}
        {step.kind === 'verify' && <Verify factorId={step.factorId} onDone={route} onCancel={() => signOut()} />}
        {step.kind === 'wait' && <Wait account={step.account} onDone={route} onCancel={() => signOut()} />}
      </div>
      <p className="gate-foot">{t('gate.foot')}</p>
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
  const { t } = useT();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(note ?? '');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) { setError(error.name === 'AuthRetryableFetchError' || error.status === 0 ? tr('err.network') : tr('signin.wrong')); return; }
    onDone();
  }

  return (
    <form onSubmit={submit} className="stack">
      <h1>{t('signin.title')}</h1>
      <label className="field">
        <span>{t('common.email')}</span>
        <input type="email" name="email" id="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} />
      </label>
      <label className="field">
        <span>{t('signin.password')}</span>
        <input type="password" name="password" id="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn primary" disabled={busy}>{busy ? t('signin.busy') : t('signin.continue')}</button>
    </form>
  );
}

function NewPassword({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const { t } = useT();
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (pw.length < 12) { setError(t('newpass.short')); return; }
    if (pw !== pw2) { setError(t('newpass.mismatch')); return; }
    setBusy(true); setError('');
    const { error } = await supabase.auth.updateUser({ password: pw });
    if (error) { setBusy(false); setError(/same/i.test(error.message) ? t('newpass.used') : t('newpass.fail')); return; }
    try { await api.passwordChanged(); } catch (err) { setBusy(false); setError((err as Error).message); return; }
    setBusy(false);
    onDone();
  }

  return (
    <form onSubmit={submit} className="stack">
      <h1>{t('newpass.title')}</h1>
      <p className="muted">{t('newpass.sub')}</p>
      <label className="field">
        <span>{t('newpass.new')}</span>
        <input type="password" autoComplete="new-password" required minLength={12} value={pw} onChange={e => setPw(e.target.value)} />
      </label>
      <label className="field">
        <span>{t('newpass.again')}</span>
        <input type="password" autoComplete="new-password" required minLength={12} value={pw2} onChange={e => setPw2(e.target.value)} />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn primary" disabled={busy}>{busy ? t('newpass.saving') : t('newpass.save')}</button>
      <button type="button" className="btn ghost" onClick={onCancel}>{t('common.signOut')}</button>
    </form>
  );
}

function CodeInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useT();
  return (
    <label className="field">
      <span>{t('code.label')}</span>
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
  return /invalid|expired/i.test(error.message) ? tr('code.bad') : tr('code.fail');
}

function Enroll({ step, onDone, onCancel }: { step: { factorId: string; qr: string; secret: string }; onDone: () => void; onCancel: () => void }) {
  const { t } = useT();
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
      <h1>{t('enroll.title')}</h1>
      <p className="muted">{t('enroll.sub')}</p>
      <img className="qr" src={step.qr} alt={t('enroll.qrAlt')} width={180} height={180} />
      {showKey
        ? <p className="secret"><span className="muted">{t('enroll.orKey')}</span> <code>{step.secret}</code></p>
        : <button type="button" className="link" onClick={() => setShowKey(true)}>{t('enroll.showKey')}</button>}
      <CodeInput value={code} onChange={setCode} />
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn primary" disabled={busy || code.length !== 6}>{busy ? t('gate.checking') : t('enroll.turnOn')}</button>
      <button type="button" className="btn ghost" onClick={onCancel}>{t('common.signOut')}</button>
    </form>
  );
}

function Verify({ factorId, onDone, onCancel }: { factorId: string; onDone: () => void; onCancel: () => void }) {
  const { t } = useT();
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
      <h1>{t('verify.title')}</h1>
      <p className="muted">{t('verify.sub')}</p>
      <CodeInput value={code} onChange={setCode} />
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn primary" disabled={busy || code.length !== 6}>{busy ? t('gate.checking') : t('signin.title')}</button>
      <button type="button" className="btn ghost" onClick={onCancel}>{t('verify.other')}</button>
    </form>
  );
}

/**
 * Partner signed in with their password: asks the founder by email, then
 * waits. Opens by itself once he taps Confirm (checks every few seconds).
 * On a device he approved in the last 7 days it goes straight in.
 */
function Wait({ account, onDone, onCancel }: { account: boolean; onDone: () => void; onCancel: () => void }) {
  const { t } = useT();
  const [state, setState] = useState<'asking' | 'waiting' | 'declined' | 'expired' | 'error'>('asking');
  const [error, setError] = useState('');
  const asked = useRef(false);

  const ask = useCallback(async (again: boolean) => {
    setState('asking'); setError('');
    try {
      const r = await api.begin(again);
      if (r.state === 'in') { onDone(); return; }
      setState('waiting');
    } catch (err) {
      const code = (err as Error).message;
      setError(code === 'too_many' ? tr('wait.tooMany') : code === 'network' ? tr('err.network') : tr('wait.fail'));
      setState('error');
    }
  }, [onDone]);

  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    ask(false);
  }, [ask]);

  useEffect(() => {
    if (state !== 'waiting') return;
    let stop = false;
    const tick = async () => {
      if (stop || document.hidden) return;
      const r = await api.approvalStatus().catch(() => null);
      if (stop || !r) return;
      if (r.state === 'approved') onDone();
      else if (r.state === 'declined') setState('declined');
      else if (r.state === 'expired') setState('expired');
    };
    const id = window.setInterval(tick, 4000);
    const onShow = () => { if (!document.hidden) tick(); };
    document.addEventListener('visibilitychange', onShow);
    return () => { stop = true; window.clearInterval(id); document.removeEventListener('visibilitychange', onShow); };
  }, [state, onDone]);

  return (
    <div className="stack">
      <h1>{t('wait.title')}</h1>
      {state === 'asking' && <p className="muted" role="status">{t('wait.asking')}</p>}
      {state === 'waiting' && <p className="muted" role="status">{t(account ? 'wait.account' : 'wait.signin')}</p>}
      {state === 'declined' && <p className="error" role="alert">{t('wait.declined')}</p>}
      {state === 'expired' && <p className="muted" role="status">{t('wait.expired')}</p>}
      {state === 'error' && <p className="error" role="alert">{error}</p>}
      {(state === 'expired' || state === 'error') && <button className="btn primary" onClick={() => ask(true)}>{t('wait.again')}</button>}
      <button type="button" className="btn ghost" onClick={onCancel}>{t('common.signOut')}</button>
    </div>
  );
}

function Card({ children }: { children: ReactNode }) {
  const { t } = useT();
  return (
    <main className="gate">
      <div className="gate-card">
        <div className="gate-head"><div className="brand"><JarMark /> <span>Insight</span></div><LangSwitch compact /></div>
        {children}
      </div>
      <p className="gate-foot">{t('gate.foot')}</p>
    </main>
  );
}

const goToSignIn = () => { window.location.replace(window.location.pathname); };

/**
 * The invite link (#invite=...): the partner sets their name and password.
 * Someone who already has a BudgetWise account proves it with that password.
 * Afterwards they are signed in and wait for the founder's Confirm.
 */
export function InvitePage({ token }: { token: string }) {
  const { t } = useT();
  const [check, setCheck] = useState<null | { state: string; email?: string; has_account?: boolean }>(null);
  const [name, setName] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.inviteCheck(token).then(setCheck).catch(() => setCheck({ state: 'fail' }));
  }, [token]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const clean = name.trim();
    if (clean.length < 2 || clean.length > 60) { setError(t('invite.badName')); return; }
    if (!check?.has_account) {
      if (pw.length < 12) { setError(t('newpass.short')); return; }
      if (!/[a-z]/.test(pw) || !/[A-Z]/.test(pw) || !/[0-9]/.test(pw)) { setError(t('invite.weakPassword')); return; }
      if (pw !== pw2) { setError(t('newpass.mismatch')); return; }
    }
    setBusy(true); setError('');
    try {
      const r = await api.inviteAccept(token, clean, pw);
      await supabase.auth.signInWithPassword({ email: r.email, password: pw });
      goToSignIn(); // the sign-in screen now shows "Waiting for Ezechias"
    } catch (err) {
      const code = (err as Error).message;
      setError(code === 'wrong_password' ? t('invite.wrongPassword') : code === 'bad_name' ? t('invite.badName')
        : code === 'short_password' ? t('newpass.short') : code === 'weak_password' ? t('invite.weakPassword')
        : code === 'invite_gone' ? t('invite.used')
        : code === 'network' ? t('err.network') : t('invite.fail'));
      setBusy(false);
    }
  }

  return (
    <Card>
      {!check && <p className="muted" role="status">{t('gate.checking')}</p>}
      {check && check.state !== 'ok' && (
        <div className="stack">
          <p className={check.state === 'fail' ? 'error' : 'muted'} role="status">
            {t(check.state === 'used' ? 'invite.used' : check.state === 'expired' ? 'invite.expired'
              : check.state === 'fail' ? 'invite.fail' : 'invite.invalid')}
          </p>
          <button className="btn" onClick={goToSignIn}>{t('invite.signIn')}</button>
        </div>
      )}
      {check?.state === 'ok' && (
        <form onSubmit={submit} className="stack">
          <h1>{t('invite.title')}</h1>
          <p className="muted">{t(check.has_account ? 'invite.subExisting' : 'invite.sub', { email: check.email ?? '' })}</p>
          <input type="email" name="email" autoComplete="username" value={check.email} readOnly hidden />
          <label className="field">
            <span>{t('invite.name')}</span>
            <input autoComplete="name" required maxLength={60} value={name} onChange={e => setName(e.target.value)} />
          </label>
          <label className="field">
            <span>{t(check.has_account ? 'invite.passwordExisting' : 'invite.password')}</span>
            <input type="password" autoComplete={check.has_account ? 'current-password' : 'new-password'} required
              minLength={check.has_account ? 1 : 12} value={pw} onChange={e => setPw(e.target.value)} />
          </label>
          {!check.has_account && (
            <label className="field">
              <span>{t('invite.again')}</span>
              <input type="password" autoComplete="new-password" required minLength={12} value={pw2} onChange={e => setPw2(e.target.value)} />
            </label>
          )}
          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn primary" disabled={busy}>{busy ? t('invite.saving') : t('invite.save')}</button>
        </form>
      )}
    </Card>
  );
}

/**
 * The founder's Confirm page (#approve=...), opened from the email to him.
 * Shows who, which device and when; nothing happens until he taps a button.
 */
export function ApprovePage({ token }: { token: string }) {
  const { t } = useT();
  const [check, setCheck] = useState<ApprovalCheck | { state: 'fail' } | null>(null);
  const [result, setResult] = useState<string>('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.approvalCheck(token).then(setCheck).catch(() => setCheck({ state: 'fail' }));
  }, [token]);

  async function answer(decision: 'approved' | 'declined') {
    setBusy(true);
    try { setResult((await api.decide(token, decision)).state); } catch { setResult('fail'); }
    setBusy(false);
  }

  const msg = (s: string) => t(
    s === 'approved' ? 'approve.approved' : s === 'declined' ? 'approve.declined' : s === 'used' ? 'approve.used'
      : s === 'expired' ? 'approve.expired' : s === 'invalid' ? 'approve.invalid' : 'approve.fail');

  return (
    <Card>
      <div className="stack">
        {!check && <p className="muted" role="status">{t('gate.checking')}</p>}
        {check && check.state !== 'ok' && <p className={check.state === 'fail' ? 'error' : 'muted'} role="status">{msg(check.state)}</p>}
        {check?.state === 'ok' && !result && <>
          <h1>{t(check.kind === 'account' ? 'approve.titleAccount' : 'approve.titleSignin', { name: check.name || check.email })}</h1>
          <p className="muted">{t('approve.sub', {
            email: check.email, device: check.device,
            time: new Date(check.requested_at).toLocaleString(locale(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
          })}</p>
          <button className="btn primary" disabled={busy} onClick={() => answer('approved')}>{busy ? t('gate.checking') : t('approve.yes')}</button>
          <button className="btn ghost" disabled={busy} onClick={() => answer('declined')}>{t('approve.no')}</button>
        </>}
        {result && <p className={result === 'approved' ? 'ok' : result === 'fail' ? 'error' : 'muted'} role="status">{msg(result)}</p>}
      </div>
    </Card>
  );
}

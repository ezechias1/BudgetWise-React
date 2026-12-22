import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { MARKET_SWITCH_ENABLED } from '@/lib/market';

/**
 * TEST COPY ONLY: sign in without a password, with the one-time link that
 * BudgetWise emails. Made so a test account can be used without anyone
 * knowing or typing its password. The emailed link itself points at the
 * live app, so here you paste it instead and the test copy uses its code.
 * Never shown on the live app addresses (MARKET_SWITCH_ENABLED is false there).
 */
const ALLOWED_TYPES = new Set(['magiclink', 'signup', 'email']);
const SUPABASE_HOST = (() => {
  try {
    return new URL(import.meta.env.VITE_SUPABASE_URL).host;
  } catch {
    return '';
  }
})();

export function TestLinkSignIn() {
  const [email, setEmail] = useState('');
  const [link, setLink] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  if (!MARKET_SWITCH_ENABLED) return null;

  const sendLink = async () => {
    if (!email.trim()) return;
    setBusy(true);
    setNote('');
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { shouldCreateUser: false },
    });
    setBusy(false);
    setNote(error ? 'Could not send: ' + error.message : 'Sign-in email sent. Paste its link below.');
  };

  const useLink = async () => {
    setNote('');
    let url: URL;
    try {
      url = new URL(link.trim());
    } catch {
      setNote('That is not a link.');
      return;
    }
    const token = url.searchParams.get('token') || url.searchParams.get('token_hash') || '';
    const type = url.searchParams.get('type') || '';
    if (url.host !== SUPABASE_HOST || !token || !ALLOWED_TYPES.has(type)) {
      setNote('Only a BudgetWise sign-in or confirm link works here.');
      return;
    }
    setBusy(true);
    const { error } = await supabase.auth.verifyOtp({
      token_hash: token,
      type: type as 'magiclink' | 'signup' | 'email',
    });
    setBusy(false);
    if (error) {
      setNote('Could not sign in: ' + error.message);
      return;
    }
    window.location.assign('/dashboard');
  };

  return (
    <div className="auth-form" style={{ marginTop: 16, paddingTop: 12, borderTop: '1px dashed rgba(128,128,128,0.4)' }}>
      <p style={{ fontSize: '0.8rem', opacity: 0.7, margin: '0 0 8px' }}>Test copy only: sign in with an emailed link</p>
      <input
        type="email"
        aria-label="Test account email"
        placeholder="Test account email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <button type="button" className="btn-secondary" onClick={sendLink} disabled={busy}>
        Email me a sign-in link
      </button>
      <input
        type="url"
        aria-label="Sign-in link from the email"
        placeholder="Paste the sign-in link from the email"
        value={link}
        onChange={(e) => setLink(e.target.value)}
      />
      <button type="button" className="btn-secondary" onClick={useLink} disabled={busy}>
        Sign in with the link
      </button>
      {note && <p style={{ fontSize: '0.8rem', margin: '8px 0 0' }} role="status">{note}</p>}
    </div>
  );
}

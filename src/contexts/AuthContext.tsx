import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { DEMO_MODE } from '@/lib/demo';
import { getMarket, syncAccountMarket } from '@/lib/market';

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  loading: boolean;
  /** True when Supabase just fired PASSWORD_RECOVERY — show a "set new
   * password" form instead of dropping the user on /dashboard. */
  passwordRecovery: boolean;
  clearPasswordRecovery: () => void;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signUp: (
    email: string,
    password: string,
    metadata: Record<string, unknown>,
  ) => Promise<{ error: string | null }>;
  signInWithGoogle: () => Promise<{ error: string | null }>;
  resetPassword: (email: string) => Promise<{ error: string | null }>;
  updatePassword: (newPassword: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  // Task #35: when Supabase fires PASSWORD_RECOVERY (user clicked the reset
  // email link), we need to keep them on AuthPage in a "set new password"
  // state instead of redirecting to /dashboard. AuthPage consumes this.
  const [passwordRecovery, setPasswordRecovery] = useState(false);

  useEffect(() => {
    // 1. Get current session on mount
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });

    // 2. Subscribe to future auth changes
    const { data: sub } = supabase.auth.onAuthStateChange((event, newSession) => {
      setSession(newSession);
      if (event === 'PASSWORD_RECOVERY') {
        setPasswordRecovery(true);
      }
    });

    return () => {
      sub.subscription.unsubscribe();
    };
  }, []);

  // Keep the app's country (language, money, consent) in step with the
  // signed-in person's sign-up country.
  const userId = session?.user?.id ?? null;
  useEffect(() => {
    const u = session?.user;
    if (!u || DEMO_MODE) return;
    if ((u.email ?? '').startsWith('kid-') && (u.email ?? '').endsWith('@budgetwise.app')) return;
    const saved = (u.user_metadata?.country as string | undefined)?.trim();
    if (!saved) {
      // A brand-new account with no country (Google sign-in doesn't ask):
      // keep the country this device was showing and save it on the account.
      const fresh = Date.now() - new Date(u.created_at).getTime() < 15 * 60 * 1000;
      if (fresh) {
        void supabase.auth.updateUser({ data: { country: getMarket() } });
        return;
      }
    }
    syncAccountMarket(saved);
    // Only when the signed-in person changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const signIn: AuthContextValue['signIn'] = async (email, password) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error: error?.message ?? null };
  };

  const signUp: AuthContextValue['signUp'] = async (email, password, metadata) => {
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: metadata },
    });
    return { error: error?.message ?? null };
  };

  const signInWithGoogle: AuthContextValue['signInWithGoogle'] = async () => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/dashboard` },
    });
    return { error: error?.message ?? null };
  };

  const resetPassword: AuthContextValue['resetPassword'] = async (email) => {
    // AUDIT Imp #17: anchor reset links to the canonical production origin
    // (or the current origin on localhost) so reset emails from preview
    // deploys don't bake a dead ephemeral URL into the reset link.
    const origin = window.location.hostname === 'localhost'
      ? window.location.origin
      : 'https://app.budgetwiseglobal.com';
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${origin}/`,
    });
    return { error: error?.message ?? null };
  };

  const updatePassword: AuthContextValue['updatePassword'] = async (newPassword) => {
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    return { error: error?.message ?? null };
  };

  const signOut = async () => {
    await supabase.auth.signOut();
  };

  const clearPasswordRecovery = () => setPasswordRecovery(false);

  const value: AuthContextValue = {
    user: session?.user ?? null,
    session,
    loading,
    passwordRecovery,
    clearPasswordRecovery,
    signIn,
    signUp,
    signInWithGoogle,
    resetPassword,
    updatePassword,
    signOut,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within <AuthProvider>');
  return ctx;
}

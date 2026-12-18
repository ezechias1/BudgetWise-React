import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useMode } from '@/contexts/ModeContext';
import { PasswordInput } from '@/components/PasswordInput';
import { InstallAppCard } from '@/components/InstallAppCard';
import type { Mode } from '@/types';
import { readInviteFromUrl, stashInvite } from '@/lib/family-invite';
import { BUSINESS_SOON_NOTE, JUNIOR_ENABLED, isModeAvailable } from '@/lib/features';
import { LANG_NAMES, MARKETS, MARKET_ORDER, chooseCountry, chooseLanguage, getLang, getMarket, type AppLang, type MarketCode } from '@/lib/market';
import { t } from '@/i18n/app';

type Tab = 'login' | 'signup' | 'forgot' | 'reset';

// The countries BudgetWise is open in. The sign-in page starts on a guess
// (this phone's time zone, or the country last used here).
const COUNTRIES: Array<{ code: MarketCode; name: string }> = MARKET_ORDER.map((code) => ({
  code,
  name: MARKETS[code].name,
}));

const TYPE_DESC: Record<Mode, string> = {
  personal: t('Track your personal spending, savings, and goals.'),
  business: BUSINESS_SOON_NOTE,
  family: t('Budget together — shared expenses, goals, and chore rewards.'),
};

/**
 * Hand the dashboard a clean slate so it doesn't render a previous session's
 * mode against a fresh user's data (the "Personal style + Family data"
 * split-brain bug). Also flags "user just logged in" so Pro users see the
 * account picker instead of silently landing wherever they left off.
 * sessionStorage survives the Google OAuth round-trip; localStorage survives
 * the same-tab navigate() call after password login.
 */
function markJustLoggedIn() {
  try {
    localStorage.setItem('bw-mode', 'personal');
    sessionStorage.setItem('bw-just-logged-in', '1');
  } catch {
    // Private browsing / storage disabled — non-fatal, picker just won't show
  }
}

export default function AuthPage() {
  const {
    user,
    loading,
    passwordRecovery,
    clearPasswordRecovery,
    signIn,
    signUp,
    signInWithGoogle,
    resetPassword,
    updatePassword,
  } = useAuth();
  const navigate = useNavigate();
  const { setMode } = useMode();

  // Task #35: when Supabase fires PASSWORD_RECOVERY after the user clicks the
  // email reset link, force the reset tab. Previously the app bounced them
  // straight to /dashboard without ever showing a change-password form.
  // Arrived from a family invite link (?join=CODE). Stash the code straight
  // away: the invitee still has to confirm their email, which on a phone can
  // reopen the app in a different tab, and the code must survive that.
  const [inviteCode] = useState<string | null>(() => {
    const code = readInviteFromUrl();
    if (code) stashInvite(code);
    return code;
  });

  const [tab, setTab] = useState<Tab>(
    passwordRecovery ? 'reset' : inviteCode ? 'signup' : 'login',
  );
  useEffect(() => {
    if (passwordRecovery) setTab('reset');
  }, [passwordRecovery]);

  // Login form state. Pre-fill from the stashed parent email when the user
  // just came back from Junior via Back-to-parent — saves typing the
  // address every time they hop between the parent and a kid session.
  const stashedParentEmail =
    typeof window !== 'undefined'
      ? localStorage.getItem('budgetwise-parent-email') ?? ''
      : '';
  const isParentReturn =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('intent') === 'parent';
  const [loginEmail, setLoginEmail] = useState(isParentReturn ? stashedParentEmail : '');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');

  // Signup form state
  // An invitee is joining a household, so Family is the only sensible
  // starting point — they should not have to know which of three account
  // types to pick before they can accept an invitation.
  const [signupType, setSignupType] = useState<Mode>(inviteCode ? 'family' : 'personal');

  // Update page accent colours when account type changes — mirrors auth.js lines 126-147
  useEffect(() => {
    const root = document.body.style;
    if (signupType === 'business') {
      root.setProperty('--accent', '#3b82f6');
      root.setProperty('--accent-dark', '#2563eb');
      root.setProperty('--accent-alt', '#60a5fa');
      root.setProperty('--accent-shadow', 'rgba(59, 130, 246, 0.3)');
      root.setProperty('--accent-glow', 'rgba(59, 130, 246, 0.15)');
    } else if (signupType === 'family') {
      root.setProperty('--accent', '#8b5cf6');
      root.setProperty('--accent-dark', '#7c3aed');
      root.setProperty('--accent-alt', '#a78bfa');
      root.setProperty('--accent-shadow', 'rgba(139, 92, 246, 0.3)');
      root.setProperty('--accent-glow', 'rgba(139, 92, 246, 0.15)');
    } else {
      root.setProperty('--accent', '#10b981');
      root.setProperty('--accent-dark', '#059669');
      root.setProperty('--accent-alt', '#06b6d4');
      root.setProperty('--accent-shadow', 'rgba(16, 185, 129, 0.3)');
      root.setProperty('--accent-glow', 'rgba(16, 185, 129, 0.15)');
    }
    return () => {
      // Release control back to the CSS cascade — body.business-mode /
      // body.family-mode rules otherwise lose to these inline declarations
      // (inline specificity wins), which is what made the post-login accent
      // get stuck on personal green.
      root.removeProperty('--accent');
      root.removeProperty('--accent-dark');
      root.removeProperty('--accent-alt');
      root.removeProperty('--accent-shadow');
      root.removeProperty('--accent-glow');
    };
  }, [signupType]);

  // Auth page is always dark — never show it in light theme. Remove the
  // `light` body class while mounted and restore it on unmount.
  useEffect(() => {
    const hadLight = document.body.classList.contains('light');
    if (hadLight) document.body.classList.remove('light');
    return () => {
      if (hadLight) document.body.classList.add('light');
    };
  }, []);
  const [signupName, setSignupName] = useState('');
  const [signupCompany, setSignupCompany] = useState('');
  const [signupFamilyName, setSignupFamilyName] = useState('');
  const [signupCountry, setSignupCountry] = useState<string>(getMarket());
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [signupError, setSignupError] = useState('');
  const [signupErrorColor, setSignupErrorColor] = useState('');

  // Forgot form state
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotError, setForgotError] = useState('');

  // Reset-password form state (Task #35)
  const [resetPasswordValue, setResetPasswordValue] = useState('');
  const [resetPasswordConfirm, setResetPasswordConfirm] = useState('');
  const [resetError, setResetError] = useState('');

  const [submitting, setSubmitting] = useState(false);

  const typeDesc = TYPE_DESC[signupType];

  if (loading) return null;
  // Task #35: don't short-circuit to /dashboard while in password recovery —
  // Supabase already signed the user in via the reset link but the point is
  // to show the change-password form before letting them in.
  if (user && !passwordRecovery) return <Navigate to="/dashboard" replace />;

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setLoginError('');
    setSubmitting(true);
    const { error } = await signIn(loginEmail, loginPassword);
    setSubmitting(false);
    if (error) {
      setLoginError(error);
      return;
    }
    markJustLoggedIn();
    setMode('personal');
    navigate('/dashboard');
  };

  const handleSignup = async (e: FormEvent) => {
    e.preventDefault();
    setSignupError('');
    setSignupErrorColor('');
    if (signupPassword.length < 8) {
      setSignupError(t("Password must be at least 8 characters."));
      return;
    }
    setSubmitting(true);
    const { error } = await signUp(signupEmail, signupPassword, {
      full_name: signupName,
      company_name: signupCompany || null,
      family_name: signupFamilyName || null,
      country: signupCountry,
      account_type: signupType,
    });
    setSubmitting(false);
    if (error) {
      setSignupError(error);
      return;
    }
    // Matches vanilla flow: show a success message in the error slot (green)
    setSignupError(t("Check your email to confirm your account."));
    setSignupErrorColor('#10b981');
  };

  const handleForgot = async (e: FormEvent) => {
    e.preventDefault();
    setForgotError('');
    setSubmitting(true);
    const { error } = await resetPassword(forgotEmail);
    setSubmitting(false);
    setForgotError(error ?? t("Password reset link sent — check your email."));
  };

  const handleGoogle = async () => {
    setSubmitting(true);
    markJustLoggedIn();
    setMode('personal');
    const { error } = await signInWithGoogle();
    setSubmitting(false);
    if (error) setLoginError(error);
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    setResetError('');
    if (resetPasswordValue.length < 8) {
      setResetError(t("Password must be at least 8 characters."));
      return;
    }
    if (resetPasswordValue !== resetPasswordConfirm) {
      setResetError(t("Passwords do not match."));
      return;
    }
    setSubmitting(true);
    const { error } = await updatePassword(resetPasswordValue);
    setSubmitting(false);
    if (error) {
      setResetError(error);
      return;
    }
    clearPasswordRecovery();
    markJustLoggedIn();
    setMode('personal');
    navigate('/dashboard', { replace: true });
  };

  return (
    <>
      <div className="auth-container">
        <div className="auth-left">
          <div className="brand">
            <div className="brand-icon">
              <svg
                viewBox="0 0 24 24"
                width="32"
                height="32"
                fill="none"
                stroke="white"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="2" y="16" width="3" height="5" rx="0.5" fill="white" opacity="0.5" />
                <rect x="7" y="12" width="3" height="9" rx="0.5" fill="white" opacity="0.65" />
                <rect x="12" y="8" width="3" height="13" rx="0.5" fill="white" opacity="0.8" />
                <rect x="17" y="4" width="3" height="17" rx="0.5" fill="white" opacity="0.95" />
                <path d="M3 14L19 3" stroke="white" strokeWidth="1.8" />
                <path d="M16 2.5L20 3L18.5 6.5" fill="white" stroke="none" />
              </svg>
            </div>
            <h1>{t("BudgetWise")}</h1>
          </div>
          <h2>
            {t("Take control of")}
            <br />
            {t("your")}{' '}<span className="gradient-text">{t("finances")}</span>
          </h2>
          <p className="hero-sub">
            {t("Track expenses, set savings goals, and get smart advice on how to manage your money better.")}
          </p>
          <div className="features-list">
            {[
              'Spending broken down by category',
              'Savings goals with progress',
              'Receipt scanner',
              'Multi-currency with live rates',
            ].map((text) => (
              <div className="feature-item" key={text}>
                <div className="feature-dot" />
                <span>{t(text)}</span>
              </div>
            ))}
          </div>
          <div className="auth-receipt" aria-hidden="true">
            <div className="auth-receipt-head">
              <span>Corner Market</span>
              <span className="fig">11 Dec 2026</span>
            </div>
            <ul>
              <li><span>Brown bread</span><span className="fig">18.99</span></li>
              <li><span>Milk 2L</span><span className="fig">32.99</span></li>
              <li><span>Eggs x18</span><span className="fig">64.99</span></li>
            </ul>
            <div className="auth-receipt-total">
              <span>Total</span>
              <span className="fig">R116.97</span>
            </div>
            <div className="auth-receipt-note">Added to Groceries</div>
          </div>
        </div>

        <div className="auth-right">
          <div className="auth-card">
            {/* An invitee arrives with no idea what this app is — say what
                happens next before asking for a password. The code is already
                captured; they never type it.

                Shown on BOTH tabs on purpose. The person being invited often
                already uses BudgetWise for their own budget, and signing up
                again with an existing email just errors — so logging in has
                to read as an equal path, not a fallback.

                The privacy line matters: someone joining a household needs to
                know their own spending isn't about to become visible. It's
                true — the shared read is Family-mode only, in both the RLS
                policy and the query. */}
            {inviteCode && (tab === 'signup' || tab === 'login') && (
              <div className="auth-invite-banner" role="status">
                <strong>{t("You’ve been invited to a family")}</strong>
                <span>
                  {tab === 'signup'
                    ? t("Create your account and you’ll join automatically — no code to type. Already use BudgetWise? Log in instead and you’ll join the same way.")
                    : t("Log in and you’ll join automatically — no code to type. Everything you already have stays yours.")}
                </span>
                <span className="auth-invite-privacy">
                  {t("Only what you put in Family mode is shared. Your Personal and Business budgets stay private.")}
                </span>
              </div>
            )}
            <CountryPicker />
            {tab !== 'reset' && (
              <div className="auth-tabs">
                <button
                  type="button"
                  className={`tab-btn ${tab === 'login' ? 'active' : ''}`}
                  onClick={() => {
                    setTab('login');
                    setLoginError('');
                    setSignupError('');
                    setForgotError('');
                  }}
                >
                  {t("Log In")}
                </button>
                <button
                  type="button"
                  className={`tab-btn ${tab === 'signup' ? 'active' : ''}`}
                  onClick={() => {
                    setTab('signup');
                    setLoginError('');
                    setSignupError('');
                    setForgotError('');
                  }}
                >
                  {t("Sign Up")}
                </button>
              </div>
            )}

            {tab === 'reset' && (
              <form className="auth-form" onSubmit={handleResetPassword}>
                <h2 style={{ marginBottom: 12 }}>{t("Set a new password")}</h2>
                <p className="forgot-desc">
                  {t("Choose a new password for your account. You'll be signed in after saving.")}
                </p>
                <div className="field">
                  <label>{t("New password")}</label>
                  <PasswordInput
                    id="resetPassword"
                    value={resetPasswordValue}
                    onChange={setResetPasswordValue}
                    placeholder={t("Min 8 characters")}
                    required
                    minLength={8}
                  />
                </div>
                <div className="field">
                  <label>{t("Confirm new password")}</label>
                  <PasswordInput
                    id="resetPasswordConfirm"
                    value={resetPasswordConfirm}
                    onChange={setResetPasswordConfirm}
                    placeholder={t("Re-enter password")}
                    required
                    minLength={8}
                  />
                </div>
                <button type="submit" className="btn-primary" disabled={submitting}>
                  {submitting ? t("Saving…") : t("Save new password")}
                </button>
                {resetError && <p className="auth-error">{resetError}</p>}
              </form>
            )}

            {tab === 'login' && (
              <form className="auth-form" onSubmit={handleLogin}>
                <div className="field">
                  <label>{t("Email")}</label>
                  <input
                    type="email"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    required
                    placeholder={t("you@example.com")}
                  />
                </div>
                <div className="field">
                  <label>{t("Password")}</label>
                  <PasswordInput
                    id="loginPassword"
                    value={loginPassword}
                    onChange={setLoginPassword}
                    placeholder={t("Enter password")}
                    required
                  />
                </div>
                <button type="submit" className="btn-primary" disabled={submitting}>
                  {submitting ? t("Logging in…") : t("Log In")}
                </button>
                {loginError && <p className="auth-error">{loginError}</p>}
                <p className="forgot-link">
                  <a
                    href="#"
                    onClick={(e) => {
                      e.preventDefault();
                      setTab('forgot');
                    }}
                  >
                    {t("Forgot your password?")}
                  </a>
                </p>
              </form>
            )}

            {tab === 'forgot' && (
              <form className="auth-form" onSubmit={handleForgot}>
                <p className="forgot-desc">
                  {t("Enter your email and we'll send you a link to reset your password.")}
                </p>
                <div className="field">
                  <label>{t("Email")}</label>
                  <input
                    type="email"
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    required
                    placeholder={t("you@example.com")}
                  />
                </div>
                <button type="submit" className="btn-primary" disabled={submitting}>
                  {submitting ? t("Sending…") : t("Send Reset Link")}
                </button>
                {forgotError && <p className="auth-error">{forgotError}</p>}
                <p className="forgot-link">
                  <a
                    href="#"
                    onClick={(e) => {
                      e.preventDefault();
                      setTab('login');
                    }}
                  >
                    {t("Back to Log In")}
                  </a>
                </p>
              </form>
            )}

            {tab === 'signup' && (
              <form className="auth-form" onSubmit={handleSignup}>
                <div className="field">
                  <label>{t("Account Type")}</label>
                  <div className="account-type-toggle">
                    {(['personal', 'business', 'family'] as const).map((kind) => {
                      // Left visible so people looking for a business account
                      // learn it's coming rather than concluding the app
                      // doesn't do it — but not selectable, since signing up
                      // for a workspace you can't open is a dead end.
                      const open = isModeAvailable(kind);
                      return (
                      <button
                        key={kind}
                        type="button"
                        data-type={kind}
                        className={`type-btn ${signupType === kind ? 'active' : ''}${open ? '' : ' is-soon'}`}
                        onClick={open ? () => setSignupType(kind) : undefined}
                        disabled={!open}
                        aria-disabled={!open}
                        title={open ? undefined : BUSINESS_SOON_NOTE}
                      >
                        {kind === 'personal' && t("Personal")}
                        {kind === 'business' && (
                          <>
                            {t("Business")}{' '}
                            <span className={open ? 'pro-tag' : 'soon-tag'}>
                              {open ? t("PRO") : t("SOON")}
                            </span>
                          </>
                        )}
                        {kind === 'family' && (
                          <>
                            {t("Family")}{' '}<span className="pro-tag">{t("PRO")}</span>
                          </>
                        )}
                      </button>
                      );
                    })}
                  </div>
                  <p className="type-desc">{typeDesc}</p>
                </div>

                <div className="field">
                  <label>{t("Full Name")}</label>
                  <input
                    type="text"
                    value={signupName}
                    onChange={(e) => setSignupName(e.target.value)}
                    required
                    placeholder={t("Your name")}
                  />
                </div>

                {signupType === 'business' && (
                  <div className="field">
                    <label>{t("Company Name")}</label>
                    <input
                      type="text"
                      value={signupCompany}
                      onChange={(e) => setSignupCompany(e.target.value)}
                      placeholder={t("Your company name")}
                    />
                  </div>
                )}

                {signupType === 'family' && (
                  <div className="field">
                    <label>{t("Family Name")}</label>
                    <input
                      type="text"
                      value={signupFamilyName}
                      onChange={(e) => setSignupFamilyName(e.target.value)}
                      placeholder={t("e.g. The Smiths")}
                    />
                  </div>
                )}

                <div className="field">
                  <label>{t("Country")}</label>
                  <select
                    className="auth-select"
                    value={signupCountry}
                    onChange={(e) => setSignupCountry(e.target.value)}
                  >
                    {COUNTRIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {t(c.name)}
                      </option>
                    ))}
                  </select>
                  <p className="auth-pilot-note">
                    {t("BudgetWise is new, and we’re testing it with a small group of people in each country.")}
                  </p>
                  <p className="auth-pilot-note">
                    {t("We use your country to set your currency and language, and to count how many people use BudgetWise in each country. We only ever look at totals, never at you on your own.")}
                  </p>
                </div>

                <div className="field">
                  <label>{t("Email")}</label>
                  <input
                    type="email"
                    value={signupEmail}
                    onChange={(e) => setSignupEmail(e.target.value)}
                    required
                    placeholder={t("you@example.com")}
                  />
                </div>

                <div className="field">
                  <label>{t("Password")}</label>
                  <PasswordInput
                    id="signupPassword"
                    value={signupPassword}
                    onChange={setSignupPassword}
                    placeholder={t("Min 8 characters")}
                    required
                    minLength={8}
                  />
                </div>

                <button type="submit" className="btn-primary" disabled={submitting}>
                  {submitting ? t("Creating…") : t("Create Account")}
                </button>
                {signupError && (
                  <p className="auth-error" style={signupErrorColor ? { color: signupErrorColor } : undefined}>
                    {signupError}
                  </p>
                )}
              </form>
            )}

            {tab !== 'reset' && (
              <div className="divider">
                <span>{t("or")}</span>
              </div>
            )}

            {tab !== 'reset' && (
            <button
              type="button"
              className="btn-google"
              onClick={handleGoogle}
              disabled={submitting}
            >
              <svg viewBox="0 0 24 24" width="20" height="20">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 01-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                />
              </svg>
              <span>{t("Continue with Google")}</span>
            </button>
            )}

            {tab !== 'reset' && JUNIOR_ENABLED && (
              <a href="/junior/login" className="btn-kid-signin">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
                  <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
                </svg>
                <span>
                  {t("Kid sign in")}
                  <span className="btn-kid-signin-sub">{t("Use the 4-digit PIN your parent gave you")}</span>
                </span>
              </a>
            )}

            {/* The page footer carries these links too, but it starts exactly at
                the fold on a 900px-tall viewport, so in practice nobody saw them.
                Signing up is the moment they actually matter. */}
            {tab !== 'reset' && (
              <p className="auth-legal">
                {tab === 'signup' ? t("By creating an account you agree to our ") : t("By signing in you agree to our ")}
                <a href="/terms.html">{t("Terms of Service")}</a>
                {t(" and ")}
                <a href="/privacy.html">{t("Privacy Policy")}</a>{/* end of the terms sentence: German needs " zu." */ t(".")}
              </p>
            )}

            {/* Install offer on the sign-in page. Opening the app address in
                a browser lands here when signed out, which is exactly the
                person who has not installed it yet. Hidden once installed. */}
            <InstallAppCard variant="auth" />
          </div>
        </div>
      </div>

      <footer
        style={{
          textAlign: 'center',
          padding: '20px 0 10px',
          fontSize: 12,
          color: '#6b7280',
        }}
      >
        <a href="/privacy.html" style={{ color: '#10b981', textDecoration: 'none', margin: '0 8px' }}>
          {t("Privacy Policy")}
        </a>
        <a href="/terms.html" style={{ color: '#10b981', textDecoration: 'none', margin: '0 8px' }}>
          {t("Terms of Service")}
        </a>
        {JUNIOR_ENABLED && (
          <a href="/junior/login" style={{ color: '#10b981', textDecoration: 'none', margin: '0 8px' }}>
            {t("Kid sign in")}
          </a>
        )}
      </footer>
    </>
  );
}

/**
 * Country and language at the top of the sign-in page, so someone in the USA,
 * Canada or Germany sees their own version before they sign up. Changing it
 * reloads the page in that country's language and money.
 */
function CountryPicker() {
  const market = getMarket();
  const lang = getLang();
  const langs = MARKETS[market].langs;
  return (
    <div className="auth-country-picker">
      <label className="auth-country-field">
        <span>{t('Country')}</span>
        <select
          className="auth-select"
          value={market}
          onChange={(e) => chooseCountry(e.target.value as MarketCode)}
        >
          {MARKET_ORDER.map((code) => (
            <option key={code} value={code}>
              {MARKETS[code].flag} {t(MARKETS[code].name)}
            </option>
          ))}
        </select>
      </label>
      {langs.length > 1 && (
        <label className="auth-country-field">
          <span>{t('Language')}</span>
          <select
            className="auth-select"
            value={lang}
            onChange={(e) => chooseLanguage(e.target.value as AppLang)}
          >
            {langs.map((l) => (
              <option key={l} value={l}>
                {LANG_NAMES[l]}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}

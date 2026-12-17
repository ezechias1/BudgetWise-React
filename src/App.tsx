import { lazy, Suspense, type ComponentType } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { Analytics } from '@vercel/analytics/react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { LoadingOverlay } from '@/components/LoadingOverlay';
import { MarketSwitch } from '@/components/MarketSwitch';
import { AdminRoute } from '@/components/ProtectedRoute';
import { AuthRoleGate } from '@/components/AuthRoleGate';
import { AuthProvider } from '@/contexts/AuthContext';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { ModeProvider } from '@/contexts/ModeContext';
import { JuniorLangProvider } from '@/i18n/junior';
import { BUSINESS_MODE_ENABLED, JUNIOR_ENABLED } from '@/lib/features';
import { isSouthAfrica } from '@/lib/market';

/**
 * Sends business-only pages back to the dashboard while Business mode is
 * closed. Replaces rather than pushes, so Back doesn't bounce the user
 * straight into the redirect again.
 */
function BusinessOnly({ children }: { children: JSX.Element }) {
  if (!BUSINESS_MODE_ENABLED) return <Navigate to="/dashboard" replace />;
  return children;
}

/**
 * Wrap dynamic imports so a chunk-not-found after a deploy doesn't brick
 * a stale tab. Vite produces hashed filenames (FamilyGoalsPage-abc123.js)
 * and Vercel purges the old hashes when a new deploy lands. Any tab that
 * had the OLD /index.html referenced still tries to import the now-404
 * old hash and throws "Failed to fetch dynamically imported module".
 * On that specific error, force a full reload — fresh /index.html
 * references the current chunks, so recovery is automatic.
 */
function lazyWithRetry<T extends ComponentType<unknown>>(
  factory: () => Promise<{ default: T }>,
): ReturnType<typeof lazy<T>> {
  const RETRY_KEY = 'budgetwise-chunk-retry';

  return lazy(() =>
    factory()
      .then((mod) => {
        // Disarm the one-shot guard now that a chunk has actually loaded.
        //
        // The guard used to be set and never cleared, so it was "one retry
        // per TAB" rather than "one retry per failure": after the first
        // successful auto-recovery, every later chunk failure — and there is
        // one every time a deploy lands while a tab is open — skipped the
        // reload entirely and fell straight to the error screen.
        //
        // Cleared HERE and not on App mount on purpose. The app mounts
        // before any lazy chunk resolves, so clearing on mount would re-arm
        // the retry before we know loading works; a genuinely missing chunk
        // would then reload, mount, clear, fail, and reload forever. A
        // resolved chunk is proof the problem is over.
        try {
          sessionStorage.removeItem(RETRY_KEY);
        } catch {
          // Private browsing — the guard just stays as it was.
        }
        return mod;
      })
      .catch(async (err: Error) => {
      const msg = err?.message ?? '';
      if (
        msg.includes('Failed to fetch dynamically imported module') ||
        msg.includes('Importing a module script failed')
      ) {
        // One-shot reload guard via session storage so we don't loop forever
        // if the chunk genuinely is gone.
        const key = RETRY_KEY;
        if (!sessionStorage.getItem(key)) {
          sessionStorage.setItem(key, '1');
          // Purge SW caches + unregister the SW BEFORE reload — otherwise the
          // reload can land on stale index.html still referencing the missing
          // chunk hash, producing the exact same error in an infinite user-
          // visible loop. A fresh SW reinstalls on next navigation.
          try {
            if ('caches' in window) {
              const names = await caches.keys();
              await Promise.all(names.map((n) => caches.delete(n)));
            }
            if ('serviceWorker' in navigator) {
              const regs = await navigator.serviceWorker.getRegistrations();
              await Promise.all(regs.map((r) => r.unregister()));
            }
          } catch {
            // Best effort — reload even if cleanup failed.
          }
          window.location.reload();
          // Return a never-resolving promise so React doesn't render
          // before the reload takes over.
          return new Promise(() => {}) as Promise<{ default: T }>;
        }
      }
      throw err;
    }),
  );
}

// Lazy-loaded page components — each becomes its own chunk
const AuthPage = lazyWithRetry(() => import('@/pages/AuthPage'));
const OverviewPage = lazyWithRetry(() => import('@/pages/OverviewPage'));
const ExpensesPage = lazyWithRetry(() => import('@/pages/ExpensesPage'));
const SavingsPage = lazyWithRetry(() => import('@/pages/SavingsPage'));
const AccountPage = lazyWithRetry(() => import('@/pages/AccountPage'));
const CurrencyPage = lazyWithRetry(() => import('@/pages/CurrencyPage'));
const AdvicePage = lazyWithRetry(() => import('@/pages/AdvicePage'));
const BankPage = lazyWithRetry(() => import('@/pages/BankPage'));
const StokvelPage = lazyWithRetry(() => import('@/pages/StokvelPage'));
const LoadSheddingPage = lazyWithRetry(() => import('@/pages/LoadSheddingPage'));
const InvoicesPage = lazyWithRetry(() => import('@/pages/InvoicesPage'));
const ClientsPage = lazyWithRetry(() => import('@/pages/ClientsPage'));
const PnLPage = lazyWithRetry(() => import('@/pages/PnLPage'));
const TaxPage = lazyWithRetry(() => import('@/pages/TaxPage'));
const MembersPage = lazyWithRetry(() => import('@/pages/MembersPage'));
const AllowancesPage = lazyWithRetry(() => import('@/pages/AllowancesPage'));
const ChoresPage = lazyWithRetry(() => import('@/pages/ChoresPage'));
const FamilyGoalsPage = lazyWithRetry(() => import('@/pages/FamilyGoalsPage'));
const SpendingTrackerPage = lazyWithRetry(() => import('@/pages/SpendingTrackerPage'));
const JuniorDashboardPage = lazyWithRetry(() => import('@/pages/JuniorDashboardPage'));
const HelpPage = lazyWithRetry(() => import('@/pages/HelpPage'));
const BillsPage = lazyWithRetry(() => import('@/pages/BillsPage'));
const JuniorPausedPage = lazyWithRetry(() => import('@/pages/junior/JuniorPausedPage'));
const AdminPage = lazyWithRetry(() => import('@/pages/AdminPage'));
const JuniorHomePage = lazyWithRetry(() => import('@/pages/junior/JuniorHomePage'));
const JuniorChoresPage = lazyWithRetry(() => import('@/pages/junior/JuniorChoresPage'));
const JuniorMissionsPage = lazyWithRetry(() => import('@/pages/junior/JuniorMissionsPage'));
const JuniorMissionPlayer = lazyWithRetry(() => import('@/pages/junior/JuniorMissionPlayer'));
const JuniorJarsPage = lazyWithRetry(() => import('@/pages/junior/JuniorJarsPage'));
const JuniorGoalsPage = lazyWithRetry(() => import('@/pages/junior/JuniorGoalsPage'));
const JuniorLoginPage = lazyWithRetry(() => import('@/pages/junior/JuniorLoginPage'));
const JuniorLayout = lazyWithRetry(() =>
  import('@/components/junior/JuniorLayout').then((m) => ({ default: m.JuniorLayout }))
);

/**
 * Top-level router + provider tree.
 *
 * State flow (brief):
 *   ThemeProvider — owns dark/light, mirrors it onto <body class="light">.
 *   ModeProvider  — owns personal/business/family, mirrors onto
 *                   <body class="business-mode|family-mode|personal">.
 *   AuthProvider  — owns Supabase session, exposes sign in/up/out helpers.
 *
 * Because Theme and Mode both write body classes, the vanilla CSS selectors
 * keep working unchanged — no CSS had to be rewritten for the port.
 */
export default function App() {
  return (
    <ErrorBoundary>
    <ThemeProvider>
      <ModeProvider>
        <AuthProvider>
          <Analytics />
          <SpeedInsights />
          <Suspense fallback={<LoadingOverlay />}>
          <Routes>
            <Route path="/" element={<AuthPage />} />

            <Route
              path="/dashboard"
              element={
                <AuthRoleGate role="parent">
                  <DashboardLayout />
                </AuthRoleGate>
              }
            >
              <Route index element={<OverviewPage />} />
              <Route path="expenses" element={<ExpensesPage />} />
              <Route path="bills" element={<BillsPage />} />
              <Route path="savings" element={<SavingsPage />} />
              <Route path="currency" element={<CurrencyPage />} />
              <Route path="advice" element={<AdvicePage />} />
              <Route path="account" element={<AccountPage />} />

              {/* All Pro pages fully ported from vanilla */}
              <Route path="bank" element={<BankPage />} />
              <Route path="stokvel" element={isSouthAfrica() ? <StokvelPage /> : <Navigate to="/dashboard" replace />} />
              <Route path="loadshedding" element={isSouthAfrica() ? <LoadSheddingPage /> : <Navigate to="/dashboard" replace />} />

              {/* Business module. The sidebar already hides these outside
                  Business mode and the mode itself is closed, but a typed or
                  bookmarked URL reaches a route regardless of the nav — so
                  the gate belongs here too, not only on the link. */}
              <Route path="invoices" element={<BusinessOnly><InvoicesPage /></BusinessOnly>} />
              <Route path="clients" element={<BusinessOnly><ClientsPage /></BusinessOnly>} />
              <Route path="pnl" element={<BusinessOnly><PnLPage /></BusinessOnly>} />
              <Route path="tax" element={<BusinessOnly><TaxPage /></BusinessOnly>} />
              <Route path="partners" element={<BusinessOnly><SpendingTrackerPage /></BusinessOnly>} />

              {/* Family module */}
              <Route path="members" element={<MembersPage />} />
              {/* Junior pages are paused for the pilot (JUNIOR_ENABLED in
                  src/lib/features.ts). The pages and kids' data stay; only
                  the addresses send people back to the dashboard. */}
              <Route path="junior" element={JUNIOR_ENABLED ? <JuniorDashboardPage /> : <Navigate to="/dashboard" replace />} />
              <Route path="allowances" element={JUNIOR_ENABLED ? <AllowancesPage /> : <Navigate to="/dashboard" replace />} />
              <Route path="chores" element={JUNIOR_ENABLED ? <ChoresPage /> : <Navigate to="/dashboard" replace />} />
              <Route path="family-goals" element={<FamilyGoalsPage />} />
              <Route path="spending-tracker" element={<SpendingTrackerPage />} />

              {/* Help + Admin */}
              <Route path="help" element={<HelpPage />} />
              <Route
                path="admin"
                element={
                  <AdminRoute>
                    <AdminPage />
                  </AdminRoute>
                }
              />
            </Route>

            {/* While Junior is paused, every kid address shows a short note
                instead (a redirect would loop: kids are sent to /junior). */}
            {!JUNIOR_ENABLED && <Route path="/junior/*" element={<JuniorPausedPage />} />}

            {/* Junior (kid-only) — wrapped in its own language provider */}
            {JUNIOR_ENABLED && (
            <>
            <Route
              path="/junior/login"
              element={
                <JuniorLangProvider>
                  <JuniorLoginPage />
                </JuniorLangProvider>
              }
            />
            <Route
              path="/junior"
              element={
                <JuniorLangProvider>
                  <AuthRoleGate role="child">
                    <JuniorLayout />
                  </AuthRoleGate>
                </JuniorLangProvider>
              }
            >
              <Route path="home" element={<JuniorHomePage />} />
              <Route path="chores" element={<JuniorChoresPage />} />
              <Route path="missions" element={<JuniorMissionsPage />} />
              <Route path="mission/:id" element={<JuniorMissionPlayer />} />
              <Route path="jars" element={<JuniorJarsPage />} />
              <Route path="goals" element={<JuniorGoalsPage />} />
              <Route index element={<Navigate to="home" replace />} />
            </Route>
            </>
            )}

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </Suspense>
          <MarketSwitch />
        </AuthProvider>
      </ModeProvider>
    </ThemeProvider>
    </ErrorBoundary>
  );
}

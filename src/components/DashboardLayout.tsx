import { t as tx } from '@/i18n/app';
import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { MobileTabBar } from './MobileTabBar';
import { AccountPickerModal } from './AccountPickerModal';
import { useUserSettings } from '@/hooks/useUserSettings';
import { isProUser } from '@/lib/access';
import { familyIsMain } from '@/lib/family-home';
import { useAutoJoinFamily } from '@/hooks/useAutoJoinFamily';
import { readStashedInvite } from '@/lib/family-invite';
import { useJoinConfirmations } from '@/hooks/useJoinConfirmations';
import { TripReviewBanner } from './TripReviewBanner';
import { InstallAppCard } from './InstallAppCard';
import { BudgetSmartWidget } from './BudgetSmartWidget';
import { useTheme } from '@/contexts/ThemeContext';
import { useAuth } from '@/contexts/AuthContext';
import { useMode } from '@/contexts/ModeContext';
import { useKidProfile } from '@/hooks/useKidProfile';
import { useNotificationPermission } from '@/hooks/useNotificationPermission';
import {
  enablePushDetailed,
  getPushStatus,
  type EnablePushResult,
  type PushStatus,
} from '@/lib/push-subscription';
import { setupParentNotificationPolling } from '@/lib/junior-notifications';
import { maybeFireSundayReminder } from '@/lib/junior-sunday-reminder';
import { ConsentGate } from './ConsentGate';
import { PilotOnboarding } from './PilotOnboarding';
import { BUDGETSMART_ENABLED, JUNIOR_ENABLED } from '@/lib/features';
import type { Mode } from '@/types';

/**
 * Shell for every /dashboard/* route. Renders the sidebar, the mobile header,
 * and a <main> outlet. Matches the top-level layout from dashboard.html
 * (`<nav class="sidebar">` + `.mobile-header` + `<main class="main-content">`).
 *
 * Mobile drawer: Sidebar owns the `open` class on its own <nav> so the
 * vanilla CSS rule `.sidebar.open { transform: translateX(0) }` kicks in.
 * The overlay uses `.active` (vanilla class), not `.visible`.
 */
export function DashboardLayout() {
  const [permissionDismissed, setPermissionDismissed] = useState(false);
  // Whether this device is actually REGISTERED to receive push, which is a
  // different question from whether the browser granted permission — and the
  // difference is why reminders reached 1 of 27 accounts. See the banner below.
  const [pushStatus, setPushStatus] = useState<PushStatus | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  // One short line after the user answers the reminders banner, so a tap on
  // Allow always visibly does something, even when the browser held its own
  // prompt back or said no.
  const [pushNote, setPushNote] = useState<string | null>(null);
  const [sundayBanner, setSundayBanner] = useState<
    { totalOwedCents: number; kidsCount: number } | null
  >(null);
  const [showAccountPicker, setShowAccountPicker] = useState(false);
  // Just logged in, but we don't yet know whether they're entitled to pick.
  //
  // Seeded synchronously from sessionStorage rather than waiting for the
  // effect below. useAuth can take seconds to populate `user` after the
  // post-login navigate, and until it does there is nothing to hold the
  // Outlet back — which meant the dashboard rendered and queried a full
  // Personal-mode page for that entire window before the picker appeared.
  // Reading the flag on first render closes that gap: the page is held
  // from the very first paint.
  const [pickerPending, setPickerPending] = useState(() => {
    try {
      return !!sessionStorage.getItem('bw-just-logged-in');
    } catch {
      return false; // private browsing / storage disabled
    }
  });

  // Whether this session began from an invite link, captured at first render.
  //
  // Must NOT be re-read from storage later: useAutoJoinFamily clears the
  // stashed code as soon as its effect runs, and hook effects fire in
  // declaration order, so by the time the picker effect below looked the
  // code was already gone — and the invitee got the account picker anyway,
  // which is exactly what it was supposed to prevent.
  const [fromInvite] = useState(() => !!readStashedInvite());
  const location = useLocation();
  const { toggleTheme } = useTheme();
  const { user } = useAuth();
  const { setMode } = useMode();
  const { isProFromSettings, loading: settingsLoading } = useUserSettings();
  // Completes a ?join= invite the moment the invitee lands here.
  const autoJoin = useAutoJoinFamily();
  // "You're in" for approvals that happened while the app was closed.
  const { items: joinConfirmations, acknowledge } = useJoinConfirmations();
  const userIsPro = isProUser(isProFromSettings, user);
  const { isChild, loading: kidLoading } = useKidProfile();
  // `request` is deliberately not taken: it asks the browser and stops, which is
  // exactly the bug. enablePush() asks AND registers the device.
  const { permission } = useNotificationPermission();

  // Post-login account picker: AuthPage sets sessionStorage on any successful
  // login (password, Google, password-reset).
  //
  // Two-step because the picker is Pro-only. Step one consumes the flag as
  // soon as a user exists (the flag must be cleared promptly or a later
  // remount re-triggers it). Step two waits for user_settings, since Pro
  // status lives there, then either opens the picker or sends a free user
  // straight into Personal — the other two workspaces aren't theirs to open,
  // so asking would be a dead end.
  //
  // The page is held back for both steps (see the Outlet guard below), so
  // the settings round trip costs a beat of blank dashboard rather than a
  // flash of the wrong account's data.
  useEffect(() => {
    if (!user) return;
    const flag = sessionStorage.getItem('bw-just-logged-in');
    if (!flag) return;
    sessionStorage.removeItem('bw-just-logged-in');
    setPickerPending(true);
  }, [user]);

  useEffect(() => {
    if (!pickerPending || settingsLoading || !user) return;
    // Someone arriving on an invite link has already chosen — asking which
    // account to open would be a question they can't meaningfully answer,
    // in front of a household they haven't joined yet. useAutoJoinFamily
    // sets the mode for them.
    if (fromInvite) {
      setPickerPending(false);
      return;
    }
    let cancelled = false;
    // Once someone is in a family as its owner, a partner or a parent,
    // Family is their main account: open there, no question. Personal is
    // still one tap away in the account switch.
    void familyIsMain(user.id).then((isMain) => {
      if (cancelled) return;
      setPickerPending(false);
      if (isMain) setMode('family');
      else if (userIsPro) setShowAccountPicker(true);
      else setMode('personal');
    });
    return () => {
      cancelled = true;
    };
  }, [pickerPending, settingsLoading, userIsPro, setMode, fromInvite, user]);

  const handlePickAccount = (m: Mode) => {
    setMode(m);
    // Sync body class immediately so the accent flips in the same frame as
    // the modal closes. Without this, ModeContext's useEffect runs *after*
    // the commit, and the accent lags visibly (sometimes never updates if
    // the effect is skipped due to deduped state). Mirrors the logic in
    // ModeContext so the two stay in sync.
    const body = document.body;
    body.classList.remove('business-mode', 'family-mode', 'personal');
    if (m === 'business') body.classList.add('business-mode');
    else if (m === 'family') body.classList.add('family-mode');
    else body.classList.add('personal');
    setShowAccountPicker(false);
  };

  // Scroll to top of the new page on navigation.
  // Mobile browsers otherwise keep the previous scroll offset, which looks
  // like the new page "opened at the bottom".
  useEffect(() => {
    // Reset both window and the .main-content container — whichever one
    // is actually the scrollable parent at the current breakpoint.
    window.scrollTo(0, 0);
    const main = document.querySelector('.main-content');
    if (main) main.scrollTop = 0;
  }, [location.pathname]);

  // While typing on a phone, the bottom bar would ride up on top of the
  // keyboard and cover the field, so hide it while a text field has focus.
  useEffect(() => {
    const isField = (el: EventTarget | null) =>
      el instanceof HTMLElement &&
      (el.tagName === 'TEXTAREA' ||
        el.tagName === 'SELECT' ||
        el.isContentEditable ||
        (el.tagName === 'INPUT' &&
          !['button', 'checkbox', 'radio', 'submit', 'reset', 'file', 'range', 'color'].includes(
            (el as HTMLInputElement).type,
          )));
    const onIn = (e: FocusEvent) => {
      if (isField(e.target)) document.body.classList.add('typing');
    };
    const onOut = () => document.body.classList.remove('typing');
    document.addEventListener('focusin', onIn);
    document.addEventListener('focusout', onOut);
    return () => {
      document.removeEventListener('focusin', onIn);
      document.removeEventListener('focusout', onOut);
      document.body.classList.remove('typing');
    };
  }, []);

  // Parent-only: poll for approval nudges queued by kids. Kids shouldn't
  // poll their parent's notifications (nor would RLS let them).
  useEffect(() => {
    // Junior is paused for the pilot: no kid approval polling or Sunday
    // settle-up reminder while the switch is off.
    if (!user || kidLoading || isChild || !JUNIOR_ENABLED) return;
    const cleanup = setupParentNotificationPolling(user.id);
    maybeFireSundayReminder(user.id).then(({ fired, totalOwedCents, kidsCount }) => {
      if (fired && totalOwedCents > 0) {
        setSundayBanner({ totalOwedCents, kidsCount });
      }
    });
    return cleanup;
  }, [user, kidLoading, isChild]);

  // The reminders banner is asked once per person on this device. Before,
  // "Not now" only hid it until the next sign-in, and an Allow that didn't
  // finish left it up for good — so it came back every single time.
  useEffect(() => {
    if (!user) return;
    try {
      if (localStorage.getItem(pushPromptKey(user.id))) setPermissionDismissed(true);
    } catch {
      /* storage disabled — fall back to this session only */
    }
  }, [user]);

  useEffect(() => {
    if (!pushNote) return;
    const t = setTimeout(() => setPushNote(null), 8000);
    return () => clearTimeout(t);
  }, [pushNote]);

  const rememberPushAnswer = () => {
    setPermissionDismissed(true);
    if (!user) return;
    try {
      localStorage.setItem(pushPromptKey(user.id), new Date().toISOString());
    } catch {
      /* storage disabled — this session only */
    }
  };

  // Read the real subscription state once the user is known. `permission` alone
  // cannot answer this: a device can hold a granted permission and still have no
  // push subscription, which was the entire bug.
  useEffect(() => {
    if (!user || kidLoading || isChild) return;
    let cancelled = false;
    getPushStatus()
      .then((s) => {
        if (!cancelled) setPushStatus(s);
      })
      .catch(() => {
        /* Unsupported browser or no service worker — the banner stays hidden
           because pushStatus remains null, which is the correct outcome. */
      });
    return () => {
      cancelled = true;
    };
  }, [user, kidLoading, isChild]);

  /**
   * The banner used to render only while `permission === 'default'`, and its
   * button called `request()` — which asks the browser and stops there. It
   * never subscribed, so no row was ever written to push_subscriptions.
   *
   * The result: everyone who tapped Allow granted permission, watched the
   * banner disappear (permission was no longer 'default'), and was silently
   * never registered — with no way back, because the banner could not return.
   * One account out of 27 could actually be reached, and every one of the
   * others believed they had turned reminders on.
   *
   * So the condition is now SUBSCRIPTION state, not permission state. That
   * re-offers it to exactly the stranded population, and a granted permission
   * means enablePush() subscribes without showing a second browser prompt.
   * 'denied' is excluded because the browser will not re-ask, so the banner
   * would be a button that cannot work.
   */
  const showPermissionBanner =
    user &&
    !kidLoading &&
    !isChild &&
    !permissionDismissed &&
    pushStatus?.supported === true &&
    !pushStatus.subscribed &&
    permission !== 'denied';

  const handleEnablePush = async () => {
    if (pushBusy) return;
    setPushBusy(true);
    // Close the banner the moment Allow is tapped, so it can never sit there
    // while the browser or the push service is slow to answer. The short note
    // below says what happened once there is an answer.
    rememberPushAnswer();
    setPushNote(tx("Turning on reminders…"));
    let result: EnablePushResult = 'failed';
    try {
      // Ask the browser first (inside the tap), then give registering at
      // most 15 seconds; a stuck push service counts as "failed".
      result = await Promise.race([
        enablePushDetailed(),
        new Promise<EnablePushResult>((resolve) => setTimeout(() => resolve('failed'), 15000)),
      ]);
      const next = await getPushStatus().catch(() => null);
      if (next) setPushStatus(next);
    } finally {
      // Whatever the browser answered, the person has answered us: close the
      // banner and don't ask again. It used to stay up whenever the browser
      // prompt was closed, held back, or registering failed — so Allow looked
      // broken and only "Not now" made it go away.
      rememberPushAnswer();
      setPushNote(PUSH_NOTES[result]);
      setPushBusy(false);
    }
  };

  return (
    <>
      {showAccountPicker && (
        <AccountPickerModal onPick={handlePickAccount} />
      )}

      {/* Desktop keeps the side menu; phones get the bottom bar instead. */}
      <Sidebar />
      {user && !kidLoading && !isChild && !showAccountPicker && !pickerPending && <MobileTabBar />}

      <div className="mobile-header">
        <span className="mobile-brand">{tx("BudgetWise")}</span>
        <button
          type="button"
          className="theme-toggle"
          onClick={toggleTheme}
          aria-label={tx("Toggle theme")}
        >
          <svg
            className="icon-sun"
            viewBox="0 0 24 24"
            width="20"
            height="20"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <circle cx="12" cy="12" r="5" />
            <path d="M12 1v2m0 18v2M4.22 4.22l1.42 1.42m12.72 12.72l1.42 1.42M1 12h2m18 0h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
          </svg>
          <svg
            className="icon-moon"
            viewBox="0 0 24 24"
            width="20"
            height="20"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z" />
          </svg>
        </button>
      </div>

      <main className="main-content loaded">
        {/* Approval usually lands while the app is shut, so this is the only
            moment the person learns they're actually in. Dismissing it is
            what marks it read — there's no separate "seen" state to drift. */}
        {joinConfirmations.map((c) => (
          <div key={c.key} role="status" className="invite-result is-joined">
            {c.kind === 'handover' ? (
              <span>
                {c.from}{tx(" closed their account, so you now run")}{' '}
                <strong>{c.name}</strong>{tx(". Shared bills and spending stayed, and you can approve new members.")}
              </span>
            ) : (
              <span>
                {tx("You’ve joined")}{' '}<strong>{c.name}</strong>
                {c.kind === 'stokvel'
                  ? tx(" — you can see contributions and payouts now.")
                  : tx(" — you can see the shared budget and bills now.")}
              </span>
            )}
            <button
              type="button"
              onClick={() => acknowledge(c.key)}
              aria-label={tx("Dismiss")}
            >
              &times;
            </button>
          </div>
        ))}

        {autoJoin && (
          <div
            role="status"
            className={`invite-result ${autoJoin.kind === 'failed' ? 'is-error' : ''}`}
          >
            {autoJoin.message}
          </div>
        )}
        {/* Kids don't have trips — only parent accounts see this. */}
        {user && !kidLoading && !isChild && <TripReviewBanner />}
        {sundayBanner && (
          <div role="alert" className="sunday-banner">
            <div>
              <strong>{tx("Sunday settle-up")}</strong>
              <br />
              {tx("You owe R")}{(sundayBanner.totalOwedCents / 100).toFixed(2)}{' '}{tx("across")}{' '}{sundayBanner.kidsCount} {sundayBanner.kidsCount === 1 ? tx("child") : tx("children")}.
              <a href="/dashboard/junior" style={{ marginLeft: 8 }}>{tx("Open Junior →")}</a>
            </div>
            <button onClick={() => setSundayBanner(null)} aria-label={tx("Dismiss")}>×</button>
          </div>
        )}
        {/* Phones only (CSS): the side menu's install card is hidden there,
            and the one under More is easy to miss. Home page only. Shown
            above the reminders question, not instead of it being hidden by
            it: on Android Chrome that question nearly always shows, and it
            used to hide this banner completely. */}
        {user && !kidLoading && !isChild && location.pathname === '/dashboard' && (
          <InstallAppCard variant="banner" />
        )}
        {showPermissionBanner && (
          <div className="permission-banner">
            <span style={{ fontSize: '0.95rem' }}>
              {/* Covers Junior approvals AND stokvel payment reminders now, so
                  it no longer names only the kids. */}
              {JUNIOR_ENABLED
                ? tx("Want reminders when the kids need approval, or a stokvel payment is due?")
                : tx("Want a heads-up when a bill is due or you’re running short before payday?")}
            </span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="permission-banner-allow"
                onClick={() => void handleEnablePush()}
                disabled={pushBusy}
              >
                {pushBusy ? tx("Turning on…") : tx("Allow")}
              </button>
              <button
                type="button"
                className="permission-banner-dismiss"
                onClick={rememberPushAnswer}
              >
                {tx("Not now")}
              </button>
            </div>
          </div>
        )}
        {pushNote && (
          <div role="status" className="permission-banner permission-banner-note">
            <span style={{ fontSize: '0.95rem' }}>{pushNote}</span>
            <button
              type="button"
              className="permission-banner-dismiss"
              onClick={() => setPushNote(null)}
              aria-label={tx("Dismiss")}
            >
              {tx("OK")}
            </button>
          </div>
        )}
        {/* Hold the page back until the account picker is answered.
            AuthPage forces bw-mode to 'personal' on every login (deliberately
            — it avoids the "Personal style + Family data" split-brain), so
            without this the dashboard mounts and runs a full round of
            Personal-mode queries underneath the modal. A Family user would
            see Personal totals and their own budget flash up before they'd
            chosen anything, then watch it all re-fetch after picking.
            Suppressing Outlet means no page mounts, and no query fires,
            until the mode is actually known. */}
        {showAccountPicker || pickerPending ? (
          <div className="page active" aria-busy="true" />
        ) : (
          // Pilot: privacy consent first, then the short setup, then the app.
          <ConsentGate>
            <PilotOnboarding>
              <Outlet />
            </PilotOnboarding>
          </ConsentGate>
        )}
      </main>

      {/* Kids have their own simplified UI at /junior and shouldn't be handed
          a free-text assistant; hold it back until we know which this is,
          rather than flashing it at a child for a beat. Also hidden behind
          the account picker so it can't be clicked before a mode is chosen. */}
      {BUDGETSMART_ENABLED && user && !kidLoading && !isChild && !showAccountPicker && !pickerPending && (
        <BudgetSmartWidget />
      )}
    </>
  );
}

/** Per-person key: a second account on the same phone still gets asked. */
function pushPromptKey(userId: string) {
  return `bw-push-prompt-answered:${userId}`;
}

const PUSH_NOTES: Record<EnablePushResult, string> = {
  on: tx('Reminders are on for this device.'),
  blocked:
    tx('Your browser has blocked notifications for BudgetWise. You can allow them in your browser’s site settings, then turn reminders on in Account.'),
  dismissed: tx('No problem. You can turn reminders on later in Account.'),
  unsupported: tx('This browser can’t show notifications.'),
  failed: tx('Reminders couldn’t be turned on for this device. You can try again later in Account.'),
};

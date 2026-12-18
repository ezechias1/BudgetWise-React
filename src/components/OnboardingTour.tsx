import { t } from '@/i18n/app';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';

interface TourStep {
  /** Comma-separated selectors; the first one visible on this screen wins. */
  target: string;
  title: string;
  /** Phone text (bottom bar). */
  text: string;
  /** Computer text (side menu), when it differs. */
  desktopText?: string;
  openMenu?: boolean; // old drawer steps; no pilot step uses it
}

// Pilot walkthrough: four short steps that match the layout. On phones it
// points at the bottom bar; on computers at the side menu.
const STEPS: TourStep[] = [
  {
    target: '.sts-card',
    title: t("Safe to spend"),
    text: t("This is what you can spend until payday, after your bills and savings. Tap it to see how it's worked out and to mark bills paid."),
  },
  {
    target: '.tabbar, .sidebar-nav',
    title: t("Your pages"),
    text: t("Overview, Expenses and Bills are always one tap away at the bottom."),
    desktopText: 'All your pages are in this menu: Overview, Expenses, Bills, Savings and the rest.',
  },
  {
    target: '.tabbar a[href="/dashboard/bills"], .sidebar-nav a[href="/dashboard/bills"]',
    title: t("Bills"),
    text: t("Add rent, your phone, your car. Safe to spend keeps that money aside until you mark each one paid."),
  },
  {
    target: '.tabbar-more, .sidebar-footer',
    title: t("More"),
    text: t("More has Savings, Advice, Help, your account, light or dark, and log out. The round button switches between Personal and Family. In Family, Family & invites is where you invite your partner."),
    desktopText: 'Your account, light or dark, and log out are down here. Switch between Personal and Family at the top of the menu. In Family, invite your partner from Family & invites.',
  },
];

const stepText = (s: TourStep) => (s.desktopText && !isMobileLayout() ? s.desktopText : s.text);

// Old device-wide flag. Still honoured, so anyone who already finished the
// tour on this device isn't shown it again.
const LEGACY_STORAGE_KEY = 'budgetwise-onboarded';
/** Set by Help → Replay Tour to show the tour once more on purpose. */
export const TOUR_REPLAY_KEY = 'budgetwise-tour-replay';
// The walkthrough changed with the new layout, so it has its own "seen"
// marks: people who saw the old tour see this one once.
const seenKey = (userId: string) => `budgetwise-tour-layout2:${userId}`;
const TOUR_VERSION = 'layout2';

function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeLocal(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage disabled */
  }
}

/**
 * Whether this person has seen the tour, on any device. Stored on their
 * account (user_settings.tour_done, an existing column) so a new phone, a
 * cleared browser or the installed app doesn't count as "first sign-in".
 * Returns null when the answer can't be read — the caller then stays quiet
 * rather than risk showing the tour again.
 */
async function readTourDone(
  userId: string,
): Promise<{ done: boolean; value: Record<string, unknown> } | null> {
  const { data, error } = await supabase
    .from('user_settings')
    .select('tour_done')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) return null;
  const value = (data?.tour_done ?? {}) as Record<string, unknown>;
  return { done: Boolean(value[TOUR_VERSION]), value };
}

async function saveTourDone(userId: string, current: Record<string, unknown>) {
  const { error } = await supabase
    .from('user_settings')
    .update({ tour_done: { ...current, personal: true, family: true, business: true, [TOUR_VERSION]: true } })
    .eq('user_id', userId);
  if (error) console.warn('[tour] could not save tour_done', error.message);
}

// Matches the CSS breakpoint (styles-dashboard.css) where .sidebar switches
// from an always-visible column to an off-canvas drawer. Below this width,
// .sidebar-nav is only reachable by opening the drawer; at or above it,
// the sidebar is already on-screen and "opening" it has no business firing.
const MOBILE_BREAKPOINT = '(max-width: 768px)';
const isMobileLayout = () => window.matchMedia(MOBILE_BREAKPOINT).matches;

/**
 * First selector in a step's comma-separated target list that resolves to an
 * element actually occupying space. Being in the DOM isn't enough — a
 * display:none element (e.g. .menu-toggle above the mobile breakpoint) and a
 * detached one both measure 0x0 at the origin, which would otherwise be
 * accepted as a legitimate position and park the spotlight in the corner.
 */
function findVisibleTarget(target: string): Element | null {
  for (const sel of target.split(',')) {
    const el = document.querySelector(sel.trim());
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    // Reject anything parked off-screen horizontally — that's the closed
    // mobile drawer (translateX(-100%)), whose contents still measure a full
    // size and would otherwise be "highlighted" somewhere the user can't see.
    // Vertical offsets are fine: below-the-fold targets are scrolled to.
    if (r.right <= 0 || r.left >= window.innerWidth) continue;
    return el;
  }
  return null;
}

/**
 * Onboarding tour overlay — shows step-by-step highlights for first-time users.
 * Scrolls elements into view, handles mobile menu, and positions tooltip smartly.
 */
export function OnboardingTour() {
  const { user } = useAuth();
  const [step, setStep] = useState(0);
  const [visible, setVisible] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0, width: 0, height: 0 });
  // Real rendered tooltip box, needed to clamp it inside the viewport. Seeded
  // with the CSS max-width and a typical height so the very first paint is
  // already close; the layout effect below corrects it before the browser
  // draws.
  const [tipSize, setTipSize] = useState({ w: 300, h: 168 });
  const tooltipRef = useRef<HTMLDivElement>(null);
  const scrollTimeoutRef = useRef<ReturnType<typeof setTimeout>>();
  // True while measureAndScroll's own scrollIntoView is moving the page.
  // Without this, that programmatic scroll fires 'scroll' events which the
  // resize/scroll listener below would treat as a user scroll and react to
  // by re-running positionTooltip — which calls scrollIntoView again,
  // restarting the animation in a loop that never settles.
  const autoScrollingRef = useRef(false);
  // Set when a resize/scroll/layout change arrives while the rect poll is
  // still running. Those events used to be dropped outright, so a shift that
  // landed mid-measure (the "kids need approval" banner mounting ~1s in and
  // pushing the page down) was never reconciled and the spotlight stayed
  // behind. Deferring instead of discarding fixes that.
  const pendingRepositionRef = useRef(false);

  // Show only on a person's first sign-in. It used to check one flag in
  // this browser's storage and set it only when the last step was reached —
  // so closing the app mid-tour, a new device, or the installed app (which
  // keeps its own storage) all brought it back on the next sign-in.
  // Now it's marked as seen on the account the moment it appears.
  // While the walkthrough is open, tell the page, so the test copy's
  // country badge can step out of the way of its buttons.
  useEffect(() => {
    if (!visible) return;
    document.body.classList.add('tour-active');
    return () => document.body.classList.remove('tour-active');
  }, [visible]);

  const userId = user?.id;
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const show = () => {
      timer = setTimeout(() => {
        if (!cancelled) setVisible(true);
      }, 1200);
    };

    if (readLocal(TOUR_REPLAY_KEY)) {
      try {
        localStorage.removeItem(TOUR_REPLAY_KEY);
      } catch {
        /* ignore */
      }
      show();
      return () => {
        cancelled = true;
        clearTimeout(timer);
      };
    }
    if (readLocal(seenKey(userId))) return;

    void readTourDone(userId).then((res) => {
      if (cancelled || !res) return;
      if (res.done) {
        writeLocal(seenKey(userId), 'true');
        return;
      }
      // First time for this account: mark it seen straight away, so closing
      // the app mid-tour doesn't bring it back.
      writeLocal(seenKey(userId), 'true');
      void saveTourDone(userId, res.value);
      show();
    });
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [userId]);

  const positionTooltip = useCallback((stepIndex: number) => {
    const s = STEPS[stepIndex];
    if (!s) return;

    // Open mobile menu if this step requires it. On desktop the sidebar is
    // already an always-visible column (no .open/.sidebar-overlay involved
    // at that breakpoint) — clicking the mobile menu-toggle there was firing
    // anyway (it's still in the DOM, just display:none), which flipped on
    // .sidebar-overlay.active. That overlay has no desktop media guard, so
    // it threw a full-screen dark scrim over the entire dashboard for a step
    // that never needed a drawer opened in the first place.
    if (s.openMenu) {
      if (isMobileLayout()) {
        const sidebar = document.querySelector('.sidebar');
        if (sidebar && !sidebar.classList.contains('open')) {
          const menuBtn = document.querySelector('.menu-toggle') as HTMLButtonElement | null;
          menuBtn?.click();
        }
      }
      // measureAndScroll polls until the target's rect stops moving, which
      // naturally absorbs the drawer's slide-in transition on mobile and is
      // a same-tick no-op on desktop.
      measureAndScroll(stepIndex);
      return;
    }

    // Close mobile menu if open and step doesn't need it
    if (!s.openMenu) {
      const sidebar = document.querySelector('.sidebar');
      if (sidebar?.classList.contains('open')) {
        const overlay = document.querySelector('.sidebar-overlay') as HTMLElement | null;
        overlay?.click();
      }
    }

    measureAndScroll(stepIndex);
  }, []);

  // Re-read the target's position without scrolling to it again. Used to
  // reconcile a layout shift that landed mid-measure — re-running the full
  // scroll-and-poll there would restart the smooth-scroll animation, which
  // itself emits scroll events and can chase its own tail.
  const remeasure = useCallback((stepIndex: number) => {
    const s = STEPS[stepIndex];
    if (!s) return;
    const el = findVisibleTarget(s.target);
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({ top: r.top, left: r.left, width: r.width, height: r.height });
  }, []);

  const measureAndScroll = useCallback((stepIndex: number) => {
    const s = STEPS[stepIndex];
    if (!s) return;

    // Scroll the target into view, then measure once it settles. A fixed delay
    // here used to guess how long the scroll would take — but that varies a
    // lot with distance, and mobile's single-column layout often needs a
    // much longer scroll than desktop's grid does for the same step. Too
    // short a guess measured mid-scroll and placed the spotlight over
    // whatever happened to be there instead of the real target. Polling
    // until the rect stops moving works the same way regardless of screen
    // size or scroll duration (including prefers-reduced-motion, where the
    // scroll is instant and this just settles on the first read).
    //
    // Resolving the target is deliberately left to the poll rather than done
    // up-front: on mobile an openMenu step has just clicked the drawer open,
    // and for the ~300ms of its slide-in the contents are still parked
    // off-screen. Skipping on the first look dropped those steps entirely.
    autoScrollingRef.current = true;

    clearTimeout(scrollTimeoutRef.current);
    let lastRect: DOMRect | null = null;
    let stableReads = 0;
    let attempts = 0;
    let missingAttempts = 0;
    let scrolled = false;
    const MAX_ATTEMPTS = 40; // ~2s at 50ms — well past any real scroll/transition
    // ~800ms: comfortably longer than the drawer's 0.3s transition, short
    // enough that a step with no target on this layout (the mobile-only
    // .menu-toggle on desktop) is skipped without a visible stall.
    const MAX_MISSING_ATTEMPTS = 16;

    const poll = () => {
      attempts += 1;

      // Re-resolve the node every tick instead of reusing the one captured
      // above. A re-render (data arriving, charts mounting) can replace the
      // target's DOM node, and a detached node reports 0x0 at the origin —
      // which the "has it stopped moving?" check happily accepted as settled,
      // parking the spotlight offscreen. Treat a missing/zero-size read as
      // "not ready" and keep waiting instead.
      const live = findVisibleTarget(s.target);
      if (!live) {
        lastRect = null;
        stableReads = 0;
        missingAttempts += 1;
        if (missingAttempts < MAX_MISSING_ATTEMPTS) {
          scrollTimeoutRef.current = setTimeout(poll, 50);
        } else {
          // Never showed up on this layout — nothing to point at, so move on.
          autoScrollingRef.current = false;
          if (stepIndex < STEPS.length - 1) setStep(stepIndex + 1);
          else finish();
        }
        return;
      }

      if (!scrolled) {
        scrolled = true;
        live.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
      }

      const rect = live.getBoundingClientRect();
      const settled =
        lastRect !== null &&
        Math.abs(rect.top - lastRect.top) < 1 &&
        Math.abs(rect.left - lastRect.left) < 1 &&
        Math.abs(rect.width - lastRect.width) < 1 &&
        Math.abs(rect.height - lastRect.height) < 1;
      lastRect = rect;
      stableReads = settled ? stableReads + 1 : 0;

      if (stableReads >= 2 || attempts >= MAX_ATTEMPTS) {
        autoScrollingRef.current = false;
        // Viewport coordinates, deliberately without scrollX/scrollY. The
        // spotlight and tooltip are position:fixed, so document coordinates
        // would double-count the scroll offset.
        setPos({
          top: rect.top,
          left: rect.left,
          width: rect.width,
          height: rect.height,
        });
        // Something moved the page while we were measuring — reconcile now
        // that the guard is down, measuring only so we don't re-scroll.
        if (pendingRepositionRef.current) {
          pendingRepositionRef.current = false;
          scrollTimeoutRef.current = setTimeout(() => remeasure(stepIndex), 120);
        }
        return;
      }
      scrollTimeoutRef.current = setTimeout(poll, 50);
    };
    scrollTimeoutRef.current = setTimeout(poll, 50);
  }, []);

  useEffect(() => {
    if (visible) positionTooltip(step);
    return () => clearTimeout(scrollTimeoutRef.current);
  }, [step, visible, positionTooltip]);

  // Measure the tooltip after each render so the clamp above works off its
  // true size (copy length varies per step). The 1px threshold stops the
  // set-state/re-measure loop that an unconditional update would cause.
  useLayoutEffect(() => {
    const el = tooltipRef.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    if (Math.abs(width - tipSize.w) > 1 || Math.abs(height - tipSize.h) > 1) {
      setTipSize({ w: width, h: height });
    }
  });

  // Reposition on resize/scroll. The scroll listener was previously missing
  // despite this comment — so a manual scroll mid-step (common on mobile,
  // e.g. momentum/rubber-band scroll continuing after the automatic
  // scrollIntoView) left the spotlight stranded over whatever content had
  // scrolled into its old spot instead of following the real target.
  useEffect(() => {
    if (!visible) return;
    let raf = 0;
    const handler = () => {
      if (autoScrollingRef.current) {
        pendingRepositionRef.current = true;
        return;
      }
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => positionTooltip(step));
    };
    window.addEventListener('resize', handler);
    window.addEventListener('scroll', handler, { passive: true });

    // The rect poll settles as soon as the target holds still for ~150ms,
    // which can land before late async chrome (the "kids need approval"
    // banner, chart cards) finishes mounting and pushes the page down —
    // leaving the spotlight stranded over whatever moved into its old spot.
    // Watching the body for size changes re-runs the measurement whenever
    // that happens.
    const ro = new ResizeObserver(handler);
    ro.observe(document.body);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('resize', handler);
      window.removeEventListener('scroll', handler);
    };
  }, [visible, step, positionTooltip]);

  const finish = () => {
    // Close sidebar if open
    const overlay = document.querySelector('.sidebar-overlay') as HTMLElement | null;
    if (overlay?.classList.contains('active')) overlay.click();
    writeLocal(LEGACY_STORAGE_KEY, 'true');
    writeLocal('budgetwise-tour-complete', 'true');
    if (userId) writeLocal(seenKey(userId), 'true');
    setVisible(false);
  };

  const next = () => {
    if (step < STEPS.length - 1) {
      setStep(step + 1);
    } else {
      finish();
    }
  };

  const skip = () => finish();

  if (!visible) return null;

  const current = STEPS[step];
  if (!current) return null;

  // Place the tooltip below the target, flipping above when it doesn't fit,
  // then clamp to the viewport on BOTH axes. Vertical clamping is what keeps
  // the Skip/Done row on-screen for tall targets like the full-height
  // .sidebar-nav, whose bottom edge sits far below the fold.
  const MARGIN = 12;
  const GAP = 16;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const { w: tipW, h: tipH } = tipSize;

  const elBottom = pos.top + pos.height;
  const elRight = pos.left + pos.width;

  // A target taller than half the viewport (the full-height .sidebar-nav on
  // the "Explore Features" step) leaves no room above or below, so the
  // tooltip ends up clamped on top of the very thing it's describing —
  // sitting over the brightly-lit spotlight, which is what made its text so
  // hard to read. Put it alongside instead, on whichever side has room.
  const isTallTarget = pos.height > vh * 0.5;
  const roomRight = vw - elRight >= tipW + GAP + MARGIN;
  const roomLeft = pos.left >= tipW + GAP + MARGIN;
  const placeBeside = isTallTarget && (roomRight || roomLeft);

  let rawTop: number;
  let rawLeft: number;

  if (placeBeside) {
    rawLeft = roomRight ? elRight + GAP : pos.left - tipW - GAP;
    rawTop = pos.top + pos.height / 2 - tipH / 2; // vertically centred on it
  } else {
    const fitsBelow = vh - elBottom >= tipH + GAP + MARGIN;
    const fitsAbove = pos.top >= tipH + GAP + MARGIN;
    rawTop = !fitsBelow && fitsAbove ? pos.top - tipH - GAP : elBottom + GAP;
    rawLeft = pos.left;
  }

  const tooltipTop = Math.max(MARGIN, Math.min(rawTop, vh - tipH - MARGIN));
  const tooltipLeft = Math.max(MARGIN, Math.min(rawLeft, vw - tipW - MARGIN));

  // Portal to <body>. Rendered in place, the tour lives inside .main-content,
  // which is position:relative + z-index:1 and therefore its own stacking
  // context — capping the tour's z-index:802 below the sidebar's z-index:50.
  // Steps pointing at sidebar targets (Switch Modes, Explore Features) had
  // their tooltip painted behind the sidebar as a result.
  return createPortal(
    <>
      <div className="tour-overlay" onClick={skip} />
      <div
        className="tour-spotlight"
        style={{
          top: pos.top - 8,
          left: pos.left - 8,
          width: pos.width + 16,
          height: pos.height + 16,
        }}
      />
      <div
        ref={tooltipRef}
        className="tour-tooltip"
        style={{
          top: tooltipTop,
          left: tooltipLeft,
          position: 'fixed',
          // Keep the stylesheet's 300px cap — a bare `calc(100vw - 24px)`
          // inline overrides it and lets the card stretch the full viewport.
          maxWidth: 'min(300px, calc(100vw - 24px))',
        }}
      >
        <h3>{current.title}</h3>
        <p>{stepText(current)}</p>
        <div className="tour-actions">
          <button className="tour-skip" onClick={skip}>
            {t("Skip tour")}
          </button>
          <div className="tour-dots">
            {STEPS.map((_, i) => (
              <span
                key={i}
                className={'tour-dot' + (i === step ? ' active' : '')}
              />
            ))}
          </div>
          <button className="tour-next" onClick={next}>
            {step === STEPS.length - 1 ? t("Done") : t("Next")}
          </button>
        </div>
      </div>
    </>,
    document.body,
  );
}

import { t } from '@/i18n/app';
import type { Mode } from '@/types';

/**
 * Product-level feature switches.
 *
 * These are deliberately plain constants rather than env vars or database
 * flags: a feature is either shipped or it isn't, and flipping one should be
 * a code change that goes through review and a deploy.
 *
 * `BANK_CONNECT_ENABLED` in BankPage.tsx is the same idea, scoped to one page.
 */

/**
 * Business mode is being rebuilt, so it's closed to users for now.
 *
 * While this is false the workspace is unreachable — the picker card, the
 * sidebar dropdown entry and the signup account type are all shown but
 * disabled with a "Coming Soon" badge, ModeContext refuses to enter the mode
 * even if an old session left `bw-mode=business` in localStorage, and the
 * business-only routes redirect back to the dashboard.
 *
 * Nothing is deleted. Set this to true and every business surface returns
 * exactly as it was, including its BudgetSmart answers.
 */
export const BUSINESS_MODE_ENABLED: boolean = false;

/** Workspaces a user can actually open, in the order they're offered. */
export const AVAILABLE_MODES: Mode[] = BUSINESS_MODE_ENABLED
  ? ['personal', 'business', 'family']
  : ['personal', 'family'];

export function isModeAvailable(mode: Mode): boolean {
  return AVAILABLE_MODES.includes(mode);
}

/**
 * Shown wherever a disabled Business control needs a word of explanation.
 * One string so the picker, the sidebar and signup can't drift apart.
 */
export const BUSINESS_SOON_NOTE =
  t("Business accounts are being rebuilt and aren’t open yet. ") +
  t("Personal and Family both work fully in the meantime.");

/**
 * Junior (the kids' side of Family mode) is paused for the SA pilot.
 *
 * While this is false: the Junior, Allowances and Chores pages leave the
 * menu and their routes go back to the dashboard, the kids dropdown and the
 * "Add kid" controls are hidden, the kid sign-in links leave the sign-in
 * page, and /junior/* shows a short "paused" page instead of the kids' app.
 *
 * Nothing is deleted. Kid accounts, ledgers and progress stay in the
 * database. Set this to true and Junior comes back exactly as it was.
 */
export const JUNIOR_ENABLED: boolean = false;

export const JUNIOR_PAUSED_NOTE =
  t("BudgetWise Junior is paused while we run a small pilot. ") +
  t("Your kids’ accounts and progress are kept safe and will come back.");

/**
 * The pilot runs in one country first. Signup shows only this country, and
 * the app assumes its currency by default. Set to null to open signup to
 * every country again.
 */
export const PILOT_COUNTRY: 'ZA' | null = 'ZA';

/**
 * Menu entries hidden for the pilot to keep the menu short. The pages still
 * exist and their addresses still work; they just aren't offered.
 */
export const PILOT_HIDDEN_MENU: string[] = ['/dashboard/loadshedding', '/dashboard/currency'];

/**
 * The short walkthrough on Overview (4 steps: Safe to spend, pages, Bills,
 * More). It runs once, after the three-question setup. Help -> Replay tour
 * shows it again. Set to false to hide it.
 */
export const SHOW_FEATURE_TOUR: boolean = true;

/**
 * Bump this when the consent wording changes in a way people must agree to
 * again. Everyone whose saved version differs sees the consent screen once.
 */
/**
 * BudgetSmart, the chat helper (bottom-right bubble). Off for the pilot: the
 * partner plan defers the AI assistant until the numbers are proven, and the
 * server key it needs isn't set, so it could only answer with an error.
 * Nothing is deleted; set this to true to bring the bubble back.
 */
export const BUDGETSMART_ENABLED: boolean = false;

export const POPIA_CONSENT_VERSION = '2026-12-pilot-1';

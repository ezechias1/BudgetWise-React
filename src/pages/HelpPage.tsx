import { useMode } from '@/contexts/ModeContext';
import { HelpIcon } from '@/components/HelpIcon';
import { useNavigate } from 'react-router-dom';
import { BUSINESS_MODE_ENABLED, JUNIOR_ENABLED, SHOW_FEATURE_TOUR } from '@/lib/features';
import { TOUR_REPLAY_KEY } from '@/components/OnboardingTour';
import { FeedbackBox } from '@/components/FeedbackBox';

/**
 * Ports #page-help from dashboard.html lines 2108-2273.
 *
 * Content-heavy static page. All class names, headings, SVGs and copy
 * are preserved verbatim so the existing dashboard.css rules apply.
 *
 * The business-only and family-only help sections are hidden by default
 * in the vanilla site and revealed via app.js based on the active mode —
 * here we toggle via the ModeContext.
 */
export default function HelpPage() {
  const { mode } = useMode();
  const navigate = useNavigate();

  const handleReplayTour = () => {
    // Ask for one more showing. The tour is otherwise once per account, so
    // clearing the old flags alone no longer brings it back.
    try {
      localStorage.setItem(TOUR_REPLAY_KEY, '1');
    } catch {
      /* storage blocked: the walkthrough just won't replay */
    }
    navigate('/dashboard');
  };

  return (
    <section className="page active" id="page-help">
      <div className="page-header">
        <div>
          <h1>How to use BudgetWise</h1>
          <p className="page-subtitle">The basics, in a few minutes</p>
        </div>
{SHOW_FEATURE_TOUR && (
                <button className="btn-primary" id="replayTourBtn" onClick={handleReplayTour}>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M1 4v6h6" />
            <path d="M3.51 15a9 9 0 102.13-9.36L1 10" />
          </svg>
          Replay walkthrough
        </button>
        )}
      </div>

      {/* Shared instructions (all modes) */}
      <div className="help-section">
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="dashboard" /></div>
          <h3>Getting around</h3>
          <p>
            On a phone, the bar at the bottom has <strong>Overview</strong>, <strong>Expenses</strong>,{' '}
            <strong>Bills</strong> and <strong>More</strong>. More holds every other page, your account,
            light or dark, and log out. The round button on the right switches between Personal and
            Family. On a computer, the same pages are in the menu on the left.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="wallet" /></div>
          <h3>Safe to spend</h3>
          <p>
            The number at the top of Overview is what you can spend until payday. It takes your income,
            then removes what you&apos;ve spent, the bills still to pay, and what you still want to save.
            Tap it to see how it&apos;s worked out and to mark a bill paid. A red mark means a bill is late.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="receipt" /></div>
          <h3>Bills and payday</h3>
          <p>
            Add the things that go off every month: rent, your phone, your car. Set your payday on the
            Bills page. When a bill is paid, tap <strong>Mark paid</strong> (it also adds the expense), or{' '}
            <strong>Already logged</strong> if you added it yourself. Repeating expenses show up as
            suggestions: tap <strong>Add</strong>, or the X to stop seeing one.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="bolt" /></div>
          <h3>Quick add</h3>
          <p>
            The bar on Overview logs an expense fast. Pick a category, type the amount and a short
            note, then tap <strong>Add</strong>.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="camera" /></div>
          <h3>Scan a receipt</h3>
          <p>
            Tap <strong>Scan</strong> on Overview and take a photo of a receipt. BudgetWise reads the
            total and the shop and suggests a category. Check it before you save.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="wallet" /></div>
          <h3>Expenses</h3>
          <p>
            See everything you&apos;ve spent, filter by month or category, and search. On a phone,{' '}
            <strong>swipe left</strong> on a row to delete it or <strong>swipe right</strong> to edit it.
            A deleted expense can be brought back with <strong>Undo</strong> for a few seconds.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="lock" /></div>
          <h3>Spending limits</h3>
          <p>
            On Expenses, tap <strong>Limits</strong> to set a monthly limit for a category. You get a
            warning as you get close. Limits start fresh each month.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="target" /></div>
          <h3>Savings</h3>
          <p>
            Set goals with an amount and a date and watch your progress. What you still plan to put
            away this month is kept out of Safe to spend.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="bulb" /></div>
          <h3>Advice</h3>
          <p>
            Short tips based on what you spend, like which categories are running high this month.
            It&apos;s information only, not financial advice.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="bank" /></div>
          <h3>Bank (Beta)</h3>
          <p>
            Link a South African bank account to bring in your transactions, or upload a statement
            file. It&apos;s still being tested.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="printer" /></div>
          <h3>Save as PDF</h3>
          <p>
            On Expenses, tap <strong>Export PDF</strong>. A print view opens so you can save or print
            your list.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="user" /></div>
          <h3>Your account</h3>
          <p>
            Open <strong>Account</strong> (under More on a phone) to change your name, email or
            password, turn on tithe tracking, or download a backup of your data.
          </p>
        </div>
      </div>

      {/* Business-only instructions */}
      <div
        className="help-section help-business-only"
        style={{ display: BUSINESS_MODE_ENABLED && mode === 'business' ? undefined : 'none' }}
      >
        <h2 className="help-section-title">Business Features</h2>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="invoice" /></div>
          <h3>Invoices</h3>
          <p>
            Create and manage invoices for your clients. Track which are paid, pending, or
            overdue. Invoice amounts feed into your Profit &amp; Loss report automatically.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="users" /></div>
          <h3>Clients</h3>
          <p>
            Keep a directory of your clients with contact details. Link invoices to clients for
            easy tracking of who owes what.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="trendUp" /></div>
          <h3>Profit &amp; Loss</h3>
          <p>
            See your revenue vs expenses breakdown. Tracks income from paid invoices against your
            business expenses to show net profit by category.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="clipboard" /></div>
          <h3>Tax Estimator</h3>
          <p>
            Estimates your quarterly tax liability based on your revenue and deductible expenses.
            Shows a breakdown by quarter and your top deductible categories.
          </p>
        </div>
      </div>

      {/* Family-only instructions */}
      <div
        className="help-section help-family-only"
        style={{ display: mode === 'family' ? undefined : 'none' }}
      >
        <h2 className="help-section-title">Family Features</h2>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="family" /></div>
          <h3>Moving from single to a family</h3>
          <p>
            Started on Personal and now sharing a home? One of you opens{' '}
            <strong>Family &amp; invites</strong> in Family and sends the invite code or link. The other
            person taps it, and you <strong>approve</strong> them as your partner or a parent. From
            then on BudgetWise opens in Family for both of you. Your Personal account is still one
            tap away in the account switch.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="cash" /></div>
          <h3>Shared bills</h3>
          <p>
            After you join, BudgetWise asks which of your Personal bills you now share, like rent.
            Tick the ones to move; <strong>nothing moves unless you tick it</strong>. Shared bills
            sit on the Family Bills page, both of you can mark them paid, and{' '}
            <strong>both phones get the bill reminders</strong>. You can move another bill later from
            the Bills page.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="report" /></div>
          <h3>Income: together and your own</h3>
          <p>
            Each person sets their own Family income. The Family income card shows the{' '}
            <strong>combined</strong> total, and <strong>Each person</strong> shows what each of you
            brings in. Safe to spend in Family uses the combined amount.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="eye" /></div>
          <h3>What stays private</h3>
          <p>
            In Family you both see only <strong>Family</strong> spending and bills. What you spend
            and the bills you keep in your Personal account stay private to you.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="trophy" /></div>
          <h3>Family Goals</h3>
          <p>
            Save together as a family for something special — a holiday, new TV, etc. Each member
            can contribute, and you'll see who contributed what.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="check" /></div>
          <h3>Leaving a family</h3>
          <p>
            Open Family &amp; invites and tap <strong>Leave this family</strong>. Shared bills and spending
            stay with the family, and your Personal account becomes your main one again. The person
            who started the family can also remove someone.
          </p>
        </div>
        {JUNIOR_ENABLED && (
          <>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="family" /></div>
          <h3>Family Members</h3>
          <p>
            Add everyone in your household — parents, teens, and kids. Each member gets their own
            colour, role, and weekly allowance. Click <strong>Edit</strong> on any member card to
            update their details.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="cash" /></div>
          <h3>Allowances</h3>
          <p>
            Set weekly spending money for each member. Track how much they've spent and how much
            is left. Allowances <strong>auto-reset every Monday</strong>. You'll see a warning
            when someone has used 80%+ of their allowance.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="check" /></div>
          <h3>Chores &amp; Rewards</h3>
          <p>
            Assign chores with cash rewards to motivate the family. When a chore is marked
            complete, the reward gets added to that member's allowance automatically.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="star" /></div>
          <h3>Wish List</h3>
          <p>
            Kids can add items they're saving up for. They can incrementally save toward each wish
            and see their progress. A celebration shows when they reach the goal!
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="medal" /></div>
          <h3>Savings Leaderboard</h3>
          <p>
            See which family member has saved the most from their allowance this week. Gold,
            silver, and bronze medals make saving a friendly competition.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="report" /></div>
          <h3>Monthly Family Report</h3>
          <p>
            Get a full breakdown of the month: total budget, per-member spending, completed
            chores, goal progress, and top spending categories. Great for family budget meetings.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="bulb" /></div>
          <h3>Financial Tips</h3>
          <p>
            A new money tip appears daily on the Allowances page — age-appropriate advice to teach
            kids about saving, spending wisely, and earning.
          </p>
        </div>
          </>
        )}

        {JUNIOR_ENABLED && (
          <>
        <h2 className="help-section-title" style={{ marginTop: 40 }}>Junior Kids (kid-only login)</h2>
        <p style={{ opacity: 0.8, marginBottom: 16 }}>
          Junior is a separate, kid-safe view of BudgetWise. Each kid logs in on their own device
          with a 4-digit PIN and sees only their chores, missions, jars, and what they&apos;re owed —
          never your bank info or parent settings.
        </p>

        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="key" /></div>
          <h3>1. Add a Junior Kid</h3>
          <p>
            Go to <strong>Members</strong> and tap <strong>Add Junior Kid</strong>. Enter the kid&apos;s
            name, age, colour, and a 4-digit PIN. BudgetWise generates a <strong>login link</strong>{' '}
            — share the link and PIN with your kid (e.g. WhatsApp, AirDrop, or open it on their
            tablet yourself).
          </p>
        </div>

        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="phone" /></div>
          <h3>2. Kid signs in on their device</h3>
          <p>
            On the kid&apos;s phone/tablet, open the link and enter the 4-digit PIN. Their device
            remembers them — next time they just tap their name and type the PIN. They land on the
            Junior home screen; the parent dashboard is not accessible from here.
          </p>
        </div>

        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="jars" /></div>
          <h3>3. Save / Spend / Give jars</h3>
          <p>
            Every rand a kid earns splits into three jars: <strong>Save</strong>,{' '}
            <strong>Spend</strong>, and <strong>Give</strong>. The kid sets their own percentage
            split on the <strong>Jars</strong> page (e.g. 50/30/20). The split is locked in at the
            moment you settle up, so changing it later doesn&apos;t rewrite history.
          </p>
        </div>

        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="broom" /></div>
          <h3>4. Chores &amp; Missions</h3>
          <p>
            Assign chores with cash rewards from the parent side. Multi-step tasks become{' '}
            <strong>Missions</strong> — the kid works through each step in the Mission player and
            earns the reward on completion. Completed work appears in the kid&apos;s ledger as{' '}
            <em>owed</em> until you settle up.
          </p>
        </div>

        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="receipt" /></div>
          <h3>5. Settle up (pay what you owe)</h3>
          <p>
            From the parent dashboard, open a kid&apos;s profile and tap <strong>Settle up</strong>.
            You&apos;ll see the full breakdown of owed chores and missions, total owed, and the jar
            split that will apply. Choose <strong>Cash</strong>, <strong>EFT</strong>, or{' '}
            <strong>Other</strong>, confirm, and the balance resets to zero.
          </p>
        </div>

        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="ban" /></div>
          <h3>6. Forgot PIN? Reset it</h3>
          <p>
            If a kid forgets their PIN, go to <strong>Members</strong>, tap <strong>Reset PIN</strong>{' '}
            next to their name, and enter a new 4-digit PIN. Share the new PIN with them — their
            ledger, chores, jars, and missions stay intact.
          </p>
        </div>

        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="userSwitch" /></div>
          <h3>7. Switching between parent and kid on one device</h3>
          <p>
            On a parent&apos;s device you can also open a kid&apos;s view with{' '}
            <strong>Sign in as kid</strong> (enter their PIN). BudgetWise signs you out of the
            parent account — sign back in with your email/password when the kid is done. Your
            parent email is pre-filled to make this quick.
          </p>
        </div>
          </>
        )}
      </div>
      <FeedbackBox />
    </section>
  );
}

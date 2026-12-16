import { useMode } from '@/contexts/ModeContext';
import { HelpIcon } from '@/components/HelpIcon';
import { useNavigate } from 'react-router-dom';
import { SHOW_FEATURE_TOUR } from '@/lib/features';
import { TOUR_REPLAY_KEY } from '@/components/OnboardingTour';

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
    localStorage.setItem(TOUR_REPLAY_KEY, '1');
    alert('Tour reset! Redirecting to the dashboard to replay the welcome guide.');
    navigate('/dashboard');
  };

  return (
    <section className="page active" id="page-help">
      <div className="page-header">
        <div>
          <h1>How to Use BudgetWise</h1>
          <p className="page-subtitle">Your guide to every feature</p>
        </div>
{SHOW_FEATURE_TOUR && (
                <button className="btn-primary" id="replayTourBtn" onClick={handleReplayTour}>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M1 4v6h6" />
            <path d="M3.51 15a9 9 0 102.13-9.36L1 10" />
          </svg>
          Replay Tour
        </button>
        )}
      </div>

      {/* Shared instructions (all modes) */}
      <div className="help-section">
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="dashboard" /></div>
          <h3>Overview Dashboard</h3>
          <p>
            Your home page shows a snapshot of your finances: monthly income, total spent,
            remaining budget, and savings goal progress. The <strong>Budget Ring</strong> gives a
            visual gauge — green means you're on track, yellow means be careful, red means you're
            near your limit.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="bolt" /></div>
          <h3>Quick Add</h3>
          <p>
            The bar at the top of Overview lets you log expenses instantly. Pick a category, type
            the amount, add a short description, and hit <strong>Add</strong>. No need to open the
            full expense form for quick entries.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="wallet" /></div>
          <h3>Expenses</h3>
          <p>
            View all your transactions, filter by month or category, and search by description. On
            mobile, <strong>swipe left</strong> on a row to delete or <strong>swipe right</strong>{' '}
            to edit. Deleted expenses can be undone within 5 seconds.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="target" /></div>
          <h3>Savings Goals</h3>
          <p>
            Set multiple savings goals with target amounts and deadlines. Track your progress
            visually and get advice on how to reach them faster.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="exchange" /></div>
          <h3>Currency Converter</h3>
          <p>
            Convert between 150+ currencies with real-time exchange rates. Great for travel
            budgeting or if you earn in one currency and spend in another.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="bulb" /></div>
          <h3>Smart Advice</h3>
          <p>
            Get personalised tips based on your spending patterns — like which categories you're
            overspending in and how to adjust your budget.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="search" /></div>
          <h3>Global Search</h3>
          <p>
            Press <strong>Ctrl+K</strong> (or Cmd+K on Mac) to search across all your expenses,
            savings goals, and categories in one place.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="repeat" /></div>
          <h3>Recurring Detection</h3>
          <p>
            If the same expense appears 3+ months in a row, BudgetWise will suggest marking it as
            recurring so it auto-populates each month.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="bank" /></div>
          <h3>Bank Connect</h3>
          <p>
            Link your bank account to automatically import transactions (Beta). Currently supports
            South African banks.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="printer" /></div>
          <h3>Export to PDF</h3>
          <p>
            Export your expenses list as a clean PDF. Go to <strong>Expenses</strong> and click{' '}
            <strong>Export PDF</strong> — a print-friendly view opens so you can save or print
            your records.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="camera" /></div>
          <h3>Receipt Scanner</h3>
          <p>
            Snap a photo of any receipt and BudgetWise will read it using OCR. It extracts the
            total amount, store name, and suggests a category. Tap <strong>Scan</strong> on the
            Overview page to try it.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="save" /></div>
          <h3>Backup &amp; Restore</h3>
          <p>
            Download all your data as a JSON file from{' '}
            <strong>Account &gt; Backup All Data</strong>. To restore, use{' '}
            <strong>Restore from Backup</strong> and pick a previously saved file. Great for
            migrating between devices.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="user" /></div>
          <h3>Profile Editing</h3>
          <p>
            Update your name, email, or password from the <strong>Account</strong> page. Click{' '}
            <strong>Edit</strong> next to your name or <strong>Change</strong> next to your email.
            Use <strong>Change Password</strong> under Actions.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="lock" /></div>
          <h3>Budget Limits</h3>
          <p>
            Set spending limits per category from <strong>Expenses &gt; Limits</strong>. When you
            approach or exceed a limit, you'll get a notification. Limits reset monthly.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="flag" /></div>
          <h3>Tithe Tracking</h3>
          <p>
            Toggle tithe on from <strong>Account</strong> to automatically calculate 10% of your
            income. A tithe category appears in your expense dropdown for easy tracking.
          </p>
        </div>
      </div>

      {/* Business-only instructions */}
      <div
        className="help-section help-business-only"
        style={{ display: mode === 'business' ? undefined : 'none' }}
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
          <div className="help-card-icon"><HelpIcon name="trophy" /></div>
          <h3>Family Goals</h3>
          <p>
            Save together as a family for something special — a holiday, new TV, etc. Each member
            can contribute, and you'll see who contributed what.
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
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="eye" /></div>
          <h3>Spending Tracker</h3>
          <p>
            Track real spending from family members who also have BudgetWise. As a parent:{' '}
            <strong>generate an invite code</strong> and share it. Members enter the code to link,
            then you <strong>approve</strong> them. Members choose to{' '}
            <strong>share all spending or specific categories only</strong>. Their expenses appear
            in your live feed. Members can unlink at any time.
          </p>
        </div>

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
      </div>
    </section>
  );
}

import { t } from '@/i18n/app';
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
          <h1>{t("How to use BudgetWise")}</h1>
          <p className="page-subtitle">{t("The basics, in a few minutes")}</p>
        </div>
{SHOW_FEATURE_TOUR && (
                <button className="btn-primary" id="replayTourBtn" onClick={handleReplayTour}>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M1 4v6h6" />
            <path d="M3.51 15a9 9 0 102.13-9.36L1 10" />
          </svg>
          {t("Replay walkthrough")}
        </button>
        )}
      </div>

      {/* Shared instructions (all modes) */}
      <div className="help-section">
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="dashboard" /></div>
          <h3>{t("Getting around")}</h3>
          <p>
            {t("On a phone, the bar at the bottom has")}{' '}<strong>{t("Overview")}</strong>, <strong>{t("Expenses")}</strong>,{' '}
            <strong>{t("Bills")}</strong>{' '}{t("and")}{' '}<strong>{t("More")}</strong>{t(". More holds every other page, your account, light or dark, and log out. The round button on the right switches between Personal and Family. On a computer, the same pages are in the menu on the left.")}
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="wallet" /></div>
          <h3>{t("Safe to spend")}</h3>
          <p>
            {t("The number at the top of Overview is what you can spend until payday. It takes your income, then removes what you've spent, the bills still to pay, and what you still want to save. Tap it to see how it's worked out and to mark a bill paid. A red mark means a bill is late.")}
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="receipt" /></div>
          <h3>{t("Bills and payday")}</h3>
          <p>
            {t("Add the things that go off every month: rent, your phone, your car. Set your payday on the Bills page. When a bill is paid, tap")}{' '}<strong>{t("Mark paid")}</strong>{' '}{t("(it also adds the expense), or")}{' '}
            <strong>{t("Already logged")}</strong>{' '}{t("if you added it yourself. Repeating expenses show up as suggestions: tap")}{' '}<strong>{t("Add")}</strong>{t(", or the X to stop seeing one.")}
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="bolt" /></div>
          <h3>{t("Quick add")}</h3>
          <p>
            {t("The bar on Overview logs an expense fast. Pick a category, type the amount and a short note, then tap")}{' '}<strong>{t("Add")}</strong>.
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="camera" /></div>
          <h3>{t("Scan a receipt")}</h3>
          <p>
            {t("Tap")}{' '}<strong>{t("Scan")}</strong>{' '}{t("on Overview and take a photo of a receipt. BudgetWise reads the total and the shop and suggests a category. Check it before you save.")}
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="wallet" /></div>
          <h3>{t("Expenses")}</h3>
          <p>
            {t("See everything you've spent, filter by month or category, and search. On a phone,")}{' '}
            <strong>{t("swipe left")}</strong>{' '}{t("on a row to delete it or")}{' '}<strong>{t("swipe right")}</strong>{' '}{t("to edit it. A deleted expense can be brought back with")}{' '}<strong>{t("Undo")}</strong>{' '}{t("for a few seconds.")}
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="lock" /></div>
          <h3>{t("Spending limits")}</h3>
          <p>
            {t("On Expenses, tap")}{' '}<strong>{t("Limits")}</strong>{' '}{t("to set a monthly limit for a category. You get a warning as you get close. Limits start fresh each month.")}
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="target" /></div>
          <h3>{t("Savings")}</h3>
          <p>
            {t("Set goals with an amount and a date and watch your progress. What you still plan to put away this month is kept out of Safe to spend.")}
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="bulb" /></div>
          <h3>{t("Advice")}</h3>
          <p>
            {t("Short tips based on what you spend, like which categories are running high this month. It's information only, not financial advice.")}
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="bank" /></div>
          <h3>{t("Bank (Beta)")}</h3>
          <p>
            {t("Link a South African bank account to bring in your transactions, or upload a statement file. It's still being tested.")}
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="printer" /></div>
          <h3>{t("Save as PDF")}</h3>
          <p>
            {t("On Expenses, tap")}{' '}<strong>{t("Export PDF")}</strong>{t(". A print view opens so you can save or print your list.")}
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="user" /></div>
          <h3>{t("Your account")}</h3>
          <p>
            {t("Open")}{' '}<strong>{t("Account")}</strong>{' '}{t("(under More on a phone) to change your name, email or password, turn on tithe tracking, or download a backup of your data.")}
          </p>
        </div>
      </div>

      {/* Business-only instructions */}
      <div
        className="help-section help-business-only"
        style={{ display: BUSINESS_MODE_ENABLED && mode === 'business' ? undefined : 'none' }}
      >
        <h2 className="help-section-title">{t("Business Features")}</h2>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="invoice" /></div>
          <h3>{t("Invoices")}</h3>
          <p>
            {t("Create and manage invoices for your clients. Track which are paid, pending, or overdue. Invoice amounts feed into your Profit & Loss report automatically.")}
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="users" /></div>
          <h3>{t("Clients")}</h3>
          <p>
            {t("Keep a directory of your clients with contact details. Link invoices to clients for easy tracking of who owes what.")}
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="trendUp" /></div>
          <h3>{t("Profit & Loss")}</h3>
          <p>
            {t("See your revenue vs expenses breakdown. Tracks income from paid invoices against your business expenses to show net profit by category.")}
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="clipboard" /></div>
          <h3>{t("Tax Estimator")}</h3>
          <p>
            {t("Estimates your quarterly tax liability based on your revenue and deductible expenses. Shows a breakdown by quarter and your top deductible categories.")}
          </p>
        </div>
      </div>

      {/* Family-only instructions */}
      <div
        className="help-section help-family-only"
        style={{ display: mode === 'family' ? undefined : 'none' }}
      >
        <h2 className="help-section-title">{t("Family Features")}</h2>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="family" /></div>
          <h3>{t("Moving from single to a family")}</h3>
          <p>
            {t("Started on Personal and now sharing a home? One of you opens")}{' '}
            <strong>{t("Family & invites")}</strong>{' '}{t("in Family and sends the invite code or link. The other person taps it, and you")}{' '}<strong>{t("approve")}</strong>{' '}{t("them as your partner or a parent. From then on BudgetWise opens in Family for both of you. Your Personal account is still one tap away in the account switch.")}
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="cash" /></div>
          <h3>{t("Shared bills")}</h3>
          <p>
            {t("After you join, BudgetWise asks which of your Personal bills you now share, like rent. Tick the ones to move;")}{' '}<strong>{t("nothing moves unless you tick it")}</strong>{t(". Shared bills sit on the Family Bills page, both of you can mark them paid, and")}{' '}
            <strong>{t("both phones get the bill reminders")}</strong>{t(". You can move another bill later from the Bills page.")}
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="report" /></div>
          <h3>{t("Income: together and your own")}</h3>
          <p>
            {t("Each person sets their own Family income. The Family income card shows the")}{' '}
            <strong>{t("combined")}</strong>{' '}{t("total, and")}{' '}<strong>{t("Each person")}</strong>{' '}{t("shows what each of you brings in. Safe to spend in Family uses the combined amount.")}
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="eye" /></div>
          <h3>{t("What stays private")}</h3>
          <p>
            {t("In Family you both see only")}{' '}<strong>{t("Family")}</strong>{' '}{t("spending and bills. What you spend and the bills you keep in your Personal account stay private to you.")}
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="trophy" /></div>
          <h3>{t("Family Goals")}</h3>
          <p>
            {t("Save together as a family for something special — a holiday, new TV, etc. Each member can contribute, and you'll see who contributed what.")}
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="check" /></div>
          <h3>{t("Leaving a family")}</h3>
          <p>
            {t("Open Family & invites and tap")}{' '}<strong>{t("Leave this family")}</strong>{t(". Shared bills and spending stay with the family, and your Personal account becomes your main one again. The person who started the family can also remove someone.")}
          </p>
        </div>
        {JUNIOR_ENABLED && (
          <>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="family" /></div>
          <h3>{t("Family Members")}</h3>
          <p>
            {t("Add everyone in your household — parents, teens, and kids. Each member gets their own colour, role, and weekly allowance. Click")}{' '}<strong>{t("Edit")}</strong>{' '}{t("on any member card to update their details.")}
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="cash" /></div>
          <h3>{t("Allowances")}</h3>
          <p>
            {t("Set weekly spending money for each member. Track how much they've spent and how much is left. Allowances")}{' '}<strong>{t("auto-reset every Monday")}</strong>{t(". You'll see a warning when someone has used 80%+ of their allowance.")}
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="check" /></div>
          <h3>{t("Chores & Rewards")}</h3>
          <p>
            {t("Assign chores with cash rewards to motivate the family. When a chore is marked complete, the reward gets added to that member's allowance automatically.")}
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="star" /></div>
          <h3>{t("Wish List")}</h3>
          <p>
            {t("Kids can add items they're saving up for. They can incrementally save toward each wish and see their progress. A celebration shows when they reach the goal!")}
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="medal" /></div>
          <h3>{t("Savings Leaderboard")}</h3>
          <p>
            {t("See which family member has saved the most from their allowance this week. Gold, silver, and bronze medals make saving a friendly competition.")}
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="report" /></div>
          <h3>{t("Monthly Family Report")}</h3>
          <p>
            {t("Get a full breakdown of the month: total budget, per-member spending, completed chores, goal progress, and top spending categories. Great for family budget meetings.")}
          </p>
        </div>
        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="bulb" /></div>
          <h3>{t("Financial Tips")}</h3>
          <p>
            {t("A new money tip appears daily on the Allowances page — age-appropriate advice to teach kids about saving, spending wisely, and earning.")}
          </p>
        </div>
          </>
        )}

        {JUNIOR_ENABLED && (
          <>
        <h2 className="help-section-title" style={{ marginTop: 40 }}>{t("Junior Kids (kid-only login)")}</h2>
        <p style={{ opacity: 0.8, marginBottom: 16 }}>
          {t("Junior is a separate, kid-safe view of BudgetWise. Each kid logs in on their own device with a 4-digit PIN and sees only their chores, missions, jars, and what they're owed — never your bank info or parent settings.")}
        </p>

        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="key" /></div>
          <h3>{t("1. Add a Junior Kid")}</h3>
          <p>
            {t("Go to")}{' '}<strong>{t("Members")}</strong>{' '}{t("and tap")}{' '}<strong>{t("Add Junior Kid")}</strong>{t(". Enter the kid's name, age, colour, and a 4-digit PIN. BudgetWise generates a")}{' '}<strong>{t("login link")}</strong>{' '}
            {t("— share the link and PIN with your kid (e.g. WhatsApp, AirDrop, or open it on their tablet yourself).")}
          </p>
        </div>

        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="phone" /></div>
          <h3>{t("2. Kid signs in on their device")}</h3>
          <p>
            {t("On the kid's phone/tablet, open the link and enter the 4-digit PIN. Their device remembers them — next time they just tap their name and type the PIN. They land on the Junior home screen; the parent dashboard is not accessible from here.")}
          </p>
        </div>

        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="jars" /></div>
          <h3>{t("3. Save / Spend / Give jars")}</h3>
          <p>
            {t("Every rand a kid earns splits into three jars:")}{' '}<strong>{t("Save")}</strong>,{' '}
            <strong>{t("Spend")}</strong>{t(", and")}{' '}<strong>{t("Give")}</strong>{t(". The kid sets their own percentage split on the")}{' '}<strong>{t("Jars")}</strong>{' '}{t("page (e.g. 50/30/20). The split is locked in at the moment you settle up, so changing it later doesn't rewrite history.")}
          </p>
        </div>

        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="broom" /></div>
          <h3>{t("4. Chores & Missions")}</h3>
          <p>
            {t("Assign chores with cash rewards from the parent side. Multi-step tasks become")}{' '}
            <strong>{t("Missions")}</strong>{' '}{t("— the kid works through each step in the Mission player and earns the reward on completion. Completed work appears in the kid's ledger as")}{' '}
            <em>{t("owed")}</em>{' '}{t("until you settle up.")}
          </p>
        </div>

        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="receipt" /></div>
          <h3>{t("5. Settle up (pay what you owe)")}</h3>
          <p>
            {t("From the parent dashboard, open a kid's profile and tap")}{' '}<strong>{t("Settle up")}</strong>{t(". You'll see the full breakdown of owed chores and missions, total owed, and the jar split that will apply. Choose")}{' '}<strong>{t("Cash")}</strong>, <strong>{t("EFT")}</strong>{t(", or")}{' '}
            <strong>{t("Other")}</strong>{t(", confirm, and the balance resets to zero.")}
          </p>
        </div>

        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="ban" /></div>
          <h3>{t("6. Forgot PIN? Reset it")}</h3>
          <p>
            {t("If a kid forgets their PIN, go to")}{' '}<strong>{t("Members")}</strong>{t(", tap")}{' '}<strong>{t("Reset PIN")}</strong>{' '}
            {t("next to their name, and enter a new 4-digit PIN. Share the new PIN with them — their ledger, chores, jars, and missions stay intact.")}
          </p>
        </div>

        <div className="help-card">
          <div className="help-card-icon"><HelpIcon name="userSwitch" /></div>
          <h3>{t("7. Switching between parent and kid on one device")}</h3>
          <p>
            {t("On a parent's device you can also open a kid's view with")}{' '}
            <strong>{t("Sign in as kid")}</strong>{' '}{t("(enter their PIN). BudgetWise signs you out of the parent account — sign back in with your email/password when the kid is done. Your parent email is pre-filled to make this quick.")}
          </p>
        </div>
          </>
        )}
      </div>
      <FeedbackBox />
    </section>
  );
}

import { t } from '@/i18n/app';
import type { AdviceIconName } from '@/components/AdviceIcon';
import { formatCurrency } from './format';
import type { Expense, SavingsGoal } from '@/types';

export interface AdviceCard {
  type: 'info' | 'success' | 'warning' | 'danger';
  icon: AdviceIconName;
  title: string;
  text: string;
}

/** Category buckets for the 50/30/20 rule. */
const NEEDS_CATS = ['Housing', 'Food', 'Transport', 'Utilities', 'Health'];
const WANTS_CATS = ['Entertainment', 'Shopping', 'Subscriptions', 'Personal'];

/**
 * Ports `renderAdvice()` from js/app.js (line 2877). Given the current
 * state, returns the full list of advice cards the Advice page should show.
 * Pure function — no DOM, no mutation, deterministic.
 */
export function buildAdvice(
  monthExpenses: Expense[],
  goals: SavingsGoal[],
  income: number,
  savingsGoal: number,
  currency: string,
): AdviceCard[] {
  const totalSpent = monthExpenses.reduce((s, e) => s + e.amount, 0);
  const remaining = income - totalSpent;
  const spendPct = income > 0 ? (totalSpent / income) * 100 : 0;

  const catTotals: Record<string, number> = {};
  for (const e of monthExpenses) {
    catTotals[e.category] = (catTotals[e.category] ?? 0) + e.amount;
  }

  const advice: AdviceCard[] = [];

  // 1. Spending-pct summary
  if (income === 0) {
    advice.push({
      type: 'info',
      icon: 'cash',
      title: t("Set Your Income"),
      text: t("Add your monthly income in Account to get personalized spending advice."),
    });
  } else if (spendPct > 90) {
    advice.push({
      type: 'danger',
      icon: 'alert',
      title: t("Overspending Alert"),
      text: t("You've spent {v1}% of your income this month. Look for expenses you can cut immediately.", { v1: Math.round(spendPct) }),
    });
  } else if (spendPct > 70) {
    advice.push({
      type: 'warning',
      icon: 'bulb',
      title: t("Watch Your Spending"),
      text: t("You've used {v1}% of your income. Be mindful of non-essential purchases.", { v1: Math.round(spendPct) }),
    });
  } else {
    advice.push({
      type: 'success',
      icon: 'check',
      title: t("Great Spending Habits"),
      text: t("You've only used {v1}% of your income. You're on track!", { v1: Math.round(spendPct) }),
    });
  }

  // 2. Savings-goal status
  const saved = Math.max(0, remaining);
  if (savingsGoal > 0 && saved >= savingsGoal) {
    advice.push({
      type: 'success',
      icon: 'star',
      title: t("Savings Goal Reached!"),
      text: t("You've saved {v1}, exceeding your goal of {v2}.", { v1: formatCurrency(saved, currency), v2: formatCurrency(savingsGoal, currency) }),
    });
  } else if (savingsGoal > 0) {
    advice.push({
      type: 'info',
      icon: 'target',
      title: t("Savings Progress"),
      text: t("You need {v1} more to hit your monthly goal.", { v1: formatCurrency(savingsGoal - saved, currency) }),
    });
  }

  // 3. Category ratios
  if (income > 0) {
    const foodPct = ((catTotals['Food'] ?? 0) / income) * 100;
    if (foodPct > 25) {
      advice.push({
        type: 'warning',
        icon: 'food',
        title: t("Food Spending High"),
        text: t("Food is {v1}% of income. Try meal prepping or buying in bulk.", { v1: Math.round(foodPct) }),
      });
    }
    const entPct = ((catTotals['Entertainment'] ?? 0) / income) * 100;
    if (entPct > 15) {
      advice.push({
        type: 'warning',
        icon: 'film',
        title: t("Entertainment Costs"),
        text: t("{v1}% on entertainment. Look for free alternatives.", { v1: Math.round(entPct) }),
      });
    }
    const housePct = ((catTotals['Housing'] ?? 0) / income) * 100;
    if (housePct > 35) {
      advice.push({
        type: 'danger',
        icon: 'home',
        title: t("Housing Too High"),
        text: t("Housing is {v1}% of income. Experts recommend under 30%.", { v1: Math.round(housePct) }),
      });
    }
  }
  if (catTotals['Subscriptions']) {
    advice.push({
      type: 'info',
      icon: 'phone',
      title: t("Review Subscriptions"),
      text: t("{v1} in subscriptions. Are you using all of them?", { v1: formatCurrency(catTotals['Subscriptions'], currency) }),
    });
  }

  // 4. Per-goal advice
  for (const goal of goals) {
    if (goal.saved_amount >= goal.target_amount) {
      advice.push({
        type: 'success',
        icon: 'star',
        title: `${goal.name} - Complete!`,
        text: t("You've saved enough for {name}. Congratulations!", { name: goal.name }),
      });
    } else if (goal.monthly_contribution > 0) {
      const monthsLeft = Math.ceil(
        (goal.target_amount - goal.saved_amount) / goal.monthly_contribution,
      );
      advice.push({
        type: 'info',
        icon: 'piggy',
        title: t("Saving for {name}", { name: goal.name }),
        text: t("{v1} to go. At {v2}/month, about {monthsLeft} {v4} left.", { v1: formatCurrency(goal.target_amount - goal.saved_amount, currency), v2: formatCurrency(goal.monthly_contribution, currency), monthsLeft, v4: monthsLeft === 1 ? t('month') : t('months') }),
      });
    }
  }

  // 5. 50/30/20 rule
  if (income > 0) {
    const needs = NEEDS_CATS.reduce((s, c) => s + (catTotals[c] ?? 0), 0);
    const wants = WANTS_CATS.reduce((s, c) => s + (catTotals[c] ?? 0), 0);
    const nPct = (needs / income) * 100;
    const wPct = (wants / income) * 100;
    const onTrack = nPct <= 50 && wPct <= 30;
    advice.push({
      type: 'info',
      icon: 'chart',
      title: t("50/30/20 Rule"),
      text: t("Needs: {v1}% (50%) | Wants: {v2}% (30%) | Savings: {v3}% (20%). {v4}", { v1: Math.round(nPct), v2: Math.round(wPct), v3: Math.round(100 - nPct - wPct), v4: onTrack ? t("You're on track!") : t('Adjust spending to hit these targets.') }),
    });
  }

  if (monthExpenses.length === 0) {
    advice.push({
      type: 'info',
      icon: 'note',
      title: t("Start Tracking"),
      text: t("No expenses logged this month. Add some to get personalized advice."),
    });
  }

  return advice;
}

/** Ports the "Comfortable Living" calculation from app.js (line 2934). */
export interface ComfortStats {
  monthlyExpenses: number;
  buffer: number;
  savingsLine: number;
  comfortMonthly: number;
  comfortYearly: number;
  note: string;
}

export function buildComfort(
  monthExpenses: Expense[],
  income: number,
  currency: string,
): ComfortStats {
  const monthlyExpenses = monthExpenses.reduce((s, e) => s + e.amount, 0);
  const buffer = monthlyExpenses * 0.2;
  const savingsLine = monthlyExpenses * 0.15;
  const comfortMonthly = monthlyExpenses + buffer + savingsLine;
  const comfortYearly = comfortMonthly * 12;

  let note: string;
  if (monthlyExpenses === 0) {
    note = t('Add some expenses to see your comfortable living calculation.');
  } else if (income >= comfortMonthly) {
    note = t("Your current income of {v1} covers comfortable living. You're in great shape!", { v1: formatCurrency(income, currency) });
  } else {
    note = t('You need {v1} more per month to live comfortably based on your spending.', { v1: formatCurrency(comfortMonthly - income, currency) });
  }

  return { monthlyExpenses, buffer, savingsLine, comfortMonthly, comfortYearly, note };
}

// =============================================
// AI Spending Insights
// =============================================

export interface AIInsight {
  type: 'positive' | 'negative' | 'neutral';
  icon: AdviceIconName;
  title: string;
  text: string;
}

/**
 * Ports `renderAIInsights()` from js/app.js:4293 — derives 4-6 contextual
 * insights from this month's expenses + last month's totals + income.
 * Pure function: deterministic, easy to test, no DOM mutation.
 */
export function buildAIInsights(
  monthExpenses: Expense[],
  prevMonthExpenses: Expense[],
  income: number,
  currency: string,
): AIInsight[] {
  const insights: AIInsight[] = [];
  if (monthExpenses.length === 0) return insights;

  const totalSpent = monthExpenses.reduce((s, e) => s + e.amount, 0);
  const catTotals: Record<string, number> = {};
  for (const e of monthExpenses) {
    catTotals[e.category] = (catTotals[e.category] ?? 0) + e.amount;
  }

  // 1. Top spending category
  const sortedCats = Object.keys(catTotals).sort(
    (a, b) => catTotals[b] - catTotals[a],
  );
  const topCat = sortedCats[0];
  const topPct = totalSpent > 0 ? Math.round((catTotals[topCat] / totalSpent) * 100) : 0;
  insights.push({
    type: topPct > 40 ? 'negative' : 'neutral',
    icon: 'chart',
    title: t("Top Category: {topCat}", { topCat: t(topCat) }),
    text:
      t("{topCat} takes up {topPct}% of your spending ({v3}). ", { topCat: t(topCat), topPct, v3: formatCurrency(catTotals[topCat], currency) }) +
      (topPct > 40
        ? t("This is quite concentrated — consider diversifying or reducing.")
        : t("This looks like a reasonable proportion.")),
  });

  // 2. Spending velocity / projection
  const now = new Date();
  const dayOfMonth = now.getDate();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const dailyAvg = totalSpent / dayOfMonth;
  const projectedTotal = dailyAvg * daysInMonth;
  if (income > 0) {
    const projPct = Math.round((projectedTotal / income) * 100);
    insights.push({
      type: projPct > 100 ? 'negative' : projPct > 80 ? 'neutral' : 'positive',
      icon: 'trend-up',
      title: t("Spending Projection"),
      text:
        t("At your current rate of {v1}/day, you're on track to spend {v2} this month ({projPct}% of income). ", { v1: formatCurrency(dailyAvg, currency), v2: formatCurrency(projectedTotal, currency), projPct }) +
        (projPct > 100
          ? t("You'll overshoot your budget — slow down spending now.")
          : projPct > 80
            ? t("Getting close to your limit — be mindful.")
            : t("Looking good, you're well within budget.")),
    });
  }

  // 3. Weekend vs weekday
  let weekdaySpend = 0;
  let weekendSpend = 0;
  let weekdayCount = 0;
  let weekendCount = 0;
  for (const e of monthExpenses) {
    const day = new Date(e.date).getDay();
    if (day === 0 || day === 6) {
      weekendSpend += e.amount;
      weekendCount++;
    } else {
      weekdaySpend += e.amount;
      weekdayCount++;
    }
  }
  if (weekendCount > 0 && weekdayCount > 0) {
    const wkdayAvg = weekdaySpend / weekdayCount;
    const wkendAvg = weekendSpend / weekendCount;
    if (wkendAvg > wkdayAvg * 1.5) {
      insights.push({
        type: 'negative',
        icon: 'calendar',
        title: t("Weekend Spending Spike"),
        text: t("You spend {v1} per transaction on weekends vs {v2} on weekdays. Weekend impulse spending might be hurting your budget.", { v1: formatCurrency(wkendAvg, currency), v2: formatCurrency(wkdayAvg, currency) }),
      });
    } else {
      insights.push({
        type: 'positive',
        icon: 'calendar',
        title: t("Consistent Spending Pattern"),
        text: t("Your weekday and weekend spending are balanced — that's a sign of disciplined habits."),
      });
    }
  }

  // 4. Month-over-month
  if (prevMonthExpenses.length > 0) {
    const lastTotal = prevMonthExpenses.reduce((s, e) => s + e.amount, 0);
    const changePct = lastTotal > 0 ? Math.round(((totalSpent - lastTotal) / lastTotal) * 100) : 0;
    insights.push({
      type: changePct > 20 ? 'negative' : changePct < -10 ? 'positive' : 'neutral',
      icon: changePct > 0 ? 'trend-up' : 'trend-down',
      title: t("Month-over-Month"),
      text:
        changePct > 0
          ? t("Spending is up {changePct}% vs last month ({v2} → {v3}). Check which categories grew.", { changePct, v2: formatCurrency(lastTotal, currency), v3: formatCurrency(totalSpent, currency) })
          : changePct < 0
            ? t("Spending is down {v1}% vs last month. Great cost-cutting!", { v1: Math.abs(changePct) })
            : t("Spending is roughly the same as last month."),
    });
  }

  // 5. Frequency
  const catCounts: Record<string, number> = {};
  for (const e of monthExpenses) {
    catCounts[e.category] = (catCounts[e.category] ?? 0) + 1;
  }
  const freqCat = Object.keys(catCounts).sort((a, b) => catCounts[b] - catCounts[a])[0];
  if (freqCat && catCounts[freqCat] > 5) {
    insights.push({
      type: 'neutral',
      icon: 'repeat',
      title: `Frequent: ${freqCat}`,
      text: t("You've made {v1} {freqCat} transactions this month. Small purchases add up — they total {v3}.", { v1: catCounts[freqCat], freqCat, v3: formatCurrency(catTotals[freqCat], currency) }),
    });
  }

  // 6. Savings potential
  if (income > 0 && totalSpent < income) {
    const canSave = income - totalSpent;
    const savePct = Math.round((canSave / income) * 100);
    insights.push({
      type: 'positive',
      icon: 'piggy',
      title: t("Savings Potential"),
      text:
        t("You have {v1} ({savePct}%) left this month. ", { v1: formatCurrency(canSave, currency), savePct }) +
        (savePct > 30
          ? t("Excellent — consider moving some to savings goals.")
          : t("Keep watching your spending to maintain this buffer.")),
    });
  }

  return insights;
}

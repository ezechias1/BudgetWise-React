import { t as tx } from '@/i18n/app';
import { Doughnut, Bar, Line } from 'react-chartjs-2';
import { CATEGORY_COLORS, type Category } from '@/lib/categories';
import { chartColors, chartTooltip, isLight } from '@/lib/chartTheme';
import { useTheme } from '@/contexts/ThemeContext';
import { useMode } from '@/contexts/ModeContext';
import '@/lib/chartRegistry';

interface PieProps {
  categoryTotals: Record<string, number>;
  onCategoryClick?: (category: string) => void;
}

/** Spending-by-category doughnut — matches the pieChart config in app.js line 2300. */
export function SpendingPieChart({ categoryTotals, onCategoryClick }: PieProps) {
  // Subscribe to theme/mode so the chart re-renders on toggle
  useTheme();
  const labels = Object.keys(categoryTotals);
  const data = Object.values(categoryTotals);

  if (labels.length === 0) {
    return (
      <div className="chart-empty">
        <svg
          viewBox="0 0 24 24"
          width="32"
          height="32"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M12 2a10 10 0 0110 10" />
        </svg>
        <p>{tx("No expenses this month")}</p>
      </div>
    );
  }

  const cc = chartColors();
  const light = isLight();

  return (
    <Doughnut
      data={{
        labels,
        datasets: [
          {
            data,
            backgroundColor: labels.map(
              (l) => CATEGORY_COLORS[l as Category] ?? '#6b7280',
            ),
            borderWidth: light ? 2 : 0,
            borderColor: light ? '#fff' : 'transparent',
            hoverOffset: 4,
          },
        ],
      }}
      options={{
        responsive: true,
        maintainAspectRatio: false,
        cutout: '70%',
        plugins: {
          legend: {
            position: 'right',
            labels: {
              color: cc.legendText,
              font: { size: 11, family: 'Instrument Sans', weight: light ? 500 : 400 },
              padding: 14,
              usePointStyle: true,
            },
          },
          tooltip: chartTooltip(),
        },
        onClick: onCategoryClick
          ? (_event: unknown, elements: Array<{ index: number }>) => {
              if (elements.length > 0) {
                onCategoryClick(labels[elements[0].index]);
              }
            }
          : undefined,
      }}
    />
  );
}

interface BarProps {
  income: number;
  totalSpent: number;
  savingsGoal: number;
  saved: number;
}

/** Income-vs-Expenses bar — matches barChart config in app.js line 2317. */
export function IncomeVsExpensesChart({ income, totalSpent, savingsGoal, saved }: BarProps) {
  useTheme();
  const { mode } = useMode();
  const cc = chartColors();

  const labels =
    mode === 'business'
      ? ['Revenue', 'Expenses', 'Budget Target', 'Surplus']
      : ['Income', 'Expenses', 'Savings Goal', 'Actual Saved'];

  return (
    <Bar
      data={{
        labels,
        datasets: [
          {
            data: [income, totalSpent, savingsGoal, saved],
            // One accent: what was actually saved. The rest sit in neutral steps.
            backgroundColor: [cc.neutralStrong, cc.neutralStrong, cc.neutral, cc.accent],
            borderWidth: 0,
            borderRadius: 6,
            barThickness: 32,
          },
        ],
      }}
      options={{
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: chartTooltip(),
        },
        scales: {
          y: {
            border: { display: false },
            grid: { color: cc.grid },
            ticks: { color: cc.tick, font: { family: 'IBM Plex Mono', size: 11 } },
          },
          x: {
            border: { display: false },
            grid: { display: false },
            ticks: { color: cc.text, font: { family: 'Instrument Sans', size: 12 } },
          },
        },
      }}
    />
  );
}

interface TrendProps {
  trend: Array<{ key: string; label: string; total: number; saved: number }>;
  income: number;
}

/**
 * 6-month spending trend. Spent carries the accent, Saved is a quiet
 * neutral line and Income is a dashed reference line.
 */
export function SpendingTrendChart({ trend, income }: TrendProps) {
  useTheme();
  const cc = chartColors();
  const light = isLight();

  return (
    <Line
      data={{
        labels: trend.map((t) => t.label),
        datasets: [
          {
            label: tx("Spent"),
            data: trend.map((t) => t.total),
            borderColor: cc.accent,
            backgroundColor: light ? 'rgba(15,122,82,0.06)' : 'rgba(60,207,145,0.06)',
            fill: true,
            tension: 0.35,
            pointRadius: 0,
            pointHoverRadius: 4,
            pointHoverBackgroundColor: cc.accent,
            borderWidth: 2,
          },
          {
            label: tx("Saved"),
            data: trend.map((t) => t.saved),
            borderColor: cc.neutralStrong,
            fill: false,
            tension: 0.35,
            pointRadius: 0,
            pointHoverRadius: 4,
            pointHoverBackgroundColor: cc.neutralStrong,
            borderWidth: 1.5,
          },
          {
            label: tx("Income"),
            data: Array(trend.length).fill(income),
            borderColor: cc.neutral,
            borderDash: [4, 4],
            pointRadius: 0,
            borderWidth: 1.5,
            fill: false,
          },
        ],
      }}
      options={{
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            display: true,
            labels: {
              color: cc.legendText,
              font: { family: 'Instrument Sans', weight: light ? 500 : 400 },
              usePointStyle: true,
              pointStyle: 'line',
              padding: 16,
            },
          },
          tooltip: chartTooltip(),
        },
        interaction: { mode: 'index', intersect: false },
        scales: {
          y: {
            border: { display: false },
            grid: { color: cc.grid },
            ticks: { color: cc.tick, font: { family: 'IBM Plex Mono', size: 11 } },
          },
          x: {
            border: { display: false },
            grid: { display: false },
            ticks: { color: cc.text, font: { family: 'Instrument Sans', size: 12 } },
          },
        },
      }}
    />
  );
}

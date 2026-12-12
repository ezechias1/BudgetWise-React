import { useEffect, useRef, useState } from 'react';

/**
 * The sign-in page's one bright moment: the "left this month" figure, the
 * thing BudgetWise is for. It counts up, then an expense lands and the
 * figure ticks down, so a new visitor sees the product work in two seconds.
 * Purely decorative example numbers; no data is read.
 */
const BUDGET = 18000;
const BEFORE = 7326;
const EXPENSE = 162;
const AFTER = BEFORE - EXPENSE;

const fmt = (n: number) => `R${Math.round(n).toLocaleString('en-ZA').replace(/ /g, ',')}`;

function tween(from: number, to: number, ms: number, onFrame: (v: number) => void) {
  let raf = 0;
  const start = performance.now();
  const step = (t: number) => {
    const p = Math.min(1, (t - start) / ms);
    const eased = 1 - Math.pow(1 - p, 3);
    onFrame(from + (to - from) * eased);
    if (p < 1) raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}

export function AuthMoment() {
  const reduce =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const [left, setLeft] = useState(reduce ? AFTER : 0);
  const [landed, setLanded] = useState(!!reduce);
  const stops = useRef<Array<() => void>>([]);

  useEffect(() => {
    if (reduce) return;
    const timers: number[] = [];
    stops.current.push(tween(0, BEFORE, 1300, setLeft));
    timers.push(
      window.setTimeout(() => {
        setLanded(true);
        stops.current.push(tween(BEFORE, AFTER, 700, setLeft));
      }, 2000),
    );
    return () => {
      timers.forEach(clearTimeout);
      stops.current.forEach((s) => s());
      stops.current = [];
    };
  }, [reduce]);

  const spent = BUDGET - (landed ? AFTER : BEFORE);
  const pct = (spent / BUDGET) * 100;

  return (
    <div className="auth-moment" aria-hidden="true">
      <div className="am-top">
        <span className="am-label">Left this month</span>
        <span className="am-live"><i />December</span>
      </div>
      <div className="am-figure">{fmt(left)}</div>
      <div className="am-bar"><span style={{ width: `${pct}%` }} /></div>
      <div className="am-meta">
        <span>{fmt(spent)} spent</span>
        <span>of {fmt(BUDGET)}</span>
      </div>
      <div className={`am-entry ${landed ? 'in' : ''}`}>
        <span className="am-entry-name">Groceries <em>Checkers</em></span>
        <span className="am-entry-amt">&minus;{fmt(EXPENSE)}</span>
      </div>
    </div>
  );
}

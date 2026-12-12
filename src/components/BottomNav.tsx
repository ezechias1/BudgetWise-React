import { NavLink } from 'react-router-dom';
import { useMode } from '@/contexts/ModeContext';
import type { Mode } from '@/types';
import { NAV, isVisible } from './Sidebar';

/**
 * Phone-only bar (shown under 768px by CSS). Holds the four places people
 * go most in each mode, and "More", which opens the sidebar drawer for the
 * rest. Entries come from the sidebar's own NAV list, so labels, icons and
 * mode rules stay in one place.
 */
const PICKS: Record<Mode, string[]> = {
  personal: ['/dashboard', '/dashboard/expenses', '/dashboard/savings', '/dashboard/advice'],
  business: ['/dashboard', '/dashboard/expenses', '/dashboard/invoices', '/dashboard/pnl'],
  family: ['/dashboard', '/dashboard/expenses', '/dashboard/savings', '/dashboard/members'],
};

interface BottomNavProps {
  onMore: () => void;
  moreOpen: boolean;
}

export function BottomNav({ onMore, moreOpen }: BottomNavProps) {
  const { mode, label } = useMode();
  const items = PICKS[mode]
    .map((to) => NAV.find((n) => n.to === to))
    .filter((n): n is (typeof NAV)[number] => !!n && isVisible(n, mode));

  return (
    <nav
      className="bottom-nav"
      aria-label="Main"
      style={{ ['--bn-count' as string]: items.length + 1 }}
    >
      {items.map((n) => (
        <NavLink key={n.to} to={n.to} end={n.to === '/dashboard'}>
          {n.icon}
          <span className="bn-label">{label(n.label, n.fallback)}</span>
        </NavLink>
      ))}
      <button type="button" onClick={onMore} aria-expanded={moreOpen} aria-label="More pages">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.5">
          <circle cx="5" cy="12" r="1.25" />
          <circle cx="12" cy="12" r="1.25" />
          <circle cx="19" cy="12" r="1.25" />
        </svg>
        <span className="bn-label">More</span>
      </button>
    </nav>
  );
}

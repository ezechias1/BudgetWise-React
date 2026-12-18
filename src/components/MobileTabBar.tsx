import { t } from '@/i18n/app';
import { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useMode } from '@/contexts/ModeContext';
import { useTheme } from '@/contexts/ThemeContext';
import { BUSINESS_SOON_NOTE, JUNIOR_ENABLED, isModeAvailable } from '@/lib/features';
import { BottomSheet } from './BottomSheet';
import { FamilyKidsDropdown } from './FamilyKidsDropdown';
import { InstallAppCard } from './InstallAppCard';
import { MODE_OPTIONS, ModeIcon, useMenuEntries, useSignedInPerson } from './Sidebar';
import type { Mode } from '@/types';

/** How many pages sit on the bar itself; the rest go under More. */
const ON_BAR = 3;
const ACCOUNT_ROUTE = '/dashboard/account';

/**
 * Phone navigation: three main pages, More, and a round button to switch
 * account. Shown only on small screens (CSS); the side menu stays on desktop.
 */
export function MobileTabBar() {
  const { mode, setMode, label } = useMode();
  const { theme, toggleTheme } = useTheme();
  const person = useSignedInPerson();
  const entries = useMenuEntries();
  const location = useLocation();
  const navigate = useNavigate();
  const [sheet, setSheet] = useState<'more' | 'switch' | null>(null);

  const onBar = entries.slice(0, ON_BAR);
  // Account goes last in More, next to the person's own row.
  const more = entries.slice(ON_BAR).filter((n) => n.to !== ACCOUNT_ROUTE);
  const account = entries.find((n) => n.to === ACCOUNT_ROUTE);
  const moreActive = entries.slice(ON_BAR).some((n) => location.pathname.startsWith(n.to));

  // A page change closes whatever is open.
  useEffect(() => {
    setSheet(null);
  }, [location.pathname]);

  const pickMode = (next: Mode) => {
    setSheet(null);
    if (next === mode) return;
    setMode(next);
    // Like the side menu: land on the home page, since the page you were on
    // may not exist in the other account.
    navigate('/dashboard');
  };

  const modeName = mode === 'personal' ? t('Personal') : mode === 'business' ? t('Business') : t('Family');

  return (
    <>
      <nav className="tabbar" aria-label={t("Main")}>
        {onBar.map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.to === '/dashboard'}
            className={({ isActive }) => `tabbar-item${isActive ? ' active' : ''}`}
          >
            {n.icon}
            <span>{label(n.label, n.fallback)}</span>
          </NavLink>
        ))}
        <button
          type="button"
          className={`tabbar-item tabbar-more${moreActive ? ' active' : ''}`}
          onClick={() => setSheet('more')}
          aria-haspopup="dialog"
          aria-expanded={sheet === 'more'}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="5" cy="12" r="1.6" />
            <circle cx="12" cy="12" r="1.6" />
            <circle cx="19" cy="12" r="1.6" />
          </svg>
          <span>{t("More")}</span>
        </button>
        <button
          type="button"
          className="tabbar-switch"
          onClick={() => setSheet('switch')}
          aria-haspopup="dialog"
          aria-expanded={sheet === 'switch'}
          aria-label={t("Switch account. Now: {modeName}", { modeName })}
        >
          <span className="tabbar-switch-circle">
            <ModeIcon mode={mode} size={20} />
          </span>
          <span className="tabbar-switch-name">{modeName}</span>
        </button>
      </nav>

      <BottomSheet open={sheet === 'more'} onClose={() => setSheet(null)} title={t("More")}>
        {mode === 'family' && JUNIOR_ENABLED && <FamilyKidsDropdown />}
        <ul className="more-list">
          {[...more, ...(account ? [account] : [])].map((n) => (
            <li key={n.to}>
              <NavLink
                to={n.to}
                className={({ isActive }) => `more-item${isActive ? ' active' : ''}`}
                onClick={() => setSheet(null)}
              >
                {n.icon}
                <span>{label(n.label, n.fallback)}</span>
                {n.beta && <span className="beta-badge">{t("Beta")}</span>}
              </NavLink>
            </li>
          ))}
        </ul>

        <InstallAppCard variant="sheet" />

        <div className="more-person">
          <div
            className="user-avatar"
            style={
              person.avatar
                ? {
                    backgroundImage: `url(${encodeURI(person.avatar)})`,
                    backgroundSize: 'cover',
                    backgroundPosition: 'center',
                  }
                : undefined
            }
            aria-hidden="true"
          >
            {person.avatar ? '' : person.initials}
          </div>
          <div className="more-person-text">
            <span className="more-person-name">{person.name}</span>
            <span className="more-person-plan">{person.isPro ? t("Pro plan") : t("Free plan")}</span>
          </div>
        </div>
        <div className="more-actions">
          <button type="button" className="more-action" onClick={toggleTheme}>
            {theme === 'light' ? t("Dark mode") : t("Light mode")}
          </button>
          <button type="button" className="more-action is-logout" onClick={() => void person.logout()}>
            {t("Log out")}
          </button>
        </div>
      </BottomSheet>

      <BottomSheet open={sheet === 'switch'} onClose={() => setSheet(null)} title={t("Switch account")}>
        <ul className="switch-list">
          {MODE_OPTIONS.map((opt) => {
            const open = isModeAvailable(opt.id);
            const current = mode === opt.id;
            return (
              <li key={opt.id}>
                <button
                  type="button"
                  className={`switch-option${current ? ' active' : ''}${open ? '' : ' is-soon'}`}
                  onClick={open ? () => pickMode(opt.id) : undefined}
                  disabled={!open}
                  aria-current={current ? 'true' : undefined}
                  title={open ? undefined : BUSINESS_SOON_NOTE}
                >
                  <span className="switch-icon">
                    <ModeIcon mode={opt.id} size={18} />
                  </span>
                  <span className="switch-text">{opt.text}</span>
                  {open && opt.pro && <span className="pro-mode-tag">{t("PRO")}</span>}
                  {!open && <span className="soon-tag">{t("SOON")}</span>}
                  {current && (
                    <svg className="switch-check" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                      <path d="M20 6L9 17l-5-5" />
                    </svg>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </BottomSheet>
    </>
  );
}

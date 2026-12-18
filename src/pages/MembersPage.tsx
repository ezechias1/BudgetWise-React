import { t } from '@/i18n/app';
import { marketCurrency } from '@/lib/market';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { AddKidModal } from '@/components/AddKidModal';
import { ShowKidLinkModal } from '@/components/ShowKidLinkModal';
import { JuniorUpgradeModal } from '@/components/JuniorUpgradeModal';
import { JUNIOR_ENABLED } from '@/lib/features';
import { useUserSettings } from '@/hooks/useUserSettings';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import { checkJuniorGate, isProUser, JUNIOR_FREE_LIMITS } from '@/lib/access';
import { ageFromDob, bracketFor, daysUntilBirthday } from '@/lib/junior-age';

/**
 * Ports #page-members from dashboard.html (line 1730) and
 * `renderMembers()` in js/app.js (line 1393).
 *
 * CRUD on the `family_members` Supabase table. Inline add-member modal.
 * Edit flow is stubbed (TODO) — delegates to Remove only.
 */

interface FamilyMember {
  id: string;
  user_id: string;
  name: string;
  role: string;
  age: number | null;
  date_of_birth?: string | null;
  color: string;
  allowance: number;
  spent: number;
  earned: number;
  auth_user_id?: string | null;
}

const AVATAR_COLORS = [
  '#8b5cf6',
  '#ef4444',
  '#f59e0b',
  '#10b981',
  '#3b82f6',
  '#ec4899',
  '#14b8a6',
  '#f97316',
];

function symbolFor(currency: string): string {
  const sym: Record<string, string> = {
    ZAR: 'R', USD: '$', EUR: '\u20AC', GBP: '\u00A3', NGN: '\u20A6',
    KES: 'KSh', GHS: 'GH\u20B5', INR: '\u20B9', BRL: 'R$', JPY: '\u00A5',
    AUD: 'A$', CAD: 'C$',
  };
  return sym[currency] || currency + ' ';
}

export default function MembersPage() {
  const { user } = useAuth();
  const { isProFromSettings } = useUserSettings();
  const isPro = isProUser(isProFromSettings, user);
  const [members, setMembers] = useState<FamilyMember[]>([]);
  const [currency, setCurrency] = useState(marketCurrency() ?? 'ZAR');
  const [showModal, setShowModal] = useState(false);
  const [showKidModal, setShowKidModal] = useState(false);
  const [kidGateBlocked, setKidGateBlocked] = useState<{ current: number; limit: number } | null>(null);
  const [linkForMember, setLinkForMember] = useState<FamilyMember | null>(null);
  const [editingMember, setEditingMember] = useState<FamilyMember | null>(null);
  const [name, setName] = useState('');
  const [role, setRole] = useState('parent');
  const [age, setAge] = useState('');
  const [color, setColor] = useState('#8b5cf6');
  const [allowance, setAllowance] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const memberDialog = useDialogA11y(showModal);

  const load = useCallback(async () => {
    if (!user) return;
    const [mRes, sRes] = await Promise.all([
      supabase
        .from('family_members')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at'),
      supabase
        .from('user_settings')
        .select('currency')
        .eq('user_id', user.id)
        .maybeSingle(),
    ]);
    setMembers((mRes.data as FamilyMember[]) || []);
    if (sRes.data?.currency) setCurrency(marketCurrency() ?? sRes.data.currency);
  }, [user]);

  useEffect(() => {
    load();
  }, [load]);

  const resetForm = () => {
    setName('');
    setRole('parent');
    setAge('');
    setColor('#8b5cf6');
    setAllowance('');
    setEditingMember(null);
  };

  const openEdit = (m: FamilyMember) => {
    setEditingMember(m);
    setName(m.name);
    setRole(m.role);
    setAge(m.age != null ? String(m.age) : '');
    setColor(m.color);
    setAllowance(String(m.allowance || ''));
    setShowModal(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || submitting) return; // AUDIT Imp #14: double-submit guard.
    setSubmitting(true);

    if (editingMember) {
      // Update existing member (AUDIT Imp #9: rollback optimistic update
      // if the write fails).
      const updates = {
        name: name.trim(),
        role,
        age: age ? Number(age) : null,
        color,
        allowance: Number(allowance) || 0,
      };
      const snapshot = members;
      setMembers((prev) =>
        prev.map((m) => (m.id === editingMember.id ? { ...m, ...updates } : m)),
      );
      const { error } = await supabase
        .from('family_members')
        .update(updates)
        .eq('id', editingMember.id)
        .eq('user_id', user.id);
      if (error) {
        setMembers(snapshot);
        alert(t("Could not save changes: {message}", { message: error.message }));
        setSubmitting(false);
        return;
      }
    } else {
      // Insert new member
      const member = {
        user_id: user.id,
        name: name.trim(),
        role,
        age: age ? Number(age) : null,
        color,
        allowance: Number(allowance) || 0,
        spent: 0,
        earned: 0,
      };
      const { data, error } = await supabase
        .from('family_members')
        .insert(member)
        .select()
        .single();
      if (error) {
        alert(t("Could not add member: {message}", { message: error.message }));
        setSubmitting(false);
        return;
      }
      if (data) setMembers((prev) => [...prev, data as FamilyMember]);
    }

    resetForm();
    setShowModal(false);
    setSubmitting(false);
  };

  const handleRemove = async (id: string) => {
    if (!user) return;
    const target = members.find((m) => m.id === id);
    const isJuniorKid = target?.role === 'child' && !!target?.auth_user_id;
    const prompt = isJuniorKid
      ? t("Remove {name}?\n\nThis will permanently delete:\n• Their Junior login (PIN reset won't bring it back)\n• All their IOU ledger history (paid and unpaid)\n• All their chore progress, missions, streak, and goal assignments\n\nThis cannot be undone. Type \"delete\" in the next prompt to confirm.", { name: target.name })
      : `Remove ${target?.name ?? 'this family member'}?`;
    if (!confirm(prompt)) return;
    if (isJuniorKid) {
      const typed = window.prompt(`Type "delete" to permanently remove ${target!.name}:`);
      if (typed?.toLowerCase() !== 'delete') return;
    }

    // AUDIT Imp #9: rollback if the delete fails instead of lying.
    const snapshot = members;
    setMembers((prev) => prev.filter((m) => m.id !== id));

    // Task #23: Junior kids must go through the delete-kid-user edge
    // function so the auth.users row is cleaned up (raw delete left an orphan).
    if (isJuniorKid) {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/delete-kid-user`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session?.access_token ?? ''}`,
          },
          body: JSON.stringify({ member_id: id }),
        },
      );
      if (!res.ok) {
        setMembers(snapshot);
        const body = await res.json().catch(() => ({ error: t("Unknown error") }));
        alert(t("Could not remove Junior kid: {v1}", { v1: body.error ?? res.statusText }));
      }
      return;
    }

    // Non-Junior member — simple row delete.
    const { error } = await supabase
      .from('family_members')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);
    if (error) {
      setMembers(snapshot);
      alert(t("Could not remove member: {message}", { message: error.message }));
    }
  };

  const handleResetPin = async (member: FamilyMember) => {
    // Task #22: parent resets a kid's forgotten PIN via edge function.
    const newPin = window.prompt(
      `Reset PIN for ${member.name}?\n\nEnter a new 4-digit PIN. Share it with ${member.name} after saving.`,
    );
    if (!newPin) return;
    if (!/^\d{4}$/.test(newPin)) {
      alert(t("PIN must be exactly 4 digits."));
      return;
    }
    const { data: { session } } = await supabase.auth.getSession();
    const res = await fetch(
      `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/reset-kid-pin`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token ?? ''}`,
        },
        body: JSON.stringify({ member_id: member.id, new_pin: newPin }),
      },
    );
    if (!res.ok) {
      const body = await res.json().catch(() => ({ error: t("Unknown error") }));
      alert(t("Could not reset PIN: {v1}", { v1: body.error ?? res.statusText }));
      return;
    }
    alert(t("PIN reset. {name} can now sign in with the new PIN.", { name: member.name }));
  };

  const sym = symbolFor(currency);

  return (
    <section className="page active" id="page-members">
      <div className="page-header">
        <div>
          <h1>{t("Family Members")}</h1>
          <p className="page-subtitle">{t("Manage your household")}</p>
        </div>
        <button
          className="btn-primary"
          id="addMemberBtn"
          onClick={() => setShowModal(true)}
        >
          <svg
            viewBox="0 0 24 24"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M12 5v14m-7-7h14" />
          </svg>
          {t("Add Member")}
        </button>
        {/* Junior kid logins are paused for the pilot (JUNIOR_ENABLED). */}
        {JUNIOR_ENABLED && (
        <button
          type="button"
          className="btn-primary"
          onClick={() => {
            const juniorKidCount = members.filter(
              (m) => m.role === 'child' && !!m.auth_user_id,
            ).length;
            const gate = checkJuniorGate(isPro, 'kids', juniorKidCount);
            if (gate) {
              setKidGateBlocked({ current: gate.current, limit: gate.limit });
              return;
            }
            setShowKidModal(true);
          }}
          style={{ marginLeft: 0 }}
        >
          <svg
            viewBox="0 0 24 24"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
            <circle cx="8.5" cy="7" r="4" />
            <line x1="20" y1="8" x2="20" y2="14" />
            <line x1="23" y1="11" x2="17" y2="11" />
          </svg>
          {t("Add Junior Kid")}
        </button>
        )}
      </div>
      <div className="members-grid" id="membersGrid">
        {members.length === 0 ? (
          <div className="empty-state" id="emptyMembers">
            <svg
              viewBox="0 0 24 24"
              width="48"
              height="48"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              style={{ opacity: 0.3 }}
            >
              <path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <path d="M23 21v-2a4 4 0 00-3-3.87m-4-12a4 4 0 010 7.75" />
            </svg>
            <p>{t("No family members yet. Add your first member to get started.")}</p>
          </div>
        ) : (
          members.map((m) => {
            const derivedAge = ageFromDob(m.date_of_birth ?? null) ?? m.age;
            const isJuniorKid = m.role === 'child' && !!m.auth_user_id;
            const bracket = derivedAge !== null && isJuniorKid ? bracketFor(derivedAge) : null;
            const daysToBirthday = daysUntilBirthday(m.date_of_birth ?? null);
            const hasGraduated = isJuniorKid && derivedAge !== null && derivedAge >= 18;
            const birthdaySoon = daysToBirthday !== null && daysToBirthday <= 30 && !hasGraduated;
            const roleLabel =
              m.role.charAt(0).toUpperCase() +
              m.role.slice(1) +
              (derivedAge != null ? ', ' + derivedAge : '');
            return (
              <div className="member-card" key={m.id}>
                <div className="member-card-header">
                  <div
                    className="member-avatar"
                    style={{
                      background: /^#[0-9a-fA-F]{3,8}$/.test(m.color)
                        ? m.color
                        : '#6b7280',
                    }}
                  >
                    {m.name.charAt(0).toUpperCase()}
                  </div>
                  <div className="member-info">
                    <h4>{m.name}</h4>
                    <span className={`member-role role-${m.role}`}>
                      {roleLabel}
                    </span>
                    {isJuniorKid && (
                      <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                        {hasGraduated && (
                          <span
                            style={{
                              background: '#fef3c7',
                              color: '#92400e',
                              fontSize: '0.72rem',
                              fontWeight: 600,
                              padding: '2px 8px',
                              borderRadius: 999,
                            }}
                          >
                            {t("Graduation due")}
                          </span>
                        )}
                        {bracket && !hasGraduated && (
                          <span
                            style={{
                              background: 'rgba(16, 185, 129, 0.1)',
                              color: '#065f46',
                              fontSize: '0.72rem',
                              fontWeight: 600,
                              padding: '2px 8px',
                              borderRadius: 999,
                            }}
                          >
                            {t("Bracket")}{' '}{bracket}
                          </span>
                        )}
                        {birthdaySoon && (
                          <span
                            style={{
                              background: '#fce7f3',
                              color: '#9d174d',
                              fontSize: '0.72rem',
                              fontWeight: 600,
                              padding: '2px 8px',
                              borderRadius: 999,
                            }}
                            title={t("{daysToBirthday} {v2} to birthday", { daysToBirthday, v2: daysToBirthday === 1 ? t('day') : t('days') })}
                          >
                            {daysToBirthday === 0
                              ? t("Happy birthday!")
                              : `${daysToBirthday}d to birthday`}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
                <div className="member-stats">
                  <div className="member-stat">
                    <span className="member-stat-val">
                      {sym}
                      {Number(m.allowance).toFixed(2)}
                    </span>
                    <span className="member-stat-lbl">{t("Allowance/wk")}</span>
                  </div>
                  <div className="member-stat">
                    <span className="member-stat-val">
                      {sym}
                      {Number(m.spent || 0).toFixed(2)}
                    </span>
                    <span className="member-stat-lbl">{t("Spent")}</span>
                  </div>
                </div>
                <div className="member-actions">
                  {JUNIOR_ENABLED && m.role === 'child' && m.auth_user_id && (
                    <button
                      className="btn-edit-member"
                      onClick={() => setLinkForMember(m)}
                      title={t("Show {name}'s login link", { name: m.name })}
                    >
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        style={{ verticalAlign: 'middle', marginRight: 4 }}
                      >
                        <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                        <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                      </svg>
                      {t("Link")}
                    </button>
                  )}
                  {JUNIOR_ENABLED && m.role === 'child' && m.auth_user_id && (
                    <button
                      className="btn-edit-member"
                      onClick={() => handleResetPin(m)}
                      title={t("Reset {name}'s PIN", { name: m.name })}
                    >
                      {t("Reset PIN")}
                    </button>
                  )}
                  <button
                    className="btn-edit-member"
                    onClick={() => openEdit(m)}
                  >
                    {t("Edit")}
                  </button>
                  <button
                    className="btn-remove"
                    onClick={() => handleRemove(m.id)}
                  >
                    {t("Remove")}
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {showModal && (
        <div
          className="modal-overlay"
          id="memberModal"
          {...memberDialog}
          role="dialog"
          aria-modal="true"
          aria-labelledby="member-modal-title"
        >
          <div className="modal">
            <div className="modal-header">
              <h2 id="member-modal-title">{editingMember ? t("Edit Family Member") : t("Add Family Member")}</h2>
              <button
                className="modal-close"
                onClick={() => { setShowModal(false); resetForm(); }}
              >
                ×
              </button>
            </div>
            <form onSubmit={handleSubmit}>
              <div className="field">
                <label>{t("Name")}</label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  placeholder={t("e.g. Sarah")}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="field">
                <label>{t("Role")}</label>
                <select
                  required
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                >
                  <option value="parent">{t("Parent")}</option>
                  <option value="teen">{t("Teen (13-17)")}</option>
                  <option value="child">{t("Child (under 13)")}</option>
                </select>
              </div>
              <div className="field">
                <label>{t("Age")}</label>
                <input
                  type="number"
                  min="1"
                  max="99"
                  placeholder={t("Optional")}
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                />
              </div>
              <div className="field">
                <label>{t("Avatar Color")}</label>
                <div className="color-picker-row">
                  {AVATAR_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      className={'color-dot' + (color === c ? ' active' : '')}
                      style={{ background: c }}
                      onClick={() => setColor(c)}
                    />
                  ))}
                </div>
              </div>
              <div className="field">
                <label>{t("Weekly Allowance")}</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="0.00"
                  value={allowance}
                  onChange={(e) => setAllowance(e.target.value)}
                />
              </div>
              <button
                type="submit"
                className="btn-primary"
                style={{ width: '100%' }}
                disabled={submitting}
              >
                {submitting ? t("Saving…") : editingMember ? t("Save Changes") : t("Add Member")}
              </button>
            </form>
          </div>
        </div>
      )}

      {showKidModal && (
        <AddKidModal
          onClose={() => setShowKidModal(false)}
          onAdded={() => {
            // Reload the list only; AddKidModal manages its own "success view" and
            // stays mounted so the parent can copy the share URL + PIN before dismissing.
            load();
          }}
        />
      )}

      {linkForMember && (
        <ShowKidLinkModal
          memberId={linkForMember.id}
          kidName={linkForMember.name}
          onClose={() => setLinkForMember(null)}
        />
      )}

      {kidGateBlocked && (
        <JuniorUpgradeModal
          reason="kids"
          current={kidGateBlocked.current}
          limit={kidGateBlocked.limit ?? JUNIOR_FREE_LIMITS.maxKids}
          onClose={() => setKidGateBlocked(null)}
        />
      )}
    </section>
  );
}

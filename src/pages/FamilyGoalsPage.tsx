import { t as tx } from '@/i18n/app';
import { marketCurrency } from '@/lib/market';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { reportWriteFailure } from '@/lib/db';
import { useAuth } from '@/contexts/AuthContext';
import { useDialogA11y } from '@/hooks/useDialogA11y';

/**
 * Ports #page-family-goals from dashboard.html (line 1815) and
 * `renderFamilyGoals()` in js/app.js (line 1600).
 *
 * Shared savings goals for the household. Contribute flow uses a prompt
 * picker (matches vanilla). Writes to `family_goals` and
 * `family_goal_contributions`.
 */

interface FamilyMember {
  id: string;
  name: string;
  color: string;
}

interface FamilyGoal {
  id: string;
  user_id: string;
  name: string;
  target: number;
  saved: number;
  deadline: string | null;
  contributions: Record<string, number>;
}

interface PendingGoal {
  id: string;
  name: string;
  target: number;
  member_id: string;
}

function symbolFor(currency: string): string {
  const sym: Record<string, string> = {
    ZAR: 'R', USD: '$', EUR: '\u20AC', GBP: '\u00A3', NGN: '\u20A6',
    KES: 'KSh', GHS: 'GH\u20B5', INR: '\u20B9', BRL: 'R$', JPY: '\u00A5',
    AUD: 'A$', CAD: 'C$',
  };
  return sym[currency] || currency + ' ';
}

function fmt(n: number, sym: string): string {
  return (
    sym +
    Number(n).toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

export default function FamilyGoalsPage() {
  const { user } = useAuth();
  const [goals, setGoals] = useState<FamilyGoal[]>([]);
  const [pendingGoals, setPendingGoals] = useState<PendingGoal[]>([]);
  const [members, setMembers] = useState<FamilyMember[]>([]);
  const [currency, setCurrency] = useState(marketCurrency() ?? 'ZAR');
  const [showModal, setShowModal] = useState(false);
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [deadline, setDeadline] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const goalDialog = useDialogA11y(showModal);

  const load = useCallback(async () => {
    if (!user) return;
    const [gRes, mRes, sRes, pRes] = await Promise.all([
      supabase
        .from('family_goals')
        .select('*')
        .eq('user_id', user.id)
        .eq('status', 'active')
        .order('created_at'),
      supabase
        .from('family_members')
        .select('id, name, color')
        .eq('user_id', user.id)
        .order('created_at'),
      supabase
        .from('user_settings')
        .select('currency')
        .eq('user_id', user.id)
        .maybeSingle(),
      supabase
        .from('family_goals')
        .select('id, name, target, member_id')
        .eq('user_id', user.id)
        .eq('status', 'pending')
        .order('created_at'),
    ]);
    setPendingGoals((pRes.data as PendingGoal[]) || []);
    const baseGoals = (gRes.data as FamilyGoal[]) || [];
    // Fetch contributions
    if (baseGoals.length > 0) {
      const goalIds = baseGoals.map((g) => g.id);
      const contribRes = await supabase
        .from('family_goal_contributions')
        .select('*')
        .in('goal_id', goalIds);
      const contribs = (contribRes.data as Array<{
        goal_id: string;
        member_id: string;
        amount: number;
      }>) || [];
      baseGoals.forEach((g) => {
        g.contributions = {};
        contribs.forEach((c) => {
          if (c.goal_id === g.id) {
            g.contributions[c.member_id] =
              (g.contributions[c.member_id] || 0) + Number(c.amount);
          }
        });
      });
    }
    setGoals(baseGoals);
    setMembers((mRes.data as FamilyMember[]) || []);
    if (sRes.data?.currency) setCurrency(marketCurrency() ?? sRes.data.currency);
  }, [user]);

  useEffect(() => {
    load();
  }, [load]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || submitting) return; // AUDIT Imp #14.
    // AUDIT Imp #21: reject NaN / non-positive targets.
    const parsedTarget = parseFloat(target);
    if (!Number.isFinite(parsedTarget) || parsedTarget <= 0) {
      alert(tx("Enter a target amount greater than 0."));
      return;
    }
    setSubmitting(true);
    const goal = {
      user_id: user.id,
      name: name.trim(),
      target: parsedTarget,
      saved: 0,
      deadline: deadline || null,
    };
    const { data, error } = await supabase
      .from('family_goals')
      .insert(goal)
      .select()
      .single();
    if (error) {
      alert(tx("Could not create goal: {message}", { message: error.message }));
      setSubmitting(false);
      return;
    }
    if (data) {
      setGoals((prev) => [
        ...prev,
        { ...(data as FamilyGoal), contributions: {} },
      ]);
    }
    setName('');
    setTarget('');
    setDeadline('');
    setShowModal(false);
    setSubmitting(false);
  };

  const contribute = async (goal: FamilyGoal) => {
    if (members.length === 0) {
      alert(tx("Add family members first!"));
      return;
    }
    const memberNames = members.map((m, i) => `${i + 1}. ${m.name}`).join('\n');
    const choice = prompt(`Who is contributing?\n${memberNames}\n\nEnter number:`);
    if (!choice) return;
    const idx = parseInt(choice) - 1;
    if (idx < 0 || idx >= members.length) {
      alert(tx("Invalid choice"));
      return;
    }
    const amount = prompt('How much to contribute?');
    if (!amount) return;
    const amt = parseFloat(amount);
    // AUDIT Imp #21: reject NaN / infinite / non-positive contributions.
    if (!Number.isFinite(amt) || amt <= 0) {
      alert(tx("Enter a valid positive amount."));
      return;
    }
    const member = members[idx];
    if (!user) return;
    // AUDIT Imp #11: cents math to avoid JS float drift across many adds.
    const nextSaved = Math.round((goal.saved + amt) * 100) / 100;
    const { error: updErr } = await supabase
      .from('family_goals')
      .update({ saved: nextSaved })
      .eq('id', goal.id)
      .eq('user_id', user.id);
    if (updErr) {
      alert(tx("Could not record contribution: {message}", { message: updErr.message }));
      return;
    }
    // AUDIT: this insert used to discard its error. The two writes are not in a
    // transaction, so a failed insert left the goal permanently showing the
    // money as saved with no record of who put it in — and per-member
    // attribution is the whole reason this page exists apart from Savings.
    // On failure we hand-roll the rollback: put `saved` back to what it was.
    const { error: contribErr } = await supabase
      .from('family_goal_contributions')
      .insert({
        // No user_id — the column doesn't exist on this table. Sending it
        // 400'd every contribution, parent and child alike; the policy reads
        // ownership off the goal row instead.
        goal_id: goal.id,
        member_id: member.id,
        amount: amt,
      });
    if (contribErr) {
      const { error: rollbackErr } = await supabase
        .from('family_goals')
        .update({ saved: goal.saved })
        .eq('id', goal.id)
        .eq('user_id', user.id);
      if (rollbackErr) {
        // Rollback failed too, so the stored total really is ahead of the
        // contributions by `amt` and we cannot fix it from here. Keep local
        // state matching what actually persisted (raised total, no
        // contribution) and say so plainly — a wrong total the user knows
        // about beats a wrong total they don't.
        setGoals((prev) =>
          prev.map((g) => (g.id === goal.id ? { ...g, saved: nextSaved } : g)),
        );
        console.error('[write failed]', 'roll back goal total', rollbackErr.message);
        alert(
          tx("Could not record {name}'s contribution: {message}\n\n", { name: member.name, message: contribErr.message }) +
            tx("The goal total was already raised to {v1} ", { v1: fmt(nextSaved, symbolFor(currency)) }) +
            tx("and could not be put back ({message}). ", { message: rollbackErr.message }) +
            tx("That total is now too high by {v1} — please correct it manually.", { v1: fmt(amt, symbolFor(currency)) }),
        );
        return;
      }
      // Rolled back cleanly: nothing persisted, so leave local state untouched.
      reportWriteFailure(`record ${member.name}'s contribution`, contribErr.message);
      return;
    }
    setGoals((prev) =>
      prev.map((g) => {
        if (g.id !== goal.id) return g;
        const contributions = { ...(g.contributions || {}) };
        contributions[member.id] = (contributions[member.id] || 0) + amt;
        return { ...g, saved: nextSaved, contributions };
      }),
    );
  };

  const decidePendingGoal = async (id: string, status: 'active' | 'declined') => {
    if (!user) return;
    const { error } = await supabase
      .from('family_goals')
      .update({ status })
      .eq('id', id)
      .eq('user_id', user.id);
    if (error) {
      alert(tx("Could not update goal: {message}", { message: error.message }));
      return;
    }
    await load();
  };

  const deleteGoal = async (id: string) => {
    if (!user) return;
    if (!confirm(tx("Delete this family goal?"))) return;
    // AUDIT Imp #9: optimistic + rollback.
    const snapshot = goals;
    setGoals((prev) => prev.filter((g) => g.id !== id));
    const { error } = await supabase
      .from('family_goals')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);
    if (error) {
      setGoals(snapshot);
      // Deliberately not echoing error.message: this used to alert the raw
      // Postgres text (constraint names and all) straight at a parent.
      alert(tx("Could not delete goal. Please try again."));
    }
  };

  const sym = symbolFor(currency);

  return (
    <section className="page active" id="page-family-goals">
      <div className="page-header">
        <div>
          <h1>{tx("Family Goals")}</h1>
          <p className="page-subtitle">{tx("Save together as a family")}</p>
        </div>
        <button
          className="btn-primary"
          id="addFamilyGoalBtn"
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
          {tx("New Goal")}
        </button>
      </div>
      {pendingGoals.length > 0 && (
        <div style={{ marginBottom: 20 }}>
          <h3 style={{ margin: '0 0 10px', fontSize: '0.95rem', opacity: 0.7 }}>
            {tx("Waiting for your approval")}
          </h3>
          {pendingGoals.map((g) => {
            const proposer = members.find((m) => m.id === g.member_id);
            return (
              <div
                key={g.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap',
                  background: 'rgba(245,158,11,0.08)',
                  border: '1px solid rgba(245,158,11,0.25)',
                  borderRadius: 12,
                  padding: '12px 16px',
                  marginBottom: 8,
                }}
              >
                <span>
                  <strong>{proposer?.name ?? tx("A kid")}</strong>{' '}{tx("wants to save")}{' '}
                  <strong>{fmt(g.target, sym)}</strong>{' '}{tx("for \"")}{g.name}"
                </span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="btn-primary btn-sm"
                    onClick={() => decidePendingGoal(g.id, 'active')}
                  >
                    {tx("Approve")}
                  </button>
                  <button
                    type="button"
                    className="btn-sm"
                    onClick={() => decidePendingGoal(g.id, 'declined')}
                    style={{ background: 'transparent', border: '1px solid currentColor', opacity: 0.6, borderRadius: 6, padding: '6px 12px' }}
                  >
                    {tx("Decline")}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="family-goals-grid" id="familyGoalsGrid">
        {goals.length === 0 ? (
          <div className="empty-state" id="emptyFamilyGoals">
            <svg
              viewBox="0 0 24 24"
              width="48"
              height="48"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              style={{ opacity: 0.3 }}
            >
              <circle cx="12" cy="12" r="10" />
              <circle cx="12" cy="12" r="6" />
              <circle cx="12" cy="12" r="2" />
            </svg>
            <p>
              {tx("No family goals yet. Start saving together for something special!")}
            </p>
          </div>
        ) : (
          goals.map((g) => {
            const pct =
              g.target > 0 ? Math.min(100, (g.saved / g.target) * 100) : 0;
            const deadlineStr = g.deadline
              ? new Date(g.deadline).toLocaleDateString('default', {
                  month: 'short',
                  year: 'numeric',
                })
              : '';
            const contribEntries = Object.entries(g.contributions || {});
            return (
              <div className="family-goal-card" key={g.id}>
                <div className="family-goal-header">
                  <div className="family-goal-name">{g.name}</div>
                  {deadlineStr && (
                    <div className="family-goal-deadline">{deadlineStr}</div>
                  )}
                </div>
                <div className="family-goal-progress">
                  <div className="family-goal-bar-track">
                    <div
                      className="family-goal-bar-fill"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="family-goal-amounts">
                    <span className="family-goal-saved">
                      {fmt(g.saved, sym)}
                    </span>
                    <span className="family-goal-target">
                      {fmt(g.target, sym)}
                    </span>
                  </div>
                </div>
                {contribEntries.length > 0 && (
                  <div className="family-goal-contributors">
                    <h5>{tx("Contributors")}</h5>
                    {contribEntries.map(([memId, amt]) => {
                      const member = members.find((m) => m.id === memId);
                      if (!member) return null;
                      return (
                        <div className="contributor-row" key={memId}>
                          <div
                            className="contributor-dot"
                            style={{ background: member.color }}
                          />
                          <span className="contributor-name">
                            {member.name}
                          </span>
                          <span className="contributor-amount">
                            {fmt(amt, sym)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
                <div className="family-goal-actions">
                  <button
                    className="btn-contribute"
                    onClick={() => contribute(g)}
                  >
                    {tx("Contribute")}
                  </button>
                  <button
                    className="btn-goal-delete"
                    onClick={() => deleteGoal(g.id)}
                  >
                    {tx("Delete")}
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
          id="familyGoalModal"
          {...goalDialog}
          role="dialog"
          aria-modal="true"
          aria-labelledby="family-goal-title"
        >
          <div className="modal">
            <div className="modal-header">
              <h2 id="family-goal-title">{tx("New Family Goal")}</h2>
              <button
                className="modal-close"
                onClick={() => setShowModal(false)}
              >
                ×
              </button>
            </div>
            <form onSubmit={handleSubmit}>
              <div className="field">
                <label>{tx("Goal Name")}</label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  placeholder={tx("e.g. Family Vacation")}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="field">
                <label>{tx("Target Amount")}</label>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  required
                  placeholder="5000.00"
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                />
              </div>
              <div className="field">
                <label>{tx("Target Date")}</label>
                <input
                  type="date"
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value)}
                />
              </div>
              <button
                type="submit"
                className="btn-primary"
                style={{ width: '100%' }}
                disabled={submitting}
              >
                {submitting ? tx("Creating…") : tx("Create Goal")}
              </button>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}

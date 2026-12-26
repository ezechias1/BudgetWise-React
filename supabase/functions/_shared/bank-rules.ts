// Shared rules for turning bank transactions into BudgetWise rows.
// Used by bank-plaid, bank-saltedge, bank-banklink (link + Sync) and
// bank-webhook (instant).
//
// The rules (agreed with the owner, 19 Dec 2026):
//   - Payments made on or after the day the bank was linked count at once:
//     they go straight into Expenses (review_status 'confirmed') and lower
//     Safe to spend. Older payments wait in the review inbox ('pending') so
//     people can skip ones they already typed in.
//   - Money in on or after the link day is added as income (income_entries),
//     which raises Safe to spend. Older money in is ignored.
//   - Salary on payday is skipped (the app already counts it from Settings):
//     the bank's wages label, or a deposit within 3 days of payday that is
//     within 15% of the person's monthly income.
//   - Moving money between the person's own linked accounts is skipped both
//     ways (bank's own-transfer label, or an equal and opposite amount on two
//     of their accounts within 3 days). So is paying off a credit card.

export interface BankTx {
  key: string;            // external id, e.g. "plaid:abc"
  accountKey: string;     // linked_accounts.account_id
  amount: number;         // > 0 money out, < 0 money in
  date: string;           // YYYY-MM-DD
  name: string;
  currency: string;
  category: string;       // BudgetWise category for this account's mode
  wages: boolean;         // bank says this is salary
  ownTransfer: boolean;   // bank says this moves money between own accounts
  notSpending: boolean;   // money-in label on a positive amount (bank quirk)
}

export interface LinkedAcc {
  id: string;
  account_id: string;
  account_mode: string | null;
  created_at: string;
}

export interface Imported {
  expenses: any[];        // counted at once
  income: any[];          // counted at once
  pending: number;        // older payments sent to the review inbox
}

const DAY = 24 * 60 * 60 * 1000;
const dayNum = (d: string) => Math.round(Date.parse(d + "T00:00:00Z") / DAY);

export async function importBankTransactions(
  admin: any,
  userId: string,
  source: "plaid" | "saltedge" | "banklink",
  txs: BankTx[],
  accounts: Map<string, LinkedAcc>,
  // Payments already handled on an earlier fetch. They still help to spot
  // money moved between own accounts, but are never added again, so a payment
  // the person deleted stays deleted.
  alreadyHandled: Set<string> = new Set(),
): Promise<Imported> {
  const out: Imported = { expenses: [], income: [], pending: 0 };
  const usable = txs.filter((t) => accounts.has(t.accountKey) && Number.isFinite(t.amount) && t.amount !== 0);
  if (!usable.length) return out;

  // Own transfers by matching: equal and opposite amounts on two different
  // accounts of this person within 3 days.
  const own = new Set<string>();
  for (const a of usable) {
    if (a.amount <= 0 || own.has(a.key)) continue;
    const match = usable.find((b) =>
      b.amount < 0 && !own.has(b.key) && b.accountKey !== a.accountKey &&
      Math.abs(b.amount + a.amount) < 0.005 && Math.abs(dayNum(b.date) - dayNum(a.date)) <= 3
    );
    if (match) { own.add(a.key); own.add(match.key); }
  }

  const { data: settings } = await admin.from("user_settings")
    .select("payday_day, income, fam_income, biz_income").eq("user_id", userId).limit(1).maybeSingle();
  let groupId: string | null | undefined;
  const familyGroup = async () => {
    if (groupId !== undefined) return groupId;
    const { data } = await admin.from("family_links").select("group_id")
      .eq("user_id", userId).eq("approved", true).order("joined_at", { ascending: true }).limit(1);
    groupId = (data?.[0]?.group_id as string) ?? null;
    return groupId;
  };
  const monthlyIncome = (mode: string) =>
    Number(mode === "family" ? settings?.fam_income : mode === "business" ? settings?.biz_income : settings?.income) || 0;
  const looksLikePayday = (t: BankTx, mode: string) => {
    if (t.wages) return true;
    const pay = monthlyIncome(mode);
    const day = Number(settings?.payday_day) || 0;
    if (!pay || !day) return false;
    const d = new Date(t.date + "T00:00:00Z");
    const near = [-1, 0, 1].some((m) => {
      const p = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + m, Math.min(day, 28));
      return Math.abs(d.getTime() - p) <= 3 * DAY;
    });
    return near && Math.abs(Math.abs(t.amount) - pay) <= pay * 0.15;
  };

  const expenseRows: any[] = [];
  const incomeRows: any[] = [];
  for (const t of usable) {
    if (t.ownTransfer || own.has(t.key) || alreadyHandled.has(t.key)) continue;
    const acc = accounts.get(t.accountKey)!;
    const mode = acc.account_mode || "personal";
    const isNew = t.date >= String(acc.created_at).slice(0, 10);
    const group = mode === "family" ? await familyGroup() : null;
    if (t.amount > 0) {
      if (t.notSpending) continue;
      expenseRows.push({
        user_id: userId,
        category: t.category,
        description: t.name.slice(0, 200) || "Bank payment",
        amount: Math.round(t.amount * 100) / 100,
        date: t.date,
        account_mode: mode,
        ...(group ? { group_id: group } : {}),
        source,
        review_status: isNew ? "confirmed" : "pending",
        external_id: t.key,
        linked_account_id: acc.id,
        _currency: t.currency,
      });
    } else {
      if (!isNew || looksLikePayday(t, mode)) continue;
      incomeRows.push({
        user_id: userId,
        account_mode: mode,
        ...(group ? { group_id: group } : {}),
        amount: Math.round(Math.abs(t.amount) * 100) / 100,
        category: "Other income",
        description: t.name.slice(0, 200) || "Money in",
        date: t.date,
        recurs: false,
        is_tithable: true,
        linked_account_id: acc.id,
        source,
        external_id: t.key,
        _currency: t.currency,
      });
    }
  }

  const newExpenses = await insertNew(admin, "expenses", userId, expenseRows);
  out.expenses = newExpenses.filter((r) => r.review_status === "confirmed");
  out.pending = newExpenses.length - out.expenses.length;
  out.income = await insertNew(admin, "income_entries", userId, incomeRows);
  return out;
}

// Insert rows whose external_id this person doesn't have yet; returns those added.
async function insertNew(admin: any, table: string, userId: string, rows: any[]): Promise<any[]> {
  const added: any[] = [];
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200);
    const { data: have, error: readErr } = await admin.from(table)
      .select("external_id").eq("user_id", userId).in("external_id", chunk.map((r) => r.external_id));
    if (readErr) throw new Error("Could not check transactions: " + readErr.message);
    const seen = new Set((have || []).map((h: any) => h.external_id));
    const fresh = chunk.filter((r) => !seen.has(r.external_id));
    if (!fresh.length) continue;
    const { error } = await admin.from(table).insert(fresh.map(({ _currency, ...r }) => r));
    if (error && error.code !== "23505") throw new Error("Could not save transactions: " + error.message);
    if (!error) added.push(...fresh);
  }
  return added;
}

// Paying off a credit card (or the card receiving that payment) moves money
// between the person's own accounts; the card purchases are what count.
// Banks label these in many ways, so also go by the wording.
// Narrow on purpose: "CARD PAYMENT CHECKERS" is a real purchase and must count.
const CARD_REPAYMENT = /credit\s*card.*payment|payment\s*-?\s*thank|kreditkartenabrechnung|kreditkarte.*(ausgleich|zahlung)/i;
export const looksLikeCardRepayment = (name: string) => CARD_REPAYMENT.test(name || "");

// Shared rules for turning bank transactions into BudgetWise rows.
// Used by bank-plaid, bank-saltedge (link + Sync) and bank-webhook (instant).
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
  source: "plaid" | "saltedge",
  txs: BankTx[],
  accounts: Map<string, LinkedAcc>,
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
    if (t.ownTransfer || own.has(t.key)) continue;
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

// ---- categories ----

export type AlertLang = "en" | "fr" | "de";
export const alertLang = (v: unknown): AlertLang => (v === "fr" || v === "de" ? v : "en");

// Full names of saved categories, per mode, in English, French and German
// (the same words the app shows).
const PERSONAL_NAMES: Record<string, string> = {
  Food: "Food & Groceries", Health: "Health & Medical", Personal: "Personal Care",
  Housing: "Housing / Rent", Utilities: "Utilities",
};
const FAMILY_NAMES: Record<string, string> = {
  Medical: "Medical & Health", Entertainment: "Family Entertainment", Outings: "Outings & Activities",
};
const NAME_FR_DE: Record<string, [string, string]> = {
  "Food & Groceries": ["Alimentation et épicerie", "Essen & Lebensmittel"],
  "Health & Medical": ["Santé et soins", "Gesundheit & Medizin"],
  "Personal Care": ["Soins personnels", "Körperpflege"],
  "Housing / Rent": ["Logement / loyer", "Wohnen / Miete"],
  "Utilities": ["Services publics", "Nebenkosten"],
  "Medical & Health": ["Soins médicaux et santé", "Medizin & Gesundheit"],
  "Entertainment": ["Divertissement", "Freizeit"],
  "Family Entertainment": ["Divertissement familial", "Familien-Freizeit"],
  "Outings & Activities": ["Sorties et activités", "Ausflüge & Aktivitäten"],
  "Transport": ["Transport", "Verkehr"],
  "Shopping": ["Magasinage", "Einkaufen"],
  "Other": ["Autre", "Sonstiges"],
  "Groceries": ["Épicerie", "Lebensmittel"],
  "Household Bills": ["Factures du foyer", "Haushaltsrechnungen"],
  "Clothing": ["Vêtements", "Kleidung"],
  "Pets": ["Animaux", "Haustiere"],
  "Gifts": ["Cadeaux", "Geschenke"],
  "Travel & Mileage": ["Déplacements et kilométrage", "Reisen & Fahrtkosten"],
  "Bank & Processing Fees": ["Frais bancaires et de traitement", "Bank- & Zahlungsgebühren"],
  "Miscellaneous": ["Divers", "Sonstiges"],
  "Education": ["Éducation", "Bildung"],
  "Subscriptions": ["Abonnements", "Abos"],
};
export function categoryLabel(value: string, mode = "personal", lang: AlertLang = "en"): string {
  const en = (mode === "family" ? FAMILY_NAMES[value] : mode === "personal" ? PERSONAL_NAMES[value] : undefined) || value;
  if (lang === "en") return en;
  return NAME_FR_DE[en]?.[lang === "fr" ? 0 : 1] || en;
}

export function plaidCategory(primary: string, detailed: string, mode: string): string {
  if (mode === "business") {
    if (primary === "TRANSPORTATION" || primary === "TRAVEL") return "Travel & Mileage";
    if (primary === "BANK_FEES") return "Bank & Processing Fees";
    return "Miscellaneous";
  }
  if (mode === "family") {
    if (detailed === "FOOD_AND_DRINK_GROCERIES") return "Groceries";
    if (primary === "FOOD_AND_DRINK") return "Outings";
    if (primary === "TRANSPORTATION" || primary === "TRAVEL") return "Transport";
    if (primary === "RENT_AND_UTILITIES") return "Household Bills";
    if (primary === "MEDICAL") return "Medical";
    if (primary === "ENTERTAINMENT") return "Entertainment";
    if (detailed === "GENERAL_MERCHANDISE_CLOTHING_AND_ACCESSORIES") return "Clothing";
    if (detailed.includes("PET")) return "Pets";
    if (detailed.includes("GIFT")) return "Gifts";
    return "Other";
  }
  if (detailed === "RENT_AND_UTILITIES_RENT") return "Housing";
  const map: Record<string, string> = {
    FOOD_AND_DRINK: "Food", TRANSPORTATION: "Transport", TRAVEL: "Transport",
    RENT_AND_UTILITIES: "Utilities", ENTERTAINMENT: "Entertainment",
    GENERAL_MERCHANDISE: "Shopping", HOME_IMPROVEMENT: "Shopping",
    MEDICAL: "Health", PERSONAL_CARE: "Personal",
  };
  return map[primary] || "Other";
}

export function saltEdgeCategory(cat: string, mode: string): string {
  const c = (cat || "").toLowerCase();
  if (mode === "business") {
    if (/(transport|travel|fuel|parking|taxi|flight)/.test(c)) return "Travel & Mileage";
    if (/fee/.test(c)) return "Bank & Processing Fees";
    return "Miscellaneous";
  }
  if (mode === "family") {
    if (/grocer/.test(c)) return "Groceries";
    if (/(food|restaurant|cafe|coffee)/.test(c)) return "Outings";
    if (/(transport|car|fuel|gas|parking|taxi|travel|flight|public)/.test(c)) return "Transport";
    if (/(rent|mortgage|home|housing|bill|utilit|phone|internet|electric|water)/.test(c)) return "Household Bills";
    if (/(health|medical|pharma|doctor)/.test(c)) return "Medical";
    if (/(cloth|shoe)/.test(c)) return "Clothing";
    if (/pet/.test(c)) return "Pets";
    if (/gift/.test(c)) return "Gifts";
    if (/(entertain|leisure|hobby|sport|game)/.test(c)) return "Entertainment";
    return "Other";
  }
  if (/(food|grocer|restaurant|cafe|coffee|alcohol)/.test(c)) return "Food";
  if (/(transport|car|fuel|gas|parking|taxi|travel|flight|public)/.test(c)) return "Transport";
  if (/(rent|mortgage|home|housing)/.test(c)) return "Housing";
  if (/(bill|utilit|phone|internet|electric|water)/.test(c)) return "Utilities";
  if (/(entertain|leisure|hobby|sport|game)/.test(c)) return "Entertainment";
  if (/(shop|clothing|electronics|gift)/.test(c)) return "Shopping";
  if (/(health|medical|pharma|doctor)/.test(c)) return "Health";
  if (/(education|school|book)/.test(c)) return "Education";
  if (/(subscription|software|stream)/.test(c)) return "Subscriptions";
  if (/(beauty|personal_care|wellness)/.test(c)) return "Personal";
  return "Other";
}

// Paying off a credit card (or the card receiving that payment) moves money
// between the person's own accounts; the card purchases are what count.
// Banks label these in many ways, so also go by the wording.
// Narrow on purpose: "CARD PAYMENT CHECKERS" is a real purchase and must count.
const CARD_REPAYMENT = /credit\s*card.*payment|payment\s*-?\s*thank|kreditkartenabrechnung|kreditkarte.*(ausgleich|zahlung)/i;
export const looksLikeCardRepayment = (name: string) => CARD_REPAYMENT.test(name || "");

// Plaid transaction -> BankTx (Plaid: positive amount = money out).
export function fromPlaid(t: any, mode: string): BankTx {
  let primary = String(t?.personal_finance_category?.primary || "");
  let detailed = String(t?.personal_finance_category?.detailed || "");
  if (!primary) [primary, detailed] = fromLegacyPlaidCategory(t?.category);
  return {
    key: "plaid:" + t.transaction_id,
    accountKey: t.account_id,
    amount: Number(t.amount),
    date: t.date,
    name: String(t.merchant_name || t.name || ""),
    currency: t.iso_currency_code || "USD",
    category: plaidCategory(primary, detailed, mode),
    wages: detailed === "INCOME_WAGES",
    ownTransfer: detailed === "TRANSFER_IN_ACCOUNT_TRANSFER" || detailed === "TRANSFER_OUT_ACCOUNT_TRANSFER" ||
      detailed.startsWith("LOAN_PAYMENTS_CREDIT_CARD") || detailed === "TRANSFER_OUT_SAVINGS" ||
      detailed === "TRANSFER_IN_SAVINGS" || looksLikeCardRepayment(`${t.merchant_name || ""} ${t.name || ""}`),
    notSpending: primary === "INCOME" || primary === "TRANSFER_IN",
  };
}

// Older Plaid data only has a category list like ["Travel", "Taxi"].
// Map it to the newer primary/detailed names used above.
function fromLegacyPlaidCategory(list: unknown): [string, string] {
  const c = Array.isArray(list) ? list.map((x) => String(x).toLowerCase()) : [];
  const has = (w: string) => c.some((x) => x.includes(w));
  if (has("credit card") && has("payment")) return ["LOAN_PAYMENTS", "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT"];
  if (c[0] === "transfer") {
    if (has("payroll")) return ["INCOME", "INCOME_WAGES"];
    if (has("deposit") || has("credit")) return ["TRANSFER_IN", "TRANSFER_IN_DEPOSIT"];
    if (has("internal account") || has("savings")) return ["TRANSFER_OUT", "TRANSFER_OUT_ACCOUNT_TRANSFER"];
    return ["TRANSFER_OUT", "TRANSFER_OUT_OTHER"];
  }
  if (has("payroll")) return ["INCOME", "INCOME_WAGES"];
  if (has("supermarket") || has("groceries")) return ["FOOD_AND_DRINK", "FOOD_AND_DRINK_GROCERIES"];
  if (has("food and drink") || has("restaurant") || has("coffee")) return ["FOOD_AND_DRINK", "FOOD_AND_DRINK_RESTAURANT"];
  if (c[0] === "travel" || has("taxi") || has("airlines") || has("gas station")) return ["TRANSPORTATION", "TRANSPORTATION_OTHER"];
  if (has("utilities") || has("rent")) return ["RENT_AND_UTILITIES", has("rent") ? "RENT_AND_UTILITIES_RENT" : "RENT_AND_UTILITIES_OTHER"];
  if (has("healthcare") || has("pharmac")) return ["MEDICAL", "MEDICAL_OTHER"];
  if (has("recreation") || has("entertainment") || has("gyms")) return ["ENTERTAINMENT", "ENTERTAINMENT_OTHER"];
  if (has("clothing")) return ["GENERAL_MERCHANDISE", "GENERAL_MERCHANDISE_CLOTHING_AND_ACCESSORIES"];
  if (c[0] === "shops") return ["GENERAL_MERCHANDISE", "GENERAL_MERCHANDISE_OTHER"];
  if (has("bank fees")) return ["BANK_FEES", "BANK_FEES_OTHER"];
  return ["", ""];
}

// Salt Edge transaction -> BankTx (Salt Edge: negative amount = money out).
export function fromSaltEdge(t: any, account: any, mode: string): BankTx {
  const cat = String(t.category || "");
  return {
    key: "saltedge:" + t.id,
    accountKey: "se:" + account.id,
    amount: -Number(t.amount),
    date: t.made_on,
    name: String(t.extra?.payee || t.description || ""),
    currency: t.currency_code || account.currency_code || "EUR",
    category: saltEdgeCategory(cat, mode),
    wages: /(salary|wage|payroll)/i.test(cat),
    ownTransfer: looksLikeCardRepayment(`${t.extra?.payee || ""} ${t.description || ""}`),
    notSpending: false,
  };
}

// ---- phone alert ----

const LOCALE: Record<AlertLang, string> = { en: "en-US", fr: "fr-CA", de: "de-DE" };
const money = (r: any, lang: AlertLang) => {
  const c = String(r._currency || "USD").toUpperCase();
  try {
    return new Intl.NumberFormat(LOCALE[lang], { style: "currency", currency: c }).format(Number(r.amount));
  } catch {
    return `${c} ${Number(r.amount).toFixed(2)}`;
  }
};

const ALERT = {
  en: {
    oneTitle: "New payment added", one: "{amount} at {name} added as {category}. Tap to change it.",
    inTitle: "Money came in", in: "{amount} from {name}. Safe to spend went up.",
    manyTitle: "Your bank updated", many: "{parts} added. Tap to check them.",
    pay1: "1 payment", payN: "{n} payments", in1: "1 money in", inN: "{n} money in", and: " and ",
  },
  fr: {
    oneTitle: "Nouveau paiement ajouté", one: "{amount} chez {name} ajouté dans {category}. Touchez pour le modifier.",
    inTitle: "Argent reçu", in: "{amount} de {name}. Votre montant disponible à dépenser a augmenté.",
    manyTitle: "Votre banque a été mise à jour", many: "{parts} ajoutés. Touchez pour les vérifier.",
    pay1: "1 paiement", payN: "{n} paiements", in1: "1 entrée d’argent", inN: "{n} entrées d’argent", and: " et ",
  },
  de: {
    oneTitle: "Neue Zahlung hinzugefügt", one: "{amount} bei {name} als {category} hinzugefügt. Tippe, um es zu ändern.",
    inTitle: "Geld eingegangen", in: "{amount} von {name}. Dein frei verfügbarer Betrag ist gestiegen.",
    manyTitle: "Neues von deiner Bank", many: "{parts} hinzugefügt. Tippe, um sie zu prüfen.",
    pay1: "1 Zahlung", payN: "{n} Zahlungen", in1: "1 Geldeingang", inN: "{n} Geldeingänge", and: " und ",
  },
};
const fill = (s: string, v: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ""));

export function alertText(res: Imported, lang: AlertLang = "en"): { title: string; body: string } | null {
  const w = ALERT[lang];
  const n = res.expenses.length + res.income.length;
  if (!n) return null;
  if (n === 1 && res.expenses.length === 1) {
    const e = res.expenses[0];
    return {
      title: w.oneTitle,
      body: fill(w.one, { amount: money(e, lang), name: e.description, category: categoryLabel(e.category, e.account_mode, lang) }),
    };
  }
  if (n === 1) {
    const i = res.income[0];
    return { title: w.inTitle, body: fill(w.in, { amount: money(i, lang), name: i.description }) };
  }
  const parts: string[] = [];
  const p = res.expenses.length;
  if (p) parts.push(p === 1 ? w.pay1 : fill(w.payN, { n: p }));
  const m = res.income.length;
  if (m) parts.push(m === 1 ? w.in1 : fill(w.inN, { n: m }));
  return { title: w.manyTitle, body: fill(w.many, { parts: parts.join(w.and) }) };
}

export async function sendAlert(
  admin: any, webpush: any, userId: string, res: Imported, lang: AlertLang = "en",
): Promise<number> {
  const text = alertText(res, lang);
  if (!text) return 0;
  const payload = JSON.stringify({ ...text, url: "/dashboard/expenses" });
  const { data: subs } = await admin.from("push_subscriptions")
    .select("id, endpoint, p256dh, auth").eq("user_id", userId).eq("platform", "webpush")
    .not("endpoint", "is", null);
  let sent = 0;
  for (const s of subs || []) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload);
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await admin.from("push_subscriptions").delete().eq("id", s.id);
    }
  }
  return sent;
}

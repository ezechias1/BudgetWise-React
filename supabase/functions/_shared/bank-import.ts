// Turns Plaid and Salt Edge payments into BudgetWise ones, and writes the phone
// alert. The rules for what counts are in bank-rules.ts.
import { looksLikeCardRepayment, type BankTx, type Imported } from "./bank-rules.ts";
export { importBankTransactions, looksLikeCardRepayment } from "./bank-rules.ts";
export type { BankTx, Imported, LinkedAcc } from "./bank-rules.ts";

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
    return new Intl.NumberFormat(c === "ZAR" ? "en-ZA" : LOCALE[lang], { style: "currency", currency: c }).format(Number(r.amount));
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

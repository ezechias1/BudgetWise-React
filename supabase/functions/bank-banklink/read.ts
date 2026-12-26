// Reads what Banklink sends back into plain values. No network, no database,
// so it can be checked on its own.
import { looksLikeCardRepayment, type BankTx } from "../_shared/bank-rules.ts";

const DAY = 24 * 60 * 60 * 1000;
export const saToday = (now = Date.now()) => new Date(now + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
export const addDays = (day: string, n: number) =>
  new Date(Date.parse(day + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);

// Banklink dates are UTC timestamps; South Africa is two hours ahead.
export function saDay(date: unknown): string | null {
  const s = String(date ?? "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const t = Date.parse(s);
  return Number.isFinite(t) ? saToday(t) : null;
}

// "R 1,234.50", "-12.3", 12.3 -> cents. Missing or "---" -> null.
export function cents(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? Math.round(v * 100) : null;
  if (typeof v !== "string") return null;
  const s = v.replace(/[\s,\u00a0R]/g, "");
  return /^-?\d+(\.\d+)?$/.test(s) ? Math.round(Number(s) * 100) : null;
}

export function readRow(t: any): BanklinkRow | null {
  const day = saDay(t?.date);
  const amount = cents(t?.amount);
  if (!day || amount === null || amount === 0) return null;
  if (t.direction !== "debit" && t.direction !== "credit") return null;
  return {
    day,
    cents: Math.abs(amount),
    out: t.direction === "debit",
    description: String(t.description ?? "").replace(/\s+/g, " ").trim(),
    reference: String(t.reference ?? "").replace(/\s+/g, " ").trim(),
    currency: /^[A-Z]{3}$/.test(t.currency) ? t.currency : "ZAR",
  };
}

async function hash(text: string, length: number): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(h, (b) => b.toString(16).padStart(2, "0")).join("").slice(0, length);
}

// A steady id for a person's bank account that doesn't hold its number.
export const accountKey = async (userId: string, bankId: string, number: string) =>
  "bl:" + (await hash(`${userId}|${bankId}|${number.replace(/\s/g, "")}`, 24));

// One key per payment. Banklink has no id we can trust, so identical payments
// (same account, day, amount, direction and words) are told apart by counting:
// the first is #1, the second #2. Fetches always cover whole days, so a repeat
// fetch gives the same keys, and two real R50 coffees on one day both count.
export async function keyRows(accKey: string, rows: BanklinkRow[]): Promise<Array<{ key: string; row: BanklinkRow }>> {
  const counts = new Map<string, number>();
  const out: Array<{ key: string; row: BanklinkRow }> = [];
  for (const row of rows) {
    const same = [row.day, row.cents, row.out ? "out" : "in", row.description.toLowerCase(), row.reference.toLowerCase()].join("|");
    const n = (counts.get(same) || 0) + 1;
    counts.set(same, n);
    out.push({ key: `banklink:${accKey.slice(3)}:${await hash(same, 20)}:${n}`, row });
  }
  return out;
}

// ---------- into BudgetWise payments ----------

// Banklink (South Africa) gives only the bank's own wording, so the category
// comes from well-known shop and service names. First match wins.
const SA_WORDS: Array<[RegExp, { personal: string; family: string; business: string }]> = [
  [/uber\s*\*?\s*eats|mr\s?d\b|kfc|mcdonald|nando|steers|wimpy|debonairs|spur\b|restaurant|cafe|coffee|vida e|mugg/i,
    { personal: "Food", family: "Outings", business: "Client Meals" }],
  [/checkers|shoprite|pick\s*n\s*pay|picknpay|woolworths|\bspar\b|superspar|kwikspar|food lover|boxer|makro|usave/i,
    { personal: "Food", family: "Groceries", business: "Miscellaneous" }],
  [/\buber\b|\bbolt\b|petrol|\bfuel\b|\bshell\b|\bengen\b|\bcaltex\b|\bsasol\b|\bbp\b|totalenergies|\btotal\s|astron|garage|gautrain|myciti|parking|sanral|e-?toll/i,
    { personal: "Transport", family: "Transport", business: "Travel & Mileage" }],
  [/netflix|spotify|showmax|dstv|multichoice|apple\.com|itunes|google (play|one)|youtube|disney/i,
    { personal: "Subscriptions", family: "Entertainment", business: "Software & SaaS" }],
  [/airtime|\bdata bundle|vodacom|\bmtn\b|cell\s?c|telkom/i,
    { personal: "Airtime", family: "Airtime", business: "Office Expenses" }],
  [/eskom|electricity|prepaid elec|city of (cape town|joburg|johannesburg|tshwane)|ethekwini|municipal|water|\brates\b|\brain\b|fibre|afrihost|insurance|outsurance|discovery insure/i,
    { personal: "Utilities", family: "Household Bills", business: "Miscellaneous" }],
  [/\brent(al)?\b|\blevy\b|levies|\bbond\b|home loan/i,
    { personal: "Housing", family: "Household Bills", business: "Rent & Lease" }],
  [/clicks|dis-?\s?chem|pharmac|doctor|\bdr\b|hospital|mediclinic|netcare|life health|dentist|medical/i,
    { personal: "Health", family: "Medical", business: "Miscellaneous" }],
  [/school|university|college|tuition|udemy|unisa/i,
    { personal: "Education", family: "School Fees", business: "Miscellaneous" }],
  [/mr\s?price|ackermans|\bpep\b|truworths|foschini|edgars|jet stores|\bzara\b|h&m|sportscene|cotton on/i,
    { personal: "Shopping", family: "Clothing", business: "Miscellaneous" }],
  [/takealot|amazon|game stores|incredible conn|builders|leroy merlin|superbalist|temu|shein/i,
    { personal: "Shopping", family: "Other", business: "Office Expenses" }],
  [/ster-?kinekor|nu metro|cinema|computicket|webtickets|quicket|playstation|steam/i,
    { personal: "Entertainment", family: "Entertainment", business: "Miscellaneous" }],
  [/bank (charge|fee)|service fee|monthly (account )?fee|transaction fee|admin fee|cash withdrawal fee/i,
    { personal: "Other", family: "Other", business: "Bank & Processing Fees" }],
];
export function saCategory(text: string, mode: string): string {
  const m = mode === "family" ? "family" : mode === "business" ? "business" : "personal";
  for (const [words, cat] of SA_WORDS) if (words.test(text)) return cat[m];
  return m === "business" ? "Miscellaneous" : "Other";
}

const SA_WAGES = /\bsalar(y|is|ies)\b|\bwages?\b|\bpayroll\b/i;
// The bank says it moves money between the person's own accounts. Narrow on
// purpose: a plain "transfer" can be a real payment to someone else.
const SA_OWN_TRANSFER = /inter-?\s?acc(oun)?t transfer|transfer (to|from) (my |own )?(savings|cheque|credit card)|round.?up/i;

export interface BanklinkRow {
  day: string;        // South African calendar day, YYYY-MM-DD
  cents: number;      // always positive
  out: boolean;       // true = money out
  description: string;
  reference: string;
  currency: string;
}

// One Banklink row -> BankTx. `key` is made by the caller (Banklink's own ids
// can repeat, so they are never used).
export function fromBanklink(row: BanklinkRow, key: string, accountKey: string, mode: string): BankTx {
  const text = `${row.description} ${row.reference}`;
  return {
    key,
    accountKey,
    amount: (row.out ? 1 : -1) * row.cents / 100,
    date: row.day,
    name: row.description || row.reference,
    currency: row.currency || "ZAR",
    category: saCategory(text, mode),
    wages: !row.out && SA_WAGES.test(text),
    ownTransfer: looksLikeCardRepayment(text) || SA_OWN_TRANSFER.test(text),
    notSpending: false,
  };
}

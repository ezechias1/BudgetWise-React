// deno test supabase/functions/bank-banklink/read.test.ts
import { cents, fromBanklink, keyRows, readRow, saCategory, saDay } from "./read.ts";
import { importBankTransactions } from "../_shared/bank-rules.ts";
const eq = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} is not ${JSON.stringify(b)}`);
};
const tx = (over = {}) => ({
  id: "X", date: "2026-10-25T22:00:00.000Z", description: "CHECKERS  SEA POINT", amount: 50, currency: "ZAR",
  direction: "debit", reference: "CARD", ...over,
});

Deno.test("days are South African days", () => {
  eq(saDay("2026-10-31T22:00:00.000Z"), "2026-11-01"); // FNB, Nedbank
  eq(saDay("2026-11-01T00:00:00.000Z"), "2026-11-01"); // Standard Bank
  eq(saDay("2026-11-01"), "2026-11-01");
  eq(saDay("nonsense"), null);
});
Deno.test("money text becomes cents", () => {
  eq(cents("R 366,124.46"), 36612446);
  eq(cents(899.99), 89999);
  eq(cents("-R 12.30"), -1230);
  eq(cents("---"), null);
  eq(cents(undefined), null);
});
Deno.test("rows without a clear amount or direction are left out", () => {
  eq(readRow(tx({ direction: "?" })), null);
  eq(readRow(tx({ amount: 0 })), null);
  eq(readRow(tx())!.out, true);
});
Deno.test("the same fetch twice gives the same keys, and two equal payments both count", async () => {
  const rows = [tx(), tx(), tx({ amount: 51 })].map((t) => readRow(t)!);
  const a = await keyRows("bl:acc", rows), b = await keyRows("bl:acc", [...rows].reverse());
  eq(new Set(a.map((x) => x.key)).size, 3);
  eq(a.map((x) => x.key).sort(), b.map((x) => x.key).sort());
});
Deno.test("shops go to sensible categories", () => {
  eq(saCategory("UBER EATS CAPE TOWN", "personal"), "Food");
  eq(saCategory("Uber trip", "personal"), "Transport");
  eq(saCategory("CHECKERS SEA POINT", "family"), "Groceries");
  eq(saCategory("Train to Spain", "personal"), "Other");
});

// A tiny stand-in for the database, enough for the import rules.
function fakeDb() {
  const tables: Record<string, any[]> = { expenses: [], income_entries: [], user_settings: [], family_links: [] };
  const from = (name: string) => {
    let rows = tables[name];
    const q: any = {
      select: () => q, eq: () => q, order: () => q, limit: () => q,
      in: (col: string, vals: string[]) => { rows = rows.filter((r) => vals.includes(r[col])); return q; },
      maybeSingle: () => Promise.resolve({ data: rows[0] || null }),
      insert: (add: any[]) => { tables[name].push(...add); return Promise.resolve({ error: null }); },
      then: (ok: any) => ok({ data: rows, error: null }),
    };
    return q;
  };
  return { from, tables };
}
Deno.test("repeat fetch adds nothing, own transfers and deleted payments stay out", async () => {
  const db = fakeDb();
  const accounts = new Map(["bl:a", "bl:b"].map((id) => [id, { id, account_id: id, account_mode: "personal", created_at: "2026-10-01T00:00:00Z" }]));
  const make = async (key: string, list: any[]) =>
    (await keyRows(key, list.map((t) => readRow(t)!))).map((k) => fromBanklink(k.row, k.key, key, "personal"));
  const txs = [
    ...(await make("bl:a", [tx(), tx(), tx({ description: "Move money", amount: 3000 }), tx({ direction: "credit", description: "Salary ACME", amount: 28500 })])),
    ...(await make("bl:b", [tx({ direction: "credit", description: "Move money", amount: 3000 }), tx({ direction: "credit", description: "Refund", amount: 20 })])),
  ];
  const first = await importBankTransactions(db, "u", "banklink", txs, accounts);
  eq([first.expenses.length, first.income.length], [2, 1]);
  const again = await importBankTransactions(db, "u", "banklink", txs, accounts);
  eq([again.expenses.length, again.income.length, again.pending], [0, 0, 0]);
  db.tables.expenses.length = 0; // the person deletes them
  const later = await importBankTransactions(db, "u", "banklink", txs, accounts, new Set(txs.map((t) => t.key)));
  eq(later.expenses.length, 0);
});

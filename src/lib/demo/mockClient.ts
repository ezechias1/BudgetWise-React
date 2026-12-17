/**
 * Demo mode for the TEST COPY only.
 *
 * A stand-in for the Supabase client that keeps a made-up person's data in
 * this browser (localStorage). Nothing is read from or written to the real
 * database, and no account or password is needed. See demo/index.ts for how
 * it is switched on and seeded.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */

type Row = Record<string, any>;
type DB = Record<string, Row[]>;

export interface DemoStore {
  load(): DB;
  save(db: DB): void;
}

const uuid = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () =>
        Math.floor(Math.random() * 16).toString(16),
      );

// ---------------------------------------------------------------------------
// Filters (a small part of PostgREST: enough for what the app uses)
// ---------------------------------------------------------------------------

type Pred = (r: Row) => boolean;

function same(a: any, b: any): boolean {
  if (a === null || a === undefined || b === null || b === undefined) return false;
  if (typeof a === 'boolean' || typeof b === 'boolean') return String(a) === String(b);
  if (typeof a === 'number' || typeof b === 'number') return Number(a) === Number(b);
  return String(a) === String(b);
}

function cmp(a: any, b: any): number {
  if (typeof a === 'number' || typeof b === 'number') return Number(a) - Number(b);
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
}

function likeToRegex(p: string, flags = ''): RegExp {
  const esc = p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.');
  return new RegExp(`^${esc}$`, flags);
}

function contains(have: any, want: any): boolean {
  if (Array.isArray(want)) return Array.isArray(have) && want.every((w) => have.some((h: any) => same(h, w)));
  if (want && typeof want === 'object') {
    return !!have && typeof have === 'object' && Object.entries(want).every(([k, v]) => contains(have[k], v));
  }
  return same(have, want);
}

function parseValue(raw: string): any {
  if (raw === 'null') return null;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return raw;
}

function opPred(col: string, op: string, val: any): Pred {
  switch (op) {
    case 'eq':
      return (r) => same(r[col], val);
    case 'neq':
      return (r) => r[col] !== null && r[col] !== undefined && !same(r[col], val);
    case 'gt':
      return (r) => r[col] != null && cmp(r[col], val) > 0;
    case 'gte':
      return (r) => r[col] != null && cmp(r[col], val) >= 0;
    case 'lt':
      return (r) => r[col] != null && cmp(r[col], val) < 0;
    case 'lte':
      return (r) => r[col] != null && cmp(r[col], val) <= 0;
    case 'is':
      return (r) => (val === null ? r[col] == null : r[col] === val);
    case 'like':
      return (r) => r[col] != null && likeToRegex(String(val)).test(String(r[col]));
    case 'ilike':
      return (r) => r[col] != null && likeToRegex(String(val), 'i').test(String(r[col]));
    case 'in': {
      const list = Array.isArray(val)
        ? val
        : String(val).replace(/^\(|\)$/g, '').split(',').map((s) => s.replace(/^"|"$/g, '').trim());
      return (r) => list.some((v: any) => same(r[col], v));
    }
    case 'cs':
    case 'contains':
      return (r) => contains(r[col], typeof val === 'string' ? safeJson(val) : val);
    default:
      return () => true;
  }
}

function safeJson(s: string): any {
  try {
    return JSON.parse(s);
  } catch {
    // Postgres array literal {a,b}
    if (/^\{.*\}$/.test(s)) return s.slice(1, -1).split(',').filter(Boolean);
    return s;
  }
}

/** Split on commas that are not inside brackets. */
function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

function parseOr(expr: string): Pred {
  const parts = splitTop(expr).map(parseCond);
  return (r) => parts.some((p) => p(r));
}

function parseCond(c: string): Pred {
  c = c.trim();
  const group = c.match(/^(and|or)\((.*)\)$/);
  if (group) {
    const parts = splitTop(group[2]).map(parseCond);
    return group[1] === 'and' ? (r) => parts.every((p) => p(r)) : (r) => parts.some((p) => p(r));
  }
  const [col, maybeNot, ...rest] = c.split('.');
  if (maybeNot === 'not') {
    const [op, ...v] = rest;
    const p = opPred(col, op, parseValue(v.join('.')));
    return (r) => !p(r);
  }
  return opPred(col, maybeNot, parseValue(rest.join('.')));
}

// ---------------------------------------------------------------------------
// Query builder
// ---------------------------------------------------------------------------

/** Embedded selects the app uses: "family_groups(family_name)" etc. */
const EMBED_KEYS: Record<string, string> = {
  family_groups: 'group_id',
  stokvel_groups: 'stokvel_id',
};

class Query implements PromiseLike<any> {
  private preds: Pred[] = [];
  private orders: { col: string; asc: boolean }[] = [];
  private lim: number | null = null;
  private from_: number | null = null;
  private to_: number | null = null;
  private one: 'single' | 'maybe' | null = null;
  private wantRows = false;
  private columns = '*';
  private countMode = false;
  private head = false;
  private op: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select';
  private payload: any = null;
  private conflict: string[] = ['id'];

  constructor(
    private table: string,
    private store: DemoStore,
    private userId: string,
  ) {}

  select(cols = '*', opts?: { count?: string; head?: boolean }) {
    if (this.op === 'select') this.columns = cols;
    else this.wantRows = true;
    this.columns = cols;
    if (opts?.count) this.countMode = true;
    if (opts?.head) this.head = true;
    return this;
  }
  insert(rows: any) {
    this.op = 'insert';
    this.payload = rows;
    return this;
  }
  update(patch: any) {
    this.op = 'update';
    this.payload = patch;
    return this;
  }
  upsert(rows: any, opts?: { onConflict?: string }) {
    this.op = 'upsert';
    this.payload = rows;
    if (opts?.onConflict) this.conflict = opts.onConflict.split(',').map((s) => s.trim());
    return this;
  }
  delete() {
    this.op = 'delete';
    return this;
  }
  eq(c: string, v: any) { this.preds.push(opPred(c, 'eq', v)); return this; }
  neq(c: string, v: any) { this.preds.push(opPred(c, 'neq', v)); return this; }
  gt(c: string, v: any) { this.preds.push(opPred(c, 'gt', v)); return this; }
  gte(c: string, v: any) { this.preds.push(opPred(c, 'gte', v)); return this; }
  lt(c: string, v: any) { this.preds.push(opPred(c, 'lt', v)); return this; }
  lte(c: string, v: any) { this.preds.push(opPred(c, 'lte', v)); return this; }
  is(c: string, v: any) { this.preds.push(opPred(c, 'is', v)); return this; }
  like(c: string, v: any) { this.preds.push(opPred(c, 'like', v)); return this; }
  ilike(c: string, v: any) { this.preds.push(opPred(c, 'ilike', v)); return this; }
  in(c: string, v: any[]) { this.preds.push(opPred(c, 'in', v)); return this; }
  contains(c: string, v: any) { this.preds.push(opPred(c, 'cs', v)); return this; }
  filter(c: string, op: string, v: any) { this.preds.push(opPred(c, op, v)); return this; }
  match(obj: Row) {
    for (const [k, v] of Object.entries(obj)) this.preds.push(opPred(k, 'eq', v));
    return this;
  }
  not(c: string, op: string, v: any) {
    const p = opPred(c, op, v);
    this.preds.push((r) => !p(r));
    return this;
  }
  or(expr: string) { this.preds.push(parseOr(expr)); return this; }
  order(col: string, opts?: { ascending?: boolean }) {
    this.orders.push({ col, asc: opts?.ascending !== false });
    return this;
  }
  limit(n: number) { this.lim = n; return this; }
  range(a: number, b: number) { this.from_ = a; this.to_ = b; return this; }
  single() { this.one = 'single'; return this; }
  maybeSingle() { this.one = 'maybe'; return this; }
  abortSignal() { return this; }
  returns() { return this; }
  throwOnError() { return this; }

  then<A = any, B = never>(
    ok?: ((v: any) => A | PromiseLike<A>) | null,
    bad?: ((e: any) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    return Promise.resolve()
      .then(() => this.run())
      .then(ok, bad);
  }

  private matches(r: Row) {
    return this.preds.every((p) => p(r));
  }

  private withDefaults(r: Row): Row {
    return {
      id: uuid(),
      created_at: new Date().toISOString(),
      user_id: this.userId,
      ...r,
    };
  }

  private shape(rows: Row[], db: DB): Row[] {
    const embeds = [...this.columns.matchAll(/([a-z_]+)\(([^)]*)\)/g)];
    if (!embeds.length) return rows.map((r) => ({ ...r }));
    return rows.map((r) => {
      const out: Row = { ...r };
      for (const [, name] of embeds) {
        const key = EMBED_KEYS[name];
        const hit = key ? (db[name] ?? []).find((x) => same(x.id, r[key])) : null;
        out[name] = hit ? { ...hit } : null;
      }
      return out;
    });
  }

  private run(): { data: any; error: any; count?: number | null; status: number } {
    const db = this.store.load();
    const all = (db[this.table] ??= []);
    let rows: Row[] = [];

    if (this.op === 'insert' || this.op === 'upsert') {
      const list = (Array.isArray(this.payload) ? this.payload : [this.payload]).map((r: Row) =>
        this.withDefaults(r),
      );
      for (const r of list) {
        const at =
          this.op === 'upsert'
            ? all.findIndex((x) => this.conflict.every((k) => same(x[k], r[k])))
            : -1;
        if (at >= 0) {
          const keepId = all[at].id;
          all[at] = { ...all[at], ...r, id: keepId };
          rows.push(all[at]);
        } else {
          all.push(r);
          rows.push(r);
        }
      }
      this.store.save(db);
    } else if (this.op === 'update') {
      rows = all.filter((r) => this.matches(r));
      for (const r of rows) Object.assign(r, this.payload);
      this.store.save(db);
    } else if (this.op === 'delete') {
      rows = all.filter((r) => this.matches(r));
      db[this.table] = all.filter((r) => !this.matches(r));
      this.store.save(db);
    } else {
      rows = all.filter((r) => this.matches(r));
    }

    for (const o of [...this.orders].reverse()) {
      rows.sort((a, b) => {
        if (a[o.col] == null && b[o.col] == null) return 0;
        if (a[o.col] == null) return 1;
        if (b[o.col] == null) return -1;
        return o.asc ? cmp(a[o.col], b[o.col]) : -cmp(a[o.col], b[o.col]);
      });
    }
    const count = rows.length;
    if (this.from_ !== null && this.to_ !== null) rows = rows.slice(this.from_, this.to_ + 1);
    if (this.lim !== null) rows = rows.slice(0, this.lim);

    if (this.op !== 'select' && !this.wantRows) {
      return { data: null, error: null, count: null, status: 204 };
    }
    const shaped = this.shape(rows, db);
    if (this.head) return { data: null, error: null, count, status: 200 };

    if (this.one) {
      if (shaped.length === 1) return { data: shaped[0], error: null, count: this.countMode ? count : null, status: 200 };
      if (shaped.length === 0 && this.one === 'maybe') return { data: null, error: null, count: null, status: 200 };
      return {
        data: null,
        error: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: '', hint: '' },
        count: null,
        status: 406,
      };
    }
    return { data: shaped, error: null, count: this.countMode ? count : null, status: 200 };
  }
}

// ---------------------------------------------------------------------------
// The client
// ---------------------------------------------------------------------------

export function createDemoClient(opts: {
  store: DemoStore;
  user: Row;
  currency: string;
  onSignOut: () => void;
}): any {
  const { store, user, currency, onSignOut } = opts;
  const session = {
    access_token: 'demo-mode',
    refresh_token: 'demo-mode',
    token_type: 'bearer',
    expires_in: 3600 * 24 * 365,
    expires_at: Math.floor(Date.now() / 1000) + 3600 * 24 * 365,
    user,
  };
  const notInDemo = { message: 'This is not available in demo mode.' };

  const rpcResults: Record<string, any> = {
    find_family_group_by_code: null,
    get_admin_users: [],
    get_family_members: [],
    get_kid_currency: currency,
    get_pending_stokvel_memberships: [],
    set_my_jar_split: null,
  };

  const channel: any = {
    on: () => channel,
    subscribe: () => channel,
    unsubscribe: async () => 'ok',
  };

  return {
    from: (table: string) => new Query(table, store, user.id),
    rpc: async (name: string) => ({ data: rpcResults[name] ?? null, error: null }),
    functions: { invoke: async () => ({ data: null, error: notInDemo }) },
    channel: () => channel,
    removeChannel: async () => 'ok',
    storage: {
      from: () => ({
        upload: async () => ({ data: null, error: notInDemo }),
        getPublicUrl: () => ({ data: { publicUrl: '' } }),
        remove: async () => ({ data: null, error: null }),
      }),
    },
    auth: {
      getSession: async () => ({ data: { session }, error: null }),
      getUser: async () => ({ data: { user }, error: null }),
      onAuthStateChange: (cb: (event: string, s: any) => void) => {
        setTimeout(() => cb('INITIAL_SESSION', session), 0);
        return { data: { subscription: { unsubscribe: () => {} } } };
      },
      signInWithPassword: async () => ({ data: { session, user }, error: null }),
      signUp: async () => ({ data: { session, user }, error: null }),
      signInWithOAuth: async () => ({ data: null, error: notInDemo }),
      resetPasswordForEmail: async () => ({ data: null, error: notInDemo }),
      updateUser: async (patch: Row) => {
        if (patch?.data) user.user_metadata = { ...user.user_metadata, ...patch.data };
        return { data: { user }, error: patch?.password ? notInDemo : null };
      },
      signOut: async () => {
        onSignOut();
        return { error: null };
      },
      refreshSession: async () => ({ data: { session, user }, error: null }),
    },
  };
}

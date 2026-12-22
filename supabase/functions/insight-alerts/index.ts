// Insight email alerts: tells the founder by email when something in Insight
// needs a look, so nobody has to keep the site open.
//
// Sends to hello@budgetwiseglobal.com (fixed here on purpose), with everyone
// who can sign in to Insight in CC once ops_state.alerts_team is on:
//   * a new Maintenance problem (one email per problem; repeats of the same
//     error are already grouped into one problem by ops_save_problem), and
//     one more if a fixed problem comes back
//   * each new feedback message
//   * every 10 counted users (same count as Insight: no kid logins, no staff)
//   * a daily summary at 08:00 South Africa time
//
// Run by the 'insight-alerts' cron job every 10 minutes once switched on
// (ops_state.alerts_since not null). POST {"mode":"test"} sends one sample of
// each email marked [TEST], whether or not alerts are on ({"only":"users"} etc.
// for one). Insight staff are CC'd when ops_state.alerts_team is on, and always
// in tests.
//
// Flood guard: at most DAILY_CAP problem + feedback emails per South Africa
// day. The rest are recorded as 'capped' and listed in the next daily
// summary instead. The free Resend plan allows 100 emails a day and the
// app's sign-up emails share that allowance.
//
// Secrets: RESEND_ALERTS_KEY (Resend key with sending access, added by the
// founder), CRON_INVOKE_SECRET (existing), SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY (built in).

import { createClient } from '@supabase/supabase-js';

const TO = 'hello@budgetwiseglobal.com';
const FROM = 'BudgetWise Insight <alerts@budgetwiseglobal.com>';
const INSIGHT_URL = 'https://insight.budgetwiseglobal.com';
const DAILY_CAP = 20;
const SUMMARY_HOUR = 8; // South Africa time
const MAX_PER_RUN = 10; // keeps one run well inside the 30 s call limit
const TZ = 'Africa/Johannesburg';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const CRON_SECRET = Deno.env.get('CRON_INVOKE_SECRET') ?? '';
const RESEND_KEY = Deno.env.get('RESEND_ALERTS_KEY') ?? '';

// Copied in on every alert when ops_state.alerts_team is on (always in tests):
// everyone who can sign in to Insight. Set at the start of each request.
let CC: string[] = [];

async function teamCc(): Promise<string[]> {
  const { data, error } = await sb.rpc('ops_alert_recipients');
  if (error) throw error;
  return ((data ?? []) as string[]).filter((e) => e && e.toLowerCase() !== TO);
}

interface Problem {
  id: number;
  fingerprint: string;
  kind: string;
  source: string;
  title: string;
  detail: string | null;
  page: string | null;
  app_version: string | null;
  device: string | null;
  count: number;
  users_affected: number;
  first_seen: string;
  last_seen: string;
  status: string;
  status_note: string | null;
  came_back: number;
}

interface Feedback {
  id: number;
  kind: string;
  rating: number | null;
  message: string | null;
  page: string | null;
  app_version: string | null;
  device: string | null;
  created_at: string;
}

interface Mail {
  ref: string;
  kind: 'problem' | 'feedback' | 'users' | 'summary' | 'test';
  subject: string;
  html: string;
  text: string;
}

class StopRun extends Error {}

// ------------------------------------------------------------------ helpers

const esc = (s: unknown) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function saTime(iso: string | Date): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(iso));
}

function saParts(now = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hour12: false,
    })
      .formatToParts(now)
      .map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24 };
}

/** Midnight South Africa time (UTC+2, no daylight saving) for a SA date. */
function saMidnightUtc(date: string): string {
  return new Date(`${date}T00:00:00+02:00`).toISOString();
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function page(title: string, rows: [string, unknown][], extra = ''): string {
  const tr = rows
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .map(
      ([k, v]) =>
        `<tr><td style="padding:4px 12px 4px 0;color:#666;vertical-align:top;white-space:nowrap">${esc(k)}</td>` +
        `<td style="padding:4px 0">${esc(v)}</td></tr>`,
    )
    .join('');
  return (
    `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#111;max-width:640px">` +
    `<h2 style="font-size:18px;margin:0 0 12px">${esc(title)}</h2>` +
    `<table style="border-collapse:collapse">${tr}</table>${extra}` +
    `<p style="margin-top:20px"><a href="${INSIGHT_URL}">Open Insight</a></p>` +
    `<p style="color:#999;font-size:12px">Sent by BudgetWise Insight alerts.</p></div>`
  );
}

function plain(title: string, rows: [string, unknown][], extra = ''): string {
  const lines = rows
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .map(([k, v]) => `${k}: ${v}`);
  return `${title}\n\n${lines.join('\n')}${extra ? `\n\n${extra}` : ''}\n\nOpen Insight: ${INSIGHT_URL}\n`;
}

const pre = (label: string, body: string | null) =>
  body
    ? `<p style="margin:16px 0 4px;color:#666">${esc(label)}</p>` +
      `<pre style="white-space:pre-wrap;background:#f4f4f4;padding:10px;border-radius:6px;font-size:12px">${esc(body)}</pre>`
    : '';

// ------------------------------------------------------------------ emails

function problemMail(p: Problem, ref: string, test = false): Mail {
  const back = p.came_back > 0;
  const what =
    p.kind === 'report' ? 'Problem reported by a user' : back ? 'Issue came back' : 'New issue';
  const subject = `${test ? '[TEST] ' : ''}[BudgetWise] ${what}: ${p.title.slice(0, 90)}`;
  const rows: [string, unknown][] = [
    ['Issue number', `#${p.id}`],
    ['What', p.title],
    ['Type', `${p.kind} from ${p.source}`],
    ['Where', p.page],
    ['Times seen', p.count],
    ['People affected', p.users_affected || null],
    ['First seen', saTime(p.first_seen)],
    ['Last seen', saTime(p.last_seen)],
    ['Status in Insight', p.status],
    ['Came back after a fix', p.came_back ? `${p.came_back} time(s)` : null],
    ['Last note', p.status_note],
    ['App version', p.app_version],
    ['Device', p.device],
  ];
  const forClaude =
    `For a fix: problem id ${p.id}, fingerprint ${p.fingerprint}. ` +
    `Full record: table public.ops_problems in Supabase project trkdlwukjyupvvcyzebf.`;
  return {
    ref,
    kind: test ? 'test' : 'problem',
    subject,
    html: page(what, rows, pre('Error details', p.detail) + `<p style="color:#666;font-size:12px">${esc(forClaude)}</p>`),
    text: plain(what, rows, `${p.detail ? `Error details:\n${p.detail}\n\n` : ''}${forClaude}`),
  };
}

function feedbackMail(f: Feedback, ref: string, test = false): Mail {
  const kind = { idea: 'Idea', praise: 'Praise', other: 'Other' }[f.kind] ?? f.kind;
  const subject = `${test ? '[TEST] ' : ''}[BudgetWise] New feedback (${kind})${f.rating ? `, ${f.rating} of 5` : ''}`;
  const rows: [string, unknown][] = [
    ['Feedback number', `#${f.id}`],
    ['Type', kind],
    ['Rating', f.rating ? `${f.rating} of 5` : null],
    ['Screen', f.page],
    ['Sent', saTime(f.created_at)],
    ['App version', f.app_version],
    ['Device', f.device],
  ];
  return {
    ref,
    kind: test ? 'test' : 'feedback',
    subject,
    html: page('New feedback', rows, pre('Message', f.message)),
    text: plain('New feedback', rows, f.message ? `Message:\n${f.message}` : ''),
  };
}

async function countedUsers(): Promise<{ total: number; rows: { created_at: string; country: string; mode: string; is_pro: boolean }[] }> {
  const { data, error } = await sb.rpc('insight_counted_users');
  if (error) throw error;
  const rows = (data ?? []) as { created_at: string; country: string; mode: string; is_pro: boolean }[];
  return { total: rows.length, rows };
}

function tally(list: string[]): string {
  const m = new Map<string, number>();
  for (const x of list) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ');
}

function usersMail(milestone: number, u: Awaited<ReturnType<typeof countedUsers>>, ref: string, test = false): Mail {
  const weekAgo = Date.now() - 7 * 86_400_000;
  const rows: [string, unknown][] = [
    ['Users now', u.total],
    ['Joined in the last 7 days', u.rows.filter((r) => new Date(r.created_at).getTime() >= weekAgo).length],
    ['Pro', u.rows.filter((r) => r.is_pro).length],
    ['By country', tally(u.rows.map((r) => r.country))],
    ['By mode', tally(u.rows.map((r) => r.mode))],
  ];
  const title = `BudgetWise has reached ${milestone} users`;
  return {
    ref,
    kind: test ? 'test' : 'users',
    subject: `${test ? '[TEST] ' : ''}[BudgetWise] ${milestone} users`,
    html: page(title, rows, '<p style="color:#666;font-size:12px">Counted the same way as Insight: kid logins and staff accounts are left out.</p>'),
    text: plain(title, rows, 'Counted the same way as Insight: kid logins and staff accounts are left out.'),
  };
}

async function summaryMail(saDate: string, ref: string, test = false): Promise<Mail> {
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const u = await countedUsers();
  const newUsers = u.rows.filter((r) => r.created_at >= since).length;

  const { data: open } = await sb
    .from('ops_problems')
    .select('id, title, count, status, last_seen')
    .in('status', ['new', 'fixing'])
    .order('last_seen', { ascending: false })
    .limit(15);
  const { count: newProblems } = await sb
    .from('ops_problems')
    .select('id', { count: 'exact', head: true })
    .gte('first_seen', since);
  const { data: fb } = await sb
    .from('ops_feedback')
    .select('id, kind, rating, message')
    .gte('created_at', since)
    .order('id');
  const { data: capped } = await sb
    .from('ops_alerts')
    .select('subject')
    .eq('status', 'capped')
    .gte('created_at', since);
  const { data: failed } = await sb
    .from('ops_alerts')
    .select('subject')
    .eq('status', 'failed')
    .gte('created_at', since);

  const rows: [string, unknown][] = [
    ['Users now', u.total],
    ['New users (last 24 hours)', newUsers],
    ['New issues (last 24 hours)', newProblems ?? 0],
    ['Open issues', (open ?? []).length],
    ['New feedback (last 24 hours)', (fb ?? []).length],
    ['Alerts held back (daily limit)', (capped ?? []).length || null],
    ['Alerts that failed to send', (failed ?? []).length || null],
  ];

  const list = (label: string, items: string[]) =>
    items.length
      ? `<p style="margin:16px 0 4px;color:#666">${esc(label)}</p><ul style="margin:0;padding-left:18px">` +
        items.map((i) => `<li>${esc(i)}</li>`).join('') +
        '</ul>'
      : '';
  const openItems = (open ?? []).map(
    (p) => `#${p.id} ${p.title} (seen ${p.count} times, ${p.status}, last ${saTime(p.last_seen)})`,
  );
  const fbItems = (fb ?? []).map(
    (f) => `#${f.id} ${f.kind}${f.rating ? `, ${f.rating} of 5` : ''}: ${(f.message ?? '').slice(0, 160)}`,
  );
  const cappedItems = (capped ?? []).map((c) => String(c.subject ?? ''));

  const extraHtml =
    list('Open issues', openItems) + list('Feedback', fbItems) + list('Not emailed because of the daily limit', cappedItems);
  const extraText = [
    openItems.length ? `Open issues:\n- ${openItems.join('\n- ')}` : '',
    fbItems.length ? `Feedback:\n- ${fbItems.join('\n- ')}` : '',
    cappedItems.length ? `Not emailed because of the daily limit:\n- ${cappedItems.join('\n- ')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const nice = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(
    new Date(`${saDate}T12:00:00Z`),
  );
  const title = `Daily summary, ${nice}`;
  return {
    ref,
    kind: test ? 'test' : 'summary',
    subject: `${test ? '[TEST] ' : ''}[BudgetWise] ${title}`,
    html: page(title, rows, extraHtml),
    text: plain(title, rows, extraText),
  };
}

// ------------------------------------------------------------------ sending

/** Claims the ref, sends, records the result. Returns false if already done. */
async function deliver(mail: Mail, capped = false): Promise<'sent' | 'skipped' | 'capped'> {
  const { data: claimed, error } = await sb
    .from('ops_alerts')
    .upsert(
      { ref: mail.ref, kind: mail.kind, subject: mail.subject, status: capped ? 'capped' : 'sending' },
      { onConflict: 'ref', ignoreDuplicates: true },
    )
    .select('id');
  if (error) throw error;
  if (!claimed || claimed.length === 0) return 'skipped';
  if (capped) return 'capped';

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: FROM,
      to: [TO],
      ...(CC.length ? { cc: CC } : {}),
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
    }),
  });
  if (res.ok) {
    await sb.from('ops_alerts').update({ status: 'sent', sent_at: new Date().toISOString() }).eq('ref', mail.ref);
    await sleep(600); // Resend allows a few requests a second
    return 'sent';
  }
  const body = (await res.text()).slice(0, 300);
  // Give the claim back so the next run tries again.
  await sb.from('ops_alerts').delete().eq('ref', mail.ref);
  // A bad key, a used-up allowance or Resend being down: stop this run.
  throw new StopRun(`Resend refused (${res.status}): ${body}`);
}

// ------------------------------------------------------------------ runs

async function runTest(only?: string) {
  CC = await teamCc();
  const stamp = new Date().toISOString();
  const { data: latest } = await sb.from('ops_problems').select('*').order('last_seen', { ascending: false }).limit(1);
  const sampleProblem: Problem =
    (latest?.[0] as Problem | undefined) ?? {
      id: 0, fingerprint: 'test', kind: 'error', source: 'app', title: 'Sample error', detail: 'Sample detail',
      page: '/dashboard', app_version: null, device: null, count: 1, users_affected: 1,
      first_seen: stamp, last_seen: stamp, status: 'new', status_note: null, came_back: 0,
    };
  const sampleFeedback: Feedback = {
    id: 0, kind: 'idea', rating: 4, message: 'This is a test feedback message. No user sent it.',
    page: '/dashboard/help', app_version: null, device: null, created_at: stamp,
  };
  const u = await countedUsers();
  const mails = [
    problemMail(sampleProblem, `test:problem:${stamp}`, true),
    feedbackMail(sampleFeedback, `test:feedback:${stamp}`, true),
    usersMail(Math.max(10, Math.floor(u.total / 10) * 10), u, `test:users:${stamp}`, true),
    await summaryMail(saParts().date, `test:summary:${stamp}`, true),
  ];
  const out: string[] = [];
  for (const m of mails) {
    if (only && !m.ref.startsWith(`test:${only}:`)) continue;
    out.push(`${m.subject}: ${await deliver(m)}`);
  }
  return { mode: 'test', to: TO, cc: CC, results: out };
}

async function runAlerts() {
  const { data: st, error } = await sb.from('ops_state').select('alerts_since, alerts_team').eq('id', 1).single();
  if (error) throw error;
  if (!st?.alerts_since) return { off: true };
  CC = st.alerts_team ? await teamCc() : [];
  const since: string = st.alerts_since;

  const today = saParts();
  const { count: usedToday } = await sb
    .from('ops_alerts')
    .select('id', { count: 'exact', head: true })
    .in('kind', ['problem', 'feedback'])
    .in('status', ['sent', 'sending'])
    .gte('created_at', saMidnightUtc(today.date));
  let budget = DAILY_CAP - (usedToday ?? 0);
  let sentThisRun = 0;
  const result = { sent: 0, capped: 0, skipped: 0 };
  const note = (r: 'sent' | 'skipped' | 'capped') => {
    result[r]++;
    if (r === 'sent') sentThisRun++;
  };

  // 1. Problems: new since alerts were switched on, or came back since then.
  const { data: problems, error: pErr } = await sb
    .from('ops_problems')
    .select('*')
    .or(`and(came_back.eq.0,first_seen.gte.${since}),and(came_back.gt.0,status_changed_at.gte.${since})`)
    .order('id');
  if (pErr) throw pErr;
  for (const p of (problems ?? []) as Problem[]) {
    if (sentThisRun >= MAX_PER_RUN) break;
    const ref = `p:${p.id}:${p.came_back}`;
    const r = await deliver(problemMail(p, ref), budget <= 0);
    if (r === 'sent') budget--;
    note(r);
  }

  // 2. Feedback.
  const { data: feedback, error: fErr } = await sb
    .from('ops_feedback')
    .select('id, kind, rating, message, page, app_version, device, created_at')
    .gte('created_at', since)
    .order('id');
  if (fErr) throw fErr;
  for (const f of (feedback ?? []) as Feedback[]) {
    if (sentThisRun >= MAX_PER_RUN) break;
    const r = await deliver(feedbackMail(f, `f:${f.id}`), budget <= 0);
    if (r === 'sent') budget--;
    note(r);
  }

  // 3. Every 10 users. Milestones already reached when alerts were switched
  //    on are stored as 'baseline', so only new ones are emailed.
  const u = await countedUsers();
  const milestone = Math.floor(u.total / 10) * 10;
  if (milestone >= 10) note(await deliver(usersMail(milestone, u, `u:${milestone}`)));

  // 4. Daily summary from 08:00 South Africa time, once a day.
  if (today.hour >= SUMMARY_HOUR) note(await deliver(await summaryMail(today.date, `s:${today.date}`)));

  await sb.rpc('ops_alerts_cleanup');
  return result;
}

Deno.serve(async (req) => {
  if (!CRON_SECRET || req.headers.get('x-cron-secret') !== CRON_SECRET) {
    return new Response('forbidden', { status: 403 });
  }
  if (!RESEND_KEY) return new Response('RESEND_ALERTS_KEY is not set', { status: 500 });
  let mode = 'run';
  let only: string | undefined;
  try {
    const body = await req.json();
    if (body?.mode === 'test') mode = 'test';
    if (typeof body?.only === 'string') only = body.only;
  } catch {
    // empty body = normal run
  }
  try {
    return Response.json(mode === 'test' ? await runTest(only) : await runAlerts());
  } catch (e) {
    const msg = e instanceof StopRun ? e.message : `run failed: ${String((e as Error)?.message ?? e)}`;
    console.error('[insight-alerts]', msg);
    return new Response(msg, { status: 500 });
  }
});

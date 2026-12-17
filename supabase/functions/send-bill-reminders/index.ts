// Bill reminders: phone (web push) alerts before a bill is due.
//
// Run by pg_cron a few times each morning (see
// 20261217170000_bill_reminders_cron.sql). Each run works out, for every
// person with push turned on, which bills need a reminder today (see
// plan.ts), and sends each one at most once: bill_reminder_log holds a row
// per bill, due date and kind, claimed before sending. A later run the same
// day only retries what failed to send.
//
// Same shape as send-expense-review-push: service-role client, VAPID keys
// and CRON_INVOKE_SECRET from the existing function secrets (no new ones),
// deployed with --no-verify-jwt because the only caller is the cron helper.

import { createClient } from '@supabase/supabase-js';
import webpush from 'web-push';
import { planReminders, todayInSA, iso, type PlanBill, type PlanExpense, type Reminder } from './plan.ts';

webpush.setVapidDetails(
  Deno.env.get('VAPID_SUBJECT')!,
  Deno.env.get('VAPID_PUBLIC_KEY')!,
  Deno.env.get('VAPID_PRIVATE_KEY')!,
);

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const CRON_SECRET = Deno.env.get('CRON_INVOKE_SECRET')!;
const PAGE = 1000;
const CHUNK = 100; // user ids per .in() query

interface Sub {
  id: string;
  user_id: string;
  endpoint: string | null;
  p256dh: string | null;
  auth: string | null;
}

interface SettingsRow {
  user_id: string;
  payday_day: number | null;
  bill_reminder_days: number | null;
  currency: string | null;
  fam_currency: string | null;
  biz_currency: string | null;
}

async function all<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
}

function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

Deno.serve(async (req) => {
  if (!CRON_SECRET || req.headers.get('x-cron-secret') !== CRON_SECRET) {
    return new Response('forbidden', { status: 403 });
  }

  try {
    const today = todayInSA();
    const since = iso(new Date(today.getTime() - 45 * 86_400_000));

    // 1. Only people with push turned on can get a reminder.
    const subs = await all<Sub>((a, b) =>
      sb
        .from('push_subscriptions')
        .select('id, user_id, endpoint, p256dh, auth')
        .eq('platform', 'webpush')
        .not('endpoint', 'is', null)
        .order('id')
        .range(a, b),
    );
    const subsByUser = new Map<string, Sub[]>();
    for (const s of subs) {
      if (!s.endpoint || !s.p256dh || !s.auth) continue;
      const list = subsByUser.get(s.user_id) ?? [];
      list.push(s);
      subsByUser.set(s.user_id, list);
    }
    const userIds = [...subsByUser.keys()];
    if (userIds.length === 0) return Response.json({ users: 0, planned: 0, sent: 0 });

    // 2. Their bills, settings and recent expenses.
    const bills: PlanBill[] = [];
    const settings = new Map<string, SettingsRow>();
    const expensesByUser = new Map<string, PlanExpense[]>();
    for (const ids of chunks(userIds, CHUNK)) {
      bills.push(
        ...(await all<PlanBill>((a, b) =>
          sb
            .from('bills')
            .select('id, user_id, account_mode, name, amount, due_day, last_paid_month')
            .in('user_id', ids)
            .order('id')
            .range(a, b),
        )),
      );
      const rows = await all<SettingsRow>((a, b) =>
        sb
          .from('user_settings')
          .select('user_id, payday_day, bill_reminder_days, currency, fam_currency, biz_currency')
          .in('user_id', ids)
          .order('user_id')
          .range(a, b),
      );
      for (const r of rows) settings.set(r.user_id, r);
      const exps = await all<PlanExpense & { user_id: string }>((a, b) =>
        sb
          .from('expenses')
          .select('user_id, account_mode, description, date')
          .in('user_id', ids)
          .gte('date', since)
          .order('id')
          .range(a, b),
      );
      for (const e of exps) {
        const list = expensesByUser.get(e.user_id) ?? [];
        list.push(e);
        expensesByUser.set(e.user_id, list);
      }
    }

    // 3. Work out today's reminders, person by person and mode by mode.
    const reminders: Reminder[] = [];
    const billsByUser = new Map<string, PlanBill[]>();
    for (const b of bills) {
      const list = billsByUser.get(b.user_id) ?? [];
      list.push(b);
      billsByUser.set(b.user_id, list);
    }
    for (const [userId, list] of billsByUser) {
      const st = settings.get(userId);
      for (const mode of ['personal', 'family', 'business']) {
        const modeBills = list.filter((b) => (b.account_mode || 'personal') === mode);
        if (modeBills.length === 0) continue;
        const currency =
          (mode === 'family' ? st?.fam_currency : mode === 'business' ? st?.biz_currency : null) || st?.currency || 'ZAR';
        reminders.push(
          ...planReminders(
            today,
            modeBills,
            { paydayDay: st?.payday_day ?? null, reminderDays: st?.bill_reminder_days ?? 2, currency },
            expensesByUser.get(userId) ?? [],
          ),
        );
      }
    }

    // 4. Send each one once. Claim the log row first, so two runs at the
    //    same moment can't both send it; give the claim back if nothing
    //    went out, so a later run today tries again.
    let sent = 0;
    let skipped = 0;
    let failed = 0;
    let gone = 0;
    for (const r of reminders) {
      const { data: claimed, error: claimErr } = await sb
        .from('bill_reminder_log')
        .upsert(
          { bill_id: r.billId, user_id: r.userId, due_date: r.dueDate, kind: r.kind },
          { onConflict: 'bill_id,due_date,kind', ignoreDuplicates: true },
        )
        .select('bill_id');
      if (claimErr) {
        console.error('[send-bill-reminders] log claim failed', claimErr.message);
        failed++;
        continue;
      }
      if (!claimed || claimed.length === 0) {
        skipped++; // already sent earlier
        continue;
      }
      let any = false;
      for (const s of subsByUser.get(r.userId) ?? []) {
        try {
          await webpush.sendNotification(
            { endpoint: s.endpoint!, keys: { p256dh: s.p256dh!, auth: s.auth! } },
            JSON.stringify({ title: r.title, body: r.body, url: '/dashboard/bills', tag: r.tag }),
          );
          any = true;
          sent++;
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) {
            const { error } = await sb.from('push_subscriptions').delete().eq('id', s.id);
            if (error) console.error('[send-bill-reminders] could not prune dead subscription', s.id, error.message);
            gone++;
          } else {
            console.warn('[send-bill-reminders] push failed', { sub: s.id, code, error: String(e) });
            failed++;
          }
        }
      }
      if (!any) {
        await sb
          .from('bill_reminder_log')
          .delete()
          .match({ bill_id: r.billId, due_date: r.dueDate, kind: r.kind });
      }
    }

    // 5. Keep the log small: nothing older than 90 days is needed.
    await sb
      .from('bill_reminder_log')
      .delete()
      .lt('sent_at', new Date(Date.now() - 90 * 86_400_000).toISOString());

    return Response.json({ users: userIds.length, planned: reminders.length, sent, skipped, failed, gone });
  } catch (e) {
    console.error('[send-bill-reminders] run failed', e);
    return new Response('run failed', { status: 500 });
  }
});

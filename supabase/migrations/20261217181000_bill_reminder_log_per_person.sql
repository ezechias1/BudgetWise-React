-- ============================================================
-- Bill reminders to every household member.
--
-- Applied 17 Dec 2026 with the owner's yes ("Yes, go ahead").
--
-- Family bills now alert every approved member of the household, each on
-- their own 1, 2 or 3 day setting. The sent list was keyed per bill, so the
-- first partner's alert would have blocked the second partner's. It is now
-- keyed per bill AND person. The table only holds a few days of rows and
-- nothing else reads it.
-- ============================================================

alter table bill_reminder_log drop constraint if exists bill_reminder_log_pkey;
alter table bill_reminder_log add primary key (bill_id, user_id, due_date, kind);

-- Keep RESET's exact XP reversal rows valid in the XP ledger.
-- upgrades_shop.sql replaced the earlier allowlist and accidentally removed this event type.
begin;

alter table public.kfics_xp_ledger
  drop constraint if exists kfics_xp_ledger_event_type_check;

alter table public.kfics_xp_ledger
  add constraint kfics_xp_ledger_event_type_check
  check (event_type in (
    'book_publish',
    'chapter_publish',
    'overwrite_adjust',
    'owner_adjust',
    'admin_adjust',
    'xp_purchase',
    'overwrite_adjust_reversal'
  ));

commit;

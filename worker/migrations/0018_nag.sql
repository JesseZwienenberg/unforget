-- Keep reminding: a reminder that comes back every 10 minutes until it is ticked off.
-- `nag` is the switch on the item, `nagged_at` the last time it came back (the first time is
-- notified_at). Off by default, so the previous Worker and older app versions keep working
-- against this database.
ALTER TABLE items ADD COLUMN nag INTEGER NOT NULL DEFAULT 0;
ALTER TABLE items ADD COLUMN nagged_at TEXT;

-- The cron asks every minute which ones are due again. Holds only those that are open and have
-- gone off (see 0016 for why; NAG_DUE in src/reminders.ts has the same conditions).
CREATE INDEX items_to_nag ON items (nagged_at)
  WHERE nag = 1 AND status = 'open' AND deleted_at IS NULL AND notified_at IS NOT NULL;

UPDATE meta SET value = 'nag1' WHERE key = 'schema';

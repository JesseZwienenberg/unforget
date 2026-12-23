-- Repeat: a reminder that moves to its next time when it is ticked off. `repeat` holds the rule
-- ("daily@08:00", "weekly:2@20:00", "monthly:15@09:00"; shared/src/repeat.ts), `last_done_at`
-- the last time it was ticked off. Both empty for everything there is, so the previous Worker
-- and older app versions keep working against this database.
ALTER TABLE items ADD COLUMN repeat TEXT;
ALTER TABLE items ADD COLUMN last_done_at TEXT;

-- The cron looks at the repeating items every minute: this holds only those (see 0016 for why).
CREATE INDEX items_repeating ON items (remind_at)
  WHERE repeat IS NOT NULL AND deleted_at IS NULL AND status != 'archived';

UPDATE meta SET value = 'repeat1' WHERE key = 'schema';

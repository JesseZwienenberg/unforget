-- Private items: shown under a cover title, so someone glancing at the screen can't read
-- them. Every column is nullable or has a default, so the previous Worker and older app
-- versions keep working against this database.
-- 1 = private. Set by the private prefix ("x …", "xw …") or by Jesse on the device.
ALTER TABLE items ADD COLUMN private INTEGER NOT NULL DEFAULT 0;
-- The cover title the model made ("Afspraak opvolgen"). Server-owned: devices only read it.
ALTER TABLE items ADD COLUMN cover TEXT;
-- A cover title Jesse typed himself. His, not the model's: while it is set, none is made.
ALTER TABLE items ADD COLUMN own_cover TEXT;
-- Bookkeeping for making the cover: attempts so far and when to try again.
ALTER TABLE items ADD COLUMN cover_tries INTEGER NOT NULL DEFAULT 0;
ALTER TABLE items ADD COLUMN cover_next_at TEXT;

UPDATE meta SET value = 'private1' WHERE key = 'schema';

-- Long thoughts get a short title made by the model ("Presentatie bij de klant").
-- Server-owned: devices only read it. All three columns are nullable or have a
-- default, so the previous Worker and older app versions keep working.
ALTER TABLE items ADD COLUMN headline TEXT;
-- Bookkeeping for making it: attempts so far and when to try again.
ALTER TABLE items ADD COLUMN headline_tries INTEGER NOT NULL DEFAULT 0;
ALTER TABLE items ADD COLUMN headline_next_at TEXT;

UPDATE meta SET value = 'headlines1' WHERE key = 'schema';

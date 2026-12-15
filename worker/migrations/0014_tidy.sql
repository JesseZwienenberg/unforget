-- Long recordings are tidied up: misheard words put right, sentences and paragraphs made.
-- Every column is nullable or has a default, so the previous Worker and older app versions
-- keep working against this database.
-- The tidied text of an item whose title is what was heard, word for word. Server-owned:
-- devices only read it, and show it instead of the title. Cleared when the title changes.
ALTER TABLE items ADD COLUMN tidied TEXT;

-- 1 = this capture still has to be tidied. Set when a long spoken capture comes in. 0 for every
-- capture from before this column, so those stay as they are.
ALTER TABLE captures ADD COLUMN tidy INTEGER NOT NULL DEFAULT 0;
-- Bookkeeping: attempts so far and when to try again.
ALTER TABLE captures ADD COLUMN tidy_tries INTEGER NOT NULL DEFAULT 0;
ALTER TABLE captures ADD COLUMN tidy_next_at TEXT;
-- The cron looks every minute: only at the captures that wait.
CREATE INDEX captures_to_tidy ON captures (tidy_next_at) WHERE tidy = 1;

-- These calls go to another model with another price: counted apart, their cost in dollars.
ALTER TABLE llm_usage ADD COLUMN tidy_calls INTEGER NOT NULL DEFAULT 0;
ALTER TABLE llm_usage ADD COLUMN tidy_usd REAL NOT NULL DEFAULT 0;

UPDATE meta SET value = 'tidy1' WHERE key = 'schema';

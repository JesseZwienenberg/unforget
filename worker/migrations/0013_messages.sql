-- A WhatsApp message made ready for a to-do like "Sanne appen of ze mee wil rijden": the
-- words Jesse would send. Every column is nullable or has a default, so the previous Worker
-- and older app versions keep working against this database.
-- The message the model wrote ("Wil je mee rijden?"). Server-owned: devices only read it.
ALTER TABLE items ADD COLUMN message TEXT;
-- Bookkeeping for making it: attempts so far and when to try again.
ALTER TABLE items ADD COLUMN message_tries INTEGER NOT NULL DEFAULT 0;
ALTER TABLE items ADD COLUMN message_next_at TEXT;

UPDATE meta SET value = 'messages1' WHERE key = 'schema';

-- Starred items: shown on top of their tab and on Home until ticked off, and they
-- never fade. Off by default, so the previous Worker and older app versions keep
-- working against this database.
ALTER TABLE items ADD COLUMN starred INTEGER NOT NULL DEFAULT 0;

UPDATE meta SET value = 'starred1' WHERE key = 'schema';

-- Thoughts: a thought belongs to a topic ("Anouk", "Padel"). Nullable, so the
-- previous Worker and older app versions keep working against this database.
ALTER TABLE items ADD COLUMN topic TEXT;

UPDATE meta SET value = 'thoughts1' WHERE key = 'schema';

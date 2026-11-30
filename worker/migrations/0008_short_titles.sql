-- A short title Jesse typed himself for a thought. His, not the model's: devices
-- write it, the server keeps it as sent, and no title is asked from the model while
-- it is set. Nullable, so the previous Worker and older app versions keep working.
ALTER TABLE items ADD COLUMN short_title TEXT;

UPDATE meta SET value = 'shorttitles1' WHERE key = 'schema';

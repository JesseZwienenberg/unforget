-- The cron looks every minute for items that still need a short title, a cover title or a
-- WhatsApp message. Without an index each of those three searches reads the whole items table,
-- and D1's free plan allows 5 million rows a day: used up at about 1,150 items. Each index here
-- holds only the items that still wait: none, or a few. Nothing in the items changes, and the
-- previous Worker works with these indexes too.
--
-- SQLite uses such an index only for a search that asks the same thing, word for word. So the
-- conditions (and the numbers 10 and 5) are the same as in the searches in headline/apply.ts,
-- cover/apply.ts and message/apply.ts. Changing one there needs a new index: the test
-- cron-reads.test.ts fails when a search no longer fits its index.
CREATE INDEX items_to_title ON items (created_at)
  WHERE list IN ('thoughts', 'personal', 'work') AND deleted_at IS NULL AND headline IS NULL AND short_title IS NULL AND headline_tries < 5
    AND (length(title) - length(replace(title, ' ', ''))) + (length(title) - length(replace(title, char(10), ''))) >= 10;

CREATE INDEX items_to_cover ON items (created_at)
  WHERE private = 1 AND list IN ('work', 'personal', 'groceries', 'thoughts') AND deleted_at IS NULL
    AND cover IS NULL AND own_cover IS NULL AND cover_tries < 5;

CREATE INDEX items_to_message ON items (created_at)
  WHERE private = 0 AND list IN ('personal', 'work') AND status = 'open' AND deleted_at IS NULL
    AND message IS NULL AND message_tries < 5 AND lower(title) LIKE '%app%';

UPDATE meta SET value = 'waiting1' WHERE key = 'schema';

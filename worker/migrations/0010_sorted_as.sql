-- What the sorter decided for an item: its list and, for a thought, its topic. Kept
-- unchanged when Jesse later edits the item, so a fix (a different list or topic)
-- can be recognised and learned from. NULL: the sorter did not write this item.
ALTER TABLE items ADD COLUMN sorted_list TEXT;
ALTER TABLE items ADD COLUMN sorted_topic TEXT;

UPDATE meta SET value = 'sortedas1' WHERE key = 'schema';

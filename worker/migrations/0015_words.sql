-- Learning words from what Jesse puts right by hand ("Vattenval" becomes "Vattenfall").
-- What the app had made of an item's text, kept when he changes that text: the difference
-- between the two is what he put right. Null while the text is the app's own. Nullable, so the
-- previous Worker keeps working against this database.
ALTER TABLE items ADD COLUMN edited_from TEXT;

UPDATE meta SET value = 'words1' WHERE key = 'schema';

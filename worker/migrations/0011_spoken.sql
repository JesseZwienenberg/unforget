-- 1 when Jesse said the capture out loud (the app's mic): the sorter then also puts right
-- words the speech recognition misheard. 0 for typed and shared captures, and for every
-- capture from before this column.
ALTER TABLE captures ADD COLUMN spoken INTEGER NOT NULL DEFAULT 0;

UPDATE meta SET value = 'spoken1' WHERE key = 'schema';

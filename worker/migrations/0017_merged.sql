-- A grocery that was already on the list is merged: its quantity goes up and no new row is made.
-- Undo on the phone removes the capture, but used to leave that quantity raised. Each capture now
-- keeps which lines it raised and by how much (JSON: [{"id": "...", "amount": 1}]), so an undone
-- capture lowers them again. A new nullable column: the previous Worker ignores it.
ALTER TABLE captures ADD COLUMN merged TEXT;

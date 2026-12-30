-- 30 Dec (owner's mockup): a status "like" can be an emoji reaction (😍 😂 😮 …). NULL = the classic heart.
-- The author's "Viewed by" list shows each person's reaction next to when they viewed it.
ALTER TABLE status_like ADD COLUMN emoji VARCHAR(32);

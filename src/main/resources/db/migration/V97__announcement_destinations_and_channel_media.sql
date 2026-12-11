-- 11 Dec, announcements phase 1 (Admin Console redesign): an announcement chooses where it goes (Channel, Chat,
-- Status - any combination), may have a title, and its image/video goes to every chosen destination, the official
-- Channel included. Channel posts so far could only carry an inline photo (image_data, ≤5 MB, no video); the
-- official account's post instead carries a public https link (same S3/CloudFront object as its Chat and Status),
-- which the apps honour only for the official account (officialAccount.ts / OfficialMediaStore).
ALTER TABLE channel_post ADD COLUMN media_url  VARCHAR(1000);
ALTER TABLE channel_post ADD COLUMN media_type VARCHAR(10);

ALTER TABLE official_announcement ALTER COLUMN channel_post_id DROP NOT NULL;
ALTER TABLE official_announcement ALTER COLUMN status_id DROP NOT NULL;
ALTER TABLE official_announcement ADD COLUMN title         VARCHAR(120);
ALTER TABLE official_announcement ADD COLUMN destinations  VARCHAR(40) NOT NULL DEFAULT 'CHANNEL,CHAT,STATUS';
ALTER TABLE official_announcement ADD COLUMN audience_size INT;          -- active users when it was posted
ALTER TABLE official_announcement ADD COLUMN chat_sent     INT;          -- chat copies delivered by AnnouncementChatFanOut
ALTER TABLE official_announcement ADD COLUMN chat_failed   INT;
ALTER TABLE official_announcement ADD COLUMN status_views  INT NOT NULL DEFAULT 0; -- kept after the 24 h status is gone

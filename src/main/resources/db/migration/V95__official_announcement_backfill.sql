-- Announcements posted before V94 existed never got an official_announcement row, so the console's
-- "Recent announcements" list was empty and they couldn't be deleted. Rebuild those rows from the two
-- legs AppAdminService.postAnnouncement always writes together, in one transaction, with the SAME
-- created_at: the channel_post on the official channel and the official account's status_post.
-- The row id reuses the channel post id (unique, stable, no uuid extension needed). Their chat copies
-- carry no announcementId, so deleteAnnouncement's retraction also matches by sentAt for these
-- (see messageStore.ts's official.retract handling).
INSERT INTO official_announcement (id, text, media_url, media_type, channel_post_id, status_id, posted_by, posted_at, deleted_at)
SELECT cp.id,
       cp.text,
       CASE WHEN sp.content_type IN ('image', 'video') THEN convert_from(sp.ciphertext, 'UTF8')::jsonb ->> 'mediaUrl' END,
       CASE WHEN sp.content_type IN ('image', 'video') THEN sp.content_type END,
       cp.id,
       sp.id,
       cp.author_id,
       cp.created_at,
       cp.deleted_at
  FROM channel_post cp
  JOIN status_post sp ON sp.author_id = cp.author_id AND sp.created_at = cp.created_at
 WHERE cp.channel_id = '00000000-0000-0000-0000-00000000ff1d'
   AND cp.author_id = '00000000-0000-0000-0000-00000000ff1c'
   AND NOT EXISTS (SELECT 1 FROM official_announcement oa WHERE oa.channel_post_id = cp.id);

-- Lets App Admin see, and delete, an announcement it already posted (AppAdminService.postAnnouncement /
-- deleteAnnouncement). Deleting pulls back all three legs: the channel_post and status_post rows get
-- soft-deleted the same way ordinary moderation already does (removeChannelPost/removeStatus), and the
-- direct chat message delivered to every user is retracted client-side via a new "official.retract"
-- plaintext control envelope keyed by this row's id (see AnnouncementChatFanOut, MessagingService,
-- and messageStore.ts's official.retract handling).
CREATE TABLE official_announcement (
    id              UUID PRIMARY KEY,
    text            TEXT NOT NULL,
    media_url       TEXT,
    media_type      TEXT,
    channel_post_id UUID NOT NULL,
    status_id       UUID NOT NULL,
    posted_by       UUID NOT NULL REFERENCES app_user(id),
    posted_at       TIMESTAMPTZ NOT NULL,
    deleted_at      TIMESTAMPTZ,
    deleted_by      UUID REFERENCES app_user(id)
);

CREATE INDEX idx_official_announcement_posted_at ON official_announcement (posted_at DESC);

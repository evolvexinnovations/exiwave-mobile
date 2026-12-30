-- 30 Dec (owner, WhatsApp "Channel admin invite"): a person becomes a channel admin only after accepting an invite.
-- Invites expire after 7 days. Ownership is handed to an existing admin (ChannelAdminInviteService.transferOwnership).
CREATE TABLE channel_admin_invite (
    id          UUID PRIMARY KEY,
    channel_id  UUID NOT NULL REFERENCES channel(id) ON DELETE CASCADE,
    invitee_id  UUID NOT NULL,
    inviter_id  UUID NOT NULL,
    status      VARCHAR(12) NOT NULL DEFAULT 'PENDING',
    created_at  TIMESTAMPTZ NOT NULL,
    expires_at  TIMESTAMPTZ NOT NULL,
    decided_at  TIMESTAMPTZ
);
CREATE INDEX ix_channel_admin_invite_invitee ON channel_admin_invite (invitee_id, status);
CREATE INDEX ix_channel_admin_invite_channel ON channel_admin_invite (channel_id, status);
CREATE UNIQUE INDEX ux_channel_admin_invite_pending ON channel_admin_invite (channel_id, invitee_id) WHERE status = 'PENDING';

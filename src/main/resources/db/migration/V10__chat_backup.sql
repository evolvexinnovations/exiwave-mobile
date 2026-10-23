-- Encrypted chat backups. Bytes are encrypted on the device with a key the server never sees;
-- the server only stores and returns them for the owning user.
CREATE TABLE chat_backup (
  user_id      uuid PRIMARY KEY,
  content_type varchar(100) NOT NULL,
  data         bytea NOT NULL,
  size_bytes   bigint NOT NULL,
  updated_at   timestamptz NOT NULL
);

CREATE TABLE chat_backup_media (
  user_id      uuid NOT NULL,
  media_id     varchar(128) NOT NULL,
  data         bytea NOT NULL,
  size_bytes   bigint NOT NULL,
  updated_at   timestamptz NOT NULL,
  PRIMARY KEY (user_id, media_id)
);

CREATE INDEX idx_chat_backup_media_user ON chat_backup_media (user_id);

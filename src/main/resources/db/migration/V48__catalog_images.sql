-- Product photos uploaded in the console (instead of pasting a link to someone else's site). The bytes live here and are
-- served publicly by id (product photos are meant to be seen by customers); the id is random, so they can't be listed.
CREATE TABLE catalog_image (
    id           uuid PRIMARY KEY,
    org_id       uuid         NOT NULL REFERENCES organization (id),
    content_type varchar(32)  NOT NULL,
    size_bytes   integer      NOT NULL,
    data         bytea        NOT NULL,
    created_by   uuid,
    created_at   timestamptz  NOT NULL
);
CREATE INDEX idx_catalog_image_org ON catalog_image (org_id);

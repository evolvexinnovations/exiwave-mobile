-- ExiWave Connect, Milestone 1: catalog of products, services and actions an organization offers in ExiWave.
-- Not an inventory or price authority: external systems stay authoritative (external_id links to them).
CREATE TABLE catalog_item (
    id               UUID PRIMARY KEY,
    org_id           UUID         NOT NULL REFERENCES organization (id),
    type             VARCHAR(16)  NOT NULL,               -- PRODUCT | SERVICE | SUPPORT | APPOINTMENT | INFO | LINK | WORKFLOW
    name             VARCHAR(120) NOT NULL,
    description      VARCHAR(1000) NOT NULL DEFAULT '',
    category         VARCHAR(60)  NOT NULL DEFAULT '',
    image_url        VARCHAR(500),
    display_order    INT          NOT NULL DEFAULT 0,
    availability     VARCHAR(16)  NOT NULL DEFAULT 'AVAILABLE',
    price_minor      BIGINT,
    currency         VARCHAR(3),
    external_id      VARCHAR(120),
    action_type      VARCHAR(16)  NOT NULL DEFAULT 'NONE',  -- NONE | OPEN_URL | START_WORKFLOW | SHOW_DETAILS
    url              VARCHAR(500),
    workflow_id      UUID REFERENCES workflow (id),
    service_id       UUID REFERENCES service_definition (id),
    localized        TEXT         NOT NULL DEFAULT '{}',   -- {"te": {"name": "...", "description": "..."}, ...}
    status           VARCHAR(16)  NOT NULL,                -- DRAFT | PUBLISHED | HIDDEN
    created_by       UUID,
    created_at       TIMESTAMPTZ  NOT NULL,
    updated_at       TIMESTAMPTZ  NOT NULL,
    version          BIGINT       NOT NULL DEFAULT 0,
    CONSTRAINT chk_catalog_price CHECK (price_minor IS NULL OR price_minor >= 0),
    CONSTRAINT chk_catalog_currency CHECK (currency IS NULL OR currency ~ '^[A-Z]{3}$'),
    CONSTRAINT chk_catalog_price_currency CHECK ((price_minor IS NULL) = (currency IS NULL))
);
CREATE INDEX idx_catalog_item_org ON catalog_item (org_id, status, display_order, name);
CREATE INDEX idx_catalog_item_org_category ON catalog_item (org_id, lower(category));
CREATE UNIQUE INDEX ux_catalog_item_external ON catalog_item (org_id, external_id) WHERE external_id IS NOT NULL;

-- ExiWave Connect, Milestone 5: import a business's product catalog from its own system (a REST endpoint behind an
-- HTTP connector) with a field mapping. The business's system stays the price and stock authority. Additive only.
CREATE TABLE catalog_source (
    id               UUID PRIMARY KEY,
    org_id           UUID         NOT NULL REFERENCES organization (id),
    name             VARCHAR(80)  NOT NULL,
    connector_id     UUID         NOT NULL REFERENCES connector (id),
    path             VARCHAR(300) NOT NULL DEFAULT '',     -- relative to the connector's base URL
    items_path       VARCHAR(120) NOT NULL DEFAULT '',     -- dotted path to the item array in the response ('' = the body is the array)
    mapping          TEXT         NOT NULL,                -- {"externalId":"sku","name":"title","price":"price",...}
    item_type        VARCHAR(16)  NOT NULL DEFAULT 'PRODUCT',
    publish          VARCHAR(16)  NOT NULL DEFAULT 'DRAFT', -- status of newly imported items: DRAFT | PUBLISHED
    interval_minutes INT,                                  -- automatic sync (>= 15), null = manual only
    next_sync_at     TIMESTAMPTZ,
    status           VARCHAR(16)  NOT NULL,                -- ACTIVE | PAUSED
    last_sync_at     TIMESTAMPTZ,
    last_outcome     VARCHAR(16),                          -- SUCCESS | PARTIAL | FAILED
    last_summary     VARCHAR(1000),
    created_by       UUID,
    created_at       TIMESTAMPTZ  NOT NULL,
    updated_at       TIMESTAMPTZ  NOT NULL,
    version          BIGINT       NOT NULL DEFAULT 0,
    CONSTRAINT chk_catalog_source_interval CHECK (interval_minutes IS NULL OR interval_minutes BETWEEN 15 AND 10080)
);
CREATE INDEX idx_catalog_source_org ON catalog_source (org_id);
CREATE INDEX idx_catalog_source_due ON catalog_source (next_sync_at) WHERE status = 'ACTIVE' AND next_sync_at IS NOT NULL;

-- Which source an imported item came from (manual items: null). A sync only ever touches its own items.
ALTER TABLE catalog_item ADD COLUMN source_id UUID REFERENCES catalog_source (id);
CREATE INDEX idx_catalog_item_source ON catalog_item (source_id) WHERE source_id IS NOT NULL;

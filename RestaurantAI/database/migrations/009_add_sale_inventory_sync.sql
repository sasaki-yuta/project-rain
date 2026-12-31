BEGIN;

CREATE TABLE IF NOT EXISTS sale_inventory_sync (
    store_id BIGINT NOT NULL,
    sale_id BIGINT NOT NULL,

    applied_movement_count BIGINT NOT NULL DEFAULT 0,

    uninitialized_ingredient_count BIGINT NOT NULL DEFAULT 0,

    before_tracking_ingredient_count BIGINT NOT NULL DEFAULT 0,

    missing_snapshot_item_count BIGINT NOT NULL DEFAULT 0,

    skipped_ingredients JSONB NOT NULL DEFAULT '[]'::jsonb,

    sync_status TEXT GENERATED ALWAYS AS (
        CASE
            WHEN applied_movement_count = 0
                THEN 'not_applied'

            WHEN uninitialized_ingredient_count = 0
                AND before_tracking_ingredient_count = 0
                AND missing_snapshot_item_count = 0
                THEN 'complete'

            ELSE 'partial'
        END
    ) STORED,

    processed_at TIMESTAMPTZ NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    reversed_movement_count BIGINT NOT NULL DEFAULT 0,

    reversed_at TIMESTAMPTZ,

    PRIMARY KEY (store_id, sale_id),

    FOREIGN KEY (store_id, sale_id)
        REFERENCES sales(store_id, id),

    CHECK (applied_movement_count >= 0),

    CHECK (uninitialized_ingredient_count >= 0),

    CHECK (before_tracking_ingredient_count >= 0),

    CHECK (missing_snapshot_item_count >= 0),

    CHECK (jsonb_typeof(skipped_ingredients) = 'array'),

    CHECK (
        jsonb_array_length(skipped_ingredients)
        = uninitialized_ingredient_count
        + before_tracking_ingredient_count
    ),

    CHECK (
        (
            reversed_at IS NULL
            AND reversed_movement_count = 0
        )
        OR
        (
            reversed_at IS NOT NULL
            AND reversed_movement_count = applied_movement_count
        )
    )
);

CREATE INDEX IF NOT EXISTS idx_sale_inventory_sync_status
    ON sale_inventory_sync (
        store_id,
        sync_status,
        processed_at DESC
    );

INSERT INTO schema_migrations (version)
VALUES ('009_add_sale_inventory_sync')
ON CONFLICT (version) DO NOTHING;

COMMIT;
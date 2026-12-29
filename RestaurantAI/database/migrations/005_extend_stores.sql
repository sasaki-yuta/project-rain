BEGIN;

ALTER TABLE stores
    ADD COLUMN code VARCHAR(50),
    ADD COLUMN phone VARCHAR(30),
    ADD COLUMN email VARCHAR(255),
    ADD COLUMN latitude NUMERIC(9,6),
    ADD COLUMN longitude NUMERIC(9,6),
    ADD COLUMN timezone VARCHAR(100)
        NOT NULL DEFAULT 'Asia/Tokyo',
    ADD COLUMN seating_capacity INTEGER,
    ADD COLUMN opened_on DATE,
    ADD COLUMN notes TEXT,
    ADD COLUMN is_active BOOLEAN
        NOT NULL DEFAULT TRUE;

-- 既存店舗に店舗コードを割り当てる
UPDATE stores
SET code = 'ST' || LPAD(
    id::TEXT,
    GREATEST(3, LENGTH(id::TEXT)),
    '0'
);

ALTER TABLE stores
    ALTER COLUMN code SET NOT NULL,

    ADD CONSTRAINT stores_code_unique
        UNIQUE (code),

    ADD CONSTRAINT stores_code_not_empty
        CHECK (BTRIM(code) <> ''),

    ADD CONSTRAINT stores_name_not_empty
        CHECK (BTRIM(name) <> ''),

    ADD CONSTRAINT stores_latitude_check
        CHECK (latitude BETWEEN -90 AND 90),

    ADD CONSTRAINT stores_longitude_check
        CHECK (longitude BETWEEN -180 AND 180),

    ADD CONSTRAINT stores_coordinates_check
        CHECK (
            (latitude IS NULL AND longitude IS NULL)
            OR
            (latitude IS NOT NULL AND longitude IS NOT NULL)
        ),

    ADD CONSTRAINT stores_seating_capacity_check
        CHECK (seating_capacity >= 0);

CREATE INDEX idx_stores_is_active
    ON stores (is_active);

-- 既存の更新日時自動更新関数を利用
CREATE TRIGGER trg_stores_updated_at
    BEFORE UPDATE ON stores
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();

INSERT INTO schema_migrations (version)
VALUES ('005_extend_stores');

COMMIT;

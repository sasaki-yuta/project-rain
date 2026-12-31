BEGIN;

-- =====================================================
-- RestaurantAI v0.12.0
-- 在庫管理
-- =====================================================


-- =====================================================
-- 1. 在庫マスター
-- =====================================================

CREATE TABLE inventory_items (
    store_id BIGINT NOT NULL,

    ingredient_id BIGINT NOT NULL,

    unit TEXT NOT NULL,

    current_quantity NUMERIC(30, 9)
        NOT NULL DEFAULT 0,

    minimum_stock_quantity NUMERIC(30, 9)
        NOT NULL DEFAULT 0,

    safety_stock_quantity NUMERIC(30, 9)
        NOT NULL DEFAULT 0,

    tracking_started_at TIMESTAMPTZ,

    movement_version BIGINT
        NOT NULL DEFAULT 0,

    last_movement_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ
        NOT NULL DEFAULT CURRENT_TIMESTAMP,

    updated_at TIMESTAMPTZ
        NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (
        store_id,
        ingredient_id
    ),

    FOREIGN KEY (
        store_id,
        ingredient_id
    )
    REFERENCES ingredients (
        store_id,
        id
    )
    ON DELETE RESTRICT,

    CHECK (
        minimum_stock_quantity >= 0
    ),

    CHECK (
        safety_stock_quantity >= 0
    ),

    CHECK (
        movement_version >= 0
    ),

    CHECK (
        (
            tracking_started_at IS NULL
            AND current_quantity = 0
            AND movement_version = 0
            AND last_movement_at IS NULL
        )
        OR
        (
            tracking_started_at IS NOT NULL
            AND movement_version > 0
            AND last_movement_at IS NOT NULL
        )
    )
);


-- =====================================================
-- 2. 在庫移動履歴
-- =====================================================

CREATE TABLE inventory_movements (
    id BIGINT
        GENERATED ALWAYS AS IDENTITY
        PRIMARY KEY,

    store_id BIGINT NOT NULL,

    ingredient_id BIGINT NOT NULL,

    movement_type VARCHAR(30) NOT NULL,

    sequence_no BIGINT NOT NULL,

    quantity_delta NUMERIC(30, 9) NOT NULL,

    quantity_before NUMERIC(30, 9) NOT NULL,

    quantity_after NUMERIC(30, 9) NOT NULL,

    counted_quantity NUMERIC(30, 9),

    sale_id BIGINT,

    reversal_of_movement_id BIGINT,

    reason TEXT NOT NULL,

    notes TEXT,

    created_at TIMESTAMPTZ
        NOT NULL DEFAULT CURRENT_TIMESTAMP,

    UNIQUE (
        store_id,
        ingredient_id,
        id
    ),

    UNIQUE (
        store_id,
        ingredient_id,
        sequence_no
    ),

    FOREIGN KEY (
        store_id,
        ingredient_id
    )
    REFERENCES inventory_items (
        store_id,
        ingredient_id
    )
    ON DELETE RESTRICT,

    FOREIGN KEY (
        store_id,
        sale_id
    )
    REFERENCES sales (
        store_id,
        id
    )
    ON DELETE RESTRICT,

    FOREIGN KEY (
        store_id,
        ingredient_id,
        reversal_of_movement_id
    )
    REFERENCES inventory_movements (
        store_id,
        ingredient_id,
        id
    )
    ON DELETE RESTRICT,

    CHECK (
        movement_type IN (
            'opening',
            'receipt',
            'manual_issue',
            'waste',
            'adjustment',
            'stocktake',
            'sale',
            'sale_reversal'
        )
    ),

    CHECK (
        sequence_no > 0
    ),

    CHECK (
        quantity_after =
        quantity_before + quantity_delta
    ),

    CHECK (
        counted_quantity IS NULL
        OR counted_quantity >= 0
    ),

    CHECK (
        (movement_type IN ('opening', 'stocktake'))
        =
        (counted_quantity IS NOT NULL)
    ),

    CHECK (
        (movement_type IN ('sale', 'sale_reversal'))
        =
        (sale_id IS NOT NULL)
    ),

    CHECK (
        (movement_type = 'sale_reversal')
        =
        (reversal_of_movement_id IS NOT NULL)
    ),

    CHECK (
        CASE movement_type

            WHEN 'opening'
                THEN quantity_delta >= 0
                 AND quantity_before = 0
                 AND quantity_after = counted_quantity

            WHEN 'receipt'
                THEN quantity_delta > 0

            WHEN 'manual_issue'
                THEN quantity_delta < 0

            WHEN 'waste'
                THEN quantity_delta < 0

            WHEN 'adjustment'
                THEN quantity_delta <> 0

            WHEN 'stocktake'
                THEN quantity_after = counted_quantity

            WHEN 'sale'
                THEN quantity_delta < 0

            WHEN 'sale_reversal'
                THEN quantity_delta > 0

            ELSE FALSE
        END
    ),

    CHECK (
        char_length(btrim(reason))
        BETWEEN 1 AND 1000
    )
);


-- =====================================================
-- 3. インデックス
-- =====================================================

CREATE INDEX idx_inventory_movements_store_date
ON inventory_movements (
    store_id,
    created_at DESC,
    id DESC
);

CREATE INDEX idx_inventory_movements_ingredient
ON inventory_movements (
    store_id,
    ingredient_id,
    sequence_no DESC
);

CREATE INDEX idx_inventory_movements_type
ON inventory_movements (
    store_id,
    movement_type,
    created_at DESC
);

CREATE INDEX idx_inventory_movements_sale
ON inventory_movements (
    store_id,
    sale_id
)
WHERE sale_id IS NOT NULL;


-- 初期在庫は食材ごとに1回のみ
CREATE UNIQUE INDEX uq_inventory_opening
ON inventory_movements (
    store_id,
    ingredient_id
)
WHERE movement_type = 'opening';


-- 1会計・1食材につき自動出庫は1回のみ
CREATE UNIQUE INDEX uq_inventory_sale
ON inventory_movements (
    store_id,
    sale_id,
    ingredient_id
)
WHERE movement_type = 'sale';


-- 同じ自動出庫を二重に取り消さない
CREATE UNIQUE INDEX uq_inventory_sale_reversal
ON inventory_movements (
    store_id,
    reversal_of_movement_id
)
WHERE movement_type = 'sale_reversal';


-- =====================================================
-- 4. 在庫マスターの保護
-- =====================================================

CREATE FUNCTION inventory_guard_item()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_unit TEXT;
BEGIN

    IF TG_OP = 'INSERT' THEN

        -- 食材マスターから管理単位を取得する
        SELECT i.unit::TEXT
          INTO v_unit
          FROM ingredients i
         WHERE i.store_id = NEW.store_id
           AND i.id = NEW.ingredient_id
         FOR SHARE;

        IF NOT FOUND THEN
            RAISE EXCEPTION
                'Inventory ingredient not found'
                USING ERRCODE = '23503';
        END IF;

        NEW.unit := v_unit;

        NEW.current_quantity := 0;

        NEW.tracking_started_at := NULL;

        NEW.movement_version := 0;

        NEW.last_movement_at := NULL;

        NEW.created_at := clock_timestamp();

    ELSE

        -- 店舗ID・食材ID・管理単位を変更させない
        IF ROW(
            NEW.store_id,
            NEW.ingredient_id,
            NEW.unit
        )
        IS DISTINCT FROM
        ROW(
            OLD.store_id,
            OLD.ingredient_id,
            OLD.unit
        )
        THEN

            RAISE EXCEPTION
                'Inventory identity and unit cannot be changed'
                USING ERRCODE = '23514';

        END IF;

        -- 通常のUPDATEで現在庫を書き換えない
        -- 在庫移動のトリガー経由でのみ更新する
        IF pg_trigger_depth() = 1
           AND ROW(
                NEW.current_quantity,
                NEW.tracking_started_at,
                NEW.movement_version,
                NEW.last_movement_at
           )
           IS DISTINCT FROM
           ROW(
                OLD.current_quantity,
                OLD.tracking_started_at,
                OLD.movement_version,
                OLD.last_movement_at
           )
        THEN

            RAISE EXCEPTION
                'Stock must be updated through inventory_movements'
                USING ERRCODE = '23514';

        END IF;

    END IF;

    NEW.updated_at := clock_timestamp();

    RETURN NEW;

END;
$$;


CREATE TRIGGER trg_inventory_guard_item
BEFORE INSERT OR UPDATE
ON inventory_items
FOR EACH ROW
EXECUTE FUNCTION inventory_guard_item();


-- =====================================================
-- 5. 在庫管理単位の保護
-- =====================================================

CREATE FUNCTION inventory_guard_ingredient_unit()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN

    IF NEW.unit IS DISTINCT FROM OLD.unit
       AND EXISTS (
            SELECT 1
              FROM inventory_items i
             WHERE i.store_id = OLD.store_id
               AND i.ingredient_id = OLD.id
       )
    THEN

        RAISE EXCEPTION
            'Ingredient unit cannot be changed after inventory setup'
            USING ERRCODE = '23514';

    END IF;

    RETURN NEW;

END;
$$;


CREATE TRIGGER trg_inventory_guard_ingredient_unit
BEFORE UPDATE OF unit
ON ingredients
FOR EACH ROW
EXECUTE FUNCTION inventory_guard_ingredient_unit();


-- =====================================================
-- 6. 在庫移動数量の計算
-- =====================================================

CREATE FUNCTION inventory_prepare_movement()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE

    v_item inventory_items%ROWTYPE;

    v_original inventory_movements%ROWTYPE;

    v_master_unit TEXT;

    v_sale_status TEXT;

    v_sold_at TIMESTAMPTZ;

    v_consumed_quantity NUMERIC;

    v_units_match BOOLEAN;

BEGIN

    -- 対象食材の在庫行をロックする
    SELECT *
      INTO v_item
      FROM inventory_items
     WHERE store_id = NEW.store_id
       AND ingredient_id = NEW.ingredient_id
     FOR UPDATE;

    IF NOT FOUND THEN

        RAISE EXCEPTION
            'Inventory item not found'
            USING ERRCODE = '23503';

    END IF;


    -- 現在の食材単位と在庫管理単位を確認する
    SELECT unit::TEXT
      INTO v_master_unit
      FROM ingredients
     WHERE store_id = NEW.store_id
       AND id = NEW.ingredient_id;

    IF v_master_unit IS DISTINCT FROM v_item.unit THEN

        RAISE EXCEPTION
            'Ingredient inventory unit mismatch'
            USING ERRCODE = '23514';

    END IF;


    -- -------------------------------------------------
    -- 初期在庫
    -- -------------------------------------------------

    IF NEW.movement_type = 'opening' THEN

        IF v_item.tracking_started_at IS NOT NULL THEN

            RAISE EXCEPTION
                'Opening stock has already been registered'
                USING ERRCODE = '23514';

        END IF;

        IF NEW.counted_quantity IS NULL
           OR NEW.counted_quantity < 0
        THEN

            RAISE EXCEPTION
                'Opening quantity must be zero or greater'
                USING ERRCODE = '23514';

        END IF;

        NEW.quantity_delta :=
            NEW.counted_quantity;


    ELSE

        -- 初期在庫登録前の入出庫を防止する
        IF v_item.tracking_started_at IS NULL THEN

            RAISE EXCEPTION
                'Opening stock must be registered first'
                USING ERRCODE = '23514';

        END IF;


        -- ---------------------------------------------
        -- 棚卸
        -- ---------------------------------------------

        IF NEW.movement_type = 'stocktake' THEN

            IF NEW.counted_quantity IS NULL
               OR NEW.counted_quantity < 0
            THEN

                RAISE EXCEPTION
                    'Counted quantity must be zero or greater'
                    USING ERRCODE = '23514';

            END IF;

            NEW.quantity_delta :=
                NEW.counted_quantity
                - v_item.current_quantity;


        -- ---------------------------------------------
        -- 売上連動出庫
        -- ---------------------------------------------

        ELSIF NEW.movement_type = 'sale' THEN

            SELECT
                s.status::TEXT,
                s.sold_at
              INTO
                v_sale_status,
                v_sold_at
              FROM sales s
             WHERE s.store_id = NEW.store_id
               AND s.id = NEW.sale_id;

            IF NOT FOUND
               OR v_sale_status <> 'completed'
            THEN

                RAISE EXCEPTION
                    'Completed sale not found'
                    USING ERRCODE = '23514';

            END IF;

            -- 在庫管理開始前の過去売上は
            -- 自動的に減算しない
            IF v_sold_at < v_item.tracking_started_at THEN

                RAISE EXCEPTION
                    'Sale predates inventory tracking'
                    USING ERRCODE = '23514';

            END IF;

            -- 売上登録時に保存された食材使用量を使用
            SELECT
                COALESCE(SUM(sii.quantity), 0),
                COALESCE(
                    BOOL_AND(sii.unit::TEXT = v_item.unit),
                    FALSE
                )
              INTO
                v_consumed_quantity,
                v_units_match
              FROM sale_item_ingredients sii
              JOIN sale_items si
                ON si.store_id = sii.store_id
               AND si.id = sii.sale_item_id
             WHERE si.store_id = NEW.store_id
               AND si.sale_id = NEW.sale_id
               AND sii.ingredient_id = NEW.ingredient_id;

            IF v_consumed_quantity <= 0
               OR NOT v_units_match
            THEN

                RAISE EXCEPTION
                    'Sale ingredient quantity or unit is invalid'
                    USING ERRCODE = '23514';

            END IF;

            NEW.quantity_delta :=
                -v_consumed_quantity;


        -- ---------------------------------------------
        -- 売上連動出庫の取消
        -- ---------------------------------------------

        ELSIF NEW.movement_type = 'sale_reversal' THEN

            SELECT s.status::TEXT
              INTO v_sale_status
              FROM sales s
             WHERE s.store_id = NEW.store_id
               AND s.id = NEW.sale_id;

            IF NOT FOUND
               OR v_sale_status <> 'cancelled'
            THEN

                RAISE EXCEPTION
                    'Cancelled sale not found'
                    USING ERRCODE = '23514';

            END IF;

            SELECT *
              INTO v_original
              FROM inventory_movements m
             WHERE m.store_id = NEW.store_id
               AND m.ingredient_id = NEW.ingredient_id
               AND m.id = NEW.reversal_of_movement_id;

            IF NOT FOUND
               OR v_original.movement_type <> 'sale'
               OR v_original.sale_id
                    IS DISTINCT FROM NEW.sale_id
            THEN

                RAISE EXCEPTION
                    'Original sale movement not found'
                    USING ERRCODE = '23514';

            END IF;

            -- 現在のレシピではなく元の出庫数量を戻す
            NEW.quantity_delta :=
                -v_original.quantity_delta;

        END IF;

    END IF;


    IF NEW.quantity_delta IS NULL THEN

        RAISE EXCEPTION
            'Inventory movement quantity is required'
            USING ERRCODE = '23514';

    END IF;


    -- 移動前後の在庫数量はDB側で決定する
    NEW.quantity_before :=
        v_item.current_quantity;

    NEW.quantity_after :=
        v_item.current_quantity
        + NEW.quantity_delta;

    NEW.sequence_no :=
        v_item.movement_version + 1;

    NEW.created_at :=
        clock_timestamp();

    RETURN NEW;

END;
$$;


CREATE TRIGGER trg_inventory_prepare_movement
BEFORE INSERT
ON inventory_movements
FOR EACH ROW
EXECUTE FUNCTION inventory_prepare_movement();


-- =====================================================
-- 7. 現在庫への反映
-- =====================================================

CREATE FUNCTION inventory_apply_movement()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN

    UPDATE inventory_items
       SET current_quantity =
                NEW.quantity_after,

           movement_version =
                NEW.sequence_no,

           tracking_started_at =
                CASE
                    WHEN NEW.movement_type = 'opening'
                    THEN NEW.created_at

                    ELSE tracking_started_at
                END,

           last_movement_at =
                NEW.created_at

     WHERE store_id = NEW.store_id
       AND ingredient_id = NEW.ingredient_id
       AND movement_version = NEW.sequence_no - 1
       AND current_quantity = NEW.quantity_before;

    IF NOT FOUND THEN

        RAISE EXCEPTION
            'Inventory balance changed concurrently'
            USING ERRCODE = '40001';

    END IF;

    RETURN NEW;

END;
$$;


CREATE TRIGGER trg_inventory_apply_movement
AFTER INSERT
ON inventory_movements
FOR EACH ROW
EXECUTE FUNCTION inventory_apply_movement();


-- =====================================================
-- 8. 在庫移動履歴の変更・削除を禁止
-- =====================================================

CREATE FUNCTION inventory_prevent_movement_changes()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN

    RAISE EXCEPTION
        'Inventory movements are immutable; create an adjustment instead'
        USING ERRCODE = '23514';

    RETURN NULL;

END;
$$;


CREATE TRIGGER trg_inventory_prevent_movement_changes
BEFORE UPDATE OR DELETE
ON inventory_movements
FOR EACH ROW
EXECUTE FUNCTION inventory_prevent_movement_changes();


-- =====================================================
-- 9. 在庫一覧ビュー
-- =====================================================

CREATE VIEW v_inventory_levels AS

SELECT

    i.store_id,

    i.id AS ingredient_id,

    i.code AS ingredient_code,

    i.name AS ingredient_name,

    i.is_active AS ingredient_is_active,

    COALESCE(
        inv.unit,
        i.unit::TEXT
    ) AS unit,

    (
        inv.tracking_started_at IS NOT NULL
    ) AS is_tracking,

    CASE
        WHEN inv.tracking_started_at IS NOT NULL
        THEN inv.current_quantity
        ELSE NULL
    END AS current_quantity,

    COALESCE(
        inv.minimum_stock_quantity,
        0
    ) AS minimum_stock_quantity,

    COALESCE(
        inv.safety_stock_quantity,
        0
    ) AS safety_stock_quantity,

    CASE

        WHEN inv.tracking_started_at IS NULL
        THEN 'uninitialized'

        WHEN inv.current_quantity < 0
        THEN 'negative'

        WHEN inv.current_quantity
             <= inv.minimum_stock_quantity
        THEN 'low'

        ELSE 'normal'

    END AS stock_status,

    COALESCE(
        inv.movement_version,
        0
    ) AS movement_version,

    inv.tracking_started_at,

    inv.last_movement_at,

    inv.updated_at

FROM ingredients i

LEFT JOIN inventory_items inv
    ON inv.store_id = i.store_id
   AND inv.ingredient_id = i.id;


-- =====================================================
-- 10. マイグレーション履歴
-- =====================================================

INSERT INTO schema_migrations (
    version
)
VALUES (
    '008_create_inventory'
);


COMMIT;
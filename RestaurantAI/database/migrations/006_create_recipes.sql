BEGIN;

-- ========================================
-- レシピマスター
-- ========================================

CREATE TABLE recipes (
    id BIGINT GENERATED ALWAYS AS IDENTITY
        PRIMARY KEY,

    store_id BIGINT NOT NULL
        REFERENCES stores(id),

    product_id BIGINT NOT NULL,

    name VARCHAR(150) NOT NULL
        CHECK (btrim(name) <> ''),

    servings NUMERIC(10,3) NOT NULL DEFAULT 1
        CHECK (servings > 0),

    instructions TEXT,

    preparation_minutes INTEGER
        CHECK (preparation_minutes >= 0),

    notes TEXT,

    is_active BOOLEAN NOT NULL DEFAULT TRUE,

    created_at TIMESTAMPTZ NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    updated_at TIMESTAMPTZ NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT uq_recipes_store_product
        UNIQUE (store_id, product_id),

    CONSTRAINT uq_recipes_store_id
        UNIQUE (store_id, id),

    CONSTRAINT fk_recipes_product
        FOREIGN KEY (store_id, product_id)
        REFERENCES products(store_id, id)
);

-- ========================================
-- レシピ明細
-- ========================================

CREATE TABLE recipe_items (
    id BIGINT GENERATED ALWAYS AS IDENTITY
        PRIMARY KEY,

    store_id BIGINT NOT NULL
        REFERENCES stores(id),

    recipe_id BIGINT NOT NULL,

    ingredient_id BIGINT NOT NULL,

    quantity NUMERIC(14,3) NOT NULL
        CHECK (quantity > 0),

    sort_order INTEGER NOT NULL DEFAULT 0
        CHECK (sort_order >= 0),

    notes TEXT,

    created_at TIMESTAMPTZ NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    updated_at TIMESTAMPTZ NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT uq_recipe_items_ingredient
        UNIQUE (
            store_id,
            recipe_id,
            ingredient_id
        ),

    CONSTRAINT fk_recipe_items_recipe
        FOREIGN KEY (store_id, recipe_id)
        REFERENCES recipes(store_id, id)
        ON DELETE CASCADE,

    CONSTRAINT fk_recipe_items_ingredient
        FOREIGN KEY (store_id, ingredient_id)
        REFERENCES ingredients(store_id, id)
);

-- ========================================
-- インデックス
-- ========================================

CREATE INDEX idx_recipes_store_active
    ON recipes(store_id, is_active);

CREATE INDEX idx_recipe_items_ingredient
    ON recipe_items(store_id, ingredient_id);

CREATE INDEX idx_recipe_items_sort
    ON recipe_items(
        store_id,
        recipe_id,
        sort_order
    );

-- ========================================
-- 更新日時自動更新
-- 既存のset_updated_at関数を使用
-- ========================================

CREATE TRIGGER trg_recipes_updated_at
    BEFORE UPDATE ON recipes
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_recipe_items_updated_at
    BEFORE UPDATE ON recipe_items
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();

-- ========================================
-- 食材別原価計算VIEW
-- ========================================

CREATE VIEW v_recipe_item_costs AS
SELECT
    ri.id,
    ri.store_id,
    ri.recipe_id,
    ri.ingredient_id,

    i.code AS ingredient_code,
    i.name AS ingredient_name,
    i.unit,

    ri.quantity,

    i.standard_unit_cost,

    ri.quantity * i.standard_unit_cost
        AS item_cost_exact,

    ROUND(
        ri.quantity * i.standard_unit_cost,
        2
    ) AS item_cost,

    i.is_active AS ingredient_is_active,

    ri.sort_order,
    ri.notes

FROM recipe_items ri

JOIN ingredients i
    ON i.store_id = ri.store_id
    AND i.id = ri.ingredient_id;

-- ========================================
-- 商品別レシピ原価計算VIEW
-- ========================================

CREATE VIEW v_recipe_costs AS

WITH item_totals AS (
    SELECT
        store_id,
        recipe_id,

        COUNT(*) AS ingredient_count,

        SUM(item_cost_exact)
            AS total_cost_exact,

        BOOL_AND(ingredient_is_active)
            AS all_ingredients_active

    FROM v_recipe_item_costs

    GROUP BY
        store_id,
        recipe_id
),

recipe_base AS (
    SELECT
        r.id AS recipe_id,
        r.store_id,
        r.product_id,

        p.code AS product_code,
        p.name AS product_name,

        r.name AS recipe_name,
        r.servings,

        p.selling_price,

        COALESCE(t.ingredient_count, 0)
            AS ingredient_count,

        t.total_cost_exact,

        t.total_cost_exact /
            NULLIF(r.servings, 0)
            AS serving_cost_exact,

        r.is_active,

        (
            st.is_active
            AND p.is_active
            AND r.is_active
            AND COALESCE(
                t.all_ingredients_active,
                FALSE
            )
        ) AS is_available,

        r.created_at,
        r.updated_at

    FROM recipes r

    JOIN stores st
        ON st.id = r.store_id

    JOIN products p
        ON p.store_id = r.store_id
        AND p.id = r.product_id

    LEFT JOIN item_totals t
        ON t.store_id = r.store_id
        AND t.recipe_id = r.id
)

SELECT
    recipe_id,
    store_id,
    product_id,
    product_code,
    product_name,
    recipe_name,
    servings,
    selling_price,
    ingredient_count,

    ROUND(total_cost_exact, 2)
        AS total_recipe_cost,

    ROUND(serving_cost_exact, 2)
        AS cost_per_serving,

    ROUND(
        selling_price - serving_cost_exact,
        2
    ) AS food_cost_margin,

    ROUND(
        serving_cost_exact /
        NULLIF(selling_price, 0) * 100,
        2
    ) AS food_cost_rate,

    is_active,
    is_available,
    created_at,
    updated_at

FROM recipe_base;

-- ========================================
-- マイグレーション履歴登録
-- ========================================

INSERT INTO schema_migrations (version)
VALUES ('006_create_recipes');

COMMIT;

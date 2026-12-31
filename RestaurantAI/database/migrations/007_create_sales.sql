BEGIN;

-- ============================================
-- RestaurantAI v0.11.0
-- 売上管理
-- ============================================

-- ============================================
-- 1. 売上・会計テーブル
-- ============================================

CREATE TABLE sales (
    id BIGINT GENERATED ALWAYS AS IDENTITY
        PRIMARY KEY,

    store_id BIGINT NOT NULL,

    sale_number VARCHAR(50) NOT NULL,

    sold_at TIMESTAMPTZ NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    business_date DATE NOT NULL,

    customer_count INTEGER,

    payment_method VARCHAR(30) NOT NULL
        DEFAULT 'unknown',

    status VARCHAR(20) NOT NULL
        DEFAULT 'completed',

    notes TEXT,

    cancelled_at TIMESTAMPTZ,

    cancellation_reason TEXT,

    created_at TIMESTAMPTZ NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    updated_at TIMESTAMPTZ NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_sales_store
        FOREIGN KEY (store_id)
        REFERENCES stores(id),

    CONSTRAINT uq_sales_store_number
        UNIQUE (store_id, sale_number),

    CONSTRAINT uq_sales_store_id
        UNIQUE (store_id, id),

    CONSTRAINT ck_sales_number
        CHECK (btrim(sale_number) <> ''),

    CONSTRAINT ck_sales_customer_count
        CHECK (
            customer_count IS NULL
            OR customer_count > 0
        ),

    CONSTRAINT ck_sales_payment_method
        CHECK (
            payment_method IN (
                'cash',
                'credit_card',
                'electronic_money',
                'qr_payment',
                'other',
                'unknown'
            )
        ),

    CONSTRAINT ck_sales_status
        CHECK (
            status IN (
                'completed',
                'cancelled'
            )
        ),

    CONSTRAINT ck_sales_cancellation
        CHECK (
            (
                status = 'completed'
                AND cancelled_at IS NULL
                AND cancellation_reason IS NULL
            )
            OR
            (
                status = 'cancelled'
                AND cancelled_at IS NOT NULL
                AND cancellation_reason IS NOT NULL
                AND btrim(cancellation_reason) <> ''
            )
        )
);


-- ============================================
-- 2. 売上明細テーブル
-- ============================================

CREATE TABLE sale_items (
    id BIGINT GENERATED ALWAYS AS IDENTITY
        PRIMARY KEY,

    store_id BIGINT NOT NULL,

    sale_id BIGINT NOT NULL,

    product_id BIGINT NOT NULL,

    recipe_id BIGINT,

    product_code VARCHAR(50) NOT NULL,

    product_name VARCHAR(150) NOT NULL,

    recipe_name VARCHAR(150),

    quantity INTEGER NOT NULL,

    unit_price NUMERIC(12, 2) NOT NULL,

    discount_amount NUMERIC(16, 2) NOT NULL
        DEFAULT 0,

    unit_food_cost NUMERIC(20, 6),

    cost_status VARCHAR(20) NOT NULL
        DEFAULT 'unavailable',

    -- 値引き前売上
    gross_amount NUMERIC(24, 2)
        GENERATED ALWAYS AS (
            quantity * unit_price
        ) STORED,

    -- 値引き後売上
    net_amount NUMERIC(24, 2)
        GENERATED ALWAYS AS (
            quantity * unit_price
            - discount_amount
        ) STORED,

    -- 食材原価
    food_cost_amount NUMERIC(32, 2)
        GENERATED ALWAYS AS (
            ROUND(
                quantity * unit_food_cost,
                2
            )
        ) STORED,

    -- 食材原価差引額
    food_cost_margin NUMERIC(33, 2)
        GENERATED ALWAYS AS (
            quantity * unit_price
            - discount_amount
            - ROUND(
                quantity * unit_food_cost,
                2
            )
        ) STORED,

    sort_order INTEGER NOT NULL
        DEFAULT 0,

    notes TEXT,

    created_at TIMESTAMPTZ NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT uq_sale_items_store_id
        UNIQUE (store_id, id),

    CONSTRAINT fk_sale_items_sale
        FOREIGN KEY (store_id, sale_id)
        REFERENCES sales(store_id, id),

    CONSTRAINT fk_sale_items_product
        FOREIGN KEY (store_id, product_id)
        REFERENCES products(store_id, id),

    CONSTRAINT fk_sale_items_recipe
        FOREIGN KEY (store_id, recipe_id)
        REFERENCES recipes(store_id, id),

    CONSTRAINT ck_sale_items_quantity
        CHECK (quantity > 0),

    CONSTRAINT ck_sale_items_unit_price
        CHECK (unit_price >= 0),

    CONSTRAINT ck_sale_items_discount
        CHECK (
            discount_amount >= 0
            AND discount_amount
                <= quantity * unit_price
        ),

    CONSTRAINT ck_sale_items_unit_cost
        CHECK (
            unit_food_cost IS NULL
            OR unit_food_cost >= 0
        ),

    CONSTRAINT ck_sale_items_sort_order
        CHECK (sort_order >= 0),

    CONSTRAINT ck_sale_items_cost_status
        CHECK (
            (
                cost_status = 'calculated'
                AND recipe_id IS NOT NULL
                AND unit_food_cost IS NOT NULL
            )
            OR
            (
                cost_status = 'unavailable'
                AND unit_food_cost IS NULL
            )
        )
);


-- ============================================
-- 3. 売上食材消費量テーブル
-- ============================================

CREATE TABLE sale_item_ingredients (
    id BIGINT GENERATED ALWAYS AS IDENTITY
        PRIMARY KEY,

    store_id BIGINT NOT NULL,

    sale_item_id BIGINT NOT NULL,

    ingredient_id BIGINT NOT NULL,

    ingredient_code VARCHAR(50) NOT NULL,

    ingredient_name VARCHAR(150) NOT NULL,

    unit VARCHAR(20) NOT NULL,

    -- 販売数量分の合計使用量
    quantity NUMERIC(30, 9) NOT NULL,

    -- 売上登録時点の食材単価
    standard_unit_cost NUMERIC(14, 6)
        NOT NULL,

    -- 食材消費原価
    food_cost_amount NUMERIC(40, 2)
        GENERATED ALWAYS AS (
            ROUND(
                quantity * standard_unit_cost,
                2
            )
        ) STORED,

    created_at TIMESTAMPTZ NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_sale_item_ingredients_item
        FOREIGN KEY (store_id, sale_item_id)
        REFERENCES sale_items(store_id, id),

    CONSTRAINT fk_sale_item_ingredients_ingredient
        FOREIGN KEY (store_id, ingredient_id)
        REFERENCES ingredients(store_id, id),

    CONSTRAINT uq_sale_item_ingredient
        UNIQUE (
            store_id,
            sale_item_id,
            ingredient_id
        ),

    CONSTRAINT ck_sale_item_ingredients_unit
        CHECK (
            unit IN ('g', 'ml', 'piece')
        ),

    CONSTRAINT ck_sale_item_ingredients_quantity
        CHECK (quantity > 0),

    CONSTRAINT ck_sale_item_ingredients_cost
        CHECK (standard_unit_cost >= 0)
);


-- ============================================
-- 4. インデックス
-- ============================================

CREATE INDEX idx_sales_store_business_date
    ON sales(store_id, business_date);

CREATE INDEX idx_sales_store_sold_at
    ON sales(store_id, sold_at);

CREATE INDEX idx_sales_completed
    ON sales(store_id, business_date)
    WHERE status = 'completed';

CREATE INDEX idx_sale_items_sale
    ON sale_items(store_id, sale_id);

CREATE INDEX idx_sale_items_product
    ON sale_items(store_id, product_id);

CREATE INDEX idx_sale_items_recipe
    ON sale_items(store_id, recipe_id);

CREATE INDEX idx_sale_item_ingredients_ingredient
    ON sale_item_ingredients(
        store_id,
        ingredient_id
    );


-- ============================================
-- 5. 更新日時トリガー
-- ============================================

CREATE TRIGGER trg_sales_updated_at
    BEFORE UPDATE ON sales
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();


-- ============================================
-- 6. マイグレーション履歴
-- ============================================

INSERT INTO schema_migrations (version)
VALUES ('007_create_sales');

COMMIT;
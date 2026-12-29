BEGIN;

-- マイグレーション履歴
CREATE TABLE IF NOT EXISTS schema_migrations (
    version VARCHAR(100) PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL
        DEFAULT CURRENT_TIMESTAMP
);

-- 商品カテゴリ
CREATE TABLE product_categories (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    store_id BIGINT NOT NULL REFERENCES stores(id),
    name VARCHAR(100) NOT NULL,
    description TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    UNIQUE (store_id, name),
    UNIQUE (store_id, id)
);

-- 商品マスター
CREATE TABLE products (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    store_id BIGINT NOT NULL REFERENCES stores(id),
    category_id BIGINT NOT NULL,
    code VARCHAR(50) NOT NULL,
    name VARCHAR(150) NOT NULL,
    description TEXT,
    selling_price NUMERIC(12, 2) NOT NULL
        CHECK (selling_price >= 0),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    UNIQUE (store_id, code),
    UNIQUE (store_id, id),

    FOREIGN KEY (store_id, category_id)
        REFERENCES product_categories(store_id, id)
);

-- 食材カテゴリ
CREATE TABLE ingredient_categories (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    store_id BIGINT NOT NULL REFERENCES stores(id),
    name VARCHAR(100) NOT NULL,
    description TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    UNIQUE (store_id, name),
    UNIQUE (store_id, id)
);

-- 食材マスター
CREATE TABLE ingredients (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    store_id BIGINT NOT NULL REFERENCES stores(id),
    category_id BIGINT NOT NULL,
    code VARCHAR(50) NOT NULL,
    name VARCHAR(150) NOT NULL,

    unit VARCHAR(20) NOT NULL
        CHECK (unit IN ('g', 'ml', 'piece')),

    standard_unit_cost NUMERIC(14, 6) NOT NULL DEFAULT 0
        CHECK (standard_unit_cost >= 0),

    minimum_stock NUMERIC(14, 3) NOT NULL DEFAULT 0
        CHECK (minimum_stock >= 0),

    shelf_life_days INTEGER
        CHECK (shelf_life_days > 0),

    storage_type VARCHAR(20) NOT NULL DEFAULT 'ambient'
        CHECK (storage_type IN (
            'ambient', 'refrigerated', 'frozen'
        )),

    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    UNIQUE (store_id, code),
    UNIQUE (store_id, id),

    FOREIGN KEY (store_id, category_id)
        REFERENCES ingredient_categories(store_id, id)
);

-- 仕入先マスター
CREATE TABLE suppliers (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    store_id BIGINT NOT NULL REFERENCES stores(id),
    code VARCHAR(50) NOT NULL,
    name VARCHAR(150) NOT NULL,
    contact_name VARCHAR(100),
    phone VARCHAR(30),
    email VARCHAR(255),
    address VARCHAR(255),
    notes TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    UNIQUE (store_id, code),
    UNIQUE (store_id, id)
);

-- 仕入先別食材・仕入条件
CREATE TABLE supplier_ingredients (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    store_id BIGINT NOT NULL REFERENCES stores(id),
    supplier_id BIGINT NOT NULL,
    ingredient_id BIGINT NOT NULL,

    package_quantity NUMERIC(14, 3) NOT NULL
        CHECK (package_quantity > 0),

    package_price NUMERIC(12, 2) NOT NULL
        CHECK (package_price >= 0),

    minimum_order_packages INTEGER NOT NULL DEFAULT 1
        CHECK (minimum_order_packages > 0),

    lead_time_days INTEGER NOT NULL DEFAULT 1
        CHECK (lead_time_days >= 0),

    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    UNIQUE (store_id, supplier_id, ingredient_id),

    FOREIGN KEY (store_id, supplier_id)
        REFERENCES suppliers(store_id, id),

    FOREIGN KEY (store_id, ingredient_id)
        REFERENCES ingredients(store_id, id)
);

-- 検索用インデックス
CREATE INDEX idx_products_category
    ON products(store_id, category_id);

CREATE INDEX idx_ingredients_category
    ON ingredients(store_id, category_id);

CREATE INDEX idx_supplier_ingredients_ingredient
    ON supplier_ingredients(store_id, ingredient_id);

-- 更新日時の自動更新
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_product_categories_updated_at
BEFORE UPDATE ON product_categories
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_products_updated_at
BEFORE UPDATE ON products
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_ingredient_categories_updated_at
BEFORE UPDATE ON ingredient_categories
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_ingredients_updated_at
BEFORE UPDATE ON ingredients
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_suppliers_updated_at
BEFORE UPDATE ON suppliers
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_supplier_ingredients_updated_at
BEFORE UPDATE ON supplier_ingredients
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- マイグレーション実行履歴
INSERT INTO schema_migrations (version)
VALUES ('002_create_masters');

COMMIT;

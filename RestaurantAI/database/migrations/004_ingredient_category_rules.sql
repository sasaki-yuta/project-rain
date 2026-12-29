BEGIN;

LOCK TABLE ingredient_categories, ingredients
IN SHARE ROW EXCLUSIVE MODE;

-- 既存データの整合性確認
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM ingredients i
        JOIN ingredient_categories c
          ON c.id = i.category_id
         AND c.store_id = i.store_id
        WHERE i.is_active
          AND NOT c.is_active
    ) THEN
        RAISE EXCEPTION
            'Active ingredients belong to inactive categories';
    END IF;
END;
$$;

-- 有効食材のカテゴリチェック
CREATE FUNCTION check_ingredient_category_active()
RETURNS TRIGGER AS $$
DECLARE
    category_active BOOLEAN;
BEGIN
    IF NEW.is_active THEN

        SELECT is_active
          INTO category_active
          FROM ingredient_categories
         WHERE id = NEW.category_id
           AND store_id = NEW.store_id
         FOR SHARE;

        IF category_active IS DISTINCT FROM TRUE THEN
            RAISE EXCEPTION
                'Ingredient category is inactive or missing'
                USING ERRCODE = '23514';
        END IF;

    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_check_ingredient_category_active
BEFORE INSERT OR UPDATE OF
    store_id, category_id, is_active
ON ingredients
FOR EACH ROW
EXECUTE FUNCTION check_ingredient_category_active();

-- 有効食材が存在するカテゴリの無効化を禁止
CREATE FUNCTION prevent_ingredient_category_deactivation()
RETURNS TRIGGER AS $$
BEGIN
    IF OLD.is_active AND NOT NEW.is_active THEN

        IF EXISTS (
            SELECT 1
            FROM ingredients
            WHERE store_id = NEW.store_id
              AND category_id = NEW.id
              AND is_active = TRUE
        ) THEN
            RAISE EXCEPTION
                'Category contains active ingredients'
                USING ERRCODE = '23514';
        END IF;

    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_prevent_ingredient_category_deactivation
BEFORE UPDATE OF is_active
ON ingredient_categories
FOR EACH ROW
EXECUTE FUNCTION prevent_ingredient_category_deactivation();

INSERT INTO schema_migrations (version)
VALUES ('004_ingredient_category_rules');

COMMIT;

BEGIN;

-- 必要なマスターが存在することを確認

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM products
        WHERE store_id = 1
          AND code = 'P001'
          AND is_active = TRUE
    ) THEN
        RAISE EXCEPTION
            'Product P001 is missing or inactive';
    END IF;

    IF (
        SELECT COUNT(*)
        FROM ingredients
        WHERE store_id = 1
          AND code IN (
              'I001',
              'I002',
              'I003',
              'I004'
          )
          AND is_active = TRUE
    ) <> 4 THEN
        RAISE EXCEPTION
            'Required ingredients are missing or inactive';
    END IF;
END;
$$;

-- ========================================
-- ペペロンチーノ レシピマスター
-- ========================================

INSERT INTO recipes (
    store_id,
    product_id,
    name,
    servings,
    instructions,
    preparation_minutes,
    notes
)

SELECT
    p.store_id,
    p.id,
    'ペペロンチーノ 基本レシピ',
    1,
    '1. パスタを茹でる。
2. オリーブオイルでニンニクと唐辛子を加熱する。
3. 茹で汁を加えて乳化させる。
4. パスタを加えて和える。',
    15,
    '原価計算動作確認用レシピ'

FROM products p

WHERE p.store_id = 1
  AND p.code = 'P001'

ON CONFLICT (store_id, product_id)
DO NOTHING;

-- ========================================
-- レシピ明細
-- ========================================

INSERT INTO recipe_items (
    store_id,
    recipe_id,
    ingredient_id,
    quantity,
    sort_order,
    notes
)

SELECT
    r.store_id,
    r.id,
    i.id,
    d.quantity,
    d.sort_order,
    d.notes

FROM recipes r

JOIN products p
    ON p.store_id = r.store_id
    AND p.id = r.product_id

CROSS JOIN (
    VALUES
        ('I001', 100.000, 10, 'パスタ'),
        ('I002',  20.000, 20, 'オリーブオイル'),
        ('I003',  10.000, 30, 'ニンニク'),
        ('I004',   1.000, 40, '唐辛子')
) AS d(
    ingredient_code,
    quantity,
    sort_order,
    notes
)

JOIN ingredients i
    ON i.store_id = r.store_id
    AND i.code = d.ingredient_code

WHERE r.store_id = 1
  AND p.code = 'P001'

ON CONFLICT (
    store_id,
    recipe_id,
    ingredient_id
)
DO NOTHING;

COMMIT;

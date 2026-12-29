BEGIN;

-- 商品カテゴリ
INSERT INTO product_categories
    (store_id, name, sort_order)
VALUES
    (1, '前菜', 10),
    (1, 'パスタ', 20),
    (1, '肉料理', 30),
    (1, '魚料理', 40),
    (1, 'デザート', 50),
    (1, 'ワイン', 60),
    (1, 'その他ドリンク', 70)
ON CONFLICT (store_id, name) DO NOTHING;

-- 商品マスター
INSERT INTO products
    (store_id, category_id, code, name, selling_price)
SELECT
    1, c.id, v.code, v.name, v.price
FROM (
    VALUES
        ('P001', 'ペペロンチーノ', 'パスタ', 1200),
        ('P002', '牛肉の赤ワイン煮込み', '肉料理', 2800),
        ('P003', 'スズキのポワレ', '魚料理', 2400),
        ('P004', 'グリーンサラダ', '前菜', 800),
        ('P005', 'グラスワイン 赤', 'ワイン', 900)
) AS v(code, name, category, price)
JOIN product_categories c
    ON c.store_id = 1
    AND c.name = v.category
ON CONFLICT (store_id, code) DO NOTHING;

-- 食材カテゴリ
INSERT INTO ingredient_categories
    (store_id, name, sort_order)
VALUES
    (1, '野菜', 10),
    (1, '肉類', 20),
    (1, '魚介類', 30),
    (1, '乳製品', 40),
    (1, '乾物', 50),
    (1, '調味料', 60),
    (1, '飲料', 70)
ON CONFLICT (store_id, name) DO NOTHING;

-- 食材マスター
INSERT INTO ingredients (
    store_id,
    category_id,
    code,
    name,
    unit,
    standard_unit_cost,
    minimum_stock,
    shelf_life_days,
    storage_type
)
SELECT
    1, c.id, v.code, v.name, v.unit,
    v.cost, v.stock, v.shelf_life, v.storage
FROM (
    VALUES
        ('I001', 'パスタ', '乾物',
         'g', 0.30, 2000, 365, 'ambient'),

        ('I002', 'オリーブオイル', '調味料',
         'ml', 2.50, 500, 180, 'ambient'),

        ('I003', 'ニンニク', '野菜',
         'g', 1.20, 200, 14, 'refrigerated'),

        ('I004', '唐辛子', '調味料',
         'g', 5.00, 50, 180, 'ambient'),

        ('I005', '牛肉', '肉類',
         'g', 2.00, 1000, 3, 'refrigerated'),

        ('I006', '赤ワイン', '飲料',
         'ml', 1.20, 1500, NULL, 'ambient'),

        ('I007', '玉ねぎ', '野菜',
         'g', 0.30, 1000, 14, 'ambient'),

        ('I008', '人参', '野菜',
         'g', 0.30, 500, 7, 'refrigerated'),

        ('I009', 'バター', '乳製品',
         'g', 2.00, 500, 30, 'refrigerated'),

        ('I010', 'スズキ', '魚介類',
         'g', 2.50, 500, 2, 'refrigerated'),

        ('I011', 'レタス', '野菜',
         'g', 0.80, 500, 4, 'refrigerated'),

        ('I012', 'トマト', '野菜',
         'g', 0.60, 500, 5, 'refrigerated')
) AS v(
    code, name, category, unit,
    cost, stock, shelf_life, storage
)
JOIN ingredient_categories c
    ON c.store_id = 1
    AND c.name = v.category
ON CONFLICT (store_id, code) DO NOTHING;

-- 仕入先マスター（架空のテスト用業者）
INSERT INTO suppliers
    (store_id, code, name)
VALUES
    (1, 'S001', 'テスト青果卸売'),
    (1, 'S002', 'テスト精肉卸売'),
    (1, 'S003', 'テスト鮮魚卸売'),
    (1, 'S004', 'テスト業務用食品卸売'),
    (1, 'S005', 'テストワイン商会')
ON CONFLICT (store_id, code) DO NOTHING;

-- 仕入先別食材
INSERT INTO supplier_ingredients (
    store_id,
    supplier_id,
    ingredient_id,
    package_quantity,
    package_price,
    minimum_order_packages,
    lead_time_days
)
SELECT
    1, s.id, i.id,
    v.quantity, v.price, v.minimum, v.lead_time
FROM (
    VALUES
        ('S004', 'I001', 5000, 1500, 1, 2),
        ('S004', 'I002', 1000, 2500, 1, 2),
        ('S001', 'I003', 1000, 1200, 1, 1),
        ('S004', 'I004', 100, 500, 1, 2),
        ('S002', 'I005', 1000, 2000, 1, 1),
        ('S005', 'I006', 750, 900, 6, 2),
        ('S001', 'I007', 1000, 300, 1, 1),
        ('S001', 'I008', 1000, 300, 1, 1),
        ('S004', 'I009', 500, 1000, 1, 2),
        ('S003', 'I010', 1000, 2500, 1, 1),
        ('S001', 'I011', 1000, 800, 1, 1),
        ('S001', 'I012', 1000, 600, 1, 1)
) AS v(
    supplier_code, ingredient_code,
    quantity, price, minimum, lead_time
)
JOIN suppliers s
    ON s.store_id = 1
    AND s.code = v.supplier_code
JOIN ingredients i
    ON i.store_id = 1
    AND i.code = v.ingredient_code
ON CONFLICT (
    store_id, supplier_id, ingredient_id
) DO NOTHING;

COMMIT;

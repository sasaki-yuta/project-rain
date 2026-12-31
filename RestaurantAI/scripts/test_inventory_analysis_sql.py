import json
import re
import subprocess

from pathlib import Path
from decimal import Decimal


D = Decimal

ROOT = Path(__file__).resolve().parents[1]

SOURCE = (
    ROOT / "backend" / "inventory_analysis_sql.go"
).read_text(encoding="utf-8")


# Goソース内のSQL定数を取得する。
# SQL定数同士の連結にも対応する。
def extract_sql(name):
    pattern = (
        rf"^const\s+{re.escape(name)}\s*=\s*"
        r"(`[^`]*`(?:\s*\+\s*\w+\s*\+\s*`[^`]*`)*)"
    )

    match = re.search(
        pattern,
        SOURCE,
        flags=re.MULTILINE | re.DOTALL
    )

    if not match:
        raise RuntimeError(
            f"SQL定数が見つかりません: {name}"
        )

    expression = match.group(1)

    result = []

    for raw, reference in re.findall(
        r"`([^`]*)`|(\b\w+\b)",
        expression
    ):
        if reference:
            result.append(extract_sql(reference))
        else:
            result.append(raw)

    return "".join(result)


analysis_sql = extract_sql(
    "inventoryAnalysisSQL"
)

daily_sql = extract_sql(
    "inventoryAnalysisDailySQL"
)


# 一時テーブル・テスト専用データ
fixture = """
BEGIN;

SET LOCAL search_path = pg_temp, public;

CREATE TEMP TABLE ingredients (
    store_id BIGINT,
    id BIGINT,
    code TEXT,
    name TEXT,
    is_active BOOLEAN,
    standard_unit_cost NUMERIC
);

CREATE TEMP TABLE v_inventory_levels (
    store_id BIGINT,
    ingredient_id BIGINT,
    ingredient_name TEXT,
    unit TEXT,
    is_tracking BOOLEAN,
    stock_status TEXT,
    current_quantity NUMERIC,
    minimum_stock_quantity NUMERIC,
    safety_stock_quantity NUMERIC,
    tracking_started_at TIMESTAMPTZ
);

CREATE TEMP TABLE inventory_movements (
    id BIGINT,
    store_id BIGINT,
    ingredient_id BIGINT,
    movement_type TEXT,
    quantity_delta NUMERIC,
    quantity_after NUMERIC,
    sequence_no BIGINT,
    created_at TIMESTAMPTZ,
    reversal_of_movement_id BIGINT
);

CREATE TEMP TABLE sales (
    store_id BIGINT,
    id BIGINT,
    sale_number TEXT,
    status TEXT
);

CREATE TEMP TABLE sale_inventory_sync (
    store_id BIGINT,
    sale_id BIGINT,
    sync_status TEXT,
    applied_movement_count BIGINT,
    uninitialized_ingredient_count BIGINT,
    before_tracking_ingredient_count BIGINT,
    missing_snapshot_item_count BIGINT,
    skipped_ingredients JSONB,
    processed_at TIMESTAMPTZ
);


-- 食材情報
INSERT INTO pg_temp.ingredients VALUES
    (101, 11, 'I001', 'Test Pasta', TRUE, 2),
    (101, 12, 'I002', 'Uninitialized', FALSE, 1),
    (101, 13, 'I003', 'Negative Stock', TRUE, 3),
    (101, 14, 'I004', 'Recent Opening', TRUE, 5),
    (102, 21, 'I001', 'Other Store', TRUE, 7);


-- 現在庫
INSERT INTO pg_temp.v_inventory_levels VALUES
    (
        101, 11, 'Test Pasta',
        'g', TRUE, 'normal',
        1800, 1000, 500,
        '2026-12-20 09:00:00+09'
    ),
    (
        101, 12, 'Uninitialized',
        'g', FALSE, 'uninitialized',
        NULL, 100, 50,
        NULL
    ),
    (
        101, 13, 'Negative Stock',
        'g', TRUE, 'negative',
        -50, 100, 50,
        '2026-12-20 09:00:00+09'
    ),
    (
        101, 14, 'Recent Opening',
        'g', TRUE, 'normal',
        80, 20, 10,
        '2026-12-28 09:00:00+09'
    ),
    (
        102, 21, 'Other Store',
        'g', TRUE, 'normal',
        5000, 100, 50,
        '2026-12-20 09:00:00+09'
    );


-- パスタの移動履歴
INSERT INTO pg_temp.inventory_movements VALUES

    (
        1, 101, 11, 'opening',
        4700, 4700, 1,
        '2026-12-20 09:00:00+09', NULL
    ),

    -- JST 12月24日 00:00
    (
        2, 101, 11, 'sale',
        -300, 4400, 2,
        '2026-12-23 15:00:00+00', NULL
    ),

    (
        3, 101, 11, 'manual_issue',
        -100, 4300, 3,
        '2026-12-24 12:00:00+09', NULL
    ),

    (
        4, 101, 11, 'sale',
        -200, 4100, 4,
        '2026-12-25 12:00:00+09', NULL
    ),

    (
        5, 101, 11, 'waste',
        -200, 3900, 5,
        '2026-12-25 18:00:00+09', NULL
    ),

    (
        6, 101, 11, 'sale',
        -400, 3500, 6,
        '2026-12-26 12:00:00+09', NULL
    ),

    -- 後日取り消された売上
    (
        7, 101, 11, 'sale',
        -100, 3400, 7,
        '2026-12-27 12:00:00+09', NULL
    ),

    (
        8, 101, 11, 'sale',
        -800, 2600, 8,
        '2026-12-28 12:00:00+09', NULL
    ),

    -- 売上7の取消
    (
        9, 101, 11, 'sale_reversal',
        100, 2700, 9,
        '2026-12-29 12:00:00+09', 7
    ),

    (
        10, 101, 11, 'sale',
        -800, 1900, 10,
        '2026-12-30 12:00:00+09', NULL
    ),

    -- 当日の売上。平均出庫量には含めない。
    (
        11, 101, 11, 'sale',
        -100, 1800, 11,
        '2026-12-31 12:00:00+09', NULL
    );


-- マイナス在庫
INSERT INTO pg_temp.inventory_movements VALUES
    (
        12, 101, 13, 'opening',
        0, 0, 1,
        '2026-12-20 09:00:00+09', NULL
    ),
    (
        13, 101, 13, 'manual_issue',
        -50, -50, 2,
        '2026-12-23 12:00:00+09', NULL
    );


-- 観測日数が少ない食材
INSERT INTO pg_temp.inventory_movements VALUES
    (
        14, 101, 14, 'opening',
        100, 100, 1,
        '2026-12-28 09:00:00+09', NULL
    ),
    (
        15, 101, 14, 'manual_issue',
        -20, 80, 2,
        '2026-12-29 12:00:00+09', NULL
    );


-- 別店舗の在庫履歴
INSERT INTO pg_temp.inventory_movements VALUES
    (
        16, 102, 21, 'opening',
        5000, 5000, 1,
        '2026-12-20 09:00:00+09', NULL
    );


-- 売上データ
INSERT INTO pg_temp.sales VALUES
    (101, 1, 'S001', 'completed'),
    (101, 2, 'S002', 'cancelled'),
    (101, 3, 'S003', 'completed'),
    (101, 4, 'S004', 'completed'),
    (102, 1, 'S001', 'completed');


-- 売上と在庫の連携データ
INSERT INTO pg_temp.sale_inventory_sync VALUES
    (
        101, 1, 'partial', 1, 1, 0, 0,
        '[{"ingredient_id":12,"reason":"not_initialized"}]',
        '2026-12-31 12:00:00+09'
    ),
    (
        101, 2, 'not_applied', 0, 0, 0, 1,
        '[]',
        '2026-12-28 12:00:00+09'
    ),
    (
        101, 3, 'complete', 1, 0, 0, 0,
        '[]',
        '2026-12-29 12:00:00+09'
    ),
    (
        101, 4, 'not_applied', 0, 0, 0, 1,
        '[]',
        '2026-12-22 12:00:00+09'
    ),
    (
        102, 1, 'not_applied', 0, 0, 0, 1,
        '[]',
        '2026-12-29 12:00:00+09'
    );
"""


# 実際のBackendで使用しているSQLを実行する。
script = fixture + f"""

PREPARE qa_analysis(
    bigint, text, text, integer, integer, boolean
) AS
{analysis_sql.strip().rstrip(";")};

PREPARE qa_daily(
    bigint, text, text, integer, bigint
) AS
{daily_sql.strip().rstrip(";")};

EXECUTE qa_analysis(
    101, '2026-12-31', 'Asia/Tokyo', 7, 7, FALSE
);

EXECUTE qa_daily(
    101, '2026-12-31', 'Asia/Tokyo', 7, 11
);

EXECUTE qa_analysis(
    101, '2026-12-31', 'Asia/Tokyo', 7, 7, TRUE
);

EXECUTE qa_daily(
    101, '2026-12-31', 'Asia/Tokyo', 7, 14
);

ROLLBACK;
"""


result = subprocess.run(
    [
        "docker", "compose", "exec", "-T",
        "postgres",
        "psql",
        "-X",
        "-q",
        "-A",
        "-t",
        "-U", "restaurant_user",
        "-d", "restaurant_ai",
        "-v", "ON_ERROR_STOP=1"
    ],
    cwd=ROOT,
    input=script,
    capture_output=True,
    text=True,
    timeout=60
)


if result.returncode != 0:
    print(result.stderr)
    raise SystemExit(
        "在庫分析SQL実行失敗"
    )


outputs = [
    json.loads(line)
    for line in result.stdout.splitlines()
    if line.strip().startswith("{")
]

if len(outputs) != 4:
    raise AssertionError(
        f"分析結果の件数不一致: {len(outputs)}"
    )

analysis, daily, active_only, recent_daily = outputs


def check(condition, label):
    if not condition:
        raise AssertionError(label)

    print(f"[PASS] {label}")


items = {
    item["ingredient_id"]: item
    for item in analysis["items"]
}

pasta = items[11]

check(
    pasta["observed_days"] == 7,
    "分析日数"
)

check(
    D(pasta["sale_quantity"]) == D("2500"),
    "売上消費量・取消売上除外"
)

check(
    D(pasta["manual_issue_quantity"]) == D("100"),
    "手動出庫量"
)

check(
    D(pasta["waste_quantity"]) == D("200"),
    "廃棄量"
)

check(
    D(pasta["total_outflow_quantity"]) == D("2800"),
    "総出庫量"
)

check(
    D(pasta["waste_rate"]) == D("7.14"),
    "廃棄率"
)

check(
    D(pasta["average_daily_outflow"]) == D("400"),
    "平均出庫量"
)

check(
    D(pasta["remaining_days"]) == D("4.5"),
    "在庫残存日数"
)

check(
    D(pasta["recommended_quantity"]) == D("1500"),
    "仕入推奨数量"
)

check(
    D(pasta["valuation_amount"]) == D("3600"),
    "食材別在庫評価額"
)

check(
    items[12]["recommended_quantity"] is None,
    "未初期化食材の仕入推奨除外"
)

check(
    items[13]["valuation_amount"] is None,
    "マイナス在庫の評価額除外"
)

check(
    items[13]["remaining_days"] is None,
    "平均出庫量0の場合の処理"
)

check(
    items[14]["observed_days"] == 2,
    "在庫管理開始日の観測除外"
)

check(
    items[14]["recommended_quantity"] is None,
    "観測日数不足時の仕入推奨除外"
)

check(
    D(analysis["summary"]["valuation_amount"]) ==
    D("4000"),
    "店舗全体の在庫評価額"
)

check(
    analysis["summary"]["negative_stock_count"] == 1,
    "マイナス在庫数"
)

check(
    analysis["summary"]["ingredient_count"] == 4,
    "他店舗データの分離"
)

check(
    analysis["sync_alert_count"] == 1,
    "未連携売上の集計"
)

check(
    analysis["sync_alerts"][0]["sale_id"] == 1,
    "取消済み・期間外・他店舗の警告除外"
)

check(
    active_only["summary"]["ingredient_count"] == 3,
    "無効食材の除外"
)

days = {
    item["date"]: item
    for item in daily["items"]
}

check(
    len(days) == 7,
    "日次分析件数"
)

check(
    D(days["2026-12-24"]["sale_quantity"]) ==
    D("300"),
    "店舗タイムゾーンの日付境界"
)

check(
    D(days["2026-12-27"]["sale_quantity"]) == 0,
    "取消済み売上の日次消費量除外"
)

check(
    D(days["2026-12-30"]["closing_quantity"]) ==
    D("1900"),
    "日末在庫・当日移動除外"
)

recent_days = {
    item["date"]: item
    for item in recent_daily["items"]
}

check(
    recent_days["2026-12-27"]["closing_quantity"]
    is None,
    "在庫管理開始前の在庫表示"
)

check(
    recent_days["2026-12-28"]["is_observed"]
    is False,
    "開始当日の不完全観測除外"
)

print("")
print("=" * 55)
print("ALL INVENTORY ANALYSIS SQL TESTS PASSED")
print("=" * 55)
import argparse
import json

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from decimal import Decimal

from urllib.request import Request, build_opener, ProxyHandler
from urllib.error import HTTPError
from urllib.parse import urlencode


parser = argparse.ArgumentParser()

parser.add_argument(
    "--base-url",
    default="http://localhost:8081"
)

parser.add_argument("--store", type=int, required=True)
parser.add_argument("--other-store", type=int, required=True)

parser.add_argument("--ingredient-a", type=int, required=True)
parser.add_argument("--ingredient-b", type=int, required=True)
parser.add_argument("--ingredient-c", type=int, required=True)

parser.add_argument("--product", type=int, required=True)
parser.add_argument("--untracked-product", type=int, required=True)
parser.add_argument("--no-recipe-product", type=int, required=True)

args = parser.parse_args()

BASE_URL = args.base_url.rstrip("/")

STORE = args.store
OTHER_STORE = args.other_store

A = args.ingredient_a
B = args.ingredient_b
C = args.ingredient_c

PRODUCT = args.product
UNTRACKED_PRODUCT = args.untracked_product
NO_RECIPE_PRODUCT = args.no_recipe_product

D = Decimal


def check(condition, message):
    if not condition:
        raise AssertionError(message)


def passed(message):
    print(f"[PASS] {message}", flush=True)


def request(
    method,
    path,
    query=None,
    body=None,
    expected=200
):
    url = BASE_URL + path

    if query:
        url += "?" + urlencode(query)

    payload = None

    if body is not None:
        payload = json.dumps(
            body,
            ensure_ascii=False
        ).encode("utf-8")

    req = Request(
        url,
        data=payload,
        method=method,
        headers={
            "Content-Type": "application/json",
            "Accept": "application/json"
        }
    )

    opener = build_opener(ProxyHandler({}))

    try:
        with opener.open(req, timeout=30) as res:
            status = res.status
            raw = res.read().decode("utf-8")

    except HTTPError as err:
        status = err.code
        raw = err.read().decode("utf-8")

    allowed = (
        expected
        if isinstance(expected, tuple)
        else (expected,)
    )

    if status not in allowed:
        raise AssertionError(
            f"{method} {path}\n"
            f"期待値: {allowed}\n"
            f"HTTP: {status}\n"
            f"Response: {raw}"
        )

    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        data = raw

    return status, data


def get(path, query=None):
    return request(
        "GET",
        path,
        query=query
    )[1]


def level(ingredient_id, store_id=STORE):
    return get(
        f"/api/inventory/{ingredient_id}",
        {"store_id": store_id}
    )


def check_quantity(ingredient_id, expected):
    result = level(ingredient_id)

    actual = result["current_quantity"]

    check(
        actual is not None
        and D(str(actual)) == D(str(expected)),
        f"食材{ingredient_id}: "
        f"期待在庫={expected}, 実在庫={actual}"
    )

    return result


def version(ingredient_id):
    return int(
        level(ingredient_id)["movement_version"]
    )


def check_status(ingredient_id, expected):
    actual = level(ingredient_id)["stock_status"]

    check(
        actual == expected,
        f"在庫状態: expected={expected}, actual={actual}"
    )


def move(
    path,
    ingredient_id,
    field,
    value,
    expected_quantity,
    extra=None
):
    before = level(ingredient_id)

    body = {
        "store_id": STORE,
        "ingredient_id": ingredient_id,
        field: str(value),
        "reason": f"QA inventory test: {path}"
    }

    if extra:
        body.update(extra)

    _, result = request(
        "POST",
        f"/api/inventory/{path}",
        body=body,
        expected=201
    )

    movement = result["movement"]
    after = check_quantity(
        ingredient_id,
        expected_quantity
    )

    old_quantity = D(
        str(before["current_quantity"] or "0")
    )

    check(
        D(movement["quantity_before"]) ==
        old_quantity,
        "移動前数量不一致"
    )

    check(
        D(movement["quantity_after"]) ==
        D(str(expected_quantity)),
        "移動後数量不一致"
    )

    check(
        D(movement["quantity_delta"]) ==
        D(str(expected_quantity)) - old_quantity,
        "在庫移動量不一致"
    )

    check(
        after["movement_version"] ==
        before["movement_version"] + 1,
        "在庫バージョン不一致"
    )

    passed(
        f"{path}: 食材{ingredient_id} "
        f"{old_quantity} → {expected_quantity}"
    )

    return result


def stocktake(ingredient_id, quantity):
    return move(
        "stocktakes",
        ingredient_id,
        "counted_quantity",
        quantity,
        quantity,
        {
            "expected_version":
                version(ingredient_id)
        }
    )


def sale_body(items, sold_at=None):
    body = {
        "store_id": STORE,
        "customer_count": 1,
        "payment_method": "cash",
        "notes": "QA inventory integration test",
        "items": items
    }

    if sold_at is not None:
        body["sold_at"] = sold_at

    return body


def preview(items):
    return request(
        "POST",
        "/api/sales/preview",
        body=sale_body(items),
        expected=200
    )[1]


def ingredient_totals(sale):
    totals = {}

    for item in sale["items"]:
        for ingredient in item["ingredients"]:
            ingredient_id = ingredient["ingredient_id"]

            totals[ingredient_id] = (
                totals.get(ingredient_id, D("0"))
                + D(ingredient["quantity"])
            )

    return totals


def create_sale(items, sold_at=None):
    result = request(
        "POST",
        "/api/sales",
        body=sale_body(items, sold_at),
        expected=201
    )[1]

    check(
        result["status"] == "completed",
        "売上登録状態不一致"
    )

    print(f"  Sale ID: {result['id']}")

    return result


def cancel_sale(sale_id, expected=200):
    return request(
        "POST",
        f"/api/sales/{sale_id}/cancel",
        query={"store_id": STORE},
        body={"reason": "QA test cancellation"},
        expected=expected
    )[1]


def movements(sale_id):
    result = get(
        "/api/inventory/movements",
        {
            "store_id": STORE,
            "sale_id": sale_id,
            "limit": 200
        }
    )

    return result["items"]


def analysis():
    return get(
        "/api/inventory/analysis",
        {
            "store_id": STORE,
            "days": 7,
            "cover_days": 7
        }
    )


def get_sync_alert(sale_id):
    result = analysis()

    for alert in result["sync_alerts"]:
        if alert["sale_id"] == sale_id:
            return alert

    return None


def check_alert(ingredient_id):
    result = get(
        "/api/inventory/alerts",
        {
            "store_id": STORE,
            "limit": 200
        }
    )

    check(
        any(
            item["ingredient_id"] == ingredient_id
            for item in result["items"]
        ),
        "在庫アラートが存在しません"
    )


# ==========================================
# 1. テスト環境の事前確認
# ==========================================

check(STORE != OTHER_STORE, "店舗IDが同じです")

check(
    len({A, B, C}) == 3,
    "食材IDが重複しています"
)

check(
    len({
        PRODUCT,
        UNTRACKED_PRODUCT,
        NO_RECIPE_PRODUCT
    }) == 3,
    "商品IDが重複しています"
)

stores = get("/api/stores")

if isinstance(stores, dict):
    stores = stores["items"]

store_map = {
    item["id"]: item["name"]
    for item in stores
}

check(
    store_map.get(STORE) == "QA-INV-Main",
    "テスト専用店舗ではありません"
)

check(
    store_map.get(OTHER_STORE) == "QA-INV-Other",
    "比較用テスト店舗ではありません"
)

inventory = get(
    "/api/inventory",
    {
        "store_id": STORE,
        "limit": 200
    }
)

check(
    inventory["total_count"] == 3,
    "テスト店舗の食材は3件にしてください"
)

check(
    {
        item["ingredient_id"]
        for item in inventory["items"]
    } == {A, B, C},
    "テスト食材のIDが一致しません"
)

other_inventory = get(
    "/api/inventory",
    {"store_id": OTHER_STORE}
)

check(
    other_inventory["total_count"] == 0,
    "比較用店舗に食材が存在します"
)

sales = get(
    "/api/sales",
    {"store_id": STORE}
)

check(
    sales["total_count"] == 0,
    "既存売上があります。新しいテスト店舗を使用してください"
)

for ingredient_id in [A, B, C]:
    item = level(ingredient_id)

    check(
        not item["is_tracking"],
        "開始在庫登録済みです。再実行できません"
    )

    check(
        item["movement_version"] == 0,
        "既存の在庫移動履歴があります"
    )

check(
    ingredient_totals(
        preview([{
            "product_id": PRODUCT,
            "quantity": 1
        }])
    ) == {
        A: D("100"),
        B: D("10")
    },
    "テストパスタ料理のレシピ不一致"
)

check(
    ingredient_totals(
        preview([{
            "product_id": UNTRACKED_PRODUCT,
            "quantity": 1
        }])
    ) == {
        C: D("100")
    },
    "テスト未初期化料理のレシピ不一致"
)

check(
    ingredient_totals(
        preview([{
            "product_id": NO_RECIPE_PRODUCT,
            "quantity": 1
        }])
    ) == {},
    "レシピなし商品に食材情報が存在します"
)

analysis()

passed("テスト専用店舗・食材・レシピ確認")


# ==========================================
# 2. 開始在庫・在庫設定
# ==========================================

for ingredient_id, minimum, safety in [
    (A, "200", "150"),
    (B, "100", "50"),
    (C, "100", "50")
]:
    request(
        "PUT",
        f"/api/inventory/{ingredient_id}/settings",
        query={"store_id": STORE},
        body={
            "minimum_stock_quantity": minimum,
            "safety_stock_quantity": safety
        }
    )

    check(
        not level(ingredient_id)["is_tracking"],
        "設定更新だけで在庫管理が開始されました"
    )

passed("最低在庫・安全在庫設定")

move(
    "opening", A,
    "counted_quantity", 1000, 1000
)

move(
    "opening", B,
    "counted_quantity", 500, 500
)

check_quantity(A, 1000)

request(
    "POST",
    "/api/inventory/opening",
    body={
        "store_id": STORE,
        "ingredient_id": A,
        "counted_quantity": "1000",
        "reason": "duplicate opening test"
    },
    expected=409
)

check_quantity(A, 1000)

passed("二重開始在庫登録防止")


# ==========================================
# 3. 手動在庫移動
# ==========================================

move("receipts", A, "quantity", 500, 1500)

move("issues", A, "quantity", 200, 1300)

move("waste", A, "quantity", 50, 1250)

move(
    "adjustments", A,
    "quantity_delta", -25, 1225
)

stocktake(A, 1200)


# ==========================================
# 4. 異常入力
# ==========================================

old_version = version(A)

request(
    "POST",
    "/api/inventory/receipts",
    body={
        "store_id": STORE,
        "ingredient_id": A,
        "quantity": "-100",
        "reason": "invalid receipt test"
    },
    expected=400
)

check_quantity(A, 1200)

check(
    version(A) == old_version,
    "無効入力で在庫が更新されました"
)

passed("不正な入庫数量の拒否")

request(
    "POST",
    "/api/inventory/receipts",
    body={
        "store_id": STORE,
        "ingredient_id": C,
        "quantity": "100",
        "reason": "uninitialized receipt test"
    },
    expected=409
)

check(
    not level(C)["is_tracking"],
    "未初期化在庫が変更されました"
)

passed("未初期化在庫への入庫防止")


# ==========================================
# 5. 在庫不足・マイナス在庫
# ==========================================

stocktake(A, 200)

check_status(A, "low")
check_alert(A)

passed("在庫不足アラート")

move(
    "issues", A,
    "quantity", 250, -50
)

check_status(A, "negative")
check_alert(A)

passed("マイナス在庫アラート")

move(
    "receipts", A,
    "quantity", 1050, 1000
)

check_status(A, "normal")

passed("在庫不足解消")


# ==========================================
# 6. 同時棚卸
# ==========================================

current_version = version(A)


def concurrent_stocktake(quantity):
    return request(
        "POST",
        "/api/inventory/stocktakes",
        body={
            "store_id": STORE,
            "ingredient_id": A,
            "counted_quantity": str(quantity),
            "expected_version": current_version,
            "reason": "concurrent stocktake test"
        },
        expected=(201, 409)
    )


with ThreadPoolExecutor(max_workers=2) as pool:
    results = list(
        pool.map(
            concurrent_stocktake,
            [990, 980]
        )
    )

statuses = sorted(
    status for status, _ in results
)

check(
    statuses == [201, 409],
    f"同時棚卸の結果が不正: {statuses}"
)

winner = next(
    data for status, data in results
    if status == 201
)

check_quantity(
    A,
    winner["inventory"]["current_quantity"]
)

check(
    version(A) == current_version + 1,
    "同時棚卸で複数更新されました"
)

passed("同時棚卸の二重更新防止")

stocktake(A, 1000)


# ==========================================
# 7. 売上・在庫自動連携
# ==========================================

items = [
    {
        "product_id": PRODUCT,
        "quantity": 2
    },
    {
        "product_id": PRODUCT,
        "quantity": 1
    }
]

old_a_version = version(A)
old_b_version = version(B)

calculation = preview(items)

check(
    ingredient_totals(calculation) == {
        A: D("300"),
        B: D("30")
    },
    "プレビューの消費量不一致"
)

check_quantity(A, 1000)
check_quantity(B, 500)

check(
    version(A) == old_a_version
    and version(B) == old_b_version,
    "プレビューで在庫が更新されました"
)

passed("売上プレビューは在庫を変更しない")

sale = create_sale(items)
sale_id = sale["id"]

check_quantity(A, 700)
check_quantity(B, 470)

sale_moves = movements(sale_id)

check(
    len(sale_moves) == 2,
    "同一食材の出庫が集約されていません"
)

check(
    all(
        row["movement_type"] == "sale"
        for row in sale_moves
    ),
    "売上移動種別不一致"
)

check(
    {
        row["ingredient_id"]: D(row["quantity_delta"])
        for row in sale_moves
    } == {
        A: D("-300"),
        B: D("-30")
    },
    "自動出庫量不一致"
)

check(
    get_sync_alert(sale_id) is None,
    "正常な売上が未連携として検出されました"
)

passed("売上登録・食材自動減算")


# ==========================================
# 8. 売上取消
# ==========================================

cancelled = cancel_sale(sale_id)

check(
    cancelled["status"] == "cancelled",
    "売上取消状態不一致"
)

check_quantity(A, 1000)
check_quantity(B, 500)

all_moves = movements(sale_id)

check(
    len(all_moves) == 4,
    "売上取消履歴数不一致"
)

original_ids = {
    row["id"]
    for row in all_moves
    if row["movement_type"] == "sale"
}

reversal_ids = {
    row["reversal_of_movement_id"]
    for row in all_moves
    if row["movement_type"] == "sale_reversal"
}

check(
    original_ids == reversal_ids,
    "元の売上移動との関連付け不一致"
)

for ingredient_id in [A, B]:
    net = sum(
        D(row["quantity_delta"])
        for row in all_moves
        if row["ingredient_id"] == ingredient_id
    )

    check(net == 0, "取消後の在庫増減量が0ではありません")

passed("売上取消・在庫復元")

cancel_sale(sale_id, expected=409)

check_quantity(A, 1000)
check_quantity(B, 500)

passed("二重売上取消防止")


# ==========================================
# 9. 一部未連携売上
# ==========================================

partial = create_sale([
    {
        "product_id": PRODUCT,
        "quantity": 1
    },
    {
        "product_id": UNTRACKED_PRODUCT,
        "quantity": 1
    },
    {
        "product_id": NO_RECIPE_PRODUCT,
        "quantity": 1
    }
])

check_quantity(A, 900)
check_quantity(B, 490)

check(
    not level(C)["is_tracking"],
    "未初期化食材が減算されました"
)

alert = get_sync_alert(partial["id"])

check(
    alert is not None
    and alert["sync_status"] == "partial",
    "一部未連携売上が検出されません"
)

check(
    alert["applied_movement_count"] == 2,
    "連携済み食材数不一致"
)

check(
    alert["uninitialized_ingredient_count"] == 1,
    "未初期化食材数不一致"
)

check(
    alert["missing_snapshot_item_count"] == 1,
    "レシピなし明細数不一致"
)

passed("未初期化食材・レシピなし明細検出")

cancel_sale(partial["id"])

check_quantity(A, 1000)
check_quantity(B, 500)

check(
    get_sync_alert(partial["id"]) is None,
    "取消済み売上のアラートが残りました"
)

passed("一部未連携売上の取消")


# ==========================================
# 10. 在庫管理開始前の売上
# ==========================================

tracking_start = level(A)["tracking_started_at"]

past_date = (
    datetime.fromisoformat(
        tracking_start.replace("Z", "+00:00")
    ) - timedelta(days=1)
).isoformat()

past_sale = create_sale(
    [{
        "product_id": PRODUCT,
        "quantity": 1
    }],
    sold_at=past_date
)

check(
    len(movements(past_sale["id"])) == 0,
    "開始前の売上で在庫が減算されました"
)

alert = get_sync_alert(past_sale["id"])

check(
    alert is not None
    and alert["sync_status"] == "not_applied"
    and alert["before_tracking_ingredient_count"] == 2,
    "開始前売上の連携結果不一致"
)

cancel_sale(past_sale["id"])

check_quantity(A, 1000)
check_quantity(B, 500)

passed("過去売上による二重減算防止")


# ==========================================
# 11. 多店舗対応
# ==========================================

request(
    "GET",
    f"/api/inventory/{A}",
    query={"store_id": OTHER_STORE},
    expected=404
)

request(
    "GET",
    f"/api/inventory/analysis/{A}/daily",
    query={
        "store_id": OTHER_STORE,
        "days": 7
    },
    expected=404
)

request(
    "POST",
    "/api/inventory/receipts",
    body={
        "store_id": OTHER_STORE,
        "ingredient_id": A,
        "quantity": "100",
        "reason": "cross-store inventory test"
    },
    expected=404
)

check_quantity(A, 1000)

passed("他店舗の食材参照・更新防止")


# ==========================================
# 12. 在庫分析
# ==========================================

result = analysis()

check(
    result["summary"]["tracked_count"] == 2,
    "在庫管理中食材数不一致"
)

check(
    result["summary"]["uninitialized_count"] == 1,
    "未初期化食材数不一致"
)

check(
    result["summary"]["low_stock_count"] == 0,
    "在庫不足数不一致"
)

check(
    result["summary"]["negative_stock_count"] == 0,
    "マイナス在庫数不一致"
)

check(
    D(result["summary"]["valuation_amount"]) == D("2500"),
    "在庫評価額不一致"
)

check(
    result["sync_alert_count"] == 0,
    "取消済みの未連携売上が集計されています"
)

daily = get(
    f"/api/inventory/analysis/{A}/daily",
    {
        "store_id": STORE,
        "days": 7
    }
)

check(
    len(daily["items"]) == 7,
    "日次分析の日数不一致"
)

for item in result["items"]:
    if item["observed_days"] < 7:
        check(
            item["recommended_quantity"] is None,
            "観測日数不足で仕入推奨が算出されました"
        )

passed("在庫分析・評価額・観測日数確認")

request(
    "GET",
    "/api/inventory/analysis",
    query={
        "store_id": STORE,
        "days": 1000
    },
    expected=400
)

passed("分析パラメータの入力チェック")


print("")
print("=" * 55)
print("ALL INVENTORY API TESTS PASSED")
print("=" * 55)
print(f"Test store ID: {STORE}")
print(f"Comparison store ID: {OTHER_STORE}")
print("Final inventory A: 1000")
print("Final inventory B: 500")
print("Final inventory C: not initialized")
print("Final valuation: 2500")
print("=" * 55)
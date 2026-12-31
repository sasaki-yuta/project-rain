import argparse
import copy
import csv
import io
import json
import urllib.error
import urllib.parse
import urllib.request

from datetime import date, datetime, time, timedelta
from decimal import Decimal, ROUND_HALF_UP, getcontext
from uuid import uuid4
from zoneinfo import ZoneInfo


getcontext().prec = 50

MONEY_FIELDS = (
    "gross_amount",
    "discount_amount",
    "net_amount",
    "known_food_cost_amount",
)

COUNT_FIELDS = (
    "item_count",
    "total_quantity",
    "unknown_cost_item_count",
)

TOTAL_FIELDS = MONEY_FIELDS + COUNT_FIELDS

SUMMARY_FIELDS = (
    "sale_count",
    "customer_count",
    "unknown_customer_sale_count",
)


def decimal(value):
    return Decimal(str(value))


def rounded(value):
    return value.quantize(
        Decimal("0.01"),
        rounding=ROUND_HALF_UP,
    )


def equal(actual, expected, label):
    if actual != expected:
        raise AssertionError(
            f"{label}: "
            f"expected={expected!r}, "
            f"actual={actual!r}"
        )


def passed(message):
    print(f"[PASS] {message}", flush=True)


def rows(value):
    if isinstance(value, list):
        return value

    return value["items"]


class API:
    def __init__(self, base_url):
        self.base_url = base_url.rstrip("/")

    def request(
        self,
        path,
        query=None,
        body=None,
        expected=200,
        raw=False,
    ):
        url = self.base_url + path

        if query:
            url += "?" + urllib.parse.urlencode(query)

        headers = {
            "Accept": "application/json",
        }

        payload = None

        if body is not None:
            payload = json.dumps(
                body,
                ensure_ascii=False,
            ).encode("utf-8")

            headers["Content-Type"] = "application/json"

        request = urllib.request.Request(
            url,
            data=payload,
            headers=headers,
            method="POST" if body is not None else "GET",
        )

        try:
            with urllib.request.urlopen(
                request,
                timeout=30,
            ) as response:
                status = response.status
                data = response.read()
                response_headers = response.headers

        except urllib.error.HTTPError as error:
            status = error.code
            data = error.read()
            response_headers = error.headers

        if status != expected:
            raise AssertionError(
                f"{path}: "
                f"expected HTTP {expected}, "
                f"actual HTTP {status}\n"
                f"{data.decode('utf-8', errors='replace')}"
            )

        if raw:
            return data, response_headers

        try:
            return json.loads(data)
        except json.JSONDecodeError:
            return data.decode(
                "utf-8",
                errors="replace",
            )


def totals_value(totals, key):
    return decimal(totals[key])


def check_totals(totals):
    gross = decimal(totals["gross_amount"])
    discount = decimal(totals["discount_amount"])
    net = decimal(totals["net_amount"])
    known_cost = decimal(
        totals["known_food_cost_amount"]
    )

    unknown_count = totals["unknown_cost_item_count"]

    equal(
        gross - discount,
        net,
        "値引き後売上",
    )

    if unknown_count == 0:
        equal(
            totals["is_cost_complete"],
            True,
            "原価確定状態",
        )

        cost = decimal(totals["food_cost_amount"])

        equal(
            cost,
            known_cost,
            "確定原価と判明原価の一致",
        )

        equal(
            decimal(totals["food_cost_margin"]),
            net - cost,
            "食材原価差引額",
        )

        if net == 0:
            equal(
                totals["food_cost_rate"],
                None,
                "売上0円時の原価率",
            )
        else:
            expected_rate = rounded(
                cost / net * Decimal(100)
            )

            equal(
                decimal(totals["food_cost_rate"]),
                expected_rate,
                "食材原価率",
            )

    else:
        equal(
            totals["is_cost_complete"],
            False,
            "原価未確定状態",
        )

        for key in (
            "food_cost_amount",
            "food_cost_margin",
            "food_cost_rate",
        ):
            equal(
                totals[key],
                None,
                f"原価未確定時の{key}",
            )


def check_summary(summary):
    check_totals(summary["totals"])

    net = decimal(summary["totals"]["net_amount"])

    sale_count = summary["sale_count"]

    customer_count = summary["customer_count"]

    unknown = summary["unknown_customer_sale_count"]

    if sale_count == 0:
        equal(
            summary["average_sale_amount"],
            None,
            "会計0件時の平均会計額",
        )
    else:
        equal(
            decimal(summary["average_sale_amount"]),
            rounded(net / sale_count),
            "平均会計額",
        )

    if customer_count == 0 or unknown > 0:
        equal(
            summary["average_customer_amount"],
            None,
            "客単価未確定",
        )
    else:
        equal(
            decimal(summary["average_customer_amount"]),
            rounded(net / customer_count),
            "客単価",
        )


def query_range(store_id, date_from, date_to):
    return {
        "store_id": store_id,
        "date_from": date_from.isoformat(),
        "date_to": date_to.isoformat(),
    }


def get_summary(api, query):
    result = api.request(
        "/api/sales/summary",
        query=query,
    )

    equal(
        result["store_id"],
        query["store_id"],
        "サマリー店舗ID",
    )

    equal(
        result["date_from"],
        query["date_from"],
        "サマリー開始日",
    )

    equal(
        result["date_to"],
        query["date_to"],
        "サマリー終了日",
    )

    check_summary(result)

    return result


def get_csv_rows(api, query):
    data, headers = api.request(
        "/api/sales/export",
        query=query,
        raw=True,
    )

    equal(
        "text/csv" in headers.get("Content-Type", ""),
        True,
        "CSV Content-Type",
    )

    equal(
        data.startswith(b"\xef\xbb\xbf"),
        True,
        "CSV UTF-8 BOM",
    )

    text = data.decode("utf-8-sig")

    return list(
        csv.DictReader(io.StringIO(text))
    )


def report_snapshot(api, query):
    summary = get_summary(api, query)

    days = rows(
        api.request(
            "/api/sales/by-day",
            query=query,
        )
    )

    products = rows(
        api.request(
            "/api/sales/by-product",
            query=query,
        )
    )

    hours = rows(
        api.request(
            "/api/sales/by-hour",
            query=query,
        )
    )

    start = date.fromisoformat(
        query["date_from"]
    )

    end = date.fromisoformat(
        query["date_to"]
    )

    expected_dates = [
        (start + timedelta(days=i)).isoformat()
        for i in range((end - start).days + 1)
    ]

    equal(
        [row["business_date"] for row in days],
        expected_dates,
        "日別集計の日付範囲",
    )

    equal(
        [row["hour"] for row in hours],
        list(range(24)),
        "時間帯別集計の0時から23時",
    )

    for name, report in (
        ("日別", days),
        ("商品別", products),
        ("時間帯別", hours),
    ):
        for item in report:
            check_totals(item["totals"])

        for key in TOTAL_FIELDS:
            amount = sum(
                (
                    totals_value(item["totals"], key)
                    for item in report
                ),
                Decimal(0),
            )

            equal(
                amount,
                totals_value(summary["totals"], key),
                f"{name}集計の{key}",
            )

    # 商品別の会計件数は同一会計が
    # 複数商品に含まれるため合計しない。
    for name, report in (
        ("日別", days),
        ("時間帯別", hours),
    ):
        for item in report:
            check_summary(item)

        for key in SUMMARY_FIELDS:
            equal(
                sum(item[key] for item in report),
                summary[key],
                f"{name}集計の{key}",
            )

    csv_rows = get_csv_rows(
        api,
        query,
    )

    csv_fields = {
        "値引き前売上": "gross_amount",
        "値引き": "discount_amount",
        "売上金額": "net_amount",
        "食材原価": "known_food_cost_amount",
        "数量": "total_quantity",
    }

    for csv_key, total_key in csv_fields.items():
        total = sum(
            (
                decimal(item[csv_key] or "0")
                for item in csv_rows
            ),
            Decimal(0),
        )

        equal(
            total,
            totals_value(summary["totals"], total_key),
            f"CSVの{csv_key}合計",
        )

    equal(
        len(csv_rows),
        summary["totals"]["item_count"],
        "CSV明細件数",
    )

    return {
        "summary": summary,
        "days": days,
        "products": products,
        "hours": hours,
        "csv": csv_rows,
    }


def sales_list_count(api, query):
    result = api.request(
        "/api/sales",
        query={
            **query,
            "limit": 1,
            "offset": 0,
        },
    )

    if len(result["items"]) > 1:
        raise AssertionError(
            "ページング制限が正しくありません"
        )

    return result["total_count"]


def find_sale_in_list(
    api,
    query,
    sale_id,
    status,
    product_id,
):
    offset = 0
    limit = 50

    while True:
        result = api.request(
            "/api/sales",
            query={
                **query,
                "status": status,
                "product_id": product_id,
                "limit": limit,
                "offset": offset,
            },
        )

        items = result["items"]

        for item in items:
            equal(
                item["store_id"],
                query["store_id"],
                "一覧の店舗ID",
            )

            equal(
                item["status"],
                status,
                "一覧の売上状態",
            )

            if item["id"] == sale_id:
                return item

        offset += len(items)

        if (
            not items
            or offset >= result["total_count"]
        ):
            raise AssertionError(
                f"売上一覧にID {sale_id} がありません"
            )


def check_group_delta(
    old_rows,
    new_rows,
    group_key,
    group_value,
    expected_amount,
    expected_quantity,
):
    before = next(
        (
            row for row in old_rows
            if row[group_key] == group_value
        ),
        None,
    )

    after = next(
        (
            row for row in new_rows
            if row[group_key] == group_value
        ),
        None,
    )

    if after is None:
        raise AssertionError(
            f"集計グループが存在しません: "
            f"{group_key}={group_value}"
        )

    before_amount = (
        decimal(before["totals"]["net_amount"])
        if before else Decimal(0)
    )

    before_quantity = (
        decimal(before["totals"]["total_quantity"])
        if before else Decimal(0)
    )

    equal(
        decimal(after["totals"]["net_amount"])
        - before_amount,
        decimal(expected_amount),
        f"{group_key}={group_value}の売上増加量",
    )

    equal(
        decimal(after["totals"]["total_quantity"])
        - before_quantity,
        decimal(expected_quantity),
        f"{group_key}={group_value}の販売数量増加量",
    )


def run(args):
    api = API(args.base_url)

    stores = rows(api.request("/api/stores"))

    store_map = {
        store["id"]: store
        for store in stores
    }

    if args.store == args.other_store:
        raise ValueError(
            "テスト店舗と比較店舗は別々に指定してください"
        )

    if (
        args.store not in store_map
        or args.other_store not in store_map
    ):
        raise ValueError(
            "指定した店舗IDが存在しません"
        )

    products = rows(
        api.request(
            "/api/products",
            query={"store_id": args.store},
        )
    )

    active_products = {
        product["id"]: product
        for product in products
        if product["is_active"]
    }

    if (
        args.product_a == args.product_b
        or args.product_a not in active_products
        or args.product_b not in active_products
    ):
        raise ValueError(
            "異なる有効商品を2つ指定してください"
        )

    timezone = ZoneInfo(
        store_map[args.store].get("timezone")
        or "Asia/Tokyo"
    )

    test_date = (
        date.fromisoformat(args.date)
        if args.date
        else datetime.now(timezone).date()
    )

    date_from = test_date - timedelta(days=1)

    sold_at = datetime.combine(
        test_date,
        time(12, 30),
        tzinfo=timezone,
    )

    query = query_range(
        args.store,
        date_from,
        test_date,
    )

    other_query = query_range(
        args.other_store,
        date_from,
        test_date,
    )

    marker = f"STEP-F-{uuid4().hex[:12]}"

    sale_id = None
    cancelled = False

    print(f"テスト店舗: {args.store}")
    print(f"比較店舗: {args.other_store}")
    print(f"商品A: {active_products[args.product_a]['name']}")
    print(f"商品B: {active_products[args.product_b]['name']}")
    print(f"テスト日: {test_date}")
    print(f"テスト識別子: {marker}", flush=True)

    body = {
        "store_id": args.store,
        "sold_at": sold_at.isoformat(),
        "customer_count": 2,
        "payment_method": "cash",
        "notes": marker,
        "items": [
            {
                "product_id": args.product_a,
                "quantity": 3,
                "unit_price": "1200.00",
                "discount_amount": "300.00",
            },
            {
                "product_id": args.product_b,
                "quantity": 1,
                "unit_price": "2800.00",
                "discount_amount": "0.00",
            },
        ],
    }

    try:
        # 1. 登録前の集計を保存
        baseline = report_snapshot(
            api,
            query,
        )

        other_baseline = get_summary(
            api,
            other_query,
        )

        before_count = sales_list_count(
            api,
            query,
        )

        passed("登録前の各集計とCSVの整合性")

        # 2. 売上プレビュー
        preview = api.request(
            "/api/sales/preview",
            body=body,
        )

        check_totals(preview["totals"])

        expected_values = {
            "gross_amount": "6400.00",
            "discount_amount": "300.00",
            "net_amount": "6100.00",
            "total_quantity": "4",
            "item_count": "2",
        }

        for key, expected in expected_values.items():
            equal(
                decimal(preview["totals"][key]),
                decimal(expected),
                f"プレビューの{key}",
            )

        equal(
            preview["totals"]["is_cost_complete"],
            True,
            "テスト商品の原価確定",
        )

        # 明細原価 = 販売数 × 保存精度の1食原価
        predicted_cost = Decimal(0)

        for item in preview["items"]:
            cost = rounded(
                decimal(item["unit_food_cost"])
                * decimal(item["quantity"])
            )

            equal(
                decimal(item["food_cost_amount"]),
                cost,
                "プレビュー明細原価",
            )

            predicted_cost += cost

        equal(
            decimal(preview["totals"]["food_cost_amount"]),
            predicted_cost,
            "プレビュー原価合計",
        )

        equal(
            sales_list_count(api, query),
            before_count,
            "プレビューがDBに登録されないこと",
        )

        passed("売上プレビュー・原価計算")

        # 3. 異常系
        invalid = copy.deepcopy(body)
        invalid["items"][0]["quantity"] = 0

        api.request(
            "/api/sales/preview",
            body=invalid,
            expected=400,
        )

        invalid = copy.deepcopy(body)
        invalid["items"][0]["unit_price"] = "-100.00"

        api.request(
            "/api/sales/preview",
            body=invalid,
            expected=400,
        )

        invalid = copy.deepcopy(body)
        invalid["items"][0]["discount_amount"] = "3601.00"

        api.request(
            "/api/sales/preview",
            body=invalid,
            expected=400,
        )

        invalid = copy.deepcopy(body)
        invalid["store_id"] = args.other_store

        api.request(
            "/api/sales/preview",
            body=invalid,
            expected=400,
        )

        api.request(
            "/api/sales/summary",
            query={
                **query,
                "date_from": query["date_to"],
                "date_to": query["date_from"],
            },
            expected=400,
        )

        equal(
            sales_list_count(api, query),
            before_count,
            "異常系実行後の会計件数",
        )

        passed("不正数量・負価格・過大値引き・店舗・期間")

        # 4. 売上登録
        created = api.request(
            "/api/sales",
            body=body,
            expected=201,
        )

        sale_id = created["id"]

        print(
            f"登録したテスト売上ID: {sale_id}",
            flush=True,
        )

        equal(created["store_id"], args.store, "登録店舗")
        equal(created["status"], "completed", "登録状態")
        equal(created["notes"], marker, "テスト識別子")
        equal(created["customer_count"], 2, "登録客数")
        equal(created["business_date"], test_date.isoformat(), "営業日")

        check_totals(created["totals"])

        for key in TOTAL_FIELDS:
            equal(
                totals_value(created["totals"], key),
                totals_value(preview["totals"], key),
                f"プレビューと保存結果の{key}",
            )

        passed("売上登録")

        # 5. 詳細取得
        detail = api.request(
            f"/api/sales/{sale_id}",
            query={"store_id": args.store},
        )

        equal(
            detail["items"],
            created["items"],
            "登録明細の保存と取得",
        )

        equal(
            detail["totals"],
            created["totals"],
            "保存された売上合計",
        )

        find_sale_in_list(
            api,
            query,
            sale_id,
            "completed",
            args.product_a,
        )

        equal(
            sales_list_count(api, query),
            before_count + 1,
            "登録後の会計件数",
        )

        passed("売上詳細・一覧・ページング")

        # 6. 登録後の集計
        after = report_snapshot(
            api,
            query,
        )

        before_summary = baseline["summary"]
        after_summary = after["summary"]

        for key in TOTAL_FIELDS:
            difference = (
                totals_value(after_summary["totals"], key)
                - totals_value(before_summary["totals"], key)
            )

            equal(
                difference,
                totals_value(created["totals"], key),
                f"サマリーの{key}増加量",
            )

        equal(
            after_summary["sale_count"]
            - before_summary["sale_count"],
            1,
            "会計件数増加量",
        )

        equal(
            after_summary["customer_count"]
            - before_summary["customer_count"],
            2,
            "客数増加量",
        )

        equal(
            after_summary["unknown_customer_sale_count"],
            before_summary["unknown_customer_sale_count"],
            "客数不明会計件数",
        )

        check_group_delta(
            baseline["days"],
            after["days"],
            "business_date",
            test_date.isoformat(),
            "6100.00",
            "4",
        )

        check_group_delta(
            baseline["hours"],
            after["hours"],
            "hour",
            12,
            "6100.00",
            "4",
        )

        check_group_delta(
            baseline["products"],
            after["products"],
            "product_id",
            args.product_a,
            "3300.00",
            "3",
        )

        check_group_delta(
            baseline["products"],
            after["products"],
            "product_id",
            args.product_b,
            "2800.00",
            "1",
        )

        passed("日別・時間帯別・商品別集計")

        # 7. CSV確認
        sale_number = created["sale_number"]

        exported = [
            row for row in after["csv"]
            if row["会計番号"] == sale_number
        ]

        equal(len(exported), 2, "CSVテスト売上明細数")

        equal(
            sum(
                (
                    decimal(row["売上金額"])
                    for row in exported
                ),
                Decimal(0),
            ),
            Decimal("6100.00"),
            "CSVテスト売上合計",
        )

        passed("CSV出力・金額・文字コード")

        # 8. 別店舗で取得・取消できないこと
        api.request(
            f"/api/sales/{sale_id}",
            query={"store_id": args.other_store},
            expected=404,
        )

        api.request(
            f"/api/sales/{sale_id}/cancel",
            query={"store_id": args.other_store},
            body={
                "reason": "別店舗取消テスト",
            },
            expected=404,
        )

        equal(
            get_summary(api, other_query),
            other_baseline,
            "別店舗の集計に影響しないこと",
        )

        detail = api.request(
            f"/api/sales/{sale_id}",
            query={"store_id": args.store},
        )

        equal(
            detail["status"],
            "completed",
            "別店舗取消失敗後の状態",
        )

        passed("多店舗間の売上分離")

        # 9. 正しい店舗で取消
        cancellation_reason = "STEP F総合テスト終了"

        result = api.request(
            f"/api/sales/{sale_id}/cancel",
            query={"store_id": args.store},
            body={
                "reason": cancellation_reason,
            },
        )

        equal(
            result["status"],
            "cancelled",
            "取消後の状態",
        )

        cancelled = True

        equal(
            result["cancellation_reason"],
            cancellation_reason,
            "取消理由の保存",
        )

        equal(
            result["items"],
            created["items"],
            "取消後も明細を保持すること",
        )

        passed("売上取消・履歴保持")

        # 10. 二重取消
        api.request(
            f"/api/sales/{sale_id}/cancel",
            query={"store_id": args.store},
            body={
                "reason": "二重取消テスト",
            },
            expected=409,
        )

        passed("二重取消の拒否")

        # 11. 取消後の集計
        final_report = report_snapshot(
            api,
            query,
        )

        for key in (
            "summary",
            "days",
            "products",
            "hours",
            "csv",
        ):
            equal(
                final_report[key],
                baseline[key],
                f"取消前後の{key}復元",
            )

        equal(
            get_summary(api, other_query),
            other_baseline,
            "別店舗の最終集計",
        )

        find_sale_in_list(
            api,
            query,
            sale_id,
            "cancelled",
            args.product_a,
        )

        equal(
            sales_list_count(api, query),
            before_count + 1,
            "取消後も会計履歴が残ること",
        )

        passed("取消後の全集計・CSV・履歴確認")

        print()
        print("=" * 50)
        print("ALL SALES INTEGRATION TESTS PASSED")
        print(f"テスト売上ID: {sale_id}")
        print(f"店舗ID: {args.store}")
        print(f"テスト識別子: {marker}")
        print("テスト売上は取消済みです。")
        print("=" * 50)

    finally:
        # 登録後にテストが失敗した場合も、
        # このテストで登録した売上のみ取消する。
        if sale_id is not None and not cancelled:
            try:
                detail = api.request(
                    f"/api/sales/{sale_id}",
                    query={"store_id": args.store},
                )

                equal(
                    detail["notes"],
                    marker,
                    "後処理対象の識別子",
                )

                if detail["status"] == "completed":
                    api.request(
                        f"/api/sales/{sale_id}/cancel",
                        query={"store_id": args.store},
                        body={
                            "reason": "STEP Fテスト失敗時の後処理",
                        },
                    )

                print(
                    f"[CLEANUP] テスト売上ID {sale_id} を確認しました"
                )

            except Exception as error:
                print(
                    f"[CLEANUP ERROR] "
                    f"売上ID {sale_id}: {error}"
                )

                print(
                    "売上管理画面で状態を確認してください。"
                )


def main():
    parser = argparse.ArgumentParser(
        description="RestaurantAI 売上管理総合テスト"
    )

    parser.add_argument(
        "--base-url",
        default="http://localhost:8081",
    )

    parser.add_argument(
        "--store",
        type=int,
        required=True,
    )

    parser.add_argument(
        "--other-store",
        type=int,
        required=True,
    )

    parser.add_argument(
        "--product-a",
        type=int,
        required=True,
    )

    parser.add_argument(
        "--product-b",
        type=int,
        required=True,
    )

    parser.add_argument(
        "--date",
        help="テスト営業日 YYYY-MM-DD",
    )

    parser.add_argument(
        "--confirm-test",
        action="store_true",
    )

    args = parser.parse_args()

    if not args.confirm_test:
        parser.error(
            "テスト売上を登録することを確認し、"
            "--confirm-test を指定してください"
        )

    run(args)


if __name__ == "__main__":
    main()
from pathlib import Path
from datetime import datetime
import shutil
import yaml


# ============================================
# RestaurantAI v0.11.0
# Sales Management OpenAPI
# ============================================

ROOT = Path(__file__).resolve().parent.parent
OPENAPI = ROOT / "openapi" / "openapi.yaml"

with OPENAPI.open(encoding="utf-8") as f:
    spec = yaml.safe_load(f)


# ============================================
# 1. バージョン確認
# ============================================

if spec.get("openapi") != "3.0.3":
    raise SystemExit("OpenAPI 3.0.3 is required")

if spec["info"]["version"] != "0.10.0":
    raise SystemExit(
        "Current API version must be 0.10.0"
    )

paths = spec.setdefault("paths", {})
schemas = spec.setdefault(
    "components", {}
).setdefault("schemas", {})

if any(
    p == "/api/sales"
    or p.startswith("/api/sales/")
    for p in paths
):
    raise SystemExit("Sales API already exists")


# ============================================
# 2. 共通スキーマ
# ============================================

def ref(name):
    return {
        "$ref": f"#/components/schemas/{name}"
    }


def obj(properties, required=None):
    return {
        "type": "object",
        "required": (
            list(properties.keys())
            if required is None
            else required
        ),
        "properties": properties,
    }


def array(items):
    return {
        "type": "array",
        "items": items,
    }


def nullable(schema):
    return {
        **schema,
        "nullable": True,
    }


id_schema = {
    "type": "integer",
    "format": "int64",
    "minimum": 1,
}

count_schema = {
    "type": "integer",
    "format": "int64",
    "minimum": 0,
}

quantity_schema = {
    "type": "integer",
    "minimum": 1,
    "maximum": 2147483647,
}

string_schema = {
    "type": "string",
}

boolean_schema = {
    "type": "boolean",
}

datetime_schema = {
    "type": "string",
    "format": "date-time",
}

date_schema = {
    "type": "string",
    "format": "date",
}

# 金額は浮動小数点数ではなく文字列
decimal_schema = {
    "type": "string",
    "pattern": r"^-?[0-9]+(\.[0-9]+)?$",
}

unit_price_schema = {
    "type": "string",
    "pattern": r"^[0-9]{1,10}(\.[0-9]{1,2})?$",
    "example": "1200.00",
}

discount_schema = {
    "type": "string",
    "pattern": r"^[0-9]{1,14}(\.[0-9]{1,2})?$",
    "example": "0.00",
    "default": "0.00",
}

payment_schema = {
    "type": "string",
    "enum": [
        "cash",
        "credit_card",
        "electronic_money",
        "qr_payment",
        "other",
        "unknown",
    ],
}

status_schema = {
    "type": "string",
    "enum": [
        "completed",
        "cancelled",
    ],
}

cost_status_schema = {
    "type": "string",
    "enum": [
        "calculated",
        "unavailable",
    ],
}

unit_schema = {
    "type": "string",
    "enum": [
        "g",
        "ml",
        "piece",
    ],
}


# ============================================
# 3. 売上登録リクエスト
# ============================================

schemas["SaleItemInput"] = obj(
    {
        "product_id": id_schema,
        "quantity": quantity_schema,
        "unit_price": unit_price_schema,
        "discount_amount": discount_schema,
        "notes": nullable(string_schema),
    },
    [
        "product_id",
        "quantity",
    ],
)

sale_input_properties = {
    "store_id": id_schema,
    "sold_at": datetime_schema,
    "customer_count": nullable(quantity_schema),
    "payment_method": payment_schema,
    "notes": nullable(string_schema),
    "items": {
        "type": "array",
        "minItems": 1,
        "maxItems": 200,
        "items": ref("SaleItemInput"),
    },
}

schemas["SaleCreate"] = obj(
    sale_input_properties,
    [
        "store_id",
        "payment_method",
        "items",
    ],
)

schemas["SalePreviewRequest"] = obj(
    sale_input_properties,
    [
        "store_id",
        "payment_method",
        "items",
    ],
)


# ============================================
# 4. 食材消費量スナップショット
# ============================================

ingredient_properties = {
    "ingredient_id": id_schema,
    "ingredient_code": string_schema,
    "ingredient_name": string_schema,
    "unit": unit_schema,
    "quantity": decimal_schema,
    "standard_unit_cost": decimal_schema,
    "food_cost_amount": decimal_schema,
}

schemas["SalePreviewIngredient"] = obj(
    ingredient_properties
)

schemas["SaleItemIngredient"] = obj(
    {
        "id": id_schema,
        "store_id": id_schema,
        "sale_item_id": id_schema,
        **ingredient_properties,
        "created_at": datetime_schema,
    }
)


# ============================================
# 5. 売上明細
# ============================================

item_properties = {
    "product_id": id_schema,
    "product_code": string_schema,
    "product_name": string_schema,

    "recipe_id": nullable(id_schema),
    "recipe_name": nullable(string_schema),

    "quantity": quantity_schema,
    "unit_price": decimal_schema,
    "discount_amount": decimal_schema,

    "gross_amount": decimal_schema,
    "net_amount": decimal_schema,

    "unit_food_cost": nullable(decimal_schema),
    "food_cost_amount": nullable(decimal_schema),
    "food_cost_margin": nullable(decimal_schema),

    "cost_status": cost_status_schema,

    "sort_order": {
        "type": "integer",
        "minimum": 0,
    },

    "notes": nullable(string_schema),
}

schemas["SalePreviewItem"] = obj(
    {
        **item_properties,
        "ingredients": array(
            ref("SalePreviewIngredient")
        ),
    }
)

schemas["SaleItem"] = obj(
    {
        "id": id_schema,
        "store_id": id_schema,
        "sale_id": id_schema,

        **item_properties,

        "ingredients": array(
            ref("SaleItemIngredient")
        ),

        "created_at": datetime_schema,
    }
)


# ============================================
# 6. 売上金額・原価集計
# ============================================

total_properties = {
    "item_count": count_schema,
    "total_quantity": count_schema,

    "gross_amount": decimal_schema,
    "discount_amount": decimal_schema,
    "net_amount": decimal_schema,

    # 原価が判明している明細のみの合計
    "known_food_cost_amount": decimal_schema,

    # 原価不明の商品がある場合はNULL
    "food_cost_amount": nullable(decimal_schema),
    "food_cost_margin": nullable(decimal_schema),
    "food_cost_rate": nullable(decimal_schema),

    "unknown_cost_item_count": count_schema,
    "is_cost_complete": boolean_schema,
}

schemas["SaleTotals"] = obj(
    total_properties
)


# ============================================
# 7. 売上プレビュー
# ============================================

schemas["SalePreview"] = obj(
    {
        "store_id": id_schema,
        "sold_at": datetime_schema,
        "business_date": date_schema,

        "customer_count": nullable(
            quantity_schema
        ),

        "payment_method": payment_schema,
        "notes": nullable(string_schema),

        "totals": ref("SaleTotals"),

        "items": array(
            ref("SalePreviewItem")
        ),
    }
)


# ============================================
# 8. 売上情報
# ============================================

sale_properties = {
    "id": id_schema,
    "store_id": id_schema,
    "sale_number": string_schema,

    "sold_at": datetime_schema,
    "business_date": date_schema,

    "customer_count": nullable(
        quantity_schema
    ),

    "payment_method": payment_schema,
    "status": status_schema,

    "notes": nullable(string_schema),

    "cancelled_at": nullable(
        datetime_schema
    ),

    "cancellation_reason": nullable(
        string_schema
    ),

    "totals": ref("SaleTotals"),

    "created_at": datetime_schema,
    "updated_at": datetime_schema,
}

schemas["SaleSummary"] = obj(
    sale_properties
)

schemas["Sale"] = obj(
    {
        **sale_properties,
        "items": array(ref("SaleItem")),
    }
)


# ============================================
# 9. 売上一覧・ページング
# ============================================

schemas["SaleList"] = obj(
    {
        "items": array(ref("SaleSummary")),
        "total_count": count_schema,

        "limit": {
            "type": "integer",
            "minimum": 1,
        },

        "offset": count_schema,
    }
)


# ============================================
# 10. 売上取消
# ============================================

schemas["SaleCancelRequest"] = obj(
    {
        "reason": {
            "type": "string",
            "minLength": 1,
            "maxLength": 1000,
            "example": "会計入力ミス",
        }
    }
)


# ============================================
# 11. 売上集計
# ============================================

summary_properties = {
    "sale_count": count_schema,
    "customer_count": count_schema,

    "unknown_customer_sale_count": count_schema,

    "average_sale_amount": nullable(
        decimal_schema
    ),

    "average_customer_amount": nullable(
        decimal_schema
    ),

    "totals": ref("SaleTotals"),
}

schemas["SalesSummary"] = obj(
    {
        "store_id": id_schema,
        "date_from": date_schema,
        "date_to": date_schema,

        **summary_properties,
    }
)


# ============================================
# 12. 商品別売上
# ============================================

schemas["SalesByProductItem"] = obj(
    {
        "product_id": id_schema,
        "product_code": string_schema,
        "product_name": string_schema,

        "sale_count": count_schema,
        "totals": ref("SaleTotals"),
    }
)


# ============================================
# 13. 時間帯別売上
# ============================================

schemas["SalesByHourItem"] = obj(
    {
        "hour": {
            "type": "integer",
            "minimum": 0,
            "maximum": 23,
        },

        **summary_properties,
    }
)


# ============================================
# 14. 日別売上
# ============================================

schemas["SalesByDayItem"] = obj(
    {
        "business_date": date_schema,

        **summary_properties,
    }
)


# ============================================
# 15. 共通パラメータ
# ============================================

def query(
    name,
    schema,
    required=False,
    description=None,
):
    result = {
        "name": name,
        "in": "query",
        "required": required,
        "schema": schema,
    }

    if description:
        result["description"] = description

    return result


store_param = query(
    "store_id",
    id_schema,
    True,
    "店舗ID",
)

date_from_param = query(
    "date_from",
    date_schema,
    True,
    "集計開始営業日",
)

date_to_param = query(
    "date_to",
    date_schema,
    True,
    "集計終了営業日（当日を含む）",
)

period_params = [
    store_param,
    date_from_param,
    date_to_param,
]

sale_id_param = {
    "name": "id",
    "in": "path",
    "required": True,
    "schema": id_schema,
}

detail_params = [
    sale_id_param,
    store_param,
]


# ============================================
# 16. 共通レスポンス
# ============================================

def response(description, schema=None):
    result = {
        "description": description,
    }

    if schema is not None:
        result["content"] = {
            "application/json": {
                "schema": schema,
            }
        }

    return result


def error_response(description):
    return response(
        description,
        ref("Error"),
    )


def request_body(schema_name):
    return {
        "required": True,
        "content": {
            "application/json": {
                "schema": ref(schema_name),
            }
        },
    }


def operation(
    operation_id,
    summary,
    parameters,
    responses,
    body=None,
    description=None,
):
    result = {
        "tags": ["Sales"],
        "operationId": operation_id,
        "summary": summary,
        "parameters": parameters,
        "responses": responses,
    }

    if body:
        result["requestBody"] = request_body(
            body
        )

    if description:
        result["description"] = description

    return result


# ============================================
# 17. GET /api/sales
#     POST /api/sales
# ============================================

paths["/api/sales"] = {
    "get": operation(
        "getSales",
        "売上一覧取得",
        [
            store_param,

            query("date_from", date_schema),
            query("date_to", date_schema),

            query("status", status_schema),

            query(
                "product_id",
                id_schema,
            ),

            query(
                "limit",
                {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": 200,
                    "default": 50,
                },
            ),

            query(
                "offset",
                {
                    "type": "integer",
                    "minimum": 0,
                    "default": 0,
                },
            ),
        ],
        {
            "200": response(
                "取得成功",
                ref("SaleList"),
            ),

            "400": error_response(
                "不正な検索条件"
            ),

            "500": error_response(
                "サーバーエラー"
            ),
        },
    ),

    "post": operation(
        "createSale",
        "売上登録",
        [],
        {
            "201": response(
                "登録成功",
                ref("Sale"),
            ),

            "400": error_response(
                "不正な売上データ"
            ),

            "409": error_response(
                "登録競合"
            ),

            "500": error_response(
                "サーバーエラー"
            ),
        },
        body="SaleCreate",
        description=(
            "売上・明細・食材消費量を"
            "単一トランザクションで登録する。"
            "原価は登録時点の標準原価を保存する。"
        ),
    ),
}


# ============================================
# 18. POST /api/sales/preview
# ============================================

paths["/api/sales/preview"] = {
    "post": operation(
        "previewSale",
        "売上登録前の計算",
        [],
        {
            "200": response(
                "計算成功",
                ref("SalePreview"),
            ),

            "400": error_response(
                "不正な売上データ"
            ),

            "500": error_response(
                "サーバーエラー"
            ),
        },
        body="SalePreviewRequest",
        description=(
            "売上金額・食材原価・消費量を計算する。"
            "データベースへの登録は行わない。"
        ),
    )
}


# ============================================
# 19. GET /api/sales/{id}
# ============================================

paths["/api/sales/{id}"] = {
    "get": operation(
        "getSale",
        "売上詳細取得",
        detail_params,
        {
            "200": response(
                "取得成功",
                ref("Sale"),
            ),

            "404": error_response(
                "売上が存在しない"
            ),

            "500": error_response(
                "サーバーエラー"
            ),
        },
    )
}


# ============================================
# 20. POST /api/sales/{id}/cancel
# ============================================

paths["/api/sales/{id}/cancel"] = {
    "post": operation(
        "cancelSale",
        "売上取消",
        detail_params,
        {
            "200": response(
                "取消成功",
                ref("Sale"),
            ),

            "400": error_response(
                "不正な取消理由"
            ),

            "404": error_response(
                "売上が存在しない"
            ),

            "409": error_response(
                "既に取消済み"
            ),

            "500": error_response(
                "サーバーエラー"
            ),
        },
        body="SaleCancelRequest",
        description=(
            "売上を物理削除せず、"
            "取消状態へ変更する。"
        ),
    )
}


# ============================================
# 21. 売上集計API
# ============================================

reports = [
    (
        "/api/sales/summary",
        "getSalesSummary",
        "売上集計",
        ref("SalesSummary"),
    ),

    (
        "/api/sales/by-product",
        "getSalesByProduct",
        "商品別売上",
        array(ref("SalesByProductItem")),
    ),

    (
        "/api/sales/by-hour",
        "getSalesByHour",
        "時間帯別売上",
        array(ref("SalesByHourItem")),
    ),

    (
        "/api/sales/by-day",
        "getSalesByDay",
        "日別売上",
        array(ref("SalesByDayItem")),
    ),
]

for path, op_id, summary, schema in reports:
    paths[path] = {
        "get": operation(
            op_id,
            summary,
            period_params,
            {
                "200": response(
                    "集計成功",
                    schema,
                ),

                "400": error_response(
                    "不正な集計条件"
                ),

                "500": error_response(
                    "サーバーエラー"
                ),
            },
            description=(
                "指定営業日の範囲で"
                "取消されていない売上を集計する。"
            ),
        )
    }


# ============================================
# 22. CSV出力
# ============================================

paths["/api/sales/export"] = {
    "get": operation(
        "exportSales",
        "売上CSV出力",
        period_params,
        {
            "200": {
                "description": "CSV出力成功",

                "headers": {
                    "Content-Disposition": {
                        "schema": {
                            "type": "string",
                        },
                    }
                },

                "content": {
                    "text/csv": {
                        "schema": {
                            "type": "string",
                            "format": "binary",
                        },
                    }
                },
            },

            "400": error_response(
                "不正な出力条件"
            ),

            "500": error_response(
                "サーバーエラー"
            ),
        },
        description=(
            "指定営業日の売上明細を"
            "CSV形式で出力する。"
            "取消済み売上は除外する。"
        ),
    )
}


# ============================================
# 23. タグ追加・バージョン更新
# ============================================

tags = spec.setdefault("tags", [])

if not any(
    tag.get("name") == "Sales"
    for tag in tags
):
    tags.append(
        {
            "name": "Sales",
            "description": "売上管理",
        }
    )

spec["info"]["version"] = "0.11.0"


# ============================================
# 24. バックアップ・ファイル保存
# ============================================

backup = OPENAPI.with_name(
    "openapi_"
    + datetime.now().strftime("%Y%m%d_%H%M%S")
    + ".yaml.bak"
)

shutil.copy2(OPENAPI, backup)

with OPENAPI.open(
    "w",
    encoding="utf-8",
) as f:
    yaml.safe_dump(
        spec,
        f,
        allow_unicode=True,
        sort_keys=False,
        width=120,
    )

print("Sales OpenAPI added successfully")
print("API Version: 0.11.0")
print(f"Backup: {backup}")
print(f"Output: {OPENAPI}")
from pathlib import Path
from datetime import datetime
from copy import deepcopy

import yaml


root = Path(__file__).resolve().parents[1]
path = root / "openapi" / "openapi.yaml"

spec = yaml.safe_load(
    path.read_text(encoding="utf-8")
)

if spec.get("openapi") != "3.0.3":
    raise RuntimeError("Expected OpenAPI 3.0.3")

if spec["info"]["version"] != "0.8.0":
    raise RuntimeError("Expected API version 0.8.0")

base_path = "/api/supplier-ingredients"
detail_path = base_path + "/{id}"

if (
    base_path in spec["paths"]
    or detail_path in spec["paths"]
):
    raise RuntimeError("API already exists")


# 共通スキーマ
id_schema = {
    "type": "integer",
    "format": "int64",
    "minimum": 1,
}

properties = {
    "supplier_id": deepcopy(id_schema),

    "ingredient_id": deepcopy(id_schema),

    "package_quantity": {
        "type": "string",
        "pattern": r"^[0-9]{1,11}(\.[0-9]{1,3})?$",
        "description": "包装数量（0より大きい値）",
        "example": "1000.000",
    },

    "package_price": {
        "type": "string",
        "pattern": r"^[0-9]{1,10}(\.[0-9]{1,2})?$",
        "description": "包装価格",
        "example": "2000.00",
    },

    "minimum_order_packages": {
        "type": "integer",
        "minimum": 1,
        "maximum": 2147483647,
        "example": 1,
    },

    "lead_time_days": {
        "type": "integer",
        "minimum": 0,
        "maximum": 2147483647,
        "example": 1,
    },
}


# スキーマ定義
schemas = spec["components"]["schemas"]

schemas["SupplierIngredientCreate"] = {
    "type": "object",
    "required": [
        "store_id",
        *properties.keys(),
    ],
    "properties": {
        "store_id": deepcopy(id_schema),
        **deepcopy(properties),
    },
}

schemas["SupplierIngredientUpdate"] = {
    "type": "object",
    "required": [
        *properties.keys(),
        "is_active",
    ],
    "properties": {
        **deepcopy(properties),
        "is_active": {
            "type": "boolean",
        },
    },
}

response_properties = {
    "id": deepcopy(id_schema),

    "store_id": deepcopy(id_schema),

    **deepcopy(properties),

    "supplier_name": {
        "type": "string",
    },

    "ingredient_name": {
        "type": "string",
    },

    "unit": {
        "type": "string",
    },

    "unit_price": {
        "type": "string",
        "example": "2.000000",
    },

    "minimum_order_quantity": {
        "type": "string",
        "example": "1000.000",
    },

    "minimum_order_amount": {
        "type": "string",
        "example": "2000.00",
    },

    "is_active": {
        "type": "boolean",
    },

    "is_available": {
        "type": "boolean",
        "description": (
            "店舗・仕入先・食材・仕入条件が"
            "すべて有効な場合にtrue"
        ),
    },

    "created_at": {
        "type": "string",
        "format": "date-time",
    },

    "updated_at": {
        "type": "string",
        "format": "date-time",
    },
}

schemas["SupplierIngredient"] = {
    "type": "object",
    "required": list(response_properties.keys()),
    "properties": response_properties,
}


# 共通関数
def schema_ref(name):
    return {
        "$ref": f"#/components/schemas/{name}"
    }


def json_response(description, schema):
    return {
        "description": description,
        "content": {
            "application/json": {
                "schema": schema,
            },
        },
    }


def error_response(description):
    return json_response(
        description,
        schema_ref("Error"),
    )


def request_body(schema_name):
    return {
        "required": True,
        "content": {
            "application/json": {
                "schema": schema_ref(schema_name),
            },
        },
    }


def query_id(name, required=False):
    return {
        "name": name,
        "in": "query",
        "required": required,
        "schema": deepcopy(id_schema),
    }


# 一覧取得・新規登録
spec["paths"][base_path] = {
    "get": {
        "tags": ["SupplierIngredients"],
        "summary": "仕入条件一覧取得",
        "operationId": "getSupplierIngredients",

        "parameters": [
            query_id("store_id", True),
            query_id("supplier_id"),
            query_id("ingredient_id"),
            {
                "name": "available_only",
                "in": "query",
                "required": False,
                "schema": {
                    "type": "boolean",
                    "default": False,
                },
            },
        ],

        "responses": {
            "200": json_response(
                "仕入条件一覧",
                {
                    "type": "array",
                    "items": schema_ref(
                        "SupplierIngredient"
                    ),
                },
            ),
            "500": error_response(
                "サーバーエラー"
            ),
        },
    },

    "post": {
        "tags": ["SupplierIngredients"],
        "summary": "仕入条件新規登録",
        "operationId": "createSupplierIngredient",

        "requestBody": request_body(
            "SupplierIngredientCreate"
        ),

        "responses": {
            "201": json_response(
                "登録成功",
                schema_ref("SupplierIngredient"),
            ),
            "400": error_response(
                "入力内容不正"
            ),
            "409": error_response(
                "仕入先と食材の組み合わせ重複"
            ),
            "500": error_response(
                "サーバーエラー"
            ),
        },
    },
}


# 詳細取得・更新・無効化
spec["paths"][detail_path] = {
    "parameters": [
        {
            "name": "id",
            "in": "path",
            "required": True,
            "schema": deepcopy(id_schema),
        },
        query_id("store_id", True),
    ],

    "get": {
        "tags": ["SupplierIngredients"],
        "summary": "仕入条件詳細取得",
        "operationId": "getSupplierIngredient",

        "responses": {
            "200": json_response(
                "仕入条件詳細",
                schema_ref("SupplierIngredient"),
            ),
            "404": error_response(
                "仕入条件が存在しない"
            ),
            "500": error_response(
                "サーバーエラー"
            ),
        },
    },

    "put": {
        "tags": ["SupplierIngredients"],
        "summary": "仕入条件情報更新",
        "operationId": "updateSupplierIngredient",

        "requestBody": request_body(
            "SupplierIngredientUpdate"
        ),

        "responses": {
            "200": json_response(
                "更新成功",
                schema_ref("SupplierIngredient"),
            ),
            "400": error_response(
                "入力内容不正"
            ),
            "404": error_response(
                "仕入条件が存在しない"
            ),
            "409": error_response(
                "競合エラー"
            ),
            "500": error_response(
                "サーバーエラー"
            ),
        },
    },

    "delete": {
        "tags": ["SupplierIngredients"],
        "summary": "仕入条件無効化",
        "operationId": "deleteSupplierIngredient",

        "responses": {
            "204": {
                "description": "無効化成功",
            },
            "404": error_response(
                "仕入条件が存在しない"
            ),
            "500": error_response(
                "サーバーエラー"
            ),
        },
    },
}


# Swaggerタグ追加
spec.setdefault("tags", []).append({
    "name": "SupplierIngredients",
    "description": "仕入条件管理",
})


# バージョン更新
spec["info"]["version"] = "0.9.0"


# バックアップ
timestamp = datetime.now().strftime(
    "%Y%m%d_%H%M%S"
)

backup = path.with_name(
    f"openapi_{timestamp}.yaml.bak"
)

backup.write_bytes(path.read_bytes())


# OpenAPIファイル更新
path.write_text(
    yaml.safe_dump(
        spec,
        allow_unicode=True,
        sort_keys=False,
    ),
    encoding="utf-8",
)

print("================================")
print("OpenAPI v0.9.0 updated")
print("Supplier Ingredients API added")
print(f"Backup: {backup}")
print("================================")

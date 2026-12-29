from pathlib import Path
from datetime import datetime
from copy import deepcopy

import yaml

root = Path(__file__).resolve().parents[1]
path = root / "openapi" / "openapi.yaml"

spec = yaml.safe_load(
    path.read_text(encoding="utf-8")
)

if not str(spec.get("openapi", "")).startswith("3."):
    raise RuntimeError("Invalid OpenAPI version")

if "/api/stores/{id}" in spec["paths"]:
    raise RuntimeError("Store CRUD already exists")

schemas = spec["components"]["schemas"]

properties = {
    "code": {
        "type": "string",
        "minLength": 1,
        "maxLength": 50,
        "example": "ST003",
    },
    "name": {
        "type": "string",
        "minLength": 1,
        "maxLength": 100,
        "example": "Restaurant AI Test Store 3",
    },
    "address": {
        "type": "string",
        "nullable": True,
        "maxLength": 255,
    },
    "phone": {
        "type": "string",
        "nullable": True,
        "maxLength": 30,
    },
    "email": {
        "type": "string",
        "nullable": True,
        "maxLength": 255,
    },
    "latitude": {
        "type": "number",
        "format": "double",
        "nullable": True,
        "minimum": -90,
        "maximum": 90,
    },
    "longitude": {
        "type": "number",
        "format": "double",
        "nullable": True,
        "minimum": -180,
        "maximum": 180,
    },
    "timezone": {
        "type": "string",
        "minLength": 1,
        "maxLength": 100,
        "example": "Asia/Tokyo",
    },
    "seating_capacity": {
        "type": "integer",
        "nullable": True,
        "minimum": 0,
        "maximum": 2147483647,
    },
    "opened_on": {
        "type": "string",
        "format": "date",
        "nullable": True,
    },
    "notes": {
        "type": "string",
        "nullable": True,
    },
}

schemas["StoreCreate"] = {
    "type": "object",
    "required": [
        "code",
        "name",
        "timezone",
    ],
    "properties": deepcopy(properties),
}

schemas["StoreUpdate"] = {
    "type": "object",
    "required": [
        "code",
        "name",
        "timezone",
        "is_active",
    ],
    "properties": {
        **deepcopy(properties),
        "is_active": {"type": "boolean"},
    },
}

schemas["Store"] = {
    "type": "object",
    "required": [
        "id",
        *properties.keys(),
        "is_active",
        "created_at",
        "updated_at",
    ],
    "properties": {
        "id": {
            "type": "integer",
            "format": "int64",
        },
        **deepcopy(properties),
        "is_active": {
            "type": "boolean",
        },
        "created_at": {
            "type": "string",
            "format": "date-time",
        },
        "updated_at": {
            "type": "string",
            "format": "date-time",
        },
    },
}


def response(description, schema=None):
    result = {"description": description}

    if schema:
        result["content"] = {
            "application/json": {
                "schema": {
                    "$ref":
                        f"#/components/schemas/{schema}"
                }
            }
        }

    return result


def request_body(schema):
    return {
        "required": True,
        "content": {
            "application/json": {
                "schema": {
                    "$ref":
                        f"#/components/schemas/{schema}"
                }
            }
        },
    }


spec["paths"]["/api/stores"]["post"] = {
    "tags": ["Stores"],
    "summary": "店舗新規登録",
    "operationId": "createStore",
    "requestBody": request_body("StoreCreate"),
    "responses": {
        "201": response("登録成功", "Store"),
        "400": response("入力エラー", "Error"),
        "409": response("店舗コード重複", "Error"),
        "500": response("サーバーエラー", "Error"),
    },
}

spec["paths"]["/api/stores/{id}"] = {
    "parameters": [
        {
            "name": "id",
            "in": "path",
            "required": True,
            "schema": {
                "type": "integer",
                "format": "int64",
                "minimum": 1,
            },
        }
    ],
    "get": {
        "tags": ["Stores"],
        "summary": "店舗詳細取得",
        "operationId": "getStore",
        "responses": {
            "200": response("取得成功", "Store"),
            "404": response("店舗なし", "Error"),
            "500": response("サーバーエラー", "Error"),
        },
    },
    "put": {
        "tags": ["Stores"],
        "summary": "店舗情報更新",
        "operationId": "updateStore",
        "requestBody": request_body("StoreUpdate"),
        "responses": {
            "200": response("更新成功", "Store"),
            "400": response("入力エラー", "Error"),
            "404": response("店舗なし", "Error"),
            "409": response("店舗コード重複", "Error"),
            "500": response("サーバーエラー", "Error"),
        },
    },
    "delete": {
        "tags": ["Stores"],
        "summary": "店舗無効化",
        "operationId": "deleteStore",
        "responses": {
            "204": response("無効化成功"),
            "404": response("店舗なし", "Error"),
            "500": response("サーバーエラー", "Error"),
        },
    },
}

spec["info"]["version"] = "0.7.0"

timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")

backup = path.with_name(
    f"openapi_{timestamp}.yaml.bak"
)

backup.write_bytes(path.read_bytes())

path.write_text(
    yaml.safe_dump(
        spec,
        allow_unicode=True,
        sort_keys=False,
    ),
    encoding="utf-8",
)

print("OpenAPI v0.7.0 updated")
print(f"Backup: {backup}")

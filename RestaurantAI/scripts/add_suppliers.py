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

if (
    "/api/suppliers" in spec["paths"]
    or "/api/suppliers/{id}" in spec["paths"]
):
    raise RuntimeError("Supplier API already exists")

schemas = spec["components"]["schemas"]

id_schema = {
    "type": "integer",
    "format": "int64",
    "minimum": 1,
}

properties = {
    "code": {
        "type": "string",
        "minLength": 1,
        "maxLength": 50,
        "example": "S006",
    },
    "name": {
        "type": "string",
        "minLength": 1,
        "maxLength": 150,
        "example": "テスト乳製品卸売",
    },
    "contact_name": {
        "type": "string",
        "nullable": True,
        "maxLength": 100,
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
    "address": {
        "type": "string",
        "nullable": True,
        "maxLength": 255,
    },
    "notes": {
        "type": "string",
        "nullable": True,
    },
}

schemas["SupplierCreate"] = {
    "type": "object",
    "required": [
        "store_id",
        "code",
        "name",
    ],
    "properties": {
        "store_id": deepcopy(id_schema),
        **deepcopy(properties),
    },
}

schemas["SupplierUpdate"] = {
    "type": "object",
    "required": [
        "code",
        "name",
        "is_active",
    ],
    "properties": {
        **deepcopy(properties),
        "is_active": {
            "type": "boolean",
        },
    },
}

schemas["Supplier"] = {
    "type": "object",
    "required": [
        "id",
        "store_id",
        *properties.keys(),
        "is_active",
        "created_at",
        "updated_at",
    ],
    "properties": {
        "id": deepcopy(id_schema),
        "store_id": deepcopy(id_schema),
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
    result = {
        "description": description,
    }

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


def array_response(description, schema):
    return {
        "description": description,
        "content": {
            "application/json": {
                "schema": {
                    "type": "array",
                    "items": {
                        "$ref":
                            f"#/components/schemas/{schema}"
                    },
                }
            }
        },
    }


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


store_parameter = {
    "name": "store_id",
    "in": "query",
    "required": True,
    "schema": deepcopy(id_schema),
}

id_parameter = {
    "name": "id",
    "in": "path",
    "required": True,
    "schema": deepcopy(id_schema),
}

spec["paths"]["/api/suppliers"] = {
    "get": {
        "tags": ["Suppliers"],
        "summary": "仕入先一覧取得",
        "operationId": "getSuppliers",
        "parameters": [
            deepcopy(store_parameter),
        ],
        "responses": {
            "200": array_response(
                "取得成功",
                "Supplier",
            ),
            "500": response(
                "サーバーエラー",
                "Error",
            ),
        },
    },
    "post": {
        "tags": ["Suppliers"],
        "summary": "仕入先新規登録",
        "operationId": "createSupplier",
        "requestBody": request_body(
            "SupplierCreate"
        ),
        "responses": {
            "201": response(
                "登録成功",
                "Supplier",
            ),
            "400": response(
                "入力エラー",
                "Error",
            ),
            "409": response(
                "仕入先コード重複",
                "Error",
            ),
            "500": response(
                "サーバーエラー",
                "Error",
            ),
        },
    },
}

spec["paths"]["/api/suppliers/{id}"] = {
    "parameters": [
        deepcopy(id_parameter),
        deepcopy(store_parameter),
    ],
    "get": {
        "tags": ["Suppliers"],
        "summary": "仕入先詳細取得",
        "operationId": "getSupplier",
        "responses": {
            "200": response(
                "取得成功",
                "Supplier",
            ),
            "404": response(
                "仕入先なし",
                "Error",
            ),
            "500": response(
                "サーバーエラー",
                "Error",
            ),
        },
    },
    "put": {
        "tags": ["Suppliers"],
        "summary": "仕入先情報更新",
        "operationId": "updateSupplier",
        "requestBody": request_body(
            "SupplierUpdate"
        ),
        "responses": {
            "200": response(
                "更新成功",
                "Supplier",
            ),
            "400": response(
                "入力エラー",
                "Error",
            ),
            "404": response(
                "仕入先なし",
                "Error",
            ),
            "409": response(
                "仕入先コード重複",
                "Error",
            ),
            "500": response(
                "サーバーエラー",
                "Error",
            ),
        },
    },
    "delete": {
        "tags": ["Suppliers"],
        "summary": "仕入先無効化",
        "operationId": "deleteSupplier",
        "responses": {
            "204": response(
                "無効化成功"
            ),
            "404": response(
                "仕入先なし",
                "Error",
            ),
            "500": response(
                "サーバーエラー",
                "Error",
            ),
        },
    },
}

tags = spec.setdefault("tags", [])

if not any(
    tag.get("name") == "Suppliers"
    for tag in tags
):
    tags.append({
        "name": "Suppliers",
        "description": "仕入先管理",
    })

spec["info"]["version"] = "0.8.0"

timestamp = datetime.now().strftime(
    "%Y%m%d_%H%M%S"
)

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

print("OpenAPI v0.8.0 updated")
print(f"Backup: {backup}")

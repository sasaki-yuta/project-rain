from pathlib import Path
from datetime import datetime
from copy import deepcopy
import yaml

root = Path(__file__).resolve().parents[1]
path = root / "openapi" / "openapi.yaml"

original = path.read_text(encoding="utf-8")
spec = yaml.safe_load(original)

if not isinstance(spec, dict):
    raise RuntimeError("Invalid OpenAPI document")

if not str(spec.get("openapi", "")).startswith("3."):
    raise RuntimeError("OpenAPI 3.x is required")

paths = spec["paths"]
schemas = spec["components"]["schemas"]

if "/api/ingredients" in paths:
    raise RuntimeError("Ingredients API already exists")

# 商品カテゴリAPIの構造を再利用
replacements = [
    ("ProductCategories", "Ingredients"),
    ("ProductCategory", "Ingredient"),
    ("product-categories", "ingredients"),
    ("商品カテゴリ", "食材"),
    ("カテゴリ", "食材"),
]

def convert(value):
    if isinstance(value, str):
        for old, new in replacements:
            value = value.replace(old, new)
        return value

    if isinstance(value, list):
        return [convert(item) for item in value]

    if isinstance(value, dict):
        return {
            convert(key): convert(item)
            for key, item in value.items()
        }

    return value

paths["/api/ingredients"] = convert(
    paths["/api/product-categories"]
)

paths["/api/ingredients/{id}"] = convert(
    paths["/api/product-categories/{id}"]
)

# APIレスポンス定義
def error_response(description):
    return {
        "description": description,
        "content": {
            "application/json": {
                "schema": {
                    "$ref": "#/components/schemas/Error"
                }
            }
        }
    }

collection = paths["/api/ingredients"]
detail = paths["/api/ingredients/{id}"]

collection["post"]["responses"]["409"] = (
    error_response("食材コード重複")
)

detail["put"]["responses"]["409"] = (
    error_response("食材コード重複または基準単位変更")
)

detail["delete"]["responses"].pop("409", None)

# 食材共通プロパティ
properties = {
    "category_id": {
        "type": "integer",
        "format": "int64",
        "minimum": 1,
    },
    "code": {
        "type": "string",
        "minLength": 1,
        "maxLength": 50,
        "example": "I013",
    },
    "name": {
        "type": "string",
        "minLength": 1,
        "maxLength": 150,
        "example": "豚肩ロース",
    },
    "unit": {
        "type": "string",
        "enum": ["g", "ml", "piece"],
    },
    "standard_unit_cost": {
        "type": "string",
        "pattern": r"^[0-9]{1,8}(\.[0-9]{1,6})?$",
        "example": "1.800000",
    },
    "minimum_stock": {
        "type": "string",
        "pattern": r"^[0-9]{1,11}(\.[0-9]{1,3})?$",
        "example": "1000.000",
    },
    "shelf_life_days": {
        "type": "integer",
        "nullable": True,
        "minimum": 1,
        "maximum": 2147483647,
    },
    "storage_type": {
        "type": "string",
        "enum": [
            "ambient",
            "refrigerated",
            "frozen",
        ],
    },
}

id_property = {
    "type": "integer",
    "format": "int64",
    "minimum": 1,
}

# 登録リクエスト
create_properties = {
    "store_id": deepcopy(id_property),
    **deepcopy(properties),
}

schemas["IngredientCreate"] = {
    "type": "object",
    "required": list(create_properties.keys()),
    "properties": create_properties,
}

# 更新リクエスト
update_properties = {
    **deepcopy(properties),
    "is_active": {
        "type": "boolean",
    },
}

schemas["IngredientUpdate"] = {
    "type": "object",
    "required": list(update_properties.keys()),
    "properties": update_properties,
}

# レスポンス
response_properties = {
    "id": deepcopy(id_property),
    "store_id": deepcopy(id_property),
    **deepcopy(properties),
    "category_name": {
        "type": "string",
    },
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
}

schemas["Ingredient"] = {
    "type": "object",
    "required": list(response_properties.keys()),
    "properties": response_properties,
}

# タグ追加
tags = spec.setdefault("tags", [])

if not any(
    tag.get("name") == "Ingredients"
    for tag in tags
):
    tags.append({
        "name": "Ingredients",
        "description": "食材管理",
    })

spec["info"]["version"] = "0.6.0"

# バックアップ
timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")

backup = path.with_name(
    f"openapi.{timestamp}.yaml.bak"
)

backup.write_text(original, encoding="utf-8")

output = yaml.safe_dump(
    spec,
    allow_unicode=True,
    sort_keys=False,
)

yaml.safe_load(output)

path.write_text(output, encoding="utf-8")

print("Ingredients API added successfully")
print(f"Backup: {backup}")
print(f"OpenAPI version: {spec['openapi']}")
print(f"API version: {spec['info']['version']}")

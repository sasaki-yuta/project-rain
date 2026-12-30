from pathlib import Path
from datetime import datetime
import shutil
import yaml

path = Path("openapi/openapi.yaml")

with path.open("r", encoding="utf-8") as f:
    spec = yaml.safe_load(f)

if spec.get("openapi") != "3.0.3":
    raise RuntimeError("Unexpected OpenAPI version")

if spec["info"]["version"] != "0.9.0":
    raise RuntimeError("Expected API version 0.9.0")

paths = spec.setdefault("paths", {})
schemas = spec.setdefault(
    "components", {}
).setdefault("schemas", {})

new_paths = [
    "/api/recipes",
    "/api/recipes/{id}",
    "/api/recipes/calculate",
]

for endpoint in new_paths:
    if endpoint in paths:
        raise RuntimeError(
            f"Path already exists: {endpoint}"
        )


# ========================================
# 共通スキーマ
# ========================================

def ref(name):
    return {
        "$ref": f"#/components/schemas/{name}"
    }


def obj(properties, required):
    return {
        "type": "object",
        "properties": properties,
        "required": required,
    }


def decimal(pattern=None, nullable=False):
    result = {"type": "string"}

    if pattern:
        result["pattern"] = pattern

    if nullable:
        result["nullable"] = True

    return result


def nullable_text():
    return {
        "type": "string",
        "nullable": True,
    }


id_schema = {
    "type": "integer",
    "format": "int64",
    "minimum": 1,
}

bool_schema = {
    "type": "boolean",
}

datetime_schema = {
    "type": "string",
    "format": "date-time",
}

quantity_schema = decimal(
    r"^[0-9]{1,11}(\.[0-9]{1,3})?$"
)

servings_schema = decimal(
    r"^[0-9]{1,7}(\.[0-9]{1,3})?$"
)

sort_order_schema = {
    "type": "integer",
    "minimum": 0,
    "maximum": 2147483647,
}

preparation_schema = {
    "type": "integer",
    "minimum": 0,
    "maximum": 2147483647,
    "nullable": True,
}


# ========================================
# レシピ明細入力
# ========================================

item_input = {
    "ingredient_id": id_schema,
    "quantity": quantity_schema,
    "sort_order": sort_order_schema,
    "notes": nullable_text(),
}

schemas["RecipeItemInput"] = obj(
    item_input,
    [
        "ingredient_id",
        "quantity",
        "sort_order",
    ],
)

items_input = {
    "type": "array",
    "minItems": 1,
    "maxItems": 200,
    "items": ref("RecipeItemInput"),
}


# ========================================
# レシピ明細レスポンス
# ========================================

item_properties = {
    "id": id_schema,
    "store_id": id_schema,
    "recipe_id": id_schema,
    "ingredient_id": id_schema,
    "ingredient_code": {"type": "string"},
    "ingredient_name": {"type": "string"},
    "unit": {
        "type": "string",
        "enum": ["g", "ml", "piece"],
    },
    "quantity": decimal(),
    "standard_unit_cost": decimal(),
    "item_cost": decimal(),
    "ingredient_is_active": bool_schema,
    "sort_order": sort_order_schema,
    "notes": nullable_text(),
}

schemas["RecipeItem"] = obj(
    item_properties,
    list(item_properties.keys()),
)


# ========================================
# レシピ新規登録・更新
# ========================================

recipe_input = {
    "product_id": id_schema,
    "name": {
        "type": "string",
        "minLength": 1,
        "maxLength": 150,
    },
    "servings": servings_schema,
    "instructions": nullable_text(),
    "preparation_minutes": preparation_schema,
    "notes": nullable_text(),
    "items": items_input,
}

required_input = [
    "product_id",
    "name",
    "servings",
    "items",
]

schemas["RecipeCreate"] = obj(
    {
        "store_id": id_schema,
        **recipe_input,
    },
    [
        "store_id",
        *required_input,
    ],
)

schemas["RecipeUpdate"] = obj(
    {
        **recipe_input,
        "is_active": bool_schema,
    },
    [
        *required_input,
        "is_active",
    ],
)


# ========================================
# レシピ一覧レスポンス
# ========================================

summary_properties = {
    "id": id_schema,
    "store_id": id_schema,
    "product_id": id_schema,
    "product_code": {"type": "string"},
    "product_name": {"type": "string"},
    "name": {"type": "string"},
    "servings": decimal(),
    "selling_price": decimal(),

    "ingredient_count": {
        "type": "integer",
        "format": "int64",
        "minimum": 0,
    },

    "total_recipe_cost": decimal(nullable=True),
    "cost_per_serving": decimal(nullable=True),
    "food_cost_margin": decimal(nullable=True),
    "food_cost_rate": decimal(nullable=True),

    "is_active": bool_schema,
    "is_available": bool_schema,
    "created_at": datetime_schema,
    "updated_at": datetime_schema,
}

schemas["RecipeSummary"] = obj(
    summary_properties,
    list(summary_properties.keys()),
)


# ========================================
# レシピ詳細レスポンス
# ========================================

detail_properties = {
    **summary_properties,
    "instructions": nullable_text(),
    "preparation_minutes": preparation_schema,
    "notes": nullable_text(),

    "items": {
        "type": "array",
        "items": ref("RecipeItem"),
    },
}

schemas["Recipe"] = obj(
    detail_properties,
    list(detail_properties.keys()),
)


# ========================================
# 保存前原価計算
# ========================================

schemas["RecipeCalculateRequest"] = obj(
    {
        "store_id": id_schema,
        "product_id": id_schema,
        "servings": servings_schema,
        "items": items_input,
    },
    [
        "store_id",
        "product_id",
        "servings",
        "items",
    ],
)

calculation_item = {
    "ingredient_id": id_schema,
    "ingredient_name": {"type": "string"},
    "unit": {"type": "string"},
    "quantity": decimal(),
    "standard_unit_cost": decimal(),
    "item_cost": decimal(),
}

schemas["RecipeCalculatedItem"] = obj(
    calculation_item,
    list(calculation_item.keys()),
)

calculation_result = {
    "store_id": id_schema,
    "product_id": id_schema,
    "selling_price": decimal(),
    "servings": decimal(),

    "ingredient_count": {
        "type": "integer",
        "format": "int64",
    },

    "total_recipe_cost": decimal(),
    "cost_per_serving": decimal(),
    "food_cost_margin": decimal(),
    "food_cost_rate": decimal(nullable=True),

    "items": {
        "type": "array",
        "items": ref("RecipeCalculatedItem"),
    },
}

schemas["RecipeCalculation"] = obj(
    calculation_result,
    list(calculation_result.keys()),
)


# ========================================
# API共通処理
# ========================================

def parameter(name, schema, required=True, location="query"):
    return {
        "name": name,
        "in": location,
        "required": required,
        "schema": schema,
    }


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


def request_body(name):
    return {
        "required": True,
        "content": {
            "application/json": {
                "schema": ref(name),
            }
        },
    }


def operation(
    operation_id,
    summary,
    responses,
    parameters=None,
    body=None,
):
    result = {
        "tags": ["Recipes"],
        "operationId": operation_id,
        "summary": summary,
        "responses": responses,
    }

    if parameters:
        result["parameters"] = parameters

    if body:
        result["requestBody"] = request_body(body)

    return result


store_parameter = parameter(
    "store_id",
    id_schema,
)

detail_parameters = [
    parameter(
        "id",
        id_schema,
        location="path",
    ),
    store_parameter,
]


# ========================================
# GET /api/recipes
# POST /api/recipes
# ========================================

paths["/api/recipes"] = {
    "get": operation(
        "getRecipes",
        "レシピ一覧取得",
        {
            "200": response(
                "レシピ一覧",
                {
                    "type": "array",
                    "items": ref("RecipeSummary"),
                },
            ),
            "400": error_response("不正な入力"),
            "500": error_response("サーバーエラー"),
        },
        parameters=[
            store_parameter,
            parameter(
                "product_id",
                id_schema,
                required=False,
            ),
            parameter(
                "available_only",
                {
                    "type": "boolean",
                    "default": False,
                },
                required=False,
            ),
        ],
    ),

    "post": operation(
        "createRecipe",
        "レシピ新規登録",
        {
            "201": response(
                "登録成功",
                ref("Recipe"),
            ),
            "400": error_response("不正な入力"),
            "409": error_response("重複登録"),
            "500": error_response("サーバーエラー"),
        },
        body="RecipeCreate",
    ),
}


# ========================================
# GET /api/recipes/{id}
# PUT /api/recipes/{id}
# DELETE /api/recipes/{id}
# ========================================

paths["/api/recipes/{id}"] = {
    "parameters": detail_parameters,

    "get": operation(
        "getRecipe",
        "レシピ詳細取得",
        {
            "200": response(
                "レシピ詳細",
                ref("Recipe"),
            ),
            "404": error_response("レシピが存在しない"),
            "500": error_response("サーバーエラー"),
        },
    ),

    "put": operation(
        "updateRecipe",
        "レシピ更新",
        {
            "200": response(
                "更新成功",
                ref("Recipe"),
            ),
            "400": error_response("不正な入力"),
            "404": error_response("レシピが存在しない"),
            "409": error_response("データ競合"),
            "500": error_response("サーバーエラー"),
        },
        body="RecipeUpdate",
    ),

    "delete": operation(
        "deleteRecipe",
        "レシピ無効化",
        {
            "204": response("無効化成功"),
            "404": error_response("レシピが存在しない"),
            "500": error_response("サーバーエラー"),
        },
    ),
}


# ========================================
# POST /api/recipes/calculate
# ========================================

paths["/api/recipes/calculate"] = {
    "post": operation(
        "calculateRecipe",
        "保存前のレシピ原価計算",
        {
            "200": response(
                "原価計算結果",
                ref("RecipeCalculation"),
            ),
            "400": error_response("不正な入力"),
            "500": error_response("サーバーエラー"),
        },
        body="RecipeCalculateRequest",
    ),
}


# ========================================
# タグ・バージョン更新
# ========================================

tags = spec.setdefault("tags", [])

if not any(t.get("name") == "Recipes" for t in tags):
    tags.append({
        "name": "Recipes",
        "description": "レシピ管理・原価計算",
    })

spec["info"]["version"] = "0.10.0"


# ========================================
# バックアップ・保存
# ========================================

timestamp = datetime.now().strftime(
    "%Y%m%d_%H%M%S"
)

backup = path.with_name(
    f"openapi_{timestamp}.yaml.bak"
)

shutil.copy2(path, backup)

with path.open("w", encoding="utf-8") as f:
    yaml.safe_dump(
        spec,
        f,
        allow_unicode=True,
        sort_keys=False,
    )

print("OpenAPI updated to v0.10.0")
print(f"Backup: {backup}")
print("Recipe APIs added successfully")

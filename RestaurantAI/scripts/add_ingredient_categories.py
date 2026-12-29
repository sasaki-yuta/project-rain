from pathlib import Path
from datetime import datetime
import yaml

root = Path(__file__).resolve().parents[1]
path = root / "openapi" / "openapi.yaml"

original = path.read_text(encoding="utf-8")
spec = yaml.safe_load(original)

# OpenAPIバージョン確認
if not isinstance(spec, dict):
    raise RuntimeError("Invalid OpenAPI document")

if not str(spec.get("openapi", "")).startswith("3."):
    raise RuntimeError("OpenAPI 3.x is required")

paths = spec["paths"]
schemas = spec["components"]["schemas"]

# 既存定義の確認
required_paths = [
    "/api/product-categories",
    "/api/product-categories/{id}",
]

required_schemas = [
    "ProductCategory",
    "ProductCategoryCreate",
    "ProductCategoryUpdate",
]

for key in required_paths:
    if key not in paths:
        raise RuntimeError(f"Missing path: {key}")

for key in required_schemas:
    if key not in schemas:
        raise RuntimeError(f"Missing schema: {key}")

# 商品カテゴリ定義を食材カテゴリ定義へ変換
replacements = [
    ("ProductCategories", "IngredientCategories"),
    ("ProductCategory", "IngredientCategory"),
    ("product-categories", "ingredient-categories"),
    ("商品カテゴリ", "食材カテゴリ"),
    ("所属商品", "所属食材"),
    ("active products", "active ingredients"),
    ("スープ", "香辛料"),
    ("パスタ", "野菜"),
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

# 上書き防止
for key in required_paths:
    if convert(key) in paths:
        raise RuntimeError(
            f"Already exists: {convert(key)}"
        )

for key in required_schemas:
    if convert(key) in schemas:
        raise RuntimeError(
            f"Already exists: {convert(key)}"
        )

# API追加
for key in required_paths:
    paths[convert(key)] = convert(paths[key])

# スキーマ追加
for key in required_schemas:
    schemas[convert(key)] = convert(schemas[key])

# タグ追加
tags = spec.setdefault("tags", [])

if not any(
    tag.get("name") == "IngredientCategories"
    for tag in tags
):
    tags.append({
        "name": "IngredientCategories",
        "description": "食材カテゴリ管理",
    })

# アプリケーションAPIバージョンのみ変更
spec["info"]["version"] = "0.5.0"

# バックアップ
timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
backup = path.with_name(
    f"openapi.{timestamp}.yaml.bak"
)

backup.write_text(original, encoding="utf-8")

# YAML出力
output = yaml.safe_dump(
    spec,
    allow_unicode=True,
    sort_keys=False,
    default_flow_style=False,
)

# 再読み込み確認
yaml.safe_load(output)

path.write_text(output, encoding="utf-8")

print("OpenAPI updated successfully")
print(f"Backup: {backup}")
print(f"OpenAPI version: {spec['openapi']}")
print(f"API version: {spec['info']['version']}")

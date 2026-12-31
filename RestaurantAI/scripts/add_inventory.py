from datetime import datetime
from pathlib import Path

import os
import shutil
import stat
import tempfile
import yaml


ROOT = Path(__file__).resolve().parent.parent

OPENAPI_FILE = ROOT / "openapi" / "openapi.yaml"


class NoAliasDumper(yaml.SafeDumper):

    def ignore_aliases(self, data):
        return True


# =====================================================
# OpenAPI共通関数
# =====================================================

def ref(name):

    return {
        "$ref": f"#/components/schemas/{name}"
    }


def obj(properties, required=None):

    return {
        "type": "object",
        "additionalProperties": False,
        "required": (
            list(properties)
            if required is None
            else required
        ),
        "properties": properties,
    }


def integer(
    minimum=1,
    example=None,
    nullable=False,
):

    schema = {
        "type": "integer",
        "format": "int64",
        "minimum": minimum,
    }

    if example is not None:
        schema["example"] = example

    if nullable:
        schema["nullable"] = True

    return schema


def quantity(
    signed=False,
    nullable=False,
    positive=False,
):

    schema = {
        "type": "string",

        "pattern": (
            r"^-?[0-9]{1,21}(\.[0-9]{1,9})?$"
            if signed
            else r"^[0-9]{1,21}(\.[0-9]{1,9})?$"
        ),

        "example": "1000.000000000",

        "description": (
            "食材の基本単位。"
            "整数部21桁、小数部9桁以内。"
        ),
    }

    if positive:
        schema["description"] += (
            " 数値として0より大きいこと。"
        )

    if nullable:
        schema["nullable"] = True

    return schema


def datetime_schema(nullable=False):

    schema = {
        "type": "string",
        "format": "date-time",
    }

    if nullable:
        schema["nullable"] = True

    return schema


def array(name):

    return {
        "type": "array",
        "items": ref(name),
    }


def page(name):

    return obj({
        "items": array(name),

        "total_count": integer(0),

        "limit": {
            "type": "integer",
            "minimum": 1,
            "maximum": 200,
        },

        "offset": integer(0),
    })


# =====================================================
# 共通リクエスト項目
# =====================================================

reason = {
    "type": "string",
    "minLength": 1,
    "maxLength": 1000,
}


notes = {
    "type": "string",
    "nullable": True,
    "maxLength": 2000,
}


common_input = {
    "store_id": integer(example=1),

    "ingredient_id": integer(example=1),

    "reason": reason,

    "notes": notes,
}


def movement_input(extra):

    return obj(
        {
            **common_input,
            **extra,
        },
        [
            "store_id",
            "ingredient_id",
            "reason",
            *extra.keys(),
        ],
    )


# =====================================================
# OpenAPIスキーマ定義
# =====================================================

schemas = {

    # -------------------------------------------------
    # 在庫状態
    # -------------------------------------------------

    "InventoryStockStatus": {
        "type": "string",

        "enum": [
            "uninitialized",
            "normal",
            "low",
            "negative",
        ],
    },


    # -------------------------------------------------
    # 在庫移動種別
    # -------------------------------------------------

    "InventoryMovementType": {
        "type": "string",

        "enum": [
            "opening",
            "receipt",
            "manual_issue",
            "waste",
            "adjustment",
            "stocktake",
            "sale",
            "sale_reversal",
        ],
    },


    # -------------------------------------------------
    # 食材別在庫情報
    # -------------------------------------------------

    "InventoryLevel": obj({

        "store_id": integer(example=1),

        "ingredient_id": integer(example=1),

        "ingredient_code": {
            "type": "string",
        },

        "ingredient_name": {
            "type": "string",
        },

        "ingredient_is_active": {
            "type": "boolean",
        },

        "unit": {
            "type": "string",
            "example": "g",
        },

        "is_tracking": {
            "type": "boolean",
        },

        "current_quantity": quantity(
            signed=True,
            nullable=True,
        ),

        "minimum_stock_quantity": quantity(),

        "safety_stock_quantity": quantity(),

        "stock_status": ref(
            "InventoryStockStatus"
        ),

        "movement_version": integer(0),

        "tracking_started_at": datetime_schema(
            True
        ),

        "last_movement_at": datetime_schema(
            True
        ),

        "updated_at": datetime_schema(
            True
        ),
    }),


    # -------------------------------------------------
    # 在庫サマリー
    # -------------------------------------------------

    "InventorySummary": obj({

        "store_id": integer(),

        "active_only": {
            "type": "boolean",
        },

        **{
            name: integer(0)
            for name in [
                "ingredient_count",
                "tracked_count",
                "uninitialized_count",
                "normal_count",
                "low_stock_count",
                "negative_stock_count",
                "inactive_ingredient_count",
            ]
        },
    }),


    # -------------------------------------------------
    # 在庫移動履歴
    # -------------------------------------------------

    "InventoryMovement": obj({

        "id": integer(),

        "store_id": integer(),

        "ingredient_id": integer(),

        "ingredient_code": {
            "type": "string",
        },

        "ingredient_name": {
            "type": "string",
        },

        "unit": {
            "type": "string",
        },

        "movement_type": ref(
            "InventoryMovementType"
        ),

        "sequence_no": integer(),

        "quantity_delta": quantity(
            signed=True
        ),

        "quantity_before": quantity(
            signed=True
        ),

        "quantity_after": quantity(
            signed=True
        ),

        "counted_quantity": quantity(
            nullable=True
        ),

        "sale_id": integer(
            nullable=True
        ),

        "reversal_of_movement_id": integer(
            nullable=True
        ),

        "reason": reason,

        "notes": notes,

        "created_at": datetime_schema(),

    }),


    # -------------------------------------------------
    # ページング付き一覧
    # -------------------------------------------------

    "InventoryList": page(
        "InventoryLevel"
    ),

    "InventoryMovementList": page(
        "InventoryMovement"
    ),


    # -------------------------------------------------
    # 在庫設定更新
    # -------------------------------------------------

    "InventorySettingsUpdate": obj({

        "minimum_stock_quantity": quantity(),

        "safety_stock_quantity": quantity(),

    }),


    # -------------------------------------------------
    # 初期在庫登録
    # -------------------------------------------------

    "InventoryOpeningRequest": movement_input({

        "counted_quantity": quantity(),

    }),


    # -------------------------------------------------
    # 入庫・出庫・廃棄共通
    # -------------------------------------------------

    "InventoryQuantityRequest": movement_input({

        "quantity": quantity(
            positive=True
        ),

    }),


    # -------------------------------------------------
    # 在庫調整
    # -------------------------------------------------

    "InventoryAdjustmentRequest": movement_input({

        "quantity_delta": quantity(
            signed=True
        ),

    }),


    # -------------------------------------------------
    # 棚卸登録
    # -------------------------------------------------

    "InventoryStocktakeRequest": movement_input({

        "counted_quantity": quantity(),

        "expected_version": integer(
            example=5
        ),

    }),


    # -------------------------------------------------
    # 在庫移動登録結果
    # -------------------------------------------------

    "InventoryMovementResult": obj({

        "movement": ref(
            "InventoryMovement"
        ),

        "inventory": ref(
            "InventoryLevel"
        ),

    }),


    # -------------------------------------------------
    # エラーレスポンス
    # -------------------------------------------------

    "InventoryError": obj({

        "error": {
            "type": "string",
        },

    }),
}


# =====================================================
# APIパラメータ定義
# =====================================================

def param(
    name,
    schema,
    description,
    where="query",
    required=False,
):

    return {
        "name": name,

        "in": where,

        "required": (
            required or where == "path"
        ),

        "description": description,

        "schema": schema,
    }


store = param(
    "store_id",
    integer(example=1),
    "対象店舗ID",
    required=True,
)


ingredient_path = param(
    "ingredient_id",
    integer(),
    "対象食材ID",
    where="path",
)


active = param(
    "active_only",
    {
        "type": "boolean",
        "default": False,
    },
    "trueの場合は有効食材のみ",
)


limit = param(
    "limit",
    {
        "type": "integer",
        "minimum": 1,
        "maximum": 200,
        "default": 50,
    },
    "取得件数",
)


offset = param(
    "offset",
    {
        "type": "integer",
        "format": "int64",
        "minimum": 0,
        "default": 0,
    },
    "取得開始位置",
)


search = param(
    "q",
    {
        "type": "string",
        "maxLength": 100,
    },
    "食材名またはコードの部分一致検索",
)


status = param(
    "stock_status",
    ref("InventoryStockStatus"),
    "在庫状態による絞り込み",
)


# =====================================================
# レスポンス・Operation生成
# =====================================================

def response(name, description):

    return {
        "description": description,

        "content": {
            "application/json": {
                "schema": ref(name),
            },
        },
    }


def operation(
    operation_id,
    summary,
    description,
    result,
    params=None,
    body=None,
    created=False,
):

    responses = {

        "201" if created else "200":
            response(
                result,
                "正常終了",
            ),

        "400":
            response(
                "InventoryError",
                "入力値が不正",
            ),

        "404":
            response(
                "InventoryError",
                "対象店舗・食材が存在しない",
            ),

        "500":
            response(
                "InventoryError",
                "サーバー内部エラー",
            ),
    }

    value = {
        "tags": [
            "Inventory",
        ],

        "operationId": operation_id,

        "summary": summary,

        "description": description,
    }

    if params:
        value["parameters"] = params

    if body:

        value["requestBody"] = {
            "required": True,

            "content": {
                "application/json": {
                    "schema": ref(body),
                },
            },
        }

        responses["409"] = response(
            "InventoryError",
            "在庫未初期化・重複登録・同時更新などの競合",
        )

    value["responses"] = responses

    return value


# =====================================================
# REST API定義
# =====================================================

paths = {

    # -------------------------------------------------
    # 在庫一覧
    # -------------------------------------------------

    "/api/inventory": {

        "get": operation(
            "getInventory",

            "在庫一覧取得",

            "未登録食材も含む。"
            "食材コード・ID順。",

            "InventoryList",

            [
                store,
                active,
                status,
                search,
                limit,
                offset,
            ],
        ),
    },


    # -------------------------------------------------
    # 在庫サマリー
    # -------------------------------------------------

    "/api/inventory/summary": {

        "get": operation(
            "getInventorySummary",

            "在庫サマリー取得",

            "指定店舗の全食材を集計する。"
            "ページングや個別の在庫状態フィルターは適用しない。",

            "InventorySummary",

            [
                store,
                active,
            ],
        ),
    },


    # -------------------------------------------------
    # 食材別在庫詳細
    # -------------------------------------------------

    "/api/inventory/{ingredient_id}": {

        "get": operation(
            "getInventoryItem",

            "食材別在庫取得",

            "在庫未登録でも食材が存在すれば200を返す。",

            "InventoryLevel",

            [
                store,
                ingredient_path,
            ],
        ),
    },


    # -------------------------------------------------
    # 在庫設定
    # -------------------------------------------------

    "/api/inventory/{ingredient_id}/settings": {

        "put": operation(
            "updateInventorySettings",

            "在庫設定更新",

            "最低在庫・安全在庫を設定する。"
            "在庫数量や管理開始日時は変更しない。"
            "未登録の食材には設定行を作成する。",

            "InventoryLevel",

            [
                store,
                ingredient_path,
            ],

            "InventorySettingsUpdate",
        ),
    },


    # -------------------------------------------------
    # 在庫不足一覧
    # -------------------------------------------------

    "/api/inventory/alerts": {

        "get": operation(
            "getInventoryAlerts",

            "在庫不足一覧取得",

            "negativeとlowのみ。"
            "negativeを先にし、"
            "同じ状態は食材コード・ID順。",

            "InventoryList",

            [
                store,
                active,
                limit,
                offset,
            ],
        ),
    },


    # -------------------------------------------------
    # 在庫移動履歴
    # -------------------------------------------------

    "/api/inventory/movements": {

        "get": operation(
            "getInventoryMovements",

            "在庫移動履歴取得",

            "登録日時の降順・ID降順。"
            "期間は店舗現地日付の両端を含む。"
            "開始日・終了日は両方指定または両方省略。"
            "最大366日。",

            "InventoryMovementList",

            [
                store,

                param(
                    "ingredient_id",
                    integer(),
                    "食材ID",
                ),

                param(
                    "movement_type",
                    ref("InventoryMovementType"),
                    "移動種別",
                ),

                param(
                    "sale_id",
                    integer(),
                    "関連売上ID",
                ),

                param(
                    "date_from",
                    {
                        "type": "string",
                        "format": "date",
                    },
                    "開始日",
                ),

                param(
                    "date_to",
                    {
                        "type": "string",
                        "format": "date",
                    },
                    "終了日",
                ),

                limit,

                offset,
            ],
        ),
    },
}


# =====================================================
# 在庫移動登録API
# =====================================================

for (
    suffix,
    operation_id,
    summary,
    body,
    description,
) in [

    (
        "opening",
        "createInventoryOpening",
        "初期在庫登録",
        "InventoryOpeningRequest",
        "有効食材のみ。"
        "0以上の初期実測数量を登録し、"
        "在庫管理を開始する。"
        "1食材につき1回。",
    ),

    (
        "receipts",
        "createInventoryReceipt",
        "入庫登録",
        "InventoryQuantityRequest",
        "初期在庫登録済みの有効食材に正の数量を加算する。"
        "発注・仕入伝票の作成は行わない。",
    ),

    (
        "issues",
        "createInventoryIssue",
        "手動出庫登録",
        "InventoryQuantityRequest",
        "初期在庫登録済みの食材から、"
        "指定された正の数量を減算する。",
    ),

    (
        "waste",
        "createInventoryWaste",
        "廃棄登録",
        "InventoryQuantityRequest",
        "初期在庫登録済みの食材から、"
        "指定された正の数量を減算し、"
        "廃棄履歴を記録する。",
    ),

    (
        "adjustments",
        "createInventoryAdjustment",
        "在庫調整",
        "InventoryAdjustmentRequest",
        "初期在庫登録済みの在庫を"
        "符号付き差分で補正する。"
        "0は不可。",
    ),

    (
        "stocktakes",
        "createInventoryStocktake",
        "棚卸登録",
        "InventoryStocktakeRequest",
        "初期在庫登録済みの在庫を"
        "0以上の実測数量に合わせる。"
        "expected_versionが現在の連番と不一致なら409。",
    ),

]:

    paths[f"/api/inventory/{suffix}"] = {

        "post": operation(
            operation_id,

            summary,

            description,

            "InventoryMovementResult",

            body=body,

            created=True,
        ),
    }


# =====================================================
# OpenAPIファイル更新
# =====================================================

def main():

    spec = yaml.safe_load(
        OPENAPI_FILE.read_text(
            encoding="utf-8"
        )
    )

    # OpenAPIバージョン確認
    if not str(
        spec.get("openapi", "")
    ).startswith("3.0."):

        raise SystemExit(
            "OpenAPI 3.0.xのファイルを確認してください。"
        )


    # 現在のアプリケーションAPIバージョン確認
    if spec["info"]["version"] != "0.11.0":

        raise SystemExit(
            "現在のAPIバージョンが0.11.0ではありません。"
            "既存ファイルを確認してください。"
        )


    # 既存定義を取得
    old_paths = spec.setdefault(
        "paths",
        {},
    )

    old_schemas = spec.setdefault(
        "components",
        {},
    ).setdefault(
        "schemas",
        {},
    )


    # 既存APIやスキーマを上書きしない
    conflicts = (
        old_paths.keys() & paths.keys()
    ) | (
        old_schemas.keys() & schemas.keys()
    )

    if conflicts:

        raise SystemExit(
            f"既存定義との競合: {sorted(conflicts)}"
        )


    # 在庫APIとスキーマを追加
    old_paths.update(paths)

    old_schemas.update(schemas)


    # Swaggerのタグを追加
    tags = spec.setdefault(
        "tags",
        [],
    )

    if not any(
        tag.get("name") == "Inventory"
        for tag in tags
    ):

        tags.append({
            "name": "Inventory",
            "description": (
                "在庫管理・入出庫・棚卸・在庫移動履歴"
            ),
        })


    # APIバージョン更新
    spec["info"]["version"] = "0.12.0"


    # operationId重複確認
    operation_ids = []

    for item in old_paths.values():

        for method in (
            "get",
            "post",
            "put",
            "patch",
            "delete",
            "head",
            "options",
            "trace",
        ):

            if (
                method in item
                and "operationId" in item[method]
            ):

                operation_ids.append(
                    item[method]["operationId"]
                )

    if len(operation_ids) != len(
        set(operation_ids)
    ):

        raise SystemExit(
            "operationIdが重複しています。"
        )


    # 新しいYAMLを生成
    output = yaml.dump(
        spec,

        Dumper=NoAliasDumper,

        allow_unicode=True,

        sort_keys=False,

        width=120,
    )


    # YAMLの再読み込み検証
    if yaml.safe_load(output) != spec:

        raise SystemExit(
            "YAMLの再読み込み検証に失敗しました。"
        )


    # 既存OpenAPIファイルのバックアップ
    backup_dir = (
        Path.home()
        / "restaurantai-backups"
    )

    backup_dir.mkdir(
        mode=0o700,
        parents=True,
        exist_ok=True,
    )

    backup = backup_dir / (
        f"openapi-v0.11.0-"
        f"{datetime.now():%Y%m%d_%H%M%S_%f}.yaml"
    )

    shutil.copy2(
        OPENAPI_FILE,
        backup,
    )


    # 一時ファイルを使って安全に置換する
    temp = None

    try:

        with tempfile.NamedTemporaryFile(
            mode="w",
            encoding="utf-8",
            dir=OPENAPI_FILE.parent,
            delete=False,
        ) as f:

            temp = Path(f.name)

            f.write(output)

        os.chmod(
            temp,
            stat.S_IMODE(
                OPENAPI_FILE.stat().st_mode
            ),
        )

        os.replace(
            temp,
            OPENAPI_FILE,
        )

    finally:

        if temp is not None and temp.exists():
            temp.unlink()


    print(f"Backup: {backup}")

    print(f"Updated: {OPENAPI_FILE}")

    print(f"Added paths: {len(paths)}")

    print(f"Added schemas: {len(schemas)}")

    print("RestaurantAI API version: 0.12.0")


if __name__ == "__main__":
    main()
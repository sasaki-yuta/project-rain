package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
)

// 在庫減算しなかった食材の情報
type saleInventorySkip struct {
	IngredientID int64  `json:"ingredient_id"`
	Reason       string `json:"reason"`
}

// 売上登録に伴う在庫減算
//
// 必ず売上登録と同一トランザクションで実行する。
func applySaleInventory(
	ctx context.Context,
	tx pgx.Tx,
	storeID int64,
	saleID int64,
) error {

	// 売上時点の食材スナップショットが
	// 存在しない明細数を取得する。
	var missingSnapshotItemCount int64

	err := tx.QueryRow(ctx, `
		SELECT COUNT(*)
		FROM sale_items si
		WHERE si.store_id = $1
		  AND si.sale_id = $2
		  AND NOT EXISTS (
		      SELECT 1
		      FROM sale_item_ingredients sii
		      WHERE sii.store_id = si.store_id
		        AND sii.sale_item_id = si.id
		  )
	`,
		storeID,
		saleID,
	).Scan(&missingSnapshotItemCount)

	if err != nil {
		return fmt.Errorf(
			"count missing sale ingredients: %w",
			err,
		)
	}

	// 売上で使用された食材IDを取得する。
	//
	// 同一食材が複数明細に存在しても、
	// DISTINCTによって1食材1処理とする。
	//
	// デッドロックのリスクを低減するため
	// 食材ID順に処理する。
	rows, err := tx.Query(ctx, `
		SELECT DISTINCT
		    sii.ingredient_id
		FROM sale_item_ingredients sii

		INNER JOIN sale_items si
		    ON si.store_id = sii.store_id
		   AND si.id = sii.sale_item_id

		WHERE si.store_id = $1
		  AND si.sale_id = $2

		ORDER BY sii.ingredient_id
	`,
		storeID,
		saleID,
	)

	if err != nil {
		return fmt.Errorf(
			"get sale ingredients: %w",
			err,
		)
	}

	ingredientIDs := make([]int64, 0)

	for rows.Next() {
		var ingredientID int64

		if err := rows.Scan(&ingredientID); err != nil {
			rows.Close()
			return err
		}

		ingredientIDs = append(
			ingredientIDs,
			ingredientID,
		)
	}

	rowsErr := rows.Err()
	rows.Close()

	if rowsErr != nil {
		return rowsErr
	}

	var appliedCount int64
	var uninitializedCount int64
	var beforeTrackingCount int64

	skipped := make([]saleInventorySkip, 0)

	for _, ingredientID := range ingredientIDs {

		var isTracking bool
		var isAfterTrackingStart bool

		// 在庫行をロックして
		// 在庫管理開始済みか確認する。
		err := tx.QueryRow(ctx, `
			SELECT
			    ii.tracking_started_at IS NOT NULL,

			    COALESCE(
			        s.sold_at >= ii.tracking_started_at,
			        FALSE
			    )

			FROM inventory_items ii

			INNER JOIN sales s
			    ON s.store_id = ii.store_id
			   AND s.id = $2

			WHERE ii.store_id = $1
			  AND ii.ingredient_id = $3

			FOR UPDATE OF ii
		`,
			storeID,
			saleID,
			ingredientID,
		).Scan(
			&isTracking,
			&isAfterTrackingStart,
		)

		// 在庫管理情報が存在しない食材
		if errors.Is(err, pgx.ErrNoRows) {

			uninitializedCount++

			skipped = append(
				skipped,
				saleInventorySkip{
					IngredientID: ingredientID,
					Reason:       "not_initialized",
				},
			)

			continue
		}

		if err != nil {
			return fmt.Errorf(
				"lock inventory ingredient %d: %w",
				ingredientID,
				err,
			)
		}

		// 在庫管理が開始されていない食材
		if !isTracking {

			uninitializedCount++

			skipped = append(
				skipped,
				saleInventorySkip{
					IngredientID: ingredientID,
					Reason:       "not_initialized",
				},
			)

			continue
		}

		// 在庫管理開始より前の売上は減算しない。
		if !isAfterTrackingStart {

			beforeTrackingCount++

			skipped = append(
				skipped,
				saleInventorySkip{
					IngredientID: ingredientID,
					Reason:       "before_tracking_start",
				},
			)

			continue
		}

		// 在庫移動履歴を登録する。
		//
		// 実際の減算量はSTEP Aで作成した
		// inventory_prepare_movementトリガーが
		// 売上明細の食材使用量から計算する。
		//
		// inventory_itemsは直接UPDATEしない。
		_, err = tx.Exec(ctx, `
			INSERT INTO inventory_movements (
			    store_id,
			    ingredient_id,
			    movement_type,
			    quantity_delta,
			    sale_id,
			    reason
			)
			VALUES (
			    $1,
			    $2,
			    'sale',
			    0,
			    $3,
			    '売上登録に伴う自動出庫'
			)
		`,
			storeID,
			ingredientID,
			saleID,
		)

		if err != nil {
			return fmt.Errorf(
				"apply inventory ingredient %d: %w",
				ingredientID,
				err,
			)
		}

		appliedCount++
	}

	// 減算しなかった食材の情報をJSON化する。
	skippedJSON, err := json.Marshal(skipped)

	if err != nil {
		return err
	}

	// 売上と在庫の連携結果を保存する。
	_, err = tx.Exec(ctx, `
		INSERT INTO sale_inventory_sync (
		    store_id,
		    sale_id,
		    applied_movement_count,
		    uninitialized_ingredient_count,
		    before_tracking_ingredient_count,
		    missing_snapshot_item_count,
		    skipped_ingredients
		)
		VALUES (
		    $1,
		    $2,
		    $3,
		    $4,
		    $5,
		    $6,
		    $7::text::jsonb
		)
	`,
		storeID,
		saleID,
		appliedCount,
		uninitializedCount,
		beforeTrackingCount,
		missingSnapshotItemCount,
		string(skippedJSON),
	)

	if err != nil {
		return fmt.Errorf(
			"save sale inventory sync: %w",
			err,
		)
	}

	return nil
}

// 売上取消に伴う在庫復元
//
// 現在のレシピを参照せず、
// 売上時に登録した在庫移動履歴を使用する。
func reverseSaleInventory(
	ctx context.Context,
	tx pgx.Tx,
	storeID int64,
	saleID int64,
) error {

	type originalMovement struct {
		ID           int64
		IngredientID int64
	}

	// 元の売上による在庫減算履歴を取得する。
	rows, err := tx.Query(ctx, `
		SELECT
		    id,
		    ingredient_id

		FROM inventory_movements

		WHERE store_id = $1
		  AND sale_id = $2
		  AND movement_type = 'sale'

		ORDER BY ingredient_id, id
	`,
		storeID,
		saleID,
	)

	if err != nil {
		return fmt.Errorf(
			"get original sale movements: %w",
			err,
		)
	}

	movements := make([]originalMovement, 0)

	for rows.Next() {
		var movement originalMovement

		if err := rows.Scan(
			&movement.ID,
			&movement.IngredientID,
		); err != nil {

			rows.Close()
			return err
		}

		movements = append(
			movements,
			movement,
		)
	}

	rowsErr := rows.Err()
	rows.Close()

	if rowsErr != nil {
		return rowsErr
	}

	var reversedCount int64

	for _, movement := range movements {

		// 元の移動履歴と逆の数量を登録する。
		//
		// 実際の復元数量は
		// PostgreSQLのトリガーにより計算する。
		_, err := tx.Exec(ctx, `
			INSERT INTO inventory_movements (
			    store_id,
			    ingredient_id,
			    movement_type,
			    quantity_delta,
			    sale_id,
			    reversal_of_movement_id,
			    reason
			)
			VALUES (
			    $1,
			    $2,
			    'sale_reversal',
			    0,
			    $3,
			    $4,
			    '売上取消に伴う在庫復元'
			)
		`,
			storeID,
			movement.IngredientID,
			saleID,
			movement.ID,
		)

		if err != nil {
			return fmt.Errorf(
				"reverse inventory movement %d: %w",
				movement.ID,
				err,
			)
		}

		reversedCount++
	}

	// 連携結果に取消処理日時を記録する。
	//
	// STEP E実装前の売上には連携記録が
	// 存在しないため、更新件数0も許容する。
	_, err = tx.Exec(ctx, `
		UPDATE sale_inventory_sync

		SET
		    reversed_movement_count = $3,
		    reversed_at = CURRENT_TIMESTAMP

		WHERE store_id = $1
		  AND sale_id = $2
	`,
		storeID,
		saleID,
		reversedCount,
	)

	if err != nil {
		return fmt.Errorf(
			"update sale inventory reversal: %w",
			err,
		)
	}

	return nil
}

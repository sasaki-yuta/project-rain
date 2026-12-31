package main

import (
	"context"
	"errors"
	"strings"

	"restaurant-ai/backend/internal/api"

	"github.com/jackc/pgx/v5"
)

// 在庫移動履歴に食材名と在庫管理単位を付加する。
const inventoryMovementSource = `
	SELECT

		m.*,

		i.code AS ingredient_code,

		i.name AS ingredient_name,

		inv.unit

	  FROM inventory_movements m

	  JOIN inventory_items inv

		ON inv.store_id = m.store_id

	   AND inv.ingredient_id = m.ingredient_id

	  JOIN ingredients i

		ON i.store_id = m.store_id

	   AND i.id = m.ingredient_id

	  JOIN stores st

		ON st.id = m.store_id
`

const inventoryMovementJSON = `
	to_jsonb(m)
	||
	jsonb_build_object(

		'quantity_delta',
		m.quantity_delta::text,

		'quantity_before',
		m.quantity_before::text,

		'quantity_after',
		m.quantity_after::text,

		'counted_quantity',
		m.counted_quantity::text
	)
`

func inventoryLoadMovement(
	ctx context.Context,
	db inventoryQueryer,
	storeID int64,
	movementID int64,
) (api.InventoryMovement, error) {

	return inventoryDecodeRow[api.InventoryMovement](
		db.QueryRow(
			ctx,
			`
			SELECT `+inventoryMovementJSON+`

			  FROM (

				`+inventoryMovementSource+`

				WHERE m.store_id = $1

				  AND m.id = $2

			  ) m
			`,
			storeID,
			movementID,
		),
	)
}

// =====================================================
// 在庫移動共通処理
// =====================================================

func (s *Server) createInventoryMovement(
	ctx context.Context,
	kind string,
	body any,
) (api.InventoryMovementResult, error) {

	var result api.InventoryMovementResult

	input, err :=
		inventoryConvert[inventoryMovementInput](
			body,
		)

	if err != nil {

		return result,
			inventoryBad(
				"Invalid request body",
			)
	}

	if err := validateInventoryMovement(
		kind,
		input,
	); err != nil {

		return result, err
	}

	input.Reason =
		strings.TrimSpace(input.Reason)

	// トランザクション開始。
	// PostgreSQLのRead Committedを明示する。
	tx, err := s.db.BeginTx(
		ctx,
		pgx.TxOptions{
			IsoLevel: pgx.ReadCommitted,
		},
	)

	if err != nil {
		return result, err
	}

	defer tx.Rollback(ctx)

	// 店舗の存在と有効状態を確認する。
	if err := inventoryRequireStore(
		ctx,
		tx,
		input.StoreID,
		true,
	); err != nil {

		return result, err
	}

	// 初期在庫と入庫は有効食材のみ。
	requireActive :=
		kind == "opening" ||
			kind == "receipt"

	if err := inventoryRequireIngredient(
		ctx,
		tx,
		input.StoreID,
		input.IngredientID,
		requireActive,
	); err != nil {

		return result, err
	}

	// 初期在庫登録時に設定行を作成する。
	// 既に設定済みならその設定を維持する。
	if kind == "opening" {

		_, err = tx.Exec(
			ctx,
			`
			INSERT INTO inventory_items (
				store_id,
				ingredient_id
			)

			VALUES (
				$1,
				$2
			)

			ON CONFLICT (
				store_id,
				ingredient_id
			)

			DO NOTHING
			`,
			input.StoreID,
			input.IngredientID,
		)

		if err != nil {
			return result, err
		}
	}

	// 在庫行をロックし、管理状態とバージョンを取得。
	var currentVersion int64

	var isTracking bool

	err = tx.QueryRow(
		ctx,
		`
		SELECT

			movement_version,

			tracking_started_at IS NOT NULL

		  FROM inventory_items

		 WHERE store_id = $1

		   AND ingredient_id = $2

		 FOR UPDATE
		`,
		input.StoreID,
		input.IngredientID,
	).Scan(
		&currentVersion,
		&isTracking,
	)

	if errors.Is(err, pgx.ErrNoRows) {

		return result,
			inventoryConflict(
				"Opening stock must be registered first",
			)
	}

	if err != nil {
		return result, err
	}

	// 初期在庫の二重登録を拒否する。
	if kind == "opening" && isTracking {

		return result,
			inventoryConflict(
				"Opening stock has already been registered",
			)
	}

	// 初期在庫登録前の在庫増減を拒否する。
	if kind != "opening" && !isTracking {

		return result,
			inventoryConflict(
				"Opening stock must be registered first",
			)
	}

	// 棚卸画面を開いた後に在庫が変更されていないか。
	if kind == "stocktake" &&
		currentVersion != input.ExpectedVersion {

		return result,
			inventoryConflict(
				"Inventory changed; reload before stocktake",
			)
	}

	var quantityDelta *string

	var countedQuantity *string

	switch kind {

	case "opening", "stocktake":

		// 差分はPostgreSQLのトリガーが計算する。
		countedQuantity = &input.CountedQuantity

	case "receipt":

		quantityDelta = &input.Quantity

	case "manual_issue", "waste":

		negativeQuantity :=
			"-" + input.Quantity

		quantityDelta = &negativeQuantity

	case "adjustment":

		quantityDelta = &input.QuantityDelta

	default:

		return result,
			inventoryBad(
				"Unsupported movement type",
			)
	}

	// 現在庫は直接UPDATEしない。
	// 在庫移動をINSERTするとトリガーで更新される。
	var movementID int64

	err = tx.QueryRow(
		ctx,
		`
		INSERT INTO inventory_movements (

			store_id,

			ingredient_id,

			movement_type,

			quantity_delta,

			counted_quantity,

			reason,

			notes
		)

		VALUES (
			$1,
			$2,
			$3,
			$4::text::numeric,
			$5::text::numeric,
			$6,
			$7
		)

		RETURNING id
		`,
		input.StoreID,
		input.IngredientID,
		kind,
		quantityDelta,
		countedQuantity,
		input.Reason,
		input.Notes,
	).Scan(&movementID)

	if err != nil {
		return result, err
	}

	// 登録された在庫移動履歴を取得する。
	movement, err := inventoryLoadMovement(
		ctx,
		tx,
		input.StoreID,
		movementID,
	)

	if err != nil {
		return result, err
	}

	// トリガーで更新された現在庫を取得する。
	inventory, err := inventoryLoadLevel(
		ctx,
		tx,
		input.StoreID,
		input.IngredientID,
	)

	if err != nil {
		return result, err
	}

	result = api.InventoryMovementResult{
		Movement:  movement,
		Inventory: inventory,
	}

	// 全処理が成功した場合のみ確定する。
	if err := tx.Commit(ctx); err != nil {

		return api.InventoryMovementResult{}, err
	}

	return result, nil
}

// =====================================================
// POST /api/inventory/opening
// =====================================================

func (s *Server) CreateInventoryOpening(
	ctx context.Context,
	request api.CreateInventoryOpeningRequestObject,
) (api.CreateInventoryOpeningResponseObject, error) {

	result, err := s.createInventoryMovement(
		ctx,
		"opening",
		request.Body,
	)

	if err == nil {

		return api.CreateInventoryOpening201JSONResponse(
			result,
		), nil
	}

	status, message :=
		inventoryErrorStatus(err)

	switch status {

	case 400:

		return api.CreateInventoryOpening400JSONResponse{
			Error: message,
		}, nil

	case 404:

		return api.CreateInventoryOpening404JSONResponse{
			Error: message,
		}, nil

	case 409:

		return api.CreateInventoryOpening409JSONResponse{
			Error: message,
		}, nil

	default:

		return api.CreateInventoryOpening500JSONResponse{
			Error: "Failed to register opening stock",
		}, nil
	}
}

// =====================================================
// POST /api/inventory/receipts
// =====================================================

func (s *Server) CreateInventoryReceipt(
	ctx context.Context,
	request api.CreateInventoryReceiptRequestObject,
) (api.CreateInventoryReceiptResponseObject, error) {

	result, err := s.createInventoryMovement(
		ctx,
		"receipt",
		request.Body,
	)

	if err == nil {

		return api.CreateInventoryReceipt201JSONResponse(
			result,
		), nil
	}

	status, message :=
		inventoryErrorStatus(err)

	switch status {

	case 400:

		return api.CreateInventoryReceipt400JSONResponse{
			Error: message,
		}, nil

	case 404:

		return api.CreateInventoryReceipt404JSONResponse{
			Error: message,
		}, nil

	case 409:

		return api.CreateInventoryReceipt409JSONResponse{
			Error: message,
		}, nil

	default:

		return api.CreateInventoryReceipt500JSONResponse{
			Error: "Failed to register inventory receipt",
		}, nil
	}
}

// =====================================================
// POST /api/inventory/issues
// =====================================================

func (s *Server) CreateInventoryIssue(
	ctx context.Context,
	request api.CreateInventoryIssueRequestObject,
) (api.CreateInventoryIssueResponseObject, error) {

	result, err := s.createInventoryMovement(
		ctx,
		"manual_issue",
		request.Body,
	)

	if err == nil {

		return api.CreateInventoryIssue201JSONResponse(
			result,
		), nil
	}

	status, message :=
		inventoryErrorStatus(err)

	switch status {

	case 400:

		return api.CreateInventoryIssue400JSONResponse{
			Error: message,
		}, nil

	case 404:

		return api.CreateInventoryIssue404JSONResponse{
			Error: message,
		}, nil

	case 409:

		return api.CreateInventoryIssue409JSONResponse{
			Error: message,
		}, nil

	default:

		return api.CreateInventoryIssue500JSONResponse{
			Error: "Failed to register inventory issue",
		}, nil
	}
}

// =====================================================
// POST /api/inventory/waste
// =====================================================

func (s *Server) CreateInventoryWaste(
	ctx context.Context,
	request api.CreateInventoryWasteRequestObject,
) (api.CreateInventoryWasteResponseObject, error) {

	result, err := s.createInventoryMovement(
		ctx,
		"waste",
		request.Body,
	)

	if err == nil {

		return api.CreateInventoryWaste201JSONResponse(
			result,
		), nil
	}

	status, message :=
		inventoryErrorStatus(err)

	switch status {

	case 400:

		return api.CreateInventoryWaste400JSONResponse{
			Error: message,
		}, nil

	case 404:

		return api.CreateInventoryWaste404JSONResponse{
			Error: message,
		}, nil

	case 409:

		return api.CreateInventoryWaste409JSONResponse{
			Error: message,
		}, nil

	default:

		return api.CreateInventoryWaste500JSONResponse{
			Error: "Failed to register inventory waste",
		}, nil
	}
}

// =====================================================
// POST /api/inventory/adjustments
// =====================================================

func (s *Server) CreateInventoryAdjustment(
	ctx context.Context,
	request api.CreateInventoryAdjustmentRequestObject,
) (api.CreateInventoryAdjustmentResponseObject, error) {

	result, err := s.createInventoryMovement(
		ctx,
		"adjustment",
		request.Body,
	)

	if err == nil {

		return api.CreateInventoryAdjustment201JSONResponse(
			result,
		), nil
	}

	status, message :=
		inventoryErrorStatus(err)

	switch status {

	case 400:

		return api.CreateInventoryAdjustment400JSONResponse{
			Error: message,
		}, nil

	case 404:

		return api.CreateInventoryAdjustment404JSONResponse{
			Error: message,
		}, nil

	case 409:

		return api.CreateInventoryAdjustment409JSONResponse{
			Error: message,
		}, nil

	default:

		return api.CreateInventoryAdjustment500JSONResponse{
			Error: "Failed to register inventory adjustment",
		}, nil
	}
}

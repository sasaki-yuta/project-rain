package main

import (
	"context"

	"restaurant-ai/backend/internal/api"
)

func (s *Server) updateInventorySettings(
	ctx context.Context,
	storeID int64,
	ingredientID int64,
	input inventorySettingsInput,
) (api.InventoryLevel, error) {

	if storeID <= 0 || ingredientID <= 0 {

		return api.InventoryLevel{},
			inventoryBad(
				"Invalid store_id or ingredient_id",
			)
	}

	if err := validateInventorySettings(
		input,
	); err != nil {

		return api.InventoryLevel{}, err
	}

	tx, err := s.db.Begin(ctx)

	if err != nil {
		return api.InventoryLevel{}, err
	}

	defer tx.Rollback(ctx)

	if err := inventoryRequireStore(
		ctx,
		tx,
		storeID,
		true,
	); err != nil {

		return api.InventoryLevel{}, err
	}

	if err := inventoryRequireIngredient(
		ctx,
		tx,
		storeID,
		ingredientID,
		false,
	); err != nil {

		return api.InventoryLevel{}, err
	}

	// 現在庫・移動連番・管理開始日時は更新しない。
	_, err = tx.Exec(
		ctx,
		`
		INSERT INTO inventory_items (

			store_id,

			ingredient_id,

			minimum_stock_quantity,

			safety_stock_quantity
		)

		VALUES (
			$1,
			$2,
			$3::text::numeric,
			$4::text::numeric
		)

		ON CONFLICT (
			store_id,
			ingredient_id
		)

		DO UPDATE SET

			minimum_stock_quantity =
				EXCLUDED.minimum_stock_quantity,

			safety_stock_quantity =
				EXCLUDED.safety_stock_quantity
		`,
		storeID,
		ingredientID,
		input.MinimumStockQuantity,
		input.SafetyStockQuantity,
	)

	if err != nil {
		return api.InventoryLevel{}, err
	}

	result, err := inventoryLoadLevel(
		ctx,
		tx,
		storeID,
		ingredientID,
	)

	if err != nil {
		return api.InventoryLevel{}, err
	}

	if err := tx.Commit(ctx); err != nil {

		return api.InventoryLevel{}, err
	}

	return result, nil
}

// =====================================================
// PUT /api/inventory/{ingredient_id}/settings
// =====================================================

func (s *Server) UpdateInventorySettings(
	ctx context.Context,
	request api.UpdateInventorySettingsRequestObject,
) (api.UpdateInventorySettingsResponseObject, error) {

	input, err :=
		inventoryConvert[inventorySettingsInput](
			request.Body,
		)

	var result api.InventoryLevel

	if err != nil {

		err = inventoryBad(
			"Invalid inventory settings",
		)

	} else {

		result, err = s.updateInventorySettings(
			ctx,
			request.Params.StoreId,
			request.IngredientId,
			input,
		)
	}

	if err == nil {

		return api.UpdateInventorySettings200JSONResponse(
			result,
		), nil
	}

	status, message :=
		inventoryErrorStatus(err)

	switch status {

	case 400:

		return api.UpdateInventorySettings400JSONResponse{
			Error: message,
		}, nil

	case 404:

		return api.UpdateInventorySettings404JSONResponse{
			Error: message,
		}, nil

	case 409:

		return api.UpdateInventorySettings409JSONResponse{
			Error: message,
		}, nil

	default:

		return api.UpdateInventorySettings500JSONResponse{
			Error: "Failed to update inventory settings",
		}, nil
	}
}

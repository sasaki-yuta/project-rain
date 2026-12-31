package main

import (
	"context"

	"restaurant-ai/backend/internal/api"
)

// PostgreSQLのNUMERICを
// OpenAPIで定義した文字列に変換する。
const inventoryLevelJSON = `
	(to_jsonb(v) - 'sort_priority')
	||
	jsonb_build_object(

		'current_quantity',
		v.current_quantity::text,

		'minimum_stock_quantity',
		v.minimum_stock_quantity::text,

		'safety_stock_quantity',
		v.safety_stock_quantity::text
	)
`

func inventoryLoadLevel(
	ctx context.Context,
	db inventoryQueryer,
	storeID int64,
	ingredientID int64,
) (api.InventoryLevel, error) {

	if storeID <= 0 || ingredientID <= 0 {

		return api.InventoryLevel{},
			inventoryBad(
				"Invalid store_id or ingredient_id",
			)
	}

	return inventoryDecodeRow[api.InventoryLevel](
		db.QueryRow(
			ctx,
			`
			SELECT `+inventoryLevelJSON+`
			  FROM v_inventory_levels v
			 WHERE v.store_id = $1
			   AND v.ingredient_id = $2
			`,
			storeID,
			ingredientID,
		),
	)
}

func (s *Server) readInventoryList(
	ctx context.Context,
	f inventoryFilters,
	alertsOnly bool,
) (api.InventoryList, error) {

	if err := validateInventoryFilters(
		f,
	); err != nil {

		return api.InventoryList{}, err
	}

	if err := inventoryRequireStore(
		ctx,
		s.db,
		f.StoreID,
		false,
	); err != nil {

		return api.InventoryList{}, err
	}

	limit, offset := inventoryPage(f)

	return inventoryDecodeRow[api.InventoryList](
		s.db.QueryRow(
			ctx,
			`
			WITH filtered AS (

				SELECT
					v.*,

					CASE
						WHEN $5::boolean
						 AND v.stock_status = 'negative'
						THEN 0

						ELSE 1
					END AS sort_priority

				  FROM v_inventory_levels v

				 WHERE v.store_id = $1

				   AND (
						NOT $2::boolean
						OR v.ingredient_is_active
				   )

				   AND (
						$3::text IS NULL
						OR v.stock_status = $3::text
				   )

				   AND (
						$4::text IS NULL

						OR strpos(
							lower(v.ingredient_name),
							lower($4::text)
						) > 0

						OR strpos(
							lower(v.ingredient_code),
							lower($4::text)
						) > 0
				   )

				   AND (
						NOT $5::boolean

						OR v.stock_status IN (
							'low',
							'negative'
						)
				   )
			),

			page AS (

				SELECT *
				  FROM filtered

				 ORDER BY
					sort_priority,
					ingredient_code,
					ingredient_id

				 LIMIT $6::integer
				OFFSET $7::bigint
			)

			SELECT jsonb_build_object(

				'items',
				COALESCE(

					(
						SELECT jsonb_agg(
							`+inventoryLevelJSON+`

							ORDER BY
								v.sort_priority,
								v.ingredient_code,
								v.ingredient_id
						)
						FROM page v
					),

					'[]'::jsonb
				),

				'total_count',
				(
					SELECT COUNT(*)
					FROM filtered
				),

				'limit',
				$6::integer,

				'offset',
				$7::bigint
			)
			`,
			f.StoreID,
			inventoryActiveOnly(f),
			f.StockStatus,
			f.Q,
			alertsOnly,
			limit,
			offset,
		),
	)
}

// =====================================================
// GET /api/inventory
// =====================================================

func (s *Server) GetInventory(
	ctx context.Context,
	request api.GetInventoryRequestObject,
) (api.GetInventoryResponseObject, error) {

	filters, err :=
		inventoryConvert[inventoryFilters](
			request.Params,
		)

	var result api.InventoryList

	if err != nil {

		err = inventoryBad(
			"Invalid inventory filters",
		)

	} else {

		result, err = s.readInventoryList(
			ctx,
			filters,
			false,
		)
	}

	if err == nil {

		return api.GetInventory200JSONResponse(
			result,
		), nil
	}

	status, message :=
		inventoryErrorStatus(err)

	switch status {

	case 400:

		return api.GetInventory400JSONResponse{
			Error: message,
		}, nil

	case 404:

		return api.GetInventory404JSONResponse{
			Error: message,
		}, nil

	default:

		return api.GetInventory500JSONResponse{
			Error: "Failed to retrieve inventory",
		}, nil
	}
}

// =====================================================
// GET /api/inventory/{ingredient_id}
// =====================================================

func (s *Server) GetInventoryItem(
	ctx context.Context,
	request api.GetInventoryItemRequestObject,
) (api.GetInventoryItemResponseObject, error) {

	result, err := inventoryLoadLevel(
		ctx,
		s.db,
		request.Params.StoreId,
		request.IngredientId,
	)

	if err == nil {

		return api.GetInventoryItem200JSONResponse(
			result,
		), nil
	}

	status, message :=
		inventoryErrorStatus(err)

	switch status {

	case 400:

		return api.GetInventoryItem400JSONResponse{
			Error: message,
		}, nil

	case 404:

		return api.GetInventoryItem404JSONResponse{
			Error: message,
		}, nil

	default:

		return api.GetInventoryItem500JSONResponse{
			Error: "Failed to retrieve inventory item",
		}, nil
	}
}

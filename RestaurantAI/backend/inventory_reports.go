package main

import (
	"context"

	"restaurant-ai/backend/internal/api"
)

// =====================================================
// GET /api/inventory/summary
// =====================================================

func (s *Server) GetInventorySummary(
	ctx context.Context,
	request api.GetInventorySummaryRequestObject,
) (api.GetInventorySummaryResponseObject, error) {

	filters, err :=
		inventoryConvert[inventoryFilters](
			request.Params,
		)

	var result api.InventorySummary

	if err != nil {

		err = inventoryBad(
			"Invalid inventory summary filters",
		)

	} else {

		result, err = s.readInventorySummary(
			ctx,
			filters,
		)
	}

	if err == nil {

		return api.GetInventorySummary200JSONResponse(
			result,
		), nil
	}

	status, message :=
		inventoryErrorStatus(err)

	switch status {

	case 400:

		return api.GetInventorySummary400JSONResponse{
			Error: message,
		}, nil

	case 404:

		return api.GetInventorySummary404JSONResponse{
			Error: message,
		}, nil

	default:

		return api.GetInventorySummary500JSONResponse{
			Error: "Failed to retrieve inventory summary",
		}, nil
	}
}

func (s *Server) readInventorySummary(
	ctx context.Context,
	f inventoryFilters,
) (api.InventorySummary, error) {

	if err := validateInventoryFilters(
		f,
	); err != nil {

		return api.InventorySummary{}, err
	}

	if err := inventoryRequireStore(
		ctx,
		s.db,
		f.StoreID,
		false,
	); err != nil {

		return api.InventorySummary{}, err
	}

	return inventoryDecodeRow[api.InventorySummary](
		s.db.QueryRow(
			ctx,
			`
			SELECT jsonb_build_object(

				'store_id',
				$1::bigint,

				'active_only',
				$2::boolean,

				'ingredient_count',
				COUNT(*),

				'tracked_count',
				COUNT(*) FILTER (
					WHERE is_tracking
				),

				'uninitialized_count',
				COUNT(*) FILTER (
					WHERE stock_status = 'uninitialized'
				),

				'normal_count',
				COUNT(*) FILTER (
					WHERE stock_status = 'normal'
				),

				'low_stock_count',
				COUNT(*) FILTER (
					WHERE stock_status = 'low'
				),

				'negative_stock_count',
				COUNT(*) FILTER (
					WHERE stock_status = 'negative'
				),

				'inactive_ingredient_count',
				COUNT(*) FILTER (
					WHERE NOT ingredient_is_active
				)
			)

			FROM v_inventory_levels

			WHERE store_id = $1

			  AND (
					NOT $2::boolean

					OR ingredient_is_active
			  )
			`,
			f.StoreID,
			inventoryActiveOnly(f),
		),
	)
}

// =====================================================
// GET /api/inventory/alerts
// =====================================================

func (s *Server) GetInventoryAlerts(
	ctx context.Context,
	request api.GetInventoryAlertsRequestObject,
) (api.GetInventoryAlertsResponseObject, error) {

	filters, err :=
		inventoryConvert[inventoryFilters](
			request.Params,
		)

	var result api.InventoryList

	if err != nil {

		err = inventoryBad(
			"Invalid inventory alert filters",
		)

	} else {

		result, err = s.readInventoryList(
			ctx,
			filters,
			true,
		)
	}

	if err == nil {

		return api.GetInventoryAlerts200JSONResponse(
			result,
		), nil
	}

	status, message :=
		inventoryErrorStatus(err)

	switch status {

	case 400:

		return api.GetInventoryAlerts400JSONResponse{
			Error: message,
		}, nil

	case 404:

		return api.GetInventoryAlerts404JSONResponse{
			Error: message,
		}, nil

	default:

		return api.GetInventoryAlerts500JSONResponse{
			Error: "Failed to retrieve inventory alerts",
		}, nil
	}
}

// =====================================================
// GET /api/inventory/movements
// =====================================================

func (s *Server) GetInventoryMovements(
	ctx context.Context,
	request api.GetInventoryMovementsRequestObject,
) (api.GetInventoryMovementsResponseObject, error) {

	filters, err :=
		inventoryConvert[inventoryFilters](
			request.Params,
		)

	var result api.InventoryMovementList

	if err != nil {

		err = inventoryBad(
			"Invalid inventory movement filters",
		)

	} else {

		result, err = s.readInventoryMovements(
			ctx,
			filters,
		)
	}

	if err == nil {

		return api.GetInventoryMovements200JSONResponse(
			result,
		), nil
	}

	status, message :=
		inventoryErrorStatus(err)

	switch status {

	case 400:

		return api.GetInventoryMovements400JSONResponse{
			Error: message,
		}, nil

	case 404:

		return api.GetInventoryMovements404JSONResponse{
			Error: message,
		}, nil

	default:

		return api.GetInventoryMovements500JSONResponse{
			Error: "Failed to retrieve inventory movements",
		}, nil
	}
}

func (s *Server) readInventoryMovements(
	ctx context.Context,
	f inventoryFilters,
) (api.InventoryMovementList, error) {

	if err := validateInventoryFilters(
		f,
	); err != nil {

		return api.InventoryMovementList{}, err
	}

	if err := inventoryRequireStore(
		ctx,
		s.db,
		f.StoreID,
		false,
	); err != nil {

		return api.InventoryMovementList{}, err
	}

	limit, offset := inventoryPage(f)

	return inventoryDecodeRow[api.InventoryMovementList](
		s.db.QueryRow(
			ctx,
			`
			WITH filtered AS (

				`+inventoryMovementSource+`

				WHERE m.store_id = $1

				  AND (
						$2::bigint IS NULL

						OR m.ingredient_id = $2::bigint
				  )

				  AND (
						$3::text IS NULL

						OR m.movement_type = $3::text
				  )

				  AND (
						$4::bigint IS NULL

						OR m.sale_id = $4::bigint
				  )

				  AND (
						$5::text IS NULL

						OR m.created_at >= (
							$5::text::date::timestamp
							AT TIME ZONE st.timezone
						)
				  )

				  AND (
						$6::text IS NULL

						OR m.created_at < (
							($6::text::date + 1)::timestamp
							AT TIME ZONE st.timezone
						)
				  )
			),

			page AS (

				SELECT *

				  FROM filtered

				 ORDER BY
					created_at DESC,
					id DESC

				 LIMIT $7::integer

				OFFSET $8::bigint
			)

			SELECT jsonb_build_object(

				'items',
				COALESCE(

					(
						SELECT jsonb_agg(
							`+inventoryMovementJSON+`

							ORDER BY
								m.created_at DESC,
								m.id DESC
						)

						FROM page m
					),

					'[]'::jsonb
				),

				'total_count',
				(
					SELECT COUNT(*)

					FROM filtered
				),

				'limit',
				$7::integer,

				'offset',
				$8::bigint
			)
			`,
			f.StoreID,
			f.IngredientID,
			f.MovementType,
			f.SaleID,
			f.DateFrom,
			f.DateTo,
			limit,
			offset,
		),
	)
}

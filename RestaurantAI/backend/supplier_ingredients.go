package main

import (
	"context"
	"log"

	"restaurant-ai/backend/internal/api"

	"github.com/jackc/pgx/v5"
)

// 仕入条件の利用可否
const supplierIngredientAvailable = `
	(
		st.is_active
		AND s.is_active
		AND i.is_active
		AND si.is_active
	)
`

// 仕入条件取得用共通SQL
const supplierIngredientSelect = `
	SELECT
		si.id,
		si.store_id,
		si.supplier_id,
		s.name,
		si.ingredient_id,
		i.name,
		i.unit,
		si.package_quantity::text,
		si.package_price::text,

		ROUND(
			si.package_price /
			NULLIF(si.package_quantity, 0),
			6
		)::text,

		si.minimum_order_packages,

		ROUND(
			si.package_quantity *
			si.minimum_order_packages,
			3
		)::text,

		ROUND(
			si.package_price *
			si.minimum_order_packages,
			2
		)::text,

		si.lead_time_days,
		si.is_active,
		` + supplierIngredientAvailable + `,
		si.created_at,
		si.updated_at

	FROM supplier_ingredients si

	JOIN stores st
		ON st.id = si.store_id

	JOIN suppliers s
		ON s.id = si.supplier_id
		AND s.store_id = si.store_id

	JOIN ingredients i
		ON i.id = si.ingredient_id
		AND i.store_id = si.store_id
`

// PostgreSQLの取得結果をAPI構造体に変換
func scanSupplierIngredient(
	row pgx.Row,
) (api.SupplierIngredient, error) {

	var item api.SupplierIngredient

	err := row.Scan(
		&item.Id,
		&item.StoreId,
		&item.SupplierId,
		&item.SupplierName,
		&item.IngredientId,
		&item.IngredientName,
		&item.Unit,
		&item.PackageQuantity,
		&item.PackagePrice,
		&item.UnitPrice,
		&item.MinimumOrderPackages,
		&item.MinimumOrderQuantity,
		&item.MinimumOrderAmount,
		&item.LeadTimeDays,
		&item.IsActive,
		&item.IsAvailable,
		&item.CreatedAt,
		&item.UpdatedAt,
	)

	return item, err
}

// 仕入条件一覧取得
func (s *Server) GetSupplierIngredients(
	ctx context.Context,
	request api.GetSupplierIngredientsRequestObject,
) (
	api.GetSupplierIngredientsResponseObject,
	error,
) {

	query := supplierIngredientSelect + `
		WHERE si.store_id = $1

		AND (
			$2::bigint IS NULL
			OR si.supplier_id = $2
		)

		AND (
			$3::bigint IS NULL
			OR si.ingredient_id = $3
		)

		AND (
			NOT COALESCE($4::boolean, FALSE)
			OR ` + supplierIngredientAvailable + `
		)

		ORDER BY
			i.code,
			s.code,
			si.id
	`

	rows, err := s.db.Query(
		ctx,
		query,
		request.Params.StoreId,
		request.Params.SupplierId,
		request.Params.IngredientId,
		request.Params.AvailableOnly,
	)

	if err != nil {
		log.Printf(
			"GetSupplierIngredients: %v",
			err,
		)

		return api.GetSupplierIngredients500JSONResponse{
			Error: "Failed to retrieve supplier ingredients",
		}, nil
	}

	defer rows.Close()

	items := make([]api.SupplierIngredient, 0)

	for rows.Next() {

		item, err := scanSupplierIngredient(rows)

		if err != nil {
			log.Printf(
				"scanSupplierIngredient: %v",
				err,
			)

			return api.GetSupplierIngredients500JSONResponse{
				Error: "Failed to retrieve supplier ingredients",
			}, nil
		}

		items = append(items, item)
	}

	if err := rows.Err(); err != nil {
		log.Printf(
			"Supplier ingredient rows: %v",
			err,
		)

		return api.GetSupplierIngredients500JSONResponse{
			Error: "Failed to retrieve supplier ingredients",
		}, nil
	}

	return api.GetSupplierIngredients200JSONResponse(
		items,
	), nil
}

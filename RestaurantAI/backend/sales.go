package main

import (
	"context"
	"encoding/json"
	"time"

	"restaurant-ai/backend/internal/api"

	"github.com/jackc/pgx/v5"
)

// ========================================
// 売上検索条件
// ========================================

type salesFilters struct {
	StoreID   int64   `json:"store_id"`
	DateFrom  *string `json:"date_from"`
	DateTo    *string `json:"date_to"`
	Status    *string `json:"status"`
	ProductID *int64  `json:"product_id"`
	Limit     *int    `json:"limit"`
	Offset    *int64  `json:"offset"`
}

// ========================================
// 検索条件チェック
// ========================================

func validateSalesFilters(
	f salesFilters,
	requireDates bool,
) error {

	if f.StoreID <= 0 {
		return salesBad("store_id")
	}

	if requireDates &&
		(f.DateFrom == nil || f.DateTo == nil) {

		return salesBad(
			"date_from and date_to are required",
		)
	}

	var start, end time.Time
	var err error

	if f.DateFrom != nil {

		start, err = time.Parse(
			"2006-01-02",
			*f.DateFrom,
		)

		if err != nil || start.Year() < 1 {
			return salesBad("date_from")
		}
	}

	if f.DateTo != nil {

		end, err = time.Parse(
			"2006-01-02",
			*f.DateTo,
		)

		if err != nil || end.Year() < 1 {
			return salesBad("date_to")
		}
	}

	if f.DateFrom != nil && f.DateTo != nil {

		if end.Before(start) ||
			end.After(start.AddDate(0, 0, 365)) {

			return salesBad(
				"date range must be 1 to 366 days",
			)
		}
	}

	if f.Status != nil &&
		*f.Status != "completed" &&
		*f.Status != "cancelled" {

		return salesBad("status")
	}

	if f.ProductID != nil && *f.ProductID <= 0 {
		return salesBad("product_id")
	}

	if f.Limit != nil &&
		(*f.Limit < 1 || *f.Limit > 200) {

		return salesBad("limit")
	}

	if f.Offset != nil && *f.Offset < 0 {
		return salesBad("offset")
	}

	return nil
}

// ========================================
// 売上明細JSON生成SQL
// ========================================

const saleItemJSON = `
to_jsonb(si) || jsonb_build_object(

	'unit_price',
	si.unit_price::text,

	'discount_amount',
	si.discount_amount::text,

	'gross_amount',
	si.gross_amount::text,

	'net_amount',
	si.net_amount::text,

	'unit_food_cost',
	si.unit_food_cost::text,

	'food_cost_amount',
	si.food_cost_amount::text,

	'food_cost_margin',
	si.food_cost_margin::text,

	'ingredients',
	COALESCE(
		(
			SELECT jsonb_agg(
				to_jsonb(i) || jsonb_build_object(
					'quantity',
					i.quantity::text,

					'standard_unit_cost',
					i.standard_unit_cost::text,

					'food_cost_amount',
					i.food_cost_amount::text
				)
				ORDER BY i.id
			)

			FROM sale_item_ingredients i

			WHERE i.store_id = si.store_id
				AND i.sale_item_id = si.id
		),
		'[]'::jsonb
	)

)
`

// ========================================
// 会計情報JSON生成SQL
// ========================================

const saleHeaderJSON = `
to_jsonb(s) || jsonb_build_object(

	'business_date',
	to_char(s.business_date, 'YYYY-MM-DD'),

	'totals',
	(
		` + salesTotalsSQL + `

		FROM sale_items si

		WHERE si.store_id = s.store_id
			AND si.sale_id = s.id
	)

)
`

// ========================================
// 売上詳細取得共通処理
// ========================================

func loadSale(
	ctx context.Context,
	db salesQueryer,
	storeID int64,
	saleID int64,
) (api.Sale, error) {

	var result api.Sale
	var raw []byte

	err := db.QueryRow(
		ctx,
		`
		SELECT
			`+saleHeaderJSON+`

			|| jsonb_build_object(

				'items',
				COALESCE(
					(
						SELECT jsonb_agg(
							`+saleItemJSON+`
							ORDER BY
								si.sort_order,
								si.id
						)

						FROM sale_items si

						WHERE si.store_id = s.store_id
							AND si.sale_id = s.id
					),
					'[]'::jsonb
				)

			)

		FROM sales s

		WHERE s.store_id = $1
			AND s.id = $2
		`,
		storeID,
		saleID,
	).Scan(&raw)

	if err != nil {
		return result, err
	}

	err = json.Unmarshal(raw, &result)

	return result, err
}

// ========================================
// GET /api/sales/{id}
// ========================================

func (s *Server) GetSale(
	ctx context.Context,
	request api.GetSaleRequestObject,
) (api.GetSaleResponseObject, error) {

	result, err := loadSale(
		ctx,
		s.db,
		request.Params.StoreId,
		request.Id,
	)

	if err == nil {
		return api.GetSale200JSONResponse(
			result,
		), nil
	}

	status, _ := salesErrorStatus(err)

	if status == 404 {
		return api.GetSale404JSONResponse{
			Error: "Sale not found",
		}, nil
	}

	return api.GetSale500JSONResponse{
		Error: "Failed to retrieve sale",
	}, nil
}

// ========================================
// GET /api/sales
// ========================================

func (s *Server) GetSales(
	ctx context.Context,
	request api.GetSalesRequestObject,
) (api.GetSalesResponseObject, error) {

	f, err := salesConvert[salesFilters](
		request.Params,
	)

	if err != nil {
		return api.GetSales400JSONResponse{
			Error: "Invalid sales filters",
		}, nil
	}

	if err := validateSalesFilters(
		f,
		false,
	); err != nil {

		return api.GetSales400JSONResponse{
			Error: err.Error(),
		}, nil
	}

	limit := 50

	if f.Limit != nil {
		limit = *f.Limit
	}

	var offset int64

	if f.Offset != nil {
		offset = *f.Offset
	}

	var raw []byte

	err = s.db.QueryRow(
		ctx,
		`
		WITH filtered AS (

			SELECT s.*

			FROM sales s

			WHERE s.store_id = $1

				AND (
					$2::text IS NULL
					OR s.business_date >= $2::text::date
				)

				AND (
					$3::text IS NULL
					OR s.business_date <= $3::text::date
				)

				AND (
					$4::text IS NULL
					OR s.status = $4
				)

				AND (
					$5::bigint IS NULL
					OR EXISTS (
						SELECT 1
						FROM sale_items si

						WHERE si.store_id = s.store_id
							AND si.sale_id = s.id
							AND si.product_id = $5
					)
				)

		),

		page AS (

			SELECT *

			FROM filtered

			ORDER BY sold_at DESC, id DESC

			LIMIT $6::integer
			OFFSET $7::bigint

		)

		SELECT jsonb_build_object(

			'items',
			COALESCE(
				(
					SELECT jsonb_agg(
						`+saleHeaderJSON+`
						ORDER BY
							s.sold_at DESC,
							s.id DESC
					)

					FROM page s
				),
				'[]'::jsonb
			),

			'total_count',
			(
				SELECT COUNT(*)
				FROM filtered
			),

			'limit', $6::integer,

			'offset', $7::bigint

		)
		`,
		f.StoreID,
		f.DateFrom,
		f.DateTo,
		f.Status,
		f.ProductID,
		limit,
		offset,
	).Scan(&raw)

	if err == nil {

		var result api.SaleList

		err = json.Unmarshal(
			raw,
			&result,
		)

		if err == nil {
			return api.GetSales200JSONResponse(
				result,
			), nil
		}
	}

	salesErrorStatus(err)

	return api.GetSales500JSONResponse{
		Error: "Failed to retrieve sales",
	}, nil
}

var _ salesQueryer = (pgx.Tx)(nil)

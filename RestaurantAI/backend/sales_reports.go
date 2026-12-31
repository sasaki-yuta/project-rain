package main

import (
	"context"
	"encoding/json"

	"restaurant-ai/backend/internal/api"
)

// ========================================
// 売上集計共通SQL
// ========================================

const salesReportSource = `
WITH selected AS (

	SELECT
		s.*,

		EXTRACT(
			HOUR FROM
				s.sold_at AT TIME ZONE st.timezone
		)::integer AS local_hour

	FROM sales s

	JOIN stores st
		ON st.id = s.store_id

	WHERE s.store_id = $1
		AND s.status = 'completed'

		AND s.business_date BETWEEN
			$2::text::date
			AND $3::text::date

)
`

// ========================================
// 売上集計JSON生成
// ========================================

func salesReportSummary(
	filter string,
) string {

	// filterには固定SQLのみを指定する。
	// ユーザー入力を直接連結しない。

	return `
		SELECT jsonb_build_object(

			'sale_count',
			h.sale_count,

			'customer_count',
			h.customer_count,

			'unknown_customer_sale_count',
			h.unknown_customers,

			'average_sale_amount',
			ROUND(
				(t.totals->>'net_amount')::numeric
				/ NULLIF(h.sale_count, 0),
				2
			)::text,

			'average_customer_amount',
			CASE
				WHEN h.unknown_customers = 0
				THEN ROUND(
					(t.totals->>'net_amount')::numeric
					/ NULLIF(h.customer_count, 0),
					2
				)::text
			END,

			'totals',
			t.totals

		)

		FROM (

			SELECT
				COUNT(*) AS sale_count,

				COALESCE(
					SUM(s.customer_count),
					0
				) AS customer_count,

				COUNT(*) FILTER (
					WHERE s.customer_count IS NULL
				) AS unknown_customers

			FROM selected s

			WHERE ` + filter + `

		) h

		CROSS JOIN LATERAL (

			` + salesTotalsSQL + `

			FROM selected s

			JOIN sale_items si
				ON si.store_id = s.store_id
				AND si.sale_id = s.id

			WHERE ` + filter + `

		) t(totals)
	`
}

// ========================================
// 集計クエリ共通処理
// ========================================

func reportQuery[T any](
	ctx context.Context,
	db salesQueryer,
	params any,
	sql string,
) (T, error) {

	var result T

	f, err := salesConvert[salesFilters](
		params,
	)

	if err != nil {
		return result,
			salesBad("invalid report parameters")
	}

	if err = validateSalesFilters(
		f,
		true,
	); err != nil {

		return result, err
	}

	var raw []byte

	err = db.QueryRow(
		ctx,
		sql,
		f.StoreID,
		f.DateFrom,
		f.DateTo,
	).Scan(&raw)

	if err != nil {
		return result, err
	}

	err = json.Unmarshal(
		raw,
		&result,
	)

	return result, err
}

// ========================================
// GET /api/sales/summary
// 売上集計
// ========================================

func (s *Server) GetSalesSummary(
	ctx context.Context,
	request api.GetSalesSummaryRequestObject,
) (api.GetSalesSummaryResponseObject, error) {

	result, err := reportQuery[api.SalesSummary](
		ctx,
		s.db,
		request.Params,
		salesReportSource+`
		SELECT (
			`+salesReportSummary("TRUE")+`
		)

		|| jsonb_build_object(
			'store_id', $1::bigint,
			'date_from', $2::text,
			'date_to', $3::text
		)
		`,
	)

	if err == nil {
		return api.GetSalesSummary200JSONResponse(
			result,
		), nil
	}

	status, msg := salesErrorStatus(err)

	if status == 400 {
		return api.GetSalesSummary400JSONResponse{
			Error: msg,
		}, nil
	}

	return api.GetSalesSummary500JSONResponse{
		Error: "Failed to summarize sales",
	}, nil
}

// ========================================
// GET /api/sales/by-product
// 商品別売上
// ========================================

func (s *Server) GetSalesByProduct(
	ctx context.Context,
	request api.GetSalesByProductRequestObject,
) (api.GetSalesByProductResponseObject, error) {

	result, err :=
		reportQuery[[]api.SalesByProductItem](
			ctx,
			s.db,
			request.Params,
			salesReportSource+`

			, lines AS (

				SELECT
					si.*,
					s.sold_at

				FROM selected s

				JOIN sale_items si
					ON si.store_id = s.store_id
					AND si.sale_id = s.id

			),

			latest AS (

				SELECT DISTINCT ON (product_id)

					product_id,
					product_code,
					product_name

				FROM lines

				ORDER BY
					product_id,
					sold_at DESC,
					sale_id DESC,
					id DESC

			),

			grouped AS (

				SELECT
					l.product_id,
					l.product_code,
					l.product_name,

					(
						SELECT COUNT(
							DISTINCT si.sale_id
						)

						FROM lines si

						WHERE si.product_id = l.product_id

					) AS sale_count,

					(
						`+salesTotalsSQL+`

						FROM lines si

						WHERE si.product_id = l.product_id

					) AS totals

				FROM latest l

			)

			SELECT COALESCE(

				jsonb_agg(
					to_jsonb(g)

					ORDER BY
						(g.totals->>'net_amount')::numeric DESC,
						g.product_id
				),

				'[]'::jsonb

			)

			FROM grouped g
			`,
		)

	if err == nil {
		return api.GetSalesByProduct200JSONResponse(
			result,
		), nil
	}

	status, msg := salesErrorStatus(err)

	if status == 400 {
		return api.GetSalesByProduct400JSONResponse{
			Error: msg,
		}, nil
	}

	return api.GetSalesByProduct500JSONResponse{
		Error: "Failed to retrieve product sales",
	}, nil
}

// ========================================
// GET /api/sales/by-hour
// 時間帯別売上
// ========================================

func (s *Server) GetSalesByHour(
	ctx context.Context,
	request api.GetSalesByHourRequestObject,
) (api.GetSalesByHourResponseObject, error) {

	result, err :=
		reportQuery[[]api.SalesByHourItem](
			ctx,
			s.db,
			request.Params,
			salesReportSource+`

			SELECT jsonb_agg(

				jsonb_build_object(
					'hour',
					g.hour
				)

				|| (
					`+salesReportSummary(
				"s.local_hour = g.hour",
			)+`
				)

				ORDER BY g.hour

			)

			FROM generate_series(
				0,
				23
			) AS g(hour)
			`,
		)

	if err == nil {
		return api.GetSalesByHour200JSONResponse(
			result,
		), nil
	}

	status, msg := salesErrorStatus(err)

	if status == 400 {
		return api.GetSalesByHour400JSONResponse{
			Error: msg,
		}, nil
	}

	return api.GetSalesByHour500JSONResponse{
		Error: "Failed to retrieve hourly sales",
	}, nil
}

// ========================================
// GET /api/sales/by-day
// 日別売上
// ========================================

func (s *Server) GetSalesByDay(
	ctx context.Context,
	request api.GetSalesByDayRequestObject,
) (api.GetSalesByDayResponseObject, error) {

	result, err :=
		reportQuery[[]api.SalesByDayItem](
			ctx,
			s.db,
			request.Params,
			salesReportSource+`

			SELECT jsonb_agg(

				jsonb_build_object(

					'business_date',

					to_char(
						g.day,
						'YYYY-MM-DD'
					)

				)

				|| (
					`+salesReportSummary(
				"s.business_date = g.day::date",
			)+`
				)

				ORDER BY g.day

			)

			FROM generate_series(

				$2::text::date::timestamp,

				$3::text::date::timestamp,

				interval '1 day'

			) AS g(day)
			`,
		)

	if err == nil {
		return api.GetSalesByDay200JSONResponse(
			result,
		), nil
	}

	status, msg := salesErrorStatus(err)

	if status == 400 {
		return api.GetSalesByDay400JSONResponse{
			Error: msg,
		}, nil
	}

	return api.GetSalesByDay500JSONResponse{
		Error: "Failed to retrieve daily sales",
	}, nil
}

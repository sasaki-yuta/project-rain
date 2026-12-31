package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"regexp"
	"time"

	"restaurant-ai/backend/internal/api"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// ========================================
// 入力チェック用定義
// ========================================

var salesPricePattern = regexp.MustCompile(
	`^[0-9]{1,10}(\.[0-9]{1,2})?$`,
)

var salesDiscountPattern = regexp.MustCompile(
	`^[0-9]{1,14}(\.[0-9]{1,2})?$`,
)

var salesInvalid = errors.New(
	"invalid sale data",
)

var salesAlreadyCancelled = errors.New(
	"sale already cancelled",
)

func salesBad(message string) error {
	return fmt.Errorf("%w: %s", salesInvalid, message)
}

// ========================================
// エラー共通処理
// ========================================

func salesErrorStatus(err error) (int, string) {
	switch {
	case errors.Is(err, salesInvalid):
		return 400, err.Error()

	case errors.Is(err, pgx.ErrNoRows):
		return 404, "Sale not found"

	case errors.Is(err, salesAlreadyCancelled):
		return 409, "Sale already cancelled"
	}

	var pgErr *pgconn.PgError

	if errors.As(err, &pgErr) {
		switch pgErr.Code {

		case "23505", "40001", "40P01":
			return 409,
				"Sale data conflict; reload before retrying"

		case "22001", "22003", "22007",
			"22008", "22023", "22P02",
			"23503", "23514":

			return 400,
				"Invalid sale data or numeric range"
		}
	}

	log.Printf("sales: %v", err)

	return 500, "Sales operation failed"
}

// ========================================
// OpenAPI生成型との変換
// ========================================

func salesConvert[T any](value any) (T, error) {
	var result T

	data, err := json.Marshal(value)

	if err != nil {
		return result, err
	}

	err = json.Unmarshal(data, &result)

	return result, err
}

// ========================================
// DB共通インターフェース
// ========================================

type salesQueryer interface {
	QueryRow(
		context.Context,
		string,
		...any,
	) pgx.Row
}

// ========================================
// 売上入力データ
// ========================================

type saleInputData struct {
	StoreID       int64               `json:"store_id"`
	SoldAt        *time.Time          `json:"sold_at"`
	CustomerCount *int                `json:"customer_count"`
	PaymentMethod string              `json:"payment_method"`
	Notes         *string             `json:"notes"`
	Items         []api.SaleItemInput `json:"items"`
}

// ========================================
// 食材消費量スナップショット
// ========================================

type saleIngredientSnapshot struct {
	IngredientID     int64  `json:"ingredient_id"`
	IngredientCode   string `json:"ingredient_code"`
	IngredientName   string `json:"ingredient_name"`
	Unit             string `json:"unit"`
	Quantity         string `json:"quantity"`
	StandardUnitCost string `json:"standard_unit_cost"`
	FoodCostAmount   string `json:"food_cost_amount"`
}

// ========================================
// 売上明細スナップショット
// ========================================

type saleLineSnapshot struct {
	ProductID      int64   `json:"product_id"`
	ProductCode    string  `json:"product_code"`
	ProductName    string  `json:"product_name"`
	RecipeID       *int64  `json:"recipe_id"`
	RecipeName     *string `json:"recipe_name"`
	Quantity       int     `json:"quantity"`
	UnitPrice      string  `json:"unit_price"`
	DiscountAmount string  `json:"discount_amount"`
	GrossAmount    string  `json:"gross_amount"`
	NetAmount      string  `json:"net_amount"`
	UnitFoodCost   *string `json:"unit_food_cost"`
	FoodCostAmount *string `json:"food_cost_amount"`
	FoodCostMargin *string `json:"food_cost_margin"`
	CostStatus     string  `json:"cost_status"`
	SortOrder      int     `json:"sort_order"`
	Notes          *string `json:"notes"`

	Ingredients []saleIngredientSnapshot `json:"ingredients"`
}

// ========================================
// 売上プレビューデータ
// ========================================

type salePreviewData struct {
	StoreID       int64          `json:"store_id"`
	SoldAt        time.Time      `json:"sold_at"`
	BusinessDate  string         `json:"business_date"`
	CustomerCount *int           `json:"customer_count"`
	PaymentMethod string         `json:"payment_method"`
	Notes         *string        `json:"notes"`
	Totals        api.SaleTotals `json:"totals"`

	Items []saleLineSnapshot `json:"items"`
}

// ========================================
// 売上入力チェック
// ========================================

func validateSaleInput(in saleInputData) error {
	if in.StoreID <= 0 ||
		len(in.Items) < 1 ||
		len(in.Items) > 200 {

		return salesBad("store_id or items")
	}

	if in.CustomerCount != nil &&
		(*in.CustomerCount < 1 ||
			*in.CustomerCount > 2147483647) {

		return salesBad("customer_count")
	}

	if in.SoldAt != nil &&
		(in.SoldAt.Year() < 1 ||
			in.SoldAt.Year() > 9999) {

		return salesBad("sold_at")
	}

	switch in.PaymentMethod {
	case "cash",
		"credit_card",
		"electronic_money",
		"qr_payment",
		"other",
		"unknown":
	default:
		return salesBad("payment_method")
	}

	for _, item := range in.Items {

		if item.ProductId <= 0 ||
			item.Quantity < 1 ||
			item.Quantity > 2147483647 {

			return salesBad("product_id or quantity")
		}

		if item.UnitPrice != nil &&
			!salesPricePattern.MatchString(
				*item.UnitPrice,
			) {

			return salesBad("unit_price")
		}

		if item.DiscountAmount != nil &&
			!salesDiscountPattern.MatchString(
				*item.DiscountAmount,
			) {

			return salesBad("discount_amount")
		}
	}

	return nil
}

// ========================================
// 売上合計計算SQL
// ========================================

const salesTotalsSQL = `
SELECT jsonb_build_object(

	'item_count',
	COUNT(*),

	'total_quantity',
	COALESCE(SUM(quantity), 0),

	'gross_amount',
	COALESCE(SUM(gross_amount), 0.00)::text,

	'discount_amount',
	COALESCE(SUM(discount_amount), 0.00)::text,

	'net_amount',
	COALESCE(SUM(net_amount), 0.00)::text,

	'known_food_cost_amount',
	COALESCE(SUM(food_cost_amount), 0.00)::text,

	'food_cost_amount',
	CASE
		WHEN COUNT(*) FILTER (
			WHERE food_cost_amount IS NULL
		) = 0
		THEN COALESCE(
			SUM(food_cost_amount), 0.00
		)::text
	END,

	'food_cost_margin',
	CASE
		WHEN COUNT(*) FILTER (
			WHERE food_cost_amount IS NULL
		) = 0
		THEN (
			COALESCE(SUM(net_amount), 0.00)
			- COALESCE(SUM(food_cost_amount), 0.00)
		)::text
	END,

	'food_cost_rate',
	CASE
		WHEN COUNT(*) FILTER (
			WHERE food_cost_amount IS NULL
		) = 0
		THEN ROUND(
			SUM(food_cost_amount)
			/ NULLIF(SUM(net_amount), 0)
			* 100,
			2
		)::text
	END,

	'unknown_cost_item_count',
	COUNT(*) FILTER (
		WHERE food_cost_amount IS NULL
	),

	'is_cost_complete',
	COUNT(*) FILTER (
		WHERE food_cost_amount IS NULL
	) = 0
)
`

// ========================================
// 商品別売上・原価計算SQL
// ========================================

const salesPreviewLineSQL = `
WITH selected AS (

	SELECT
		p.id,
		p.code,
		p.name,

		COALESCE(
			$4::text,
			p.selling_price::text
		)::numeric(12,2) AS price,

		COALESCE(
			$5::text,
			'0'
		)::numeric(16,2) AS discount,

		r.id AS recipe_id,
		r.name AS recipe_name,
		r.servings

	FROM products p

	LEFT JOIN (
		SELECT r.*
		FROM recipes r

		JOIN v_recipe_costs v
			ON v.store_id = r.store_id
			AND v.recipe_id = r.id

		WHERE v.is_available = TRUE

	) r
		ON r.store_id = p.store_id
		AND r.product_id = p.id

	WHERE p.store_id = $1
		AND p.id = $2
		AND p.is_active

),

costs AS (

	SELECT
		i.id,
		i.code,
		i.name,
		i.unit,
		i.standard_unit_cost,

		(
			ri.quantity
			* $3::integer
			/ s.servings
		)::numeric(30,9) AS used_quantity,

		ri.quantity
			* i.standard_unit_cost AS batch_cost,

		ri.sort_order

	FROM selected s

	JOIN recipe_items ri
		ON ri.store_id = $1
		AND ri.recipe_id = s.recipe_id

	JOIN ingredients i
		ON i.store_id = ri.store_id
		AND i.id = ri.ingredient_id

),

rollup AS (

	SELECT
		SUM(batch_cost) AS batch_cost,

		COALESCE(
			jsonb_agg(
				jsonb_build_object(
					'ingredient_id', id,
					'ingredient_code', code,
					'ingredient_name', name,
					'unit', unit,
					'quantity', used_quantity::text,
					'standard_unit_cost',
						standard_unit_cost::text,
					'food_cost_amount',
						ROUND(
							used_quantity
							* standard_unit_cost,
							2
						)::text
				)
				ORDER BY sort_order, id
			),
			'[]'::jsonb
		) AS ingredients,

		COALESCE(
			BOOL_AND(used_quantity > 0),
			TRUE
		) AS valid_quantity

	FROM costs

),

line AS (

	SELECT
		s.*,

		($3::integer * s.price)
			AS gross,

		($3::integer * s.price - s.discount)
			AS net,

		(
			rollup.batch_cost / s.servings
		)::numeric(20,6) AS unit_cost,

		rollup.ingredients

	FROM selected s

	CROSS JOIN rollup

	WHERE s.discount <= $3::integer * s.price
		AND rollup.valid_quantity

)

SELECT jsonb_build_object(

	'product_id', id,
	'product_code', code,
	'product_name', name,

	'recipe_id', recipe_id,
	'recipe_name', recipe_name,

	'quantity', $3::integer,
	'unit_price', price::text,
	'discount_amount', discount::text,

	'gross_amount', gross::text,
	'net_amount', net::text,

	'unit_food_cost', unit_cost::text,

	'food_cost_amount',
	ROUND($3::integer * unit_cost, 2)::text,

	'food_cost_margin',
	(
		net - ROUND($3::integer * unit_cost, 2)
	)::text,

	'cost_status',
	CASE
		WHEN unit_cost IS NULL
			THEN 'unavailable'
		ELSE 'calculated'
	END,

	'ingredients', ingredients

)

FROM line
`

// ========================================
// 売上プレビュー生成
// ========================================

func buildSalePreview(
	ctx context.Context,
	db salesQueryer,
	in saleInputData,
) (salePreviewData, error) {

	var result salePreviewData

	if err := validateSaleInput(in); err != nil {
		return result, err
	}

	result.StoreID = in.StoreID
	result.SoldAt = time.Now().UTC()

	if in.SoldAt != nil {
		result.SoldAt = in.SoldAt.UTC()
	}

	result.SoldAt =
		result.SoldAt.Truncate(time.Microsecond)

	result.CustomerCount = in.CustomerCount
	result.PaymentMethod = in.PaymentMethod
	result.Notes = in.Notes

	// 店舗のタイムゾーンから営業日を取得
	err := db.QueryRow(
		ctx,
		`
		SELECT (
			(
				$2::timestamptz
				AT TIME ZONE timezone
			)::date
		)::text

		FROM stores

		WHERE id = $1
			AND is_active
		`,
		in.StoreID,
		result.SoldAt,
	).Scan(&result.BusinessDate)

	if errors.Is(err, pgx.ErrNoRows) {
		return result,
			salesBad("store not found or inactive")
	}

	if err != nil {
		return result, err
	}

	result.Items = make(
		[]saleLineSnapshot,
		0,
		len(in.Items),
	)

	// 商品ごとの原価計算
	for index, item := range in.Items {

		var raw []byte

		err := db.QueryRow(
			ctx,
			salesPreviewLineSQL,
			in.StoreID,
			item.ProductId,
			item.Quantity,
			item.UnitPrice,
			item.DiscountAmount,
		).Scan(&raw)

		if errors.Is(err, pgx.ErrNoRows) {
			return result, salesBad(
				fmt.Sprintf(
					"item %d: unavailable product, excessive discount or consumption below DB precision",
					index+1,
				),
			)
		}

		if err != nil {
			return result, err
		}

		var snapshot saleLineSnapshot

		if err := json.Unmarshal(
			raw,
			&snapshot,
		); err != nil {
			return result, err
		}

		snapshot.Notes = item.Notes
		snapshot.SortOrder = (index + 1) * 10

		result.Items = append(
			result.Items,
			snapshot,
		)
	}

	// 会計全体の売上・原価合計
	payload, err := json.Marshal(result.Items)

	if err != nil {
		return result, err
	}

	var raw []byte

	err = db.QueryRow(
		ctx,
		salesTotalsSQL+`
		FROM jsonb_to_recordset(
			$1::text::jsonb
		) AS x(
			quantity integer,
			gross_amount numeric,
			discount_amount numeric,
			net_amount numeric,
			food_cost_amount numeric
		)
		`,
		string(payload),
	).Scan(&raw)

	if err != nil {
		return result, err
	}

	err = json.Unmarshal(
		raw,
		&result.Totals,
	)

	return result, err
}

// ========================================
// POST /api/sales/preview
// ========================================

func (s *Server) PreviewSale(
	ctx context.Context,
	request api.PreviewSaleRequestObject,
) (api.PreviewSaleResponseObject, error) {

	if request.Body == nil {
		return api.PreviewSale400JSONResponse{
			Error: "Invalid sale data",
		}, nil
	}

	in, err := salesConvert[saleInputData](
		request.Body,
	)

	if err != nil {
		return api.PreviewSale400JSONResponse{
			Error: "Invalid sale data",
		}, nil
	}

	tx, err := s.db.BeginTx(
		ctx,
		pgx.TxOptions{
			IsoLevel:   pgx.RepeatableRead,
			AccessMode: pgx.ReadOnly,
		},
	)

	if err == nil {

		defer tx.Rollback(ctx)

		var preview salePreviewData

		preview, err = buildSalePreview(
			ctx,
			tx,
			in,
		)

		if err == nil {

			var result api.SalePreview

			result, err =
				salesConvert[api.SalePreview](preview)

			if err == nil {

				err = tx.Commit(ctx)

				if err == nil {
					return api.PreviewSale200JSONResponse(
						result,
					), nil
				}
			}
		}
	}

	status, msg := salesErrorStatus(err)

	if status == 400 {
		return api.PreviewSale400JSONResponse{
			Error: msg,
		}, nil
	}

	return api.PreviewSale500JSONResponse{
		Error: "Failed to preview sale",
	}, nil
}

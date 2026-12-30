package main

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"regexp"
	"strings"
	"unicode/utf8"

	"restaurant-ai/backend/internal/api"

	"github.com/jackc/pgx/v5"
)

var recipeQuantityPattern = regexp.MustCompile(
	`^[0-9]{1,11}(\.[0-9]{1,3})?$`,
)

var recipeServingsPattern = regexp.MustCompile(
	`^[0-9]{1,7}(\.[0-9]{1,3})?$`,
)

var errInvalidRecipe = errors.New(
	"Invalid recipe data",
)

var errInvalidRecipeParents = errors.New(
	"Store, product or ingredient is inactive or invalid",
)

// ========================================
// 数値入力チェック
// ========================================

func positiveRecipeDecimal(
	value string,
	pattern *regexp.Regexp,
) bool {

	return pattern.MatchString(value) &&
		strings.Trim(value, "0.") != ""
}

// ========================================
// 食材明細チェック
// ========================================

func validRecipeItems(
	items []api.RecipeItemInput,
) bool {

	if len(items) == 0 || len(items) > 200 {
		return false
	}

	seen := make(map[int64]bool)

	for _, item := range items {

		if item.IngredientId <= 0 {
			return false
		}

		if !positiveRecipeDecimal(
			item.Quantity,
			recipeQuantityPattern,
		) {
			return false
		}

		if item.SortOrder < 0 ||
			item.SortOrder > 2147483647 {

			return false
		}

		if seen[item.IngredientId] {
			return false
		}

		seen[item.IngredientId] = true
	}

	return true
}

// ========================================
// レシピ入力チェック
// ========================================

func validRecipeInput(
	storeID int64,
	productID int64,
	name string,
	servings string,
	preparationMinutes *int,
	items []api.RecipeItemInput,
) bool {

	if storeID <= 0 || productID <= 0 {
		return false
	}

	name = strings.TrimSpace(name)

	if name == "" ||
		utf8.RuneCountInString(name) > 150 {

		return false
	}

	if !positiveRecipeDecimal(
		servings,
		recipeServingsPattern,
	) {
		return false
	}

	if preparationMinutes != nil {
		if *preparationMinutes < 0 ||
			*preparationMinutes > 2147483647 {

			return false
		}
	}

	return validRecipeItems(items)
}

// ========================================
// 店舗・商品・食材の整合性確認
// ========================================

func checkRecipeParents(
	ctx context.Context,
	tx pgx.Tx,
	storeID int64,
	productID int64,
	items []api.RecipeItemInput,
	requireActive bool,
) error {

	var storeActive bool
	var productActive bool

	err := tx.QueryRow(
		ctx,
		`
		SELECT
			st.is_active,
			p.is_active

		FROM products p

		JOIN stores st
			ON st.id = p.store_id

		WHERE p.store_id = $1
		AND p.id = $2

		FOR SHARE OF st, p
		`,
		storeID,
		productID,
	).Scan(
		&storeActive,
		&productActive,
	)

	if errors.Is(err, pgx.ErrNoRows) {
		return errInvalidRecipeParents
	}

	if err != nil {
		return err
	}

	if requireActive &&
		(!storeActive || !productActive) {

		return errInvalidRecipeParents
	}

	ids := make([]int64, 0, len(items))

	for _, item := range items {
		ids = append(ids, item.IngredientId)
	}

	rows, err := tx.Query(
		ctx,
		`
		SELECT id, is_active
		FROM ingredients
		WHERE store_id = $1
		AND id = ANY($2::bigint[])
		ORDER BY id
		FOR SHARE
		`,
		storeID,
		ids,
	)

	if err != nil {
		return err
	}

	defer rows.Close()

	count := 0
	allActive := true

	for rows.Next() {
		var id int64
		var active bool

		if err := rows.Scan(&id, &active); err != nil {
			return err
		}

		count++

		if !active {
			allActive = false
		}
	}

	if err := rows.Err(); err != nil {
		return err
	}

	if count != len(items) {
		return errInvalidRecipeParents
	}

	if requireActive && !allActive {
		return errInvalidRecipeParents
	}

	return nil
}

// ========================================
// 保存前原価計算 共通処理
// ========================================

func calculateRecipeCosts(
	ctx context.Context,
	db recipeQuerier,
	storeID int64,
	productID int64,
	servings string,
	items []api.RecipeItemInput,
) (api.RecipeCalculation, error) {

	var result api.RecipeCalculation

	result.StoreId = storeID
	result.ProductId = productID

	payload, err := json.Marshal(items)

	if err != nil {
		return result, err
	}

	// 明細をJSONから展開し、NUMERIC型で計算
	const inputCTE = `
		WITH input_items AS (
			SELECT
				ingredient_id,
				quantity,
				sort_order

			FROM jsonb_to_recordset($3::jsonb)
			AS x(
				ingredient_id bigint,
				quantity numeric,
				sort_order integer
			)
		),

		costs AS (
			SELECT
				i.id AS ingredient_id,
				i.name AS ingredient_name,
				i.unit,
				x.quantity,
				i.standard_unit_cost,
				x.sort_order,

				x.quantity * i.standard_unit_cost
					AS item_cost_exact

			FROM input_items x

			JOIN ingredients i
				ON i.store_id = $1
				AND i.id = x.ingredient_id
		)
	`

	// レシピ全体の原価を計算
	err = db.QueryRow(
		ctx,
		inputCTE+`
		, totals AS (
			SELECT
				COUNT(*) AS ingredient_count,
				SUM(item_cost_exact) AS total_cost
			FROM costs
		)

		SELECT
			p.selling_price::text,
			($4::numeric(10,3))::text,
			t.ingredient_count,

			ROUND(t.total_cost, 2)::text,

			ROUND(
				t.total_cost / $4::numeric,
				2
			)::text,

			ROUND(
				p.selling_price -
				t.total_cost / $4::numeric,
				2
			)::text,

			ROUND(
				t.total_cost / $4::numeric /
				NULLIF(p.selling_price, 0) * 100,
				2
			)::text

		FROM products p
		CROSS JOIN totals t

		WHERE p.store_id = $1
		AND p.id = $2
		`,
		storeID,
		productID,
		string(payload),
		servings,
	).Scan(
		&result.SellingPrice,
		&result.Servings,
		&result.IngredientCount,
		&result.TotalRecipeCost,
		&result.CostPerServing,
		&result.FoodCostMargin,
		&result.FoodCostRate,
	)

	if err != nil {
		return result, err
	}

	if result.IngredientCount != int64(len(items)) {
		return result, errInvalidRecipeParents
	}

	// 食材別の原価を計算
	rows, err := db.Query(
		ctx,
		inputCTE+`
		SELECT
			ingredient_id,
			ingredient_name,
			unit,
			quantity::numeric(14,3)::text,
			standard_unit_cost::text,
			ROUND(item_cost_exact, 2)::text

		FROM costs

		WHERE $2::bigint > 0

		ORDER BY sort_order, ingredient_id
		`,
		storeID,
		productID,
		string(payload),
	)

	if err != nil {
		return result, err
	}

	defer rows.Close()

	result.Items = make(
		[]api.RecipeCalculatedItem,
		0,
		len(items),
	)

	for rows.Next() {
		var item api.RecipeCalculatedItem

		err := rows.Scan(
			&item.IngredientId,
			&item.IngredientName,
			&item.Unit,
			&item.Quantity,
			&item.StandardUnitCost,
			&item.ItemCost,
		)

		if err != nil {
			return result, err
		}

		result.Items = append(
			result.Items,
			item,
		)
	}

	if err := rows.Err(); err != nil {
		return result, err
	}

	return result, nil
}

// ========================================
// POST /api/recipes/calculate
// ========================================

func (s *Server) CalculateRecipe(
	ctx context.Context,
	request api.CalculateRecipeRequestObject,
) (api.CalculateRecipeResponseObject, error) {

	body := request.Body

	if body == nil ||
		body.StoreId <= 0 ||
		body.ProductId <= 0 ||
		!positiveRecipeDecimal(
			body.Servings,
			recipeServingsPattern,
		) ||
		!validRecipeItems(body.Items) {

		return api.CalculateRecipe400JSONResponse{
			Error: errInvalidRecipe.Error(),
		}, nil
	}

	tx, err := s.db.BeginTx(
		ctx,
		pgx.TxOptions{
			IsoLevel: pgx.RepeatableRead,
		},
	)

	if err != nil {
		return api.CalculateRecipe500JSONResponse{
			Error: "Failed to calculate recipe",
		}, nil
	}

	defer tx.Rollback(ctx)

	err = checkRecipeParents(
		ctx,
		tx,
		body.StoreId,
		body.ProductId,
		body.Items,
		true,
	)

	if errors.Is(err, errInvalidRecipeParents) {
		return api.CalculateRecipe400JSONResponse{
			Error: err.Error(),
		}, nil
	}

	if err != nil {
		log.Printf("CalculateRecipe parents: %v", err)

		return api.CalculateRecipe500JSONResponse{
			Error: "Failed to calculate recipe",
		}, nil
	}

	result, err := calculateRecipeCosts(
		ctx,
		tx,
		body.StoreId,
		body.ProductId,
		body.Servings,
		body.Items,
	)

	if err != nil {
		log.Printf("CalculateRecipe: %v", err)

		return api.CalculateRecipe500JSONResponse{
			Error: "Failed to calculate recipe",
		}, nil
	}

	if err := tx.Commit(ctx); err != nil {
		return api.CalculateRecipe500JSONResponse{
			Error: "Failed to calculate recipe",
		}, nil
	}

	return api.CalculateRecipe200JSONResponse(result), nil
}

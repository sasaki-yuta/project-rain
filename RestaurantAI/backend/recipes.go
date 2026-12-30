package main

import (
	"context"
	"errors"
	"log"

	"restaurant-ai/backend/internal/api"

	"github.com/jackc/pgx/v5"
)

// pgxpool.Poolとpgx.Txの両方に対応
type recipeQuerier interface {
	Query(
		ctx context.Context,
		sql string,
		args ...any,
	) (pgx.Rows, error)

	QueryRow(
		ctx context.Context,
		sql string,
		args ...any,
	) pgx.Row
}

// レシピ原価VIEWの取得カラム
const recipeSummaryColumns = `
	recipe_id,
	store_id,
	product_id,
	product_code,
	product_name,
	recipe_name,
	servings::text,
	selling_price::text,
	ingredient_count,
	total_recipe_cost::text,
	cost_per_serving::text,
	food_cost_margin::text,
	food_cost_rate::text,
	is_active,
	is_available,
	created_at,
	updated_at
`

func scanRecipeSummary(
	row pgx.Row,
) (api.RecipeSummary, error) {

	var item api.RecipeSummary

	err := row.Scan(
		&item.Id,
		&item.StoreId,
		&item.ProductId,
		&item.ProductCode,
		&item.ProductName,
		&item.Name,
		&item.Servings,
		&item.SellingPrice,
		&item.IngredientCount,
		&item.TotalRecipeCost,
		&item.CostPerServing,
		&item.FoodCostMargin,
		&item.FoodCostRate,
		&item.IsActive,
		&item.IsAvailable,
		&item.CreatedAt,
		&item.UpdatedAt,
	)

	return item, err
}

// ========================================
// GET /api/recipes
// ========================================

func (s *Server) GetRecipes(
	ctx context.Context,
	request api.GetRecipesRequestObject,
) (api.GetRecipesResponseObject, error) {

	if request.Params.StoreId <= 0 {
		return api.GetRecipes400JSONResponse{
			Error: "Invalid store ID",
		}, nil
	}

	if request.Params.ProductId != nil &&
		*request.Params.ProductId <= 0 {

		return api.GetRecipes400JSONResponse{
			Error: "Invalid product ID",
		}, nil
	}

	query := `
		SELECT ` + recipeSummaryColumns + `
		FROM v_recipe_costs

		WHERE store_id = $1

		AND (
			$2::bigint IS NULL
			OR product_id = $2
		)

		AND (
			NOT COALESCE($3::boolean, FALSE)
			OR is_available = TRUE
		)

		ORDER BY product_code, recipe_id
	`

	rows, err := s.db.Query(
		ctx,
		query,
		request.Params.StoreId,
		request.Params.ProductId,
		request.Params.AvailableOnly,
	)

	if err != nil {
		log.Printf("GetRecipes: %v", err)

		return api.GetRecipes500JSONResponse{
			Error: "Failed to retrieve recipes",
		}, nil
	}

	defer rows.Close()

	items := make([]api.RecipeSummary, 0)

	for rows.Next() {
		item, err := scanRecipeSummary(rows)

		if err != nil {
			log.Printf("scanRecipeSummary: %v", err)

			return api.GetRecipes500JSONResponse{
				Error: "Failed to retrieve recipes",
			}, nil
		}

		items = append(items, item)
	}

	if err := rows.Err(); err != nil {
		log.Printf("GetRecipes rows: %v", err)

		return api.GetRecipes500JSONResponse{
			Error: "Failed to retrieve recipes",
		}, nil
	}

	return api.GetRecipes200JSONResponse(items), nil
}

// ========================================
// レシピ詳細取得 共通処理
// ========================================

func loadRecipe(
	ctx context.Context,
	db recipeQuerier,
	storeID int64,
	recipeID int64,
) (api.Recipe, error) {

	var recipe api.Recipe

	summary, err := scanRecipeSummary(
		db.QueryRow(
			ctx,
			`SELECT `+recipeSummaryColumns+`
			FROM v_recipe_costs
			WHERE store_id = $1
			AND recipe_id = $2`,
			storeID,
			recipeID,
		),
	)

	if err != nil {
		return recipe, err
	}

	recipe.Id = summary.Id
	recipe.StoreId = summary.StoreId
	recipe.ProductId = summary.ProductId
	recipe.ProductCode = summary.ProductCode
	recipe.ProductName = summary.ProductName
	recipe.Name = summary.Name
	recipe.Servings = summary.Servings
	recipe.SellingPrice = summary.SellingPrice
	recipe.IngredientCount = summary.IngredientCount
	recipe.TotalRecipeCost = summary.TotalRecipeCost
	recipe.CostPerServing = summary.CostPerServing
	recipe.FoodCostMargin = summary.FoodCostMargin
	recipe.FoodCostRate = summary.FoodCostRate
	recipe.IsActive = summary.IsActive
	recipe.IsAvailable = summary.IsAvailable
	recipe.CreatedAt = summary.CreatedAt
	recipe.UpdatedAt = summary.UpdatedAt

	err = db.QueryRow(
		ctx,
		`
		SELECT
			instructions,
			preparation_minutes,
			notes
		FROM recipes
		WHERE store_id = $1
		AND id = $2
		`,
		storeID,
		recipeID,
	).Scan(
		&recipe.Instructions,
		&recipe.PreparationMinutes,
		&recipe.Notes,
	)

	if err != nil {
		return recipe, err
	}

	rows, err := db.Query(
		ctx,
		`
		SELECT
			id,
			store_id,
			recipe_id,
			ingredient_id,
			ingredient_code,
			ingredient_name,
			unit,
			quantity::text,
			standard_unit_cost::text,
			item_cost::text,
			ingredient_is_active,
			sort_order,
			notes

		FROM v_recipe_item_costs

		WHERE store_id = $1
		AND recipe_id = $2

		ORDER BY sort_order, id
		`,
		storeID,
		recipeID,
	)

	if err != nil {
		return recipe, err
	}

	defer rows.Close()

	recipe.Items = make([]api.RecipeItem, 0)

	for rows.Next() {
		var item api.RecipeItem
		var unit string

		err := rows.Scan(
			&item.Id,
			&item.StoreId,
			&item.RecipeId,
			&item.IngredientId,
			&item.IngredientCode,
			&item.IngredientName,
			&unit,
			&item.Quantity,
			&item.StandardUnitCost,
			&item.ItemCost,
			&item.IngredientIsActive,
			&item.SortOrder,
			&item.Notes,
		)

		if err != nil {
			return recipe, err
		}

		item.Unit = api.RecipeItemUnit(unit)

		recipe.Items = append(
			recipe.Items,
			item,
		)
	}

	if err := rows.Err(); err != nil {
		return recipe, err
	}

	return recipe, nil
}

// ========================================
// GET /api/recipes/{id}
// ========================================

func (s *Server) GetRecipe(
	ctx context.Context,
	request api.GetRecipeRequestObject,
) (api.GetRecipeResponseObject, error) {

	tx, err := s.db.BeginTx(
		ctx,
		pgx.TxOptions{
			IsoLevel:   pgx.RepeatableRead,
			AccessMode: pgx.ReadOnly,
		},
	)

	if err != nil {
		return api.GetRecipe500JSONResponse{
			Error: "Failed to retrieve recipe",
		}, nil
	}

	defer tx.Rollback(ctx)

	recipe, err := loadRecipe(
		ctx,
		tx,
		request.Params.StoreId,
		request.Id,
	)

	if errors.Is(err, pgx.ErrNoRows) {
		return api.GetRecipe404JSONResponse{
			Error: "Recipe not found",
		}, nil
	}

	if err != nil {
		log.Printf("GetRecipe: %v", err)

		return api.GetRecipe500JSONResponse{
			Error: "Failed to retrieve recipe",
		}, nil
	}

	if err := tx.Commit(ctx); err != nil {
		return api.GetRecipe500JSONResponse{
			Error: "Failed to retrieve recipe",
		}, nil
	}

	return api.GetRecipe200JSONResponse(recipe), nil
}

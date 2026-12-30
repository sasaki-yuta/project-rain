package main

import (
	"context"
	"errors"
	"log"
	"strings"

	"restaurant-ai/backend/internal/api"

	"github.com/jackc/pgx/v5"
)

// ========================================
// レシピ明細一括登録
// ========================================

func insertRecipeItems(
	ctx context.Context,
	tx pgx.Tx,
	storeID int64,
	recipeID int64,
	items []api.RecipeItemInput,
) error {

	for _, item := range items {

		_, err := tx.Exec(
			ctx,
			`
			INSERT INTO recipe_items (
				store_id,
				recipe_id,
				ingredient_id,
				quantity,
				sort_order,
				notes
			)

			VALUES (
				$1,
				$2,
				$3,
				$4::numeric,
				$5,
				$6
			)
			`,
			storeID,
			recipeID,
			item.IngredientId,
			item.Quantity,
			item.SortOrder,
			item.Notes,
		)

		if err != nil {
			return err
		}
	}

	return nil
}

// ========================================
// 新規登録エラー変換
// ========================================

func createRecipeError(
	err error,
) api.CreateRecipeResponseObject {

	if errors.Is(err, errInvalidRecipeParents) {
		return api.CreateRecipe400JSONResponse{
			Error: err.Error(),
		}
	}

	switch productDBErrorCode(err) {

	case "23505":
		return api.CreateRecipe409JSONResponse{
			Error: "Recipe already exists for this product",
		}

	case "23503", "23514", "22003", "22001":
		return api.CreateRecipe400JSONResponse{
			Error: "Invalid recipe data",
		}
	}

	log.Printf("CreateRecipe: %v", err)

	return api.CreateRecipe500JSONResponse{
		Error: "Failed to create recipe",
	}
}

// ========================================
// POST /api/recipes
// ========================================

func (s *Server) CreateRecipe(
	ctx context.Context,
	request api.CreateRecipeRequestObject,
) (api.CreateRecipeResponseObject, error) {

	body := request.Body

	if body == nil ||
		!validRecipeInput(
			body.StoreId,
			body.ProductId,
			body.Name,
			body.Servings,
			body.PreparationMinutes,
			body.Items,
		) {

		return api.CreateRecipe400JSONResponse{
			Error: "Invalid recipe data",
		}, nil
	}

	tx, err := s.db.Begin(ctx)

	if err != nil {
		return createRecipeError(err), nil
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

	if err != nil {
		return createRecipeError(err), nil
	}

	var recipeID int64

	err = tx.QueryRow(
		ctx,
		`
		INSERT INTO recipes (
			store_id,
			product_id,
			name,
			servings,
			instructions,
			preparation_minutes,
			notes,
			is_active
		)

		VALUES (
			$1,
			$2,
			$3,
			$4::numeric,
			$5,
			$6,
			$7,
			TRUE
		)

		RETURNING id
		`,
		body.StoreId,
		body.ProductId,
		strings.TrimSpace(body.Name),
		body.Servings,
		body.Instructions,
		body.PreparationMinutes,
		body.Notes,
	).Scan(&recipeID)

	if err != nil {
		return createRecipeError(err), nil
	}

	err = insertRecipeItems(
		ctx,
		tx,
		body.StoreId,
		recipeID,
		body.Items,
	)

	if err != nil {
		return createRecipeError(err), nil
	}

	recipe, err := loadRecipe(
		ctx,
		tx,
		body.StoreId,
		recipeID,
	)

	if err != nil {
		return createRecipeError(err), nil
	}

	if err := tx.Commit(ctx); err != nil {
		return createRecipeError(err), nil
	}

	return api.CreateRecipe201JSONResponse(recipe), nil
}

// ========================================
// 更新エラー変換
// ========================================

func updateRecipeError(
	err error,
) api.UpdateRecipeResponseObject {

	if errors.Is(err, pgx.ErrNoRows) {
		return api.UpdateRecipe404JSONResponse{
			Error: "Recipe not found",
		}
	}

	if errors.Is(err, errInvalidRecipeParents) {
		return api.UpdateRecipe400JSONResponse{
			Error: err.Error(),
		}
	}

	switch productDBErrorCode(err) {

	case "23505", "40001", "40P01":
		return api.UpdateRecipe409JSONResponse{
			Error: "Recipe data conflict",
		}

	case "23503", "23514", "22003", "22001":
		return api.UpdateRecipe400JSONResponse{
			Error: "Invalid recipe data",
		}
	}

	log.Printf("UpdateRecipe: %v", err)

	return api.UpdateRecipe500JSONResponse{
		Error: "Failed to update recipe",
	}
}

// ========================================
// PUT /api/recipes/{id}
// ========================================

func (s *Server) UpdateRecipe(
	ctx context.Context,
	request api.UpdateRecipeRequestObject,
) (api.UpdateRecipeResponseObject, error) {

	body := request.Body

	storeID := request.Params.StoreId
	recipeID := request.Id

	if body == nil ||
		recipeID <= 0 ||
		!validRecipeInput(
			storeID,
			body.ProductId,
			body.Name,
			body.Servings,
			body.PreparationMinutes,
			body.Items,
		) {

		return api.UpdateRecipe400JSONResponse{
			Error: "Invalid recipe data",
		}, nil
	}

	tx, err := s.db.Begin(ctx)

	if err != nil {
		return updateRecipeError(err), nil
	}

	defer tx.Rollback(ctx)

	var currentProductID int64

	// 同じレシピへの同時更新を直列化
	err = tx.QueryRow(
		ctx,
		`
		SELECT product_id
		FROM recipes
		WHERE store_id = $1
		AND id = $2
		FOR UPDATE
		`,
		storeID,
		recipeID,
	).Scan(&currentProductID)

	if err != nil {
		return updateRecipeError(err), nil
	}

	// 登録済みレシピの商品変更は禁止
	if currentProductID != body.ProductId {
		return api.UpdateRecipe400JSONResponse{
			Error: "Recipe product cannot be changed",
		}, nil
	}

	err = checkRecipeParents(
		ctx,
		tx,
		storeID,
		body.ProductId,
		body.Items,
		body.IsActive,
	)

	if err != nil {
		return updateRecipeError(err), nil
	}

	// レシピマスター更新
	_, err = tx.Exec(
		ctx,
		`
		UPDATE recipes

		SET
			name = $3,
			servings = $4::numeric,
			instructions = $5,
			preparation_minutes = $6,
			notes = $7,
			is_active = $8

		WHERE store_id = $1
		AND id = $2
		`,
		storeID,
		recipeID,
		strings.TrimSpace(body.Name),
		body.Servings,
		body.Instructions,
		body.PreparationMinutes,
		body.Notes,
		body.IsActive,
	)

	if err != nil {
		return updateRecipeError(err), nil
	}

	// 既存明細を削除
	_, err = tx.Exec(
		ctx,
		`
		DELETE FROM recipe_items
		WHERE store_id = $1
		AND recipe_id = $2
		`,
		storeID,
		recipeID,
	)

	if err != nil {
		return updateRecipeError(err), nil
	}

	// 新しい明細を一括登録
	err = insertRecipeItems(
		ctx,
		tx,
		storeID,
		recipeID,
		body.Items,
	)

	if err != nil {
		return updateRecipeError(err), nil
	}

	recipe, err := loadRecipe(
		ctx,
		tx,
		storeID,
		recipeID,
	)

	if err != nil {
		return updateRecipeError(err), nil
	}

	if err := tx.Commit(ctx); err != nil {
		return updateRecipeError(err), nil
	}

	return api.UpdateRecipe200JSONResponse(recipe), nil
}

// ========================================
// DELETE /api/recipes/{id}
// ========================================

func (s *Server) DeleteRecipe(
	ctx context.Context,
	request api.DeleteRecipeRequestObject,
) (api.DeleteRecipeResponseObject, error) {

	result, err := s.db.Exec(
		ctx,
		`
		UPDATE recipes
		SET is_active = FALSE

		WHERE store_id = $1
		AND id = $2
		`,
		request.Params.StoreId,
		request.Id,
	)

	if err != nil {
		log.Printf("DeleteRecipe: %v", err)

		return api.DeleteRecipe500JSONResponse{
			Error: "Failed to deactivate recipe",
		}, nil
	}

	if result.RowsAffected() == 0 {
		return api.DeleteRecipe404JSONResponse{
			Error: "Recipe not found",
		}, nil
	}

	return api.DeleteRecipe204Response{}, nil
}

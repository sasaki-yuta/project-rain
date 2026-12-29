package main

import (
	"context"
	"errors"
	"log"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"restaurant-ai/backend/internal/api"

	"github.com/jackc/pgx/v5"
)

var ingredientCostPattern = regexp.MustCompile(
	`^[0-9]{1,8}(\.[0-9]{1,6})?$`,
)

var ingredientStockPattern = regexp.MustCompile(
	`^[0-9]{1,11}(\.[0-9]{1,3})?$`,
)

// 入力値検証
func validIngredient(
	storeID int64,
	categoryID int64,
	code string,
	name string,
	unit string,
	cost string,
	stock string,
	shelfLife *int,
	storage string,
) bool {

	if storeID <= 0 || categoryID <= 0 {
		return false
	}

	code = strings.TrimSpace(code)
	name = strings.TrimSpace(name)

	if code == "" || utf8.RuneCountInString(code) > 50 {
		return false
	}

	if name == "" || utf8.RuneCountInString(name) > 150 {
		return false
	}

	if unit != "g" && unit != "ml" && unit != "piece" {
		return false
	}

	if !ingredientCostPattern.MatchString(cost) {
		return false
	}

	if !ingredientStockPattern.MatchString(stock) {
		return false
	}

	if shelfLife != nil &&
		(*shelfLife <= 0 || *shelfLife > 2147483647) {
		return false
	}

	switch storage {
	case "ambient", "refrigerated", "frozen":
	default:
		return false
	}

	return true
}

// 食材詳細取得
func (s *Server) GetIngredient(
	ctx context.Context,
	request api.GetIngredientRequestObject,
) (api.GetIngredientResponseObject, error) {

	ctx, cancel := context.WithTimeout(
		ctx, 5*time.Second,
	)
	defer cancel()

	item, err := scanIngredient(
		s.db.QueryRow(
			ctx,
			ingredientSelect+`
				WHERE i.id = $1
				  AND i.store_id = $2
			`,
			request.Id,
			request.Params.StoreId,
		),
	)

	if errors.Is(err, pgx.ErrNoRows) {
		return api.GetIngredient404JSONResponse{
			Error: "Ingredient not found",
		}, nil
	}

	if err != nil {
		log.Println("GetIngredient:", err)

		return api.GetIngredient500JSONResponse{
			Error: "Database query failed",
		}, nil
	}

	return api.GetIngredient200JSONResponse(item), nil
}

// 食材登録
func (s *Server) CreateIngredient(
	ctx context.Context,
	request api.CreateIngredientRequestObject,
) (api.CreateIngredientResponseObject, error) {

	ctx, cancel := context.WithTimeout(
		ctx, 5*time.Second,
	)
	defer cancel()

	body := request.Body

	if body == nil || !validIngredient(
		body.StoreId,
		body.CategoryId,
		body.Code,
		body.Name,
		string(body.Unit),
		body.StandardUnitCost,
		body.MinimumStock,
		body.ShelfLifeDays,
		string(body.StorageType),
	) {
		return api.CreateIngredient400JSONResponse{
			Error: "Invalid ingredient data",
		}, nil
	}

	tx, err := s.db.Begin(ctx)

	if err != nil {
		return api.CreateIngredient500JSONResponse{
			Error: "Database transaction failed",
		}, nil
	}

	defer tx.Rollback(ctx)

	var id int64

	err = tx.QueryRow(ctx, `
		INSERT INTO ingredients (
			store_id,
			category_id,
			code,
			name,
			unit,
			standard_unit_cost,
			minimum_stock,
			shelf_life_days,
			storage_type
		)
		VALUES (
			$1, $2, $3, $4, $5,
			$6::numeric, $7::numeric, $8, $9
		)
		RETURNING id
	`,
		body.StoreId,
		body.CategoryId,
		strings.TrimSpace(body.Code),
		strings.TrimSpace(body.Name),
		string(body.Unit),
		body.StandardUnitCost,
		body.MinimumStock,
		body.ShelfLifeDays,
		string(body.StorageType),
	).Scan(&id)

	if err != nil {
		switch productDBErrorCode(err) {
		case "23505":
			return api.CreateIngredient409JSONResponse{
				Error: "Ingredient code already exists",
			}, nil

		case "23503", "23514", "22003", "22001":
			return api.CreateIngredient400JSONResponse{
				Error: "Invalid ingredient or category",
			}, nil
		}

		log.Println("CreateIngredient:", err)

		return api.CreateIngredient500JSONResponse{
			Error: "Database insert failed",
		}, nil
	}

	item, err := scanIngredient(
		tx.QueryRow(
			ctx,
			ingredientSelect+`
				WHERE i.id = $1
				  AND i.store_id = $2
			`,
			id,
			body.StoreId,
		),
	)

	if err != nil {
		log.Println("CreateIngredient:", err)

		return api.CreateIngredient500JSONResponse{
			Error: "Database read failed",
		}, nil
	}

	if err := tx.Commit(ctx); err != nil {
		return api.CreateIngredient500JSONResponse{
			Error: "Database commit failed",
		}, nil
	}

	return api.CreateIngredient201JSONResponse(item), nil
}

// 食材更新
func (s *Server) UpdateIngredient(
	ctx context.Context,
	request api.UpdateIngredientRequestObject,
) (api.UpdateIngredientResponseObject, error) {

	ctx, cancel := context.WithTimeout(
		ctx, 5*time.Second,
	)
	defer cancel()

	body := request.Body
	storeID := request.Params.StoreId

	if body == nil || request.Id <= 0 || !validIngredient(
		storeID,
		body.CategoryId,
		body.Code,
		body.Name,
		string(body.Unit),
		body.StandardUnitCost,
		body.MinimumStock,
		body.ShelfLifeDays,
		string(body.StorageType),
	) {
		return api.UpdateIngredient400JSONResponse{
			Error: "Invalid ingredient data",
		}, nil
	}

	tx, err := s.db.Begin(ctx)

	if err != nil {
		return api.UpdateIngredient500JSONResponse{
			Error: "Database transaction failed",
		}, nil
	}

	defer tx.Rollback(ctx)

	// 現在の基準単位を取得・ロック
	var currentUnit string

	err = tx.QueryRow(ctx, `
		SELECT unit
		FROM ingredients
		WHERE id = $1
		  AND store_id = $2
		FOR UPDATE
	`,
		request.Id,
		storeID,
	).Scan(&currentUnit)

	if errors.Is(err, pgx.ErrNoRows) {
		return api.UpdateIngredient404JSONResponse{
			Error: "Ingredient not found",
		}, nil
	}

	if err != nil {
		return api.UpdateIngredient500JSONResponse{
			Error: "Database query failed",
		}, nil
	}

	// 登録済み食材の基準単位変更を禁止
	if currentUnit != string(body.Unit) {
		return api.UpdateIngredient409JSONResponse{
			Error: "Ingredient unit cannot be changed",
		}, nil
	}

	_, err = tx.Exec(ctx, `
		UPDATE ingredients
		SET
			category_id = $3,
			code = $4,
			name = $5,
			standard_unit_cost = $6::numeric,
			minimum_stock = $7::numeric,
			shelf_life_days = $8,
			storage_type = $9,
			is_active = $10
		WHERE id = $1
		  AND store_id = $2
	`,
		request.Id,
		storeID,
		body.CategoryId,
		strings.TrimSpace(body.Code),
		strings.TrimSpace(body.Name),
		body.StandardUnitCost,
		body.MinimumStock,
		body.ShelfLifeDays,
		string(body.StorageType),
		body.IsActive,
	)

	if err != nil {
		switch productDBErrorCode(err) {
		case "23505":
			return api.UpdateIngredient409JSONResponse{
				Error: "Ingredient code already exists",
			}, nil

		case "23503", "23514", "22003", "22001":
			return api.UpdateIngredient400JSONResponse{
				Error: "Invalid ingredient or category",
			}, nil
		}

		log.Println("UpdateIngredient:", err)

		return api.UpdateIngredient500JSONResponse{
			Error: "Database update failed",
		}, nil
	}

	item, err := scanIngredient(
		tx.QueryRow(
			ctx,
			ingredientSelect+`
				WHERE i.id = $1
				  AND i.store_id = $2
			`,
			request.Id,
			storeID,
		),
	)

	if err != nil {
		return api.UpdateIngredient500JSONResponse{
			Error: "Database read failed",
		}, nil
	}

	if err := tx.Commit(ctx); err != nil {
		return api.UpdateIngredient500JSONResponse{
			Error: "Database commit failed",
		}, nil
	}

	return api.UpdateIngredient200JSONResponse(item), nil
}

// 食材無効化
func (s *Server) DeleteIngredient(
	ctx context.Context,
	request api.DeleteIngredientRequestObject,
) (api.DeleteIngredientResponseObject, error) {

	ctx, cancel := context.WithTimeout(
		ctx, 5*time.Second,
	)
	defer cancel()

	result, err := s.db.Exec(ctx, `
		UPDATE ingredients
		SET is_active = FALSE
		WHERE id = $1
		  AND store_id = $2
	`,
		request.Id,
		request.Params.StoreId,
	)

	if err != nil {
		log.Println("DeleteIngredient:", err)

		return api.DeleteIngredient500JSONResponse{
			Error: "Database update failed",
		}, nil
	}

	if result.RowsAffected() == 0 {
		return api.DeleteIngredient404JSONResponse{
			Error: "Ingredient not found",
		}, nil
	}

	return api.DeleteIngredient204Response{}, nil
}

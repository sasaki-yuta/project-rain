package main

import (
	"context"
	"errors"
	"log"
	"strings"
	"time"
	"unicode/utf8"

	"restaurant-ai/backend/internal/api"

	"github.com/jackc/pgx/v5"
)

const ingredientCategoryColumns = `
	id,
	store_id,
	name,
	description,
	sort_order,
	is_active,
	created_at,
	updated_at
`

func scanIngredientCategory(row pgx.Row) (api.IngredientCategory, error) {
	var c api.IngredientCategory

	err := row.Scan(
		&c.Id,
		&c.StoreId,
		&c.Name,
		&c.Description,
		&c.SortOrder,
		&c.IsActive,
		&c.CreatedAt,
		&c.UpdatedAt,
	)

	return c, err
}

func validIngredientCategory(
	storeID int64,
	name string,
	sortOrder int,
) bool {
	return storeID > 0 &&
		strings.TrimSpace(name) != "" &&
		utf8.RuneCountInString(name) <= 100 &&
		sortOrder >= 0 &&
		sortOrder <= 999999
}

// 食材カテゴリ詳細取得
func (s *Server) GetIngredientCategory(
	ctx context.Context,
	request api.GetIngredientCategoryRequestObject,
) (api.GetIngredientCategoryResponseObject, error) {

	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	category, err := scanIngredientCategory(
		s.db.QueryRow(ctx, `
			SELECT `+ingredientCategoryColumns+`
			FROM ingredient_categories
			WHERE id = $1
			  AND store_id = $2
		`,
			request.Id,
			request.Params.StoreId,
		),
	)

	if errors.Is(err, pgx.ErrNoRows) {
		return api.GetIngredientCategory404JSONResponse{
			Error: "Category not found",
		}, nil
	}

	if err != nil {
		log.Println("GetIngredientCategory:", err)

		return api.GetIngredientCategory500JSONResponse{
			Error: "Database query failed",
		}, nil
	}

	return api.GetIngredientCategory200JSONResponse(category), nil
}

// 食材カテゴリ登録
func (s *Server) CreateIngredientCategory(
	ctx context.Context,
	request api.CreateIngredientCategoryRequestObject,
) (api.CreateIngredientCategoryResponseObject, error) {

	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	body := request.Body

	if body == nil || !validIngredientCategory(
		body.StoreId,
		body.Name,
		body.SortOrder,
	) {
		return api.CreateIngredientCategory400JSONResponse{
			Error: "Invalid category data",
		}, nil
	}

	category, err := scanIngredientCategory(
		s.db.QueryRow(ctx, `
			INSERT INTO ingredient_categories (
				store_id,
				name,
				description,
				sort_order
			)
			VALUES ($1, $2, $3, $4)
			RETURNING `+ingredientCategoryColumns,
			body.StoreId,
			strings.TrimSpace(body.Name),
			body.Description,
			body.SortOrder,
		),
	)

	if err != nil {
		switch productDBErrorCode(err) {
		case "23505":
			return api.CreateIngredientCategory409JSONResponse{
				Error: "Category name already exists",
			}, nil

		case "23503", "23514", "22001", "22003":
			return api.CreateIngredientCategory400JSONResponse{
				Error: "Invalid category data",
			}, nil
		}

		log.Println("CreateIngredientCategory:", err)

		return api.CreateIngredientCategory500JSONResponse{
			Error: "Database insert failed",
		}, nil
	}

	return api.CreateIngredientCategory201JSONResponse(category), nil
}

// 食材カテゴリ更新
func (s *Server) UpdateIngredientCategory(
	ctx context.Context,
	request api.UpdateIngredientCategoryRequestObject,
) (api.UpdateIngredientCategoryResponseObject, error) {

	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	body := request.Body

	if body == nil || request.Id <= 0 || !validIngredientCategory(
		request.Params.StoreId,
		body.Name,
		body.SortOrder,
	) {
		return api.UpdateIngredientCategory400JSONResponse{
			Error: "Invalid category data",
		}, nil
	}

	category, err := scanIngredientCategory(
		s.db.QueryRow(ctx, `
			UPDATE ingredient_categories
			SET
				name = $3,
				description = $4,
				sort_order = $5,
				is_active = $6
			WHERE id = $1
			  AND store_id = $2
			RETURNING `+ingredientCategoryColumns,
			request.Id,
			request.Params.StoreId,
			strings.TrimSpace(body.Name),
			body.Description,
			body.SortOrder,
			body.IsActive,
		),
	)

	if errors.Is(err, pgx.ErrNoRows) {
		return api.UpdateIngredientCategory404JSONResponse{
			Error: "Category not found",
		}, nil
	}

	if err != nil {
		switch productDBErrorCode(err) {
		case "23505":
			return api.UpdateIngredientCategory409JSONResponse{
				Error: "Category name already exists",
			}, nil

		case "23514":
			return api.UpdateIngredientCategory409JSONResponse{
				Error: "Category contains active ingredients",
			}, nil

		case "22001", "22003":
			return api.UpdateIngredientCategory400JSONResponse{
				Error: "Invalid category data",
			}, nil
		}

		log.Println("UpdateIngredientCategory:", err)

		return api.UpdateIngredientCategory500JSONResponse{
			Error: "Database update failed",
		}, nil
	}

	return api.UpdateIngredientCategory200JSONResponse(category), nil
}

// 食材カテゴリ無効化
func (s *Server) DeleteIngredientCategory(
	ctx context.Context,
	request api.DeleteIngredientCategoryRequestObject,
) (api.DeleteIngredientCategoryResponseObject, error) {

	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	result, err := s.db.Exec(ctx, `
		UPDATE ingredient_categories
		SET is_active = FALSE
		WHERE id = $1
		  AND store_id = $2
	`,
		request.Id,
		request.Params.StoreId,
	)

	if err != nil {
		if productDBErrorCode(err) == "23514" {
			return api.DeleteIngredientCategory409JSONResponse{
				Error: "Category contains active ingredients",
			}, nil
		}

		log.Println("DeleteIngredientCategory:", err)

		return api.DeleteIngredientCategory500JSONResponse{
			Error: "Database update failed",
		}, nil
	}

	if result.RowsAffected() == 0 {
		return api.DeleteIngredientCategory404JSONResponse{
			Error: "Category not found",
		}, nil
	}

	return api.DeleteIngredientCategory204Response{}, nil
}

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

const categoryColumns = `
	id,
	store_id,
	name,
	description,
	sort_order,
	is_active,
	created_at,
	updated_at
`

func scanCategory(row pgx.Row) (api.ProductCategory, error) {
	var c api.ProductCategory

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

func validCategory(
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

// 商品カテゴリ詳細取得
func (s *Server) GetProductCategory(
	ctx context.Context,
	request api.GetProductCategoryRequestObject,
) (api.GetProductCategoryResponseObject, error) {

	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	category, err := scanCategory(
		s.db.QueryRow(ctx, `
			SELECT `+categoryColumns+`
			FROM product_categories
			WHERE id = $1
			  AND store_id = $2
		`,
			request.Id,
			request.Params.StoreId,
		),
	)

	if errors.Is(err, pgx.ErrNoRows) {
		return api.GetProductCategory404JSONResponse{
			Error: "Category not found",
		}, nil
	}

	if err != nil {
		log.Println("GetProductCategory:", err)

		return api.GetProductCategory500JSONResponse{
			Error: "Database query failed",
		}, nil
	}

	return api.GetProductCategory200JSONResponse(category), nil
}

// 商品カテゴリ登録
func (s *Server) CreateProductCategory(
	ctx context.Context,
	request api.CreateProductCategoryRequestObject,
) (api.CreateProductCategoryResponseObject, error) {

	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	body := request.Body

	if body == nil || !validCategory(
		body.StoreId,
		body.Name,
		body.SortOrder,
	) {
		return api.CreateProductCategory400JSONResponse{
			Error: "Invalid category data",
		}, nil
	}

	category, err := scanCategory(
		s.db.QueryRow(ctx, `
			INSERT INTO product_categories (
				store_id,
				name,
				description,
				sort_order
			)
			VALUES ($1, $2, $3, $4)
			RETURNING `+categoryColumns,
			body.StoreId,
			strings.TrimSpace(body.Name),
			body.Description,
			body.SortOrder,
		),
	)

	if err != nil {
		switch productDBErrorCode(err) {
		case "23505":
			return api.CreateProductCategory409JSONResponse{
				Error: "Category name already exists",
			}, nil

		case "23503", "23514", "22001", "22003":
			return api.CreateProductCategory400JSONResponse{
				Error: "Invalid category data",
			}, nil
		}

		log.Println("CreateProductCategory:", err)

		return api.CreateProductCategory500JSONResponse{
			Error: "Database insert failed",
		}, nil
	}

	return api.CreateProductCategory201JSONResponse(category), nil
}

// 商品カテゴリ更新
func (s *Server) UpdateProductCategory(
	ctx context.Context,
	request api.UpdateProductCategoryRequestObject,
) (api.UpdateProductCategoryResponseObject, error) {

	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	body := request.Body

	if body == nil || request.Id <= 0 || !validCategory(
		request.Params.StoreId,
		body.Name,
		body.SortOrder,
	) {
		return api.UpdateProductCategory400JSONResponse{
			Error: "Invalid category data",
		}, nil
	}

	category, err := scanCategory(
		s.db.QueryRow(ctx, `
			UPDATE product_categories
			SET
				name = $3,
				description = $4,
				sort_order = $5,
				is_active = $6
			WHERE id = $1
			  AND store_id = $2
			RETURNING `+categoryColumns,
			request.Id,
			request.Params.StoreId,
			strings.TrimSpace(body.Name),
			body.Description,
			body.SortOrder,
			body.IsActive,
		),
	)

	if errors.Is(err, pgx.ErrNoRows) {
		return api.UpdateProductCategory404JSONResponse{
			Error: "Category not found",
		}, nil
	}

	if err != nil {
		switch productDBErrorCode(err) {
		case "23505":
			return api.UpdateProductCategory409JSONResponse{
				Error: "Category name already exists",
			}, nil

		case "23514":
			return api.UpdateProductCategory409JSONResponse{
				Error: "Category contains active products",
			}, nil

		case "22001", "22003":
			return api.UpdateProductCategory400JSONResponse{
				Error: "Invalid category data",
			}, nil
		}

		log.Println("UpdateProductCategory:", err)

		return api.UpdateProductCategory500JSONResponse{
			Error: "Database update failed",
		}, nil
	}

	return api.UpdateProductCategory200JSONResponse(category), nil
}

// 商品カテゴリ無効化
func (s *Server) DeleteProductCategory(
	ctx context.Context,
	request api.DeleteProductCategoryRequestObject,
) (api.DeleteProductCategoryResponseObject, error) {

	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	result, err := s.db.Exec(ctx, `
		UPDATE product_categories
		SET is_active = FALSE
		WHERE id = $1
		  AND store_id = $2
	`,
		request.Id,
		request.Params.StoreId,
	)

	if err != nil {
		if productDBErrorCode(err) == "23514" {
			return api.DeleteProductCategory409JSONResponse{
				Error: "Category contains active products",
			}, nil
		}

		log.Println("DeleteProductCategory:", err)

		return api.DeleteProductCategory500JSONResponse{
			Error: "Database update failed",
		}, nil
	}

	if result.RowsAffected() == 0 {
		return api.DeleteProductCategory404JSONResponse{
			Error: "Category not found",
		}, nil
	}

	return api.DeleteProductCategory204Response{}, nil
}

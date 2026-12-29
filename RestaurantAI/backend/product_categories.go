package main

import (
	"context"
	"log"
	"time"

	"restaurant-ai/backend/internal/api"
)

// GET /api/product-categories
func (s *Server) GetProductCategories(
	ctx context.Context,
	request api.GetProductCategoriesRequestObject,
) (api.GetProductCategoriesResponseObject, error) {

	ctx, cancel := context.WithTimeout(
		ctx,
		5*time.Second,
	)
	defer cancel()

	rows, err := s.db.Query(ctx, `
		SELECT
			id,
			store_id,
			name,
			description,
			sort_order,
			is_active,
			created_at,
			updated_at
		FROM product_categories
		WHERE store_id = $1
		ORDER BY sort_order, id
	`, request.Params.StoreId)

	if err != nil {
		log.Println("GetProductCategories:", err)

		return api.GetProductCategories500JSONResponse{
			Error: "Database query failed",
		}, nil
	}
	defer rows.Close()

	categories := make([]api.ProductCategory, 0)

	for rows.Next() {

		var category api.ProductCategory

		err := rows.Scan(
			&category.Id,
			&category.StoreId,
			&category.Name,
			&category.Description,
			&category.SortOrder,
			&category.IsActive,
			&category.CreatedAt,
			&category.UpdatedAt,
		)

		if err != nil {
			log.Println("GetProductCategories:", err)

			return api.GetProductCategories500JSONResponse{
				Error: "Data scan failed",
			}, nil
		}

		categories = append(categories, category)
	}

	if err := rows.Err(); err != nil {
		log.Println("GetProductCategories:", err)

		return api.GetProductCategories500JSONResponse{
			Error: "Database read failed",
		}, nil
	}

	return api.GetProductCategories200JSONResponse(
		categories,
	), nil
}

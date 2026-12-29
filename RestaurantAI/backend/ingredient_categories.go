package main

import (
	"context"
	"log"
	"time"

	"restaurant-ai/backend/internal/api"
)

// GET /api/ingredient-categories
func (s *Server) GetIngredientCategories(
	ctx context.Context,
	request api.GetIngredientCategoriesRequestObject,
) (api.GetIngredientCategoriesResponseObject, error) {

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
		FROM ingredient_categories
		WHERE store_id = $1
		ORDER BY sort_order, id
	`, request.Params.StoreId)

	if err != nil {
		log.Println("GetIngredientCategories:", err)

		return api.GetIngredientCategories500JSONResponse{
			Error: "Database query failed",
		}, nil
	}
	defer rows.Close()

	categories := make([]api.IngredientCategory, 0)

	for rows.Next() {

		var category api.IngredientCategory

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
			log.Println("GetIngredientCategories:", err)

			return api.GetIngredientCategories500JSONResponse{
				Error: "Data scan failed",
			}, nil
		}

		categories = append(categories, category)
	}

	if err := rows.Err(); err != nil {
		log.Println("GetIngredientCategories:", err)

		return api.GetIngredientCategories500JSONResponse{
			Error: "Database read failed",
		}, nil
	}

	return api.GetIngredientCategories200JSONResponse(
		categories,
	), nil
}

package main

import (
	"context"
	"log"
	"time"

	"restaurant-ai/backend/internal/api"

	"github.com/jackc/pgx/v5"
)

const ingredientSelect = `
	SELECT
		i.id,
		i.store_id,
		i.category_id,
		c.name,
		i.code,
		i.name,
		i.unit,
		i.standard_unit_cost::text,
		i.minimum_stock::text,
		i.shelf_life_days,
		i.storage_type,
		i.is_active,
		i.created_at,
		i.updated_at
	FROM ingredients i
	JOIN ingredient_categories c
	  ON c.id = i.category_id
	 AND c.store_id = i.store_id
`

func scanIngredient(row pgx.Row) (api.Ingredient, error) {
	var item api.Ingredient

	err := row.Scan(
		&item.Id,
		&item.StoreId,
		&item.CategoryId,
		&item.CategoryName,
		&item.Code,
		&item.Name,
		&item.Unit,
		&item.StandardUnitCost,
		&item.MinimumStock,
		&item.ShelfLifeDays,
		&item.StorageType,
		&item.IsActive,
		&item.CreatedAt,
		&item.UpdatedAt,
	)

	return item, err
}

func (s *Server) GetIngredients(
	ctx context.Context,
	request api.GetIngredientsRequestObject,
) (api.GetIngredientsResponseObject, error) {

	ctx, cancel := context.WithTimeout(
		ctx, 5*time.Second,
	)
	defer cancel()

	rows, err := s.db.Query(
		ctx,
		ingredientSelect+`
			WHERE i.store_id = $1
			ORDER BY i.code
		`,
		request.Params.StoreId,
	)

	if err != nil {
		log.Println("GetIngredients:", err)

		return api.GetIngredients500JSONResponse{
			Error: "Database query failed",
		}, nil
	}

	defer rows.Close()

	items := make([]api.Ingredient, 0)

	for rows.Next() {
		item, err := scanIngredient(rows)

		if err != nil {
			log.Println("GetIngredients:", err)

			return api.GetIngredients500JSONResponse{
				Error: "Data scan failed",
			}, nil
		}

		items = append(items, item)
	}

	if err := rows.Err(); err != nil {
		log.Println("GetIngredients:", err)

		return api.GetIngredients500JSONResponse{
			Error: "Database read failed",
		}, nil
	}

	return api.GetIngredients200JSONResponse(items), nil
}

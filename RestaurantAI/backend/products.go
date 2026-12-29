package main

import (
	"context"
	"log"
	"time"

	"restaurant-ai/backend/internal/api"
)

// GET /api/products
func (s *Server) GetProducts(
	ctx context.Context,
	request api.GetProductsRequestObject,
) (api.GetProductsResponseObject, error) {

	ctx, cancel := context.WithTimeout(
		ctx,
		5*time.Second,
	)
	defer cancel()

	rows, err := s.db.Query(ctx, `
		SELECT
			p.id,
			p.store_id,
			p.category_id,
			c.name,
			p.code,
			p.name,
			p.description,
			p.selling_price::text,
			p.is_active,
			p.created_at,
			p.updated_at
		FROM products p
		JOIN product_categories c
			ON c.id = p.category_id
			AND c.store_id = p.store_id
		WHERE p.store_id = $1
		ORDER BY p.code
	`, request.Params.StoreId)

	if err != nil {
		log.Println("GetProducts:", err)

		return api.GetProducts500JSONResponse{
			Error: "Database query failed",
		}, nil
	}
	defer rows.Close()

	products := make([]api.Product, 0)

	for rows.Next() {

		var product api.Product

		err := rows.Scan(
			&product.Id,
			&product.StoreId,
			&product.CategoryId,
			&product.CategoryName,
			&product.Code,
			&product.Name,
			&product.Description,
			&product.SellingPrice,
			&product.IsActive,
			&product.CreatedAt,
			&product.UpdatedAt,
		)

		if err != nil {
			log.Println("GetProducts:", err)

			return api.GetProducts500JSONResponse{
				Error: "Data scan failed",
			}, nil
		}

		products = append(products, product)
	}

	if err := rows.Err(); err != nil {
		log.Println("GetProducts:", err)

		return api.GetProducts500JSONResponse{
			Error: "Database read failed",
		}, nil
	}

	return api.GetProducts200JSONResponse(products), nil
}

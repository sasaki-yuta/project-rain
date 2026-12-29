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
	"github.com/jackc/pgx/v5/pgconn"
)

var productPricePattern = regexp.MustCompile(
	`^[0-9]{1,10}(\.[0-9]{1,2})?$`,
)

// 商品入力値チェック
func validProduct(
	storeID int64,
	categoryID int64,
	code string,
	name string,
	price string,
) bool {
	return storeID > 0 &&
		categoryID > 0 &&
		strings.TrimSpace(code) != "" &&
		strings.TrimSpace(name) != "" &&
		utf8.RuneCountInString(code) <= 50 &&
		utf8.RuneCountInString(name) <= 150 &&
		productPricePattern.MatchString(price)
}

// PostgreSQLエラーコード取得
func productDBErrorCode(err error) string {
	var pgErr *pgconn.PgError

	if errors.As(err, &pgErr) {
		return pgErr.Code
	}

	return ""
}

// 商品データの共通読み取り
func scanProduct(row pgx.Row) (api.Product, error) {
	var p api.Product

	err := row.Scan(
		&p.Id,
		&p.StoreId,
		&p.CategoryId,
		&p.CategoryName,
		&p.Code,
		&p.Name,
		&p.Description,
		&p.SellingPrice,
		&p.IsActive,
		&p.CreatedAt,
		&p.UpdatedAt,
	)

	return p, err
}

// 商品取得用共通SQL
const productSelectSQL = `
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
`

// GET /api/products/{id}
func (s *Server) GetProduct(
	ctx context.Context,
	request api.GetProductRequestObject,
) (api.GetProductResponseObject, error) {

	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	product, err := scanProduct(
		s.db.QueryRow(ctx,
			productSelectSQL+`
				WHERE p.id = $1
				AND p.store_id = $2
			`,
			request.Id,
			request.Params.StoreId,
		),
	)

	if errors.Is(err, pgx.ErrNoRows) {
		return api.GetProduct404JSONResponse{
			Error: "Product not found",
		}, nil
	}

	if err != nil {
		log.Println("GetProduct:", err)

		return api.GetProduct500JSONResponse{
			Error: "Database query failed",
		}, nil
	}

	return api.GetProduct200JSONResponse(product), nil
}

// POST /api/products
func (s *Server) CreateProduct(
	ctx context.Context,
	request api.CreateProductRequestObject,
) (api.CreateProductResponseObject, error) {

	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	if request.Body == nil {
		return api.CreateProduct400JSONResponse{
			Error: "Request body is required",
		}, nil
	}

	body := request.Body

	if !validProduct(
		body.StoreId,
		body.CategoryId,
		body.Code,
		body.Name,
		body.SellingPrice,
	) {
		return api.CreateProduct400JSONResponse{
			Error: "Invalid product data",
		}, nil
	}

	product, err := scanProduct(
		s.db.QueryRow(ctx, `
			WITH inserted AS (
				INSERT INTO products (
					store_id,
					category_id,
					code,
					name,
					description,
					selling_price
				)
				VALUES ($1, $2, $3, $4, $5, $6::numeric)
				RETURNING *
			)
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
			FROM inserted p
			JOIN product_categories c
				ON c.id = p.category_id
				AND c.store_id = p.store_id
		`,
			body.StoreId,
			body.CategoryId,
			strings.TrimSpace(body.Code),
			strings.TrimSpace(body.Name),
			body.Description,
			body.SellingPrice,
		),
	)

	if err != nil {
		switch productDBErrorCode(err) {
		case "23505":
			return api.CreateProduct409JSONResponse{
				Error: "Product code already exists",
			}, nil

		case "23503", "23514", "22003", "22001":
			return api.CreateProduct400JSONResponse{
				Error: "Invalid product data or category",
			}, nil
		}

		log.Println("CreateProduct:", err)

		return api.CreateProduct500JSONResponse{
			Error: "Database insert failed",
		}, nil
	}

	return api.CreateProduct201JSONResponse(product), nil
}

// PUT /api/products/{id}
func (s *Server) UpdateProduct(
	ctx context.Context,
	request api.UpdateProductRequestObject,
) (api.UpdateProductResponseObject, error) {

	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	if request.Body == nil {
		return api.UpdateProduct400JSONResponse{
			Error: "Request body is required",
		}, nil
	}

	body := request.Body

	if request.Id <= 0 || !validProduct(
		request.Params.StoreId,
		body.CategoryId,
		body.Code,
		body.Name,
		body.SellingPrice,
	) {
		return api.UpdateProduct400JSONResponse{
			Error: "Invalid product data",
		}, nil
	}

	product, err := scanProduct(
		s.db.QueryRow(ctx, `
			WITH updated AS (
				UPDATE products
				SET
					category_id = $3,
					code = $4,
					name = $5,
					description = $6,
					selling_price = $7::numeric,
					is_active = $8
				WHERE id = $1
					AND store_id = $2
				RETURNING *
			)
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
			FROM updated p
			JOIN product_categories c
				ON c.id = p.category_id
				AND c.store_id = p.store_id
		`,
			request.Id,
			request.Params.StoreId,
			body.CategoryId,
			strings.TrimSpace(body.Code),
			strings.TrimSpace(body.Name),
			body.Description,
			body.SellingPrice,
			body.IsActive,
		),
	)

	if errors.Is(err, pgx.ErrNoRows) {
		return api.UpdateProduct404JSONResponse{
			Error: "Product not found",
		}, nil
	}

	if err != nil {
		switch productDBErrorCode(err) {
		case "23505":
			return api.UpdateProduct409JSONResponse{
				Error: "Product code already exists",
			}, nil

		case "23503", "23514", "22003", "22001":
			return api.UpdateProduct400JSONResponse{
				Error: "Invalid product data or category",
			}, nil
		}

		log.Println("UpdateProduct:", err)

		return api.UpdateProduct500JSONResponse{
			Error: "Database update failed",
		}, nil
	}

	return api.UpdateProduct200JSONResponse(product), nil
}

// DELETE /api/products/{id}
func (s *Server) DeleteProduct(
	ctx context.Context,
	request api.DeleteProductRequestObject,
) (api.DeleteProductResponseObject, error) {

	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	result, err := s.db.Exec(ctx, `
		UPDATE products
		SET is_active = FALSE
		WHERE id = $1
			AND store_id = $2
	`,
		request.Id,
		request.Params.StoreId,
	)

	if err != nil {
		log.Println("DeleteProduct:", err)

		return api.DeleteProduct500JSONResponse{
			Error: "Database update failed",
		}, nil
	}

	if result.RowsAffected() == 0 {
		return api.DeleteProduct404JSONResponse{
			Error: "Product not found",
		}, nil
	}

	return api.DeleteProduct204Response{}, nil
}

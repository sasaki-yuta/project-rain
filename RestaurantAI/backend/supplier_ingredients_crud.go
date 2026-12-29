package main

import (
	"context"
	"errors"
	"log"
	"regexp"
	"strings"

	"restaurant-ai/backend/internal/api"

	"github.com/jackc/pgx/v5"
)

// 包装数量の入力形式
var supplierIngredientQuantityPattern = regexp.MustCompile(
	`^[0-9]{1,11}(\.[0-9]{1,3})?$`,
)

// 包装価格の入力形式
var supplierIngredientPricePattern = regexp.MustCompile(
	`^[0-9]{1,10}(\.[0-9]{1,2})?$`,
)

// 入力値検証
func validSupplierIngredient(
	storeID int64,
	supplierID int64,
	ingredientID int64,
	quantity string,
	price string,
	minimumPackages int,
	leadTimeDays int,
) bool {

	if storeID <= 0 ||
		supplierID <= 0 ||
		ingredientID <= 0 {
		return false
	}

	if !supplierIngredientQuantityPattern.MatchString(
		quantity,
	) {
		return false
	}

	// 数量0は禁止
	if strings.Trim(quantity, "0.") == "" {
		return false
	}

	if !supplierIngredientPricePattern.MatchString(
		price,
	) {
		return false
	}

	if minimumPackages < 1 ||
		minimumPackages > 2147483647 {
		return false
	}

	if leadTimeDays < 0 ||
		leadTimeDays > 2147483647 {
		return false
	}

	return true
}

// 店舗・仕入先・食材が有効か確認
func checkSupplierIngredientParents(
	ctx context.Context,
	tx pgx.Tx,
	storeID int64,
	supplierID int64,
	ingredientID int64,
) (bool, error) {

	var active bool

	err := tx.QueryRow(
		ctx,
		`
		SELECT
			st.is_active
			AND s.is_active
			AND i.is_active

		FROM stores st

		JOIN suppliers s
			ON s.store_id = st.id

		JOIN ingredients i
			ON i.store_id = st.id

		WHERE st.id = $1
			AND s.id = $2
			AND i.id = $3

		FOR SHARE OF st, s, i
		`,
		storeID,
		supplierID,
		ingredientID,
	).Scan(&active)

	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}

	return active, err
}

// 仕入条件詳細取得
func (s *Server) GetSupplierIngredient(
	ctx context.Context,
	request api.GetSupplierIngredientRequestObject,
) (
	api.GetSupplierIngredientResponseObject,
	error,
) {

	item, err := scanSupplierIngredient(
		s.db.QueryRow(
			ctx,
			supplierIngredientSelect+`
				WHERE si.store_id = $1
					AND si.id = $2
			`,
			request.Params.StoreId,
			request.Id,
		),
	)

	if errors.Is(err, pgx.ErrNoRows) {
		return api.GetSupplierIngredient404JSONResponse{
			Error: "Supplier ingredient not found",
		}, nil
	}

	if err != nil {
		log.Printf(
			"GetSupplierIngredient: %v",
			err,
		)

		return api.GetSupplierIngredient500JSONResponse{
			Error: "Failed to retrieve supplier ingredient",
		}, nil
	}

	return api.GetSupplierIngredient200JSONResponse(
		item,
	), nil
}

// 仕入条件新規登録
func (s *Server) CreateSupplierIngredient(
	ctx context.Context,
	request api.CreateSupplierIngredientRequestObject,
) (
	api.CreateSupplierIngredientResponseObject,
	error,
) {

	if request.Body == nil {
		return api.CreateSupplierIngredient400JSONResponse{
			Error: "Invalid supplier ingredient data",
		}, nil
	}

	body := request.Body

	if !validSupplierIngredient(
		body.StoreId,
		body.SupplierId,
		body.IngredientId,
		body.PackageQuantity,
		body.PackagePrice,
		body.MinimumOrderPackages,
		body.LeadTimeDays,
	) {
		return api.CreateSupplierIngredient400JSONResponse{
			Error: "Invalid supplier ingredient data",
		}, nil
	}

	tx, err := s.db.Begin(ctx)

	if err != nil {
		log.Printf("Begin transaction: %v", err)

		return api.CreateSupplierIngredient500JSONResponse{
			Error: "Failed to create supplier ingredient",
		}, nil
	}

	defer tx.Rollback(context.Background())

	active, err := checkSupplierIngredientParents(
		ctx,
		tx,
		body.StoreId,
		body.SupplierId,
		body.IngredientId,
	)

	if err != nil {
		log.Printf("Check parents: %v", err)

		return api.CreateSupplierIngredient500JSONResponse{
			Error: "Failed to create supplier ingredient",
		}, nil
	}

	if !active {
		return api.CreateSupplierIngredient400JSONResponse{
			Error: "Store, supplier or ingredient is inactive or invalid",
		}, nil
	}

	var id int64

	err = tx.QueryRow(
		ctx,
		`
		INSERT INTO supplier_ingredients (
			store_id,
			supplier_id,
			ingredient_id,
			package_quantity,
			package_price,
			minimum_order_packages,
			lead_time_days,
			is_active
		)
		VALUES (
			$1,
			$2,
			$3,
			$4::numeric,
			$5::numeric,
			$6,
			$7,
			TRUE
		)
		RETURNING id
		`,
		body.StoreId,
		body.SupplierId,
		body.IngredientId,
		body.PackageQuantity,
		body.PackagePrice,
		body.MinimumOrderPackages,
		body.LeadTimeDays,
	).Scan(&id)

	if err != nil {

		switch productDBErrorCode(err) {

		case "23505":
			return api.CreateSupplierIngredient409JSONResponse{
				Error: "Supplier ingredient already exists",
			}, nil

		case "23503", "23514", "22003":
			return api.CreateSupplierIngredient400JSONResponse{
				Error: "Invalid supplier ingredient data",
			}, nil
		}

		log.Printf(
			"CreateSupplierIngredient: %v",
			err,
		)

		return api.CreateSupplierIngredient500JSONResponse{
			Error: "Failed to create supplier ingredient",
		}, nil
	}

	item, err := scanSupplierIngredient(
		tx.QueryRow(
			ctx,
			supplierIngredientSelect+`
				WHERE si.store_id = $1
					AND si.id = $2
			`,
			body.StoreId,
			id,
		),
	)

	if err != nil {
		log.Printf("Retrieve created item: %v", err)

		return api.CreateSupplierIngredient500JSONResponse{
			Error: "Failed to create supplier ingredient",
		}, nil
	}

	if err := tx.Commit(ctx); err != nil {
		log.Printf("Commit create: %v", err)

		return api.CreateSupplierIngredient500JSONResponse{
			Error: "Failed to create supplier ingredient",
		}, nil
	}

	return api.CreateSupplierIngredient201JSONResponse(
		item,
	), nil
}

// 仕入条件更新
func (s *Server) UpdateSupplierIngredient(
	ctx context.Context,
	request api.UpdateSupplierIngredientRequestObject,
) (
	api.UpdateSupplierIngredientResponseObject,
	error,
) {

	if request.Body == nil {
		return api.UpdateSupplierIngredient400JSONResponse{
			Error: "Invalid supplier ingredient data",
		}, nil
	}

	body := request.Body
	storeID := request.Params.StoreId

	if !validSupplierIngredient(
		storeID,
		body.SupplierId,
		body.IngredientId,
		body.PackageQuantity,
		body.PackagePrice,
		body.MinimumOrderPackages,
		body.LeadTimeDays,
	) {
		return api.UpdateSupplierIngredient400JSONResponse{
			Error: "Invalid supplier ingredient data",
		}, nil
	}

	tx, err := s.db.Begin(ctx)

	if err != nil {
		log.Printf("Begin update: %v", err)

		return api.UpdateSupplierIngredient500JSONResponse{
			Error: "Failed to update supplier ingredient",
		}, nil
	}

	defer tx.Rollback(context.Background())

	var supplierID int64
	var ingredientID int64

	err = tx.QueryRow(
		ctx,
		`
		SELECT
			supplier_id,
			ingredient_id
		FROM supplier_ingredients
		WHERE store_id = $1
			AND id = $2
		FOR UPDATE
		`,
		storeID,
		request.Id,
	).Scan(
		&supplierID,
		&ingredientID,
	)

	if errors.Is(err, pgx.ErrNoRows) {
		return api.UpdateSupplierIngredient404JSONResponse{
			Error: "Supplier ingredient not found",
		}, nil
	}

	if err != nil {
		log.Printf("Retrieve update target: %v", err)

		return api.UpdateSupplierIngredient500JSONResponse{
			Error: "Failed to update supplier ingredient",
		}, nil
	}

	// 登録済みの仕入先・食材は変更禁止
	if supplierID != body.SupplierId ||
		ingredientID != body.IngredientId {

		return api.UpdateSupplierIngredient400JSONResponse{
			Error: "Supplier and ingredient cannot be changed",
		}, nil
	}

	// 有効化する場合は親マスターを確認
	if body.IsActive {

		active, err := checkSupplierIngredientParents(
			ctx,
			tx,
			storeID,
			supplierID,
			ingredientID,
		)

		if err != nil {
			log.Printf("Check update parents: %v", err)

			return api.UpdateSupplierIngredient500JSONResponse{
				Error: "Failed to update supplier ingredient",
			}, nil
		}

		if !active {
			return api.UpdateSupplierIngredient400JSONResponse{
				Error: "Store, supplier or ingredient is inactive or invalid",
			}, nil
		}
	}

	_, err = tx.Exec(
		ctx,
		`
		UPDATE supplier_ingredients
		SET
			package_quantity = $3::numeric,
			package_price = $4::numeric,
			minimum_order_packages = $5,
			lead_time_days = $6,
			is_active = $7

		WHERE store_id = $1
			AND id = $2
		`,
		storeID,
		request.Id,
		body.PackageQuantity,
		body.PackagePrice,
		body.MinimumOrderPackages,
		body.LeadTimeDays,
		body.IsActive,
	)

	if err != nil {

		switch productDBErrorCode(err) {

		case "23505":
			return api.UpdateSupplierIngredient409JSONResponse{
				Error: "Supplier ingredient already exists",
			}, nil

		case "23503", "23514", "22003":
			return api.UpdateSupplierIngredient400JSONResponse{
				Error: "Invalid supplier ingredient data",
			}, nil
		}

		log.Printf(
			"UpdateSupplierIngredient: %v",
			err,
		)

		return api.UpdateSupplierIngredient500JSONResponse{
			Error: "Failed to update supplier ingredient",
		}, nil
	}

	item, err := scanSupplierIngredient(
		tx.QueryRow(
			ctx,
			supplierIngredientSelect+`
				WHERE si.store_id = $1
					AND si.id = $2
			`,
			storeID,
			request.Id,
		),
	)

	if err != nil {
		log.Printf("Retrieve updated item: %v", err)

		return api.UpdateSupplierIngredient500JSONResponse{
			Error: "Failed to update supplier ingredient",
		}, nil
	}

	if err := tx.Commit(ctx); err != nil {
		log.Printf("Commit update: %v", err)

		return api.UpdateSupplierIngredient500JSONResponse{
			Error: "Failed to update supplier ingredient",
		}, nil
	}

	return api.UpdateSupplierIngredient200JSONResponse(
		item,
	), nil
}

// 仕入条件無効化（論理削除）
func (s *Server) DeleteSupplierIngredient(
	ctx context.Context,
	request api.DeleteSupplierIngredientRequestObject,
) (
	api.DeleteSupplierIngredientResponseObject,
	error,
) {

	result, err := s.db.Exec(
		ctx,
		`
		UPDATE supplier_ingredients
		SET is_active = FALSE
		WHERE store_id = $1
			AND id = $2
		`,
		request.Params.StoreId,
		request.Id,
	)

	if err != nil {
		log.Printf(
			"DeleteSupplierIngredient: %v",
			err,
		)

		return api.DeleteSupplierIngredient500JSONResponse{
			Error: "Failed to deactivate supplier ingredient",
		}, nil
	}

	if result.RowsAffected() == 0 {
		return api.DeleteSupplierIngredient404JSONResponse{
			Error: "Supplier ingredient not found",
		}, nil
	}

	return api.DeleteSupplierIngredient204Response{}, nil
}

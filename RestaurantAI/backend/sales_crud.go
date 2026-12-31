package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"strings"
	"unicode/utf8"

	"restaurant-ai/backend/internal/api"

	"github.com/jackc/pgx/v5"
)

// ========================================
// 売上データ登録共通処理
// ========================================

func createSaleRecord(
	ctx context.Context,
	tx pgx.Tx,
	preview salePreviewData,
) (api.Sale, error) {

	var result api.Sale

	// 会計番号の生成
	var token [12]byte

	if _, err := rand.Read(token[:]); err != nil {
		return result, err
	}

	number := "S-" +
		strings.ReplaceAll(
			preview.BusinessDate,
			"-",
			"",
		) +
		"-" +
		hex.EncodeToString(token[:])

	var saleID int64

	// ====================================
	// 1. 会計情報登録
	// ====================================

	err := tx.QueryRow(
		ctx,
		`
		INSERT INTO sales (
			store_id,
			sale_number,
			sold_at,
			business_date,
			customer_count,
			payment_method,
			notes
		)

		VALUES (
			$1,
			$2,
			$3,
			$4::text::date,
			$5,
			$6,
			$7
		)

		RETURNING id
		`,
		preview.StoreID,
		number,
		preview.SoldAt,
		preview.BusinessDate,
		preview.CustomerCount,
		preview.PaymentMethod,
		preview.Notes,
	).Scan(&saleID)

	if err != nil {
		return result, err
	}

	// ====================================
	// 2. 売上明細登録
	// ====================================

	for _, item := range preview.Items {

		var itemID int64

		err = tx.QueryRow(
			ctx,
			`
			INSERT INTO sale_items (
				store_id,
				sale_id,
				product_id,
				recipe_id,
				product_code,
				product_name,
				recipe_name,
				quantity,
				unit_price,
				discount_amount,
				unit_food_cost,
				cost_status,
				sort_order,
				notes
			)

			VALUES (
				$1,
				$2,
				$3,
				$4,
				$5,
				$6,
				$7,
				$8,
				$9::text::numeric,
				$10::text::numeric,
				$11::text::numeric,
				$12,
				$13,
				$14
			)

			RETURNING id
			`,
			preview.StoreID,
			saleID,
			item.ProductID,
			item.RecipeID,
			item.ProductCode,
			item.ProductName,
			item.RecipeName,
			item.Quantity,
			item.UnitPrice,
			item.DiscountAmount,
			item.UnitFoodCost,
			item.CostStatus,
			item.SortOrder,
			item.Notes,
		).Scan(&itemID)

		if err != nil {
			return result, err
		}

		// ================================
		// 3. 食材消費量登録
		// ================================

		for _, ing := range item.Ingredients {

			_, err = tx.Exec(
				ctx,
				`
				INSERT INTO sale_item_ingredients (
					store_id,
					sale_item_id,
					ingredient_id,
					ingredient_code,
					ingredient_name,
					unit,
					quantity,
					standard_unit_cost
				)

				VALUES (
					$1,
					$2,
					$3,
					$4,
					$5,
					$6,
					$7::text::numeric,
					$8::text::numeric
				)
				`,
				preview.StoreID,
				itemID,
				ing.IngredientID,
				ing.IngredientCode,
				ing.IngredientName,
				ing.Unit,
				ing.Quantity,
				ing.StandardUnitCost,
			)

			if err != nil {
				return result, err
			}
		}
	}

	// 売上に伴う食材在庫の自動減算
	if err := applySaleInventory(
		ctx,
		tx,
		preview.StoreID,
		saleID,
	); err != nil {
		return result, err
	}

	// GENERATED ALWAYSの値を含む実際の保存結果を返す。
	return loadSale(ctx, tx, preview.StoreID, saleID)
}

// ========================================
// POST /api/sales
// ========================================

func (s *Server) CreateSale(
	ctx context.Context,
	request api.CreateSaleRequestObject,
) (api.CreateSaleResponseObject, error) {

	if request.Body == nil {
		return api.CreateSale400JSONResponse{
			Error: "Invalid sale data",
		}, nil
	}

	in, err := salesConvert[saleInputData](
		request.Body,
	)

	if err != nil {
		return api.CreateSale400JSONResponse{
			Error: "Invalid sale data",
		}, nil
	}

	// 同一DBスナップショットで再計算と保存
	tx, err := s.db.BeginTx(
		ctx,
		pgx.TxOptions{
			IsoLevel: pgx.RepeatableRead,
		},
	)

	if err == nil {

		defer tx.Rollback(ctx)

		var preview salePreviewData

		preview, err = buildSalePreview(
			ctx,
			tx,
			in,
		)

		if err == nil {

			var sale api.Sale

			sale, err = createSaleRecord(
				ctx,
				tx,
				preview,
			)

			if err == nil {

				err = tx.Commit(ctx)

				if err == nil {
					return api.CreateSale201JSONResponse(
						sale,
					), nil
				}
			}
		}
	}

	status, msg := salesErrorStatus(err)

	switch status {

	case 400:
		return api.CreateSale400JSONResponse{
			Error: msg,
		}, nil

	case 409:
		return api.CreateSale409JSONResponse{
			Error: msg,
		}, nil

	default:
		return api.CreateSale500JSONResponse{
			Error: "Failed to create sale",
		}, nil
	}
}

// ========================================
// POST /api/sales/{id}/cancel
// ========================================

func (s *Server) CancelSale(
	ctx context.Context,
	request api.CancelSaleRequestObject,
) (api.CancelSaleResponseObject, error) {

	if request.Body == nil ||
		request.Id <= 0 ||
		request.Params.StoreId <= 0 {

		return api.CancelSale400JSONResponse{
			Error: "Invalid cancellation request",
		}, nil
	}

	reason := strings.TrimSpace(
		request.Body.Reason,
	)

	if reason == "" ||
		utf8.RuneCountInString(reason) > 1000 {

		return api.CancelSale400JSONResponse{
			Error: "Cancellation reason must be 1 to 1000 characters",
		}, nil
	}

	tx, err := s.db.Begin(ctx)

	if err == nil {

		defer tx.Rollback(ctx)

		var current string

		// 同じ会計に対する取消処理を直列化
		err = tx.QueryRow(
			ctx,
			`
			SELECT status

			FROM sales

			WHERE store_id = $1
				AND id = $2

			FOR UPDATE
			`,
			request.Params.StoreId,
			request.Id,
		).Scan(&current)

		if err == nil && current == "cancelled" {
			err = salesAlreadyCancelled
		}

		if err == nil {

			_, err = tx.Exec(
				ctx,
				`
				UPDATE sales

				SET
					status = 'cancelled',
					cancelled_at = CURRENT_TIMESTAMP,
					cancellation_reason = $3

				WHERE store_id = $1
					AND id = $2
				`,
				request.Params.StoreId,
				request.Id,
				reason,
			)
		}

		// 売上取消に伴う食材在庫の自動復元
		if err == nil {
			err = reverseSaleInventory(
				ctx,
				tx,
				request.Params.StoreId,
				request.Id,
			)
		}

		if err == nil {

			var sale api.Sale

			sale, err = loadSale(
				ctx,
				tx,
				request.Params.StoreId,
				request.Id,
			)

			if err == nil {

				err = tx.Commit(ctx)

				if err == nil {
					return api.CancelSale200JSONResponse(
						sale,
					), nil
				}
			}
		}
	}

	status, msg := salesErrorStatus(err)

	switch status {

	case 400:
		return api.CancelSale400JSONResponse{
			Error: msg,
		}, nil

	case 404:
		return api.CancelSale404JSONResponse{
			Error: msg,
		}, nil

	case 409:
		return api.CancelSale409JSONResponse{
			Error: msg,
		}, nil

	default:
		return api.CancelSale500JSONResponse{
			Error: "Failed to cancel sale",
		}, nil
	}
}

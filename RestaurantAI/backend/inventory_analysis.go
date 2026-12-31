package main

import (
	"context"
	"encoding/json"
	"errors"
	"log"

	"restaurant-ai/backend/internal/api"

	"github.com/jackc/pgx/v5"
)

// 分析日数のデフォルト値
func inventoryAnalysisDays(value *int) int {
	if value == nil {
		return 30
	}

	return *value
}

// 在庫確保日数のデフォルト値
func inventoryAnalysisCoverDays(value *int) int {
	if value == nil {
		return 7
	}

	return *value
}

// 分析結果を取得する共通処理
func inventoryAnalysisRead[T any](
	ctx context.Context,
	s *Server,
	storeID int64,
	query string,
	args ...any,
) (T, error) {

	var result T

	// 読み取り専用トランザクション
	tx, err := s.db.BeginTx(
		ctx,
		pgx.TxOptions{
			IsoLevel:   pgx.RepeatableRead,
			AccessMode: pgx.ReadOnly,
		},
	)

	if err != nil {
		return result, err
	}

	defer tx.Rollback(ctx)

	var timezone string
	var today string

	// 店舗タイムゾーンによる日付取得
	err = tx.QueryRow(ctx, `
		SELECT
		    timezone,

		    to_char(
		        (
		            CURRENT_TIMESTAMP
		            AT TIME ZONE timezone
		        )::date,
		        'YYYY-MM-DD'
		    )

		FROM stores

		WHERE id = $1
	`,
		storeID,
	).Scan(
		&timezone,
		&today,
	)

	if err != nil {
		return result, err
	}

	params := []any{
		storeID,
		today,
		timezone,
	}

	params = append(params, args...)

	var raw []byte

	err = tx.QueryRow(
		ctx,
		query,
		params...,
	).Scan(&raw)

	if err != nil {
		return result, err
	}

	err = json.Unmarshal(raw, &result)

	if err != nil {
		return result, err
	}

	err = tx.Commit(ctx)

	if err != nil {
		return result, err
	}

	return result, nil
}

// GET /api/inventory/analysis
func (s *Server) GetInventoryAnalysis(
	ctx context.Context,
	request api.GetInventoryAnalysisRequestObject,
) (api.GetInventoryAnalysisResponseObject, error) {

	storeID := request.Params.StoreId

	days := inventoryAnalysisDays(
		request.Params.Days,
	)

	coverDays := inventoryAnalysisCoverDays(
		request.Params.CoverDays,
	)

	activeOnly := false

	if request.Params.ActiveOnly != nil {
		activeOnly = *request.Params.ActiveOnly
	}

	// 入力パラメータ確認
	if storeID <= 0 ||
		days < 7 ||
		days > 90 ||
		coverDays < 1 ||
		coverDays > 30 {

		return api.GetInventoryAnalysis400JSONResponse{
			Error: "Invalid inventory analysis parameters",
		}, nil
	}

	result, err := inventoryAnalysisRead[api.InventoryAnalysisResponse](
		ctx,
		s,
		storeID,
		inventoryAnalysisSQL,
		days,
		coverDays,
		activeOnly,
	)

	if errors.Is(err, pgx.ErrNoRows) {
		return api.GetInventoryAnalysis404JSONResponse{
			Error: "Store not found",
		}, nil
	}

	if err != nil {
		log.Printf("inventory analysis: %v", err)

		return api.GetInventoryAnalysis500JSONResponse{
			Error: "Failed to retrieve inventory analysis",
		}, nil
	}

	return api.GetInventoryAnalysis200JSONResponse(result), nil
}

// GET /api/inventory/analysis/{ingredient_id}/daily
func (s *Server) GetInventoryAnalysisDaily(
	ctx context.Context,
	request api.GetInventoryAnalysisDailyRequestObject,
) (api.GetInventoryAnalysisDailyResponseObject, error) {

	storeID := request.Params.StoreId
	ingredientID := request.IngredientId

	days := inventoryAnalysisDays(
		request.Params.Days,
	)

	if storeID <= 0 ||
		ingredientID <= 0 ||
		days < 7 ||
		days > 90 {

		return api.GetInventoryAnalysisDaily400JSONResponse{
			Error: "Invalid daily analysis parameters",
		}, nil
	}

	result, err := inventoryAnalysisRead[api.InventoryAnalysisDailyResponse](
		ctx,
		s,
		storeID,
		inventoryAnalysisDailySQL,
		days,
		ingredientID,
	)

	if errors.Is(err, pgx.ErrNoRows) {
		return api.GetInventoryAnalysisDaily404JSONResponse{
			Error: "Store or ingredient not found",
		}, nil
	}

	if err != nil {
		log.Printf("inventory daily analysis: %v", err)

		return api.GetInventoryAnalysisDaily500JSONResponse{
			Error: "Failed to retrieve daily inventory analysis",
		}, nil
	}

	return api.GetInventoryAnalysisDaily200JSONResponse(result), nil
}

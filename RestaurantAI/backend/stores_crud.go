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
	openapi_types "github.com/oapi-codegen/runtime/types"
)

func newStoreDate(t time.Time) *openapi_types.Date {
	return &openapi_types.Date{
		Time: t,
	}
}

func storeDateValue(
	d *openapi_types.Date,
) *time.Time {
	if d == nil {
		return nil
	}

	t := d.Time
	return &t
}

func validStore(
	code string,
	name string,
	timezone string,
	latitude *float64,
	longitude *float64,
	seatingCapacity *int,
) bool {

	if strings.TrimSpace(code) == "" ||
		utf8.RuneCountInString(code) > 50 {
		return false
	}

	if strings.TrimSpace(name) == "" ||
		utf8.RuneCountInString(name) > 100 {
		return false
	}

	if timezone == "" ||
		timezone == "Local" ||
		utf8.RuneCountInString(timezone) > 100 {
		return false
	}

	if _, err := time.LoadLocation(timezone); err != nil {
		return false
	}

	if (latitude == nil) != (longitude == nil) {
		return false
	}

	if latitude != nil &&
		(*latitude < -90 || *latitude > 90) {
		return false
	}

	if longitude != nil &&
		(*longitude < -180 || *longitude > 180) {
		return false
	}

	if seatingCapacity != nil &&
		(*seatingCapacity < 0 ||
			*seatingCapacity > 2147483647) {
		return false
	}

	return true
}

// 店舗詳細取得
func (s *Server) GetStore(
	ctx context.Context,
	request api.GetStoreRequestObject,
) (api.GetStoreResponseObject, error) {

	ctx, cancel := context.WithTimeout(
		ctx,
		5*time.Second,
	)
	defer cancel()

	store, err := scanStore(
		s.db.QueryRow(
			ctx,
			`SELECT `+storeColumns+`
			 FROM stores
			 WHERE id = $1`,
			request.Id,
		),
	)

	if errors.Is(err, pgx.ErrNoRows) {
		return api.GetStore404JSONResponse{
			Error: "Store not found",
		}, nil
	}

	if err != nil {
		log.Printf("GetStore: %v", err)

		return api.GetStore500JSONResponse{
			Error: "Failed to retrieve store",
		}, nil
	}

	return api.GetStore200JSONResponse(store), nil
}

// 店舗新規登録
func (s *Server) CreateStore(
	ctx context.Context,
	request api.CreateStoreRequestObject,
) (api.CreateStoreResponseObject, error) {

	ctx, cancel := context.WithTimeout(
		ctx,
		5*time.Second,
	)
	defer cancel()

	body := request.Body

	if body == nil || !validStore(
		body.Code,
		body.Name,
		body.Timezone,
		body.Latitude,
		body.Longitude,
		body.SeatingCapacity,
	) {
		return api.CreateStore400JSONResponse{
			Error: "Invalid store data",
		}, nil
	}

	store, err := scanStore(
		s.db.QueryRow(
			ctx,
			`INSERT INTO stores (
				code,
				name,
				address,
				phone,
				email,
				latitude,
				longitude,
				timezone,
				seating_capacity,
				opened_on,
				notes
			)
			VALUES (
				$1, $2, $3, $4, $5,
				$6, $7, $8, $9, $10, $11
			)
			RETURNING `+storeColumns,
			strings.TrimSpace(body.Code),
			strings.TrimSpace(body.Name),
			body.Address,
			body.Phone,
			body.Email,
			body.Latitude,
			body.Longitude,
			body.Timezone,
			body.SeatingCapacity,
			storeDateValue(body.OpenedOn),
			body.Notes,
		),
	)

	if err != nil {
		switch productDBErrorCode(err) {
		case "23505":
			return api.CreateStore409JSONResponse{
				Error: "Store code already exists",
			}, nil

		case "23514", "22001", "22003":
			return api.CreateStore400JSONResponse{
				Error: "Invalid store data",
			}, nil
		}

		log.Printf("CreateStore: %v", err)

		return api.CreateStore500JSONResponse{
			Error: "Failed to create store",
		}, nil
	}

	return api.CreateStore201JSONResponse(store), nil
}

// 店舗情報更新
func (s *Server) UpdateStore(
	ctx context.Context,
	request api.UpdateStoreRequestObject,
) (api.UpdateStoreResponseObject, error) {

	ctx, cancel := context.WithTimeout(
		ctx,
		5*time.Second,
	)
	defer cancel()

	body := request.Body

	if body == nil || !validStore(
		body.Code,
		body.Name,
		body.Timezone,
		body.Latitude,
		body.Longitude,
		body.SeatingCapacity,
	) {
		return api.UpdateStore400JSONResponse{
			Error: "Invalid store data",
		}, nil
	}

	store, err := scanStore(
		s.db.QueryRow(
			ctx,
			`UPDATE stores
			 SET
				code = $1,
				name = $2,
				address = $3,
				phone = $4,
				email = $5,
				latitude = $6,
				longitude = $7,
				timezone = $8,
				seating_capacity = $9,
				opened_on = $10,
				notes = $11,
				is_active = $12
			 WHERE id = $13
			 RETURNING `+storeColumns,
			strings.TrimSpace(body.Code),
			strings.TrimSpace(body.Name),
			body.Address,
			body.Phone,
			body.Email,
			body.Latitude,
			body.Longitude,
			body.Timezone,
			body.SeatingCapacity,
			storeDateValue(body.OpenedOn),
			body.Notes,
			body.IsActive,
			request.Id,
		),
	)

	if errors.Is(err, pgx.ErrNoRows) {
		return api.UpdateStore404JSONResponse{
			Error: "Store not found",
		}, nil
	}

	if err != nil {
		switch productDBErrorCode(err) {
		case "23505":
			return api.UpdateStore409JSONResponse{
				Error: "Store code already exists",
			}, nil

		case "23514", "22001", "22003":
			return api.UpdateStore400JSONResponse{
				Error: "Invalid store data",
			}, nil
		}

		log.Printf("UpdateStore: %v", err)

		return api.UpdateStore500JSONResponse{
			Error: "Failed to update store",
		}, nil
	}

	return api.UpdateStore200JSONResponse(store), nil
}

// 店舗無効化（論理削除）
func (s *Server) DeleteStore(
	ctx context.Context,
	request api.DeleteStoreRequestObject,
) (api.DeleteStoreResponseObject, error) {

	ctx, cancel := context.WithTimeout(
		ctx,
		5*time.Second,
	)
	defer cancel()

	result, err := s.db.Exec(
		ctx,
		`UPDATE stores
		 SET is_active = FALSE
		 WHERE id = $1`,
		request.Id,
	)

	if err != nil {
		log.Printf("DeleteStore: %v", err)

		return api.DeleteStore500JSONResponse{
			Error: "Failed to deactivate store",
		}, nil
	}

	if result.RowsAffected() == 0 {
		return api.DeleteStore404JSONResponse{
			Error: "Store not found",
		}, nil
	}

	return api.DeleteStore204Response{}, nil
}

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

func validSupplier(
	storeID int64,
	code string,
	name string,
) bool {

	if storeID <= 0 {
		return false
	}

	if strings.TrimSpace(code) == "" ||
		utf8.RuneCountInString(code) > 50 {
		return false
	}

	if strings.TrimSpace(name) == "" ||
		utf8.RuneCountInString(name) > 150 {
		return false
	}

	return true
}

// 仕入先詳細取得
func (s *Server) GetSupplier(
	ctx context.Context,
	request api.GetSupplierRequestObject,
) (api.GetSupplierResponseObject, error) {

	ctx, cancel := context.WithTimeout(
		ctx,
		5*time.Second,
	)
	defer cancel()

	supplier, err := scanSupplier(
		s.db.QueryRow(
			ctx,
			`SELECT `+supplierColumns+`
			 FROM suppliers
			 WHERE id = $1
			   AND store_id = $2`,
			request.Id,
			request.Params.StoreId,
		),
	)

	if errors.Is(err, pgx.ErrNoRows) {
		return api.GetSupplier404JSONResponse{
			Error: "Supplier not found",
		}, nil
	}

	if err != nil {
		log.Printf("GetSupplier: %v", err)

		return api.GetSupplier500JSONResponse{
			Error: "Failed to retrieve supplier",
		}, nil
	}

	return api.GetSupplier200JSONResponse(
		supplier,
	), nil
}

// 仕入先新規登録
func (s *Server) CreateSupplier(
	ctx context.Context,
	request api.CreateSupplierRequestObject,
) (api.CreateSupplierResponseObject, error) {

	ctx, cancel := context.WithTimeout(
		ctx,
		5*time.Second,
	)
	defer cancel()

	body := request.Body

	if body == nil || !validSupplier(
		body.StoreId,
		body.Code,
		body.Name,
	) {
		return api.CreateSupplier400JSONResponse{
			Error: "Invalid supplier data",
		}, nil
	}

	supplier, err := scanSupplier(
		s.db.QueryRow(
			ctx,
			`INSERT INTO suppliers (
				store_id,
				code,
				name,
				contact_name,
				phone,
				email,
				address,
				notes
			)
			VALUES (
				$1, $2, $3, $4,
				$5, $6, $7, $8
			)
			RETURNING `+supplierColumns,
			body.StoreId,
			strings.TrimSpace(body.Code),
			strings.TrimSpace(body.Name),
			body.ContactName,
			body.Phone,
			body.Email,
			body.Address,
			body.Notes,
		),
	)

	if err != nil {
		switch productDBErrorCode(err) {

		case "23505":
			return api.CreateSupplier409JSONResponse{
				Error: "Supplier code already exists",
			}, nil

		case "23503", "23514", "22001":
			return api.CreateSupplier400JSONResponse{
				Error: "Invalid supplier data",
			}, nil
		}

		log.Printf("CreateSupplier: %v", err)

		return api.CreateSupplier500JSONResponse{
			Error: "Failed to create supplier",
		}, nil
	}

	return api.CreateSupplier201JSONResponse(
		supplier,
	), nil
}

// 仕入先情報更新
func (s *Server) UpdateSupplier(
	ctx context.Context,
	request api.UpdateSupplierRequestObject,
) (api.UpdateSupplierResponseObject, error) {

	ctx, cancel := context.WithTimeout(
		ctx,
		5*time.Second,
	)
	defer cancel()

	body := request.Body

	if body == nil || !validSupplier(
		request.Params.StoreId,
		body.Code,
		body.Name,
	) {
		return api.UpdateSupplier400JSONResponse{
			Error: "Invalid supplier data",
		}, nil
	}

	supplier, err := scanSupplier(
		s.db.QueryRow(
			ctx,
			`UPDATE suppliers
			 SET
				code = $1,
				name = $2,
				contact_name = $3,
				phone = $4,
				email = $5,
				address = $6,
				notes = $7,
				is_active = $8
			 WHERE id = $9
			   AND store_id = $10
			 RETURNING `+supplierColumns,
			strings.TrimSpace(body.Code),
			strings.TrimSpace(body.Name),
			body.ContactName,
			body.Phone,
			body.Email,
			body.Address,
			body.Notes,
			body.IsActive,
			request.Id,
			request.Params.StoreId,
		),
	)

	if errors.Is(err, pgx.ErrNoRows) {
		return api.UpdateSupplier404JSONResponse{
			Error: "Supplier not found",
		}, nil
	}

	if err != nil {
		switch productDBErrorCode(err) {

		case "23505":
			return api.UpdateSupplier409JSONResponse{
				Error: "Supplier code already exists",
			}, nil

		case "23503", "23514", "22001":
			return api.UpdateSupplier400JSONResponse{
				Error: "Invalid supplier data",
			}, nil
		}

		log.Printf("UpdateSupplier: %v", err)

		return api.UpdateSupplier500JSONResponse{
			Error: "Failed to update supplier",
		}, nil
	}

	return api.UpdateSupplier200JSONResponse(
		supplier,
	), nil
}

// 仕入先無効化（論理削除）
func (s *Server) DeleteSupplier(
	ctx context.Context,
	request api.DeleteSupplierRequestObject,
) (api.DeleteSupplierResponseObject, error) {

	ctx, cancel := context.WithTimeout(
		ctx,
		5*time.Second,
	)
	defer cancel()

	result, err := s.db.Exec(
		ctx,
		`UPDATE suppliers
		 SET is_active = FALSE
		 WHERE id = $1
		   AND store_id = $2`,
		request.Id,
		request.Params.StoreId,
	)

	if err != nil {
		log.Printf("DeleteSupplier: %v", err)

		return api.DeleteSupplier500JSONResponse{
			Error: "Failed to deactivate supplier",
		}, nil
	}

	if result.RowsAffected() == 0 {
		return api.DeleteSupplier404JSONResponse{
			Error: "Supplier not found",
		}, nil
	}

	return api.DeleteSupplier204Response{}, nil
}

package main

import (
	"context"
	"log"
	"time"

	"restaurant-ai/backend/internal/api"

	"github.com/jackc/pgx/v5"
)

const supplierColumns = `
	id,
	store_id,
	code,
	name,
	contact_name,
	phone,
	email,
	address,
	notes,
	is_active,
	created_at,
	updated_at
`

func scanSupplier(
	row pgx.Row,
) (api.Supplier, error) {

	var supplier api.Supplier

	err := row.Scan(
		&supplier.Id,
		&supplier.StoreId,
		&supplier.Code,
		&supplier.Name,
		&supplier.ContactName,
		&supplier.Phone,
		&supplier.Email,
		&supplier.Address,
		&supplier.Notes,
		&supplier.IsActive,
		&supplier.CreatedAt,
		&supplier.UpdatedAt,
	)

	return supplier, err
}

func (s *Server) GetSuppliers(
	ctx context.Context,
	request api.GetSuppliersRequestObject,
) (api.GetSuppliersResponseObject, error) {

	ctx, cancel := context.WithTimeout(
		ctx,
		5*time.Second,
	)
	defer cancel()

	rows, err := s.db.Query(
		ctx,
		`SELECT `+supplierColumns+`
		 FROM suppliers
		 WHERE store_id = $1
		 ORDER BY code`,
		request.Params.StoreId,
	)

	if err != nil {
		log.Printf(
			"GetSuppliers query: %v",
			err,
		)

		return api.GetSuppliers500JSONResponse{
			Error: "Failed to retrieve suppliers",
		}, nil
	}

	defer rows.Close()

	suppliers := make([]api.Supplier, 0)

	for rows.Next() {
		supplier, err := scanSupplier(rows)

		if err != nil {
			log.Printf(
				"GetSuppliers scan: %v",
				err,
			)

			return api.GetSuppliers500JSONResponse{
				Error: "Failed to retrieve suppliers",
			}, nil
		}

		suppliers = append(
			suppliers,
			supplier,
		)
	}

	if err := rows.Err(); err != nil {
		log.Printf(
			"GetSuppliers rows: %v",
			err,
		)

		return api.GetSuppliers500JSONResponse{
			Error: "Failed to retrieve suppliers",
		}, nil
	}

	return api.GetSuppliers200JSONResponse(
		suppliers,
	), nil
}

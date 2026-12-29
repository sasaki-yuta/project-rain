package main

import (
	"context"
	"log"
	"time"

	"restaurant-ai/backend/internal/api"

	"github.com/jackc/pgx/v5"
)

const storeColumns = `
	id,
	code,
	name,
	address,
	phone,
	email,
	latitude::double precision,
	longitude::double precision,
	timezone,
	seating_capacity,
	opened_on,
	notes,
	is_active,
	created_at,
	updated_at
`

func scanStore(row pgx.Row) (api.Store, error) {
	var store api.Store
	var openedOn *time.Time

	err := row.Scan(
		&store.Id,
		&store.Code,
		&store.Name,
		&store.Address,
		&store.Phone,
		&store.Email,
		&store.Latitude,
		&store.Longitude,
		&store.Timezone,
		&store.SeatingCapacity,
		&openedOn,
		&store.Notes,
		&store.IsActive,
		&store.CreatedAt,
		&store.UpdatedAt,
	)

	if err != nil {
		return store, err
	}

	if openedOn != nil {
		store.OpenedOn = newStoreDate(*openedOn)
	}

	return store, nil
}

func (s *Server) GetStores(
	ctx context.Context,
	request api.GetStoresRequestObject,
) (api.GetStoresResponseObject, error) {

	ctx, cancel := context.WithTimeout(
		ctx,
		5*time.Second,
	)
	defer cancel()

	rows, err := s.db.Query(
		ctx,
		`SELECT `+storeColumns+`
		 FROM stores
		 ORDER BY id`,
	)

	if err != nil {
		log.Printf("GetStores query: %v", err)

		return api.GetStores500JSONResponse{
			Error: "Failed to retrieve stores",
		}, nil
	}

	defer rows.Close()

	stores := make([]api.Store, 0)

	for rows.Next() {
		store, err := scanStore(rows)

		if err != nil {
			log.Printf("GetStores scan: %v", err)

			return api.GetStores500JSONResponse{
				Error: "Failed to retrieve stores",
			}, nil
		}

		stores = append(stores, store)
	}

	if err := rows.Err(); err != nil {
		log.Printf("GetStores rows: %v", err)

		return api.GetStores500JSONResponse{
			Error: "Failed to retrieve stores",
		}, nil
	}

	return api.GetStores200JSONResponse(stores), nil
}

package main

import (
	"context"

	"restaurant-ai/backend/internal/api"
)

// =====================================================
// POST /api/inventory/stocktakes
// =====================================================

func (s *Server) CreateInventoryStocktake(
	ctx context.Context,
	request api.CreateInventoryStocktakeRequestObject,
) (api.CreateInventoryStocktakeResponseObject, error) {

	result, err := s.createInventoryMovement(
		ctx,
		"stocktake",
		request.Body,
	)

	if err == nil {

		return api.CreateInventoryStocktake201JSONResponse(
			result,
		), nil
	}

	status, message :=
		inventoryErrorStatus(err)

	switch status {

	case 400:

		return api.CreateInventoryStocktake400JSONResponse{
			Error: message,
		}, nil

	case 404:

		return api.CreateInventoryStocktake404JSONResponse{
			Error: message,
		}, nil

	case 409:

		return api.CreateInventoryStocktake409JSONResponse{
			Error: message,
		}, nil

	default:

		return api.CreateInventoryStocktake500JSONResponse{
			Error: "Failed to register inventory stocktake",
		}, nil
	}
}

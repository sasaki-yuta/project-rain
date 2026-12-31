package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"math/big"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

var (
	errInventoryBadRequest = errors.New("invalid inventory request")

	errInventoryNotFound = errors.New("inventory target not found")

	errInventoryConflict = errors.New("inventory conflict")
)

var inventoryQuantityPattern = regexp.MustCompile(
	`^-?[0-9]{1,21}(\.[0-9]{1,9})?$`,
)

type inventoryQueryer interface {
	QueryRow(
		context.Context,
		string,
		...any,
	) pgx.Row
}

type inventoryFilters struct {
	StoreID int64 `json:"store_id"`

	ActiveOnly *bool `json:"active_only"`

	StockStatus *string `json:"stock_status"`

	Q *string `json:"q"`

	Limit *int `json:"limit"`

	Offset *int64 `json:"offset"`

	IngredientID *int64 `json:"ingredient_id"`

	MovementType *string `json:"movement_type"`

	SaleID *int64 `json:"sale_id"`

	DateFrom *string `json:"date_from"`

	DateTo *string `json:"date_to"`
}

type inventoryMovementInput struct {
	StoreID int64 `json:"store_id"`

	IngredientID int64 `json:"ingredient_id"`

	Quantity string `json:"quantity"`

	QuantityDelta string `json:"quantity_delta"`

	CountedQuantity string `json:"counted_quantity"`

	ExpectedVersion int64 `json:"expected_version"`

	Reason string `json:"reason"`

	Notes *string `json:"notes"`
}

type inventorySettingsInput struct {
	MinimumStockQuantity string `json:"minimum_stock_quantity"`

	SafetyStockQuantity string `json:"safety_stock_quantity"`
}

func inventoryBad(message string) error {
	return fmt.Errorf(
		"%w: %s",
		errInventoryBadRequest,
		message,
	)
}

func inventoryNotFound(message string) error {
	return fmt.Errorf(
		"%w: %s",
		errInventoryNotFound,
		message,
	)
}

func inventoryConflict(message string) error {
	return fmt.Errorf(
		"%w: %s",
		errInventoryConflict,
		message,
	)
}

// 既存のOpenAPI生成型を内部型へ変換する。
func inventoryConvert[T any](
	value any,
) (T, error) {

	var result T

	data, err := json.Marshal(value)

	if err != nil {
		return result, err
	}

	err = json.Unmarshal(data, &result)

	return result, err
}

// PostgreSQLのJSONBをOpenAPI生成型へ変換する。
func inventoryDecodeRow[T any](
	row pgx.Row,
) (T, error) {

	var result T
	var raw []byte

	if err := row.Scan(&raw); err != nil {
		return result, err
	}

	err := json.Unmarshal(raw, &result)

	return result, err
}

func validateInventoryQuantity(
	value string,
	allowNegative bool,
	allowZero bool,
) error {

	if !inventoryQuantityPattern.MatchString(value) {
		return inventoryBad(
			"Invalid quantity format",
		)
	}

	if !allowNegative &&
		strings.HasPrefix(value, "-") {

		return inventoryBad(
			"Quantity must not be negative",
		)
	}

	number, ok :=
		new(big.Rat).SetString(value)

	if !ok {
		return inventoryBad(
			"Invalid quantity",
		)
	}

	if !allowNegative && number.Sign() < 0 {
		return inventoryBad(
			"Quantity must not be negative",
		)
	}

	if !allowZero && number.Sign() == 0 {
		return inventoryBad(
			"Quantity must not be zero",
		)
	}

	return nil
}

func validateInventoryMovement(
	kind string,
	input inventoryMovementInput,
) error {

	if input.StoreID <= 0 ||
		input.IngredientID <= 0 {

		return inventoryBad(
			"Invalid store_id or ingredient_id",
		)
	}

	if strings.TrimSpace(input.Reason) == "" ||
		utf8.RuneCountInString(input.Reason) > 1000 {

		return inventoryBad(
			"Reason must be 1 to 1000 characters",
		)
	}

	if input.Notes != nil &&
		utf8.RuneCountInString(*input.Notes) > 2000 {

		return inventoryBad(
			"Notes must be within 2000 characters",
		)
	}

	switch kind {

	case "opening":

		return validateInventoryQuantity(
			input.CountedQuantity,
			false,
			true,
		)

	case "receipt", "manual_issue", "waste":

		return validateInventoryQuantity(
			input.Quantity,
			false,
			false,
		)

	case "adjustment":

		return validateInventoryQuantity(
			input.QuantityDelta,
			true,
			false,
		)

	case "stocktake":

		if input.ExpectedVersion < 1 {

			return inventoryBad(
				"Invalid expected_version",
			)
		}

		return validateInventoryQuantity(
			input.CountedQuantity,
			false,
			true,
		)

	default:

		return inventoryBad(
			"Unsupported movement type",
		)
	}
}

func validateInventorySettings(
	input inventorySettingsInput,
) error {

	if err := validateInventoryQuantity(
		input.MinimumStockQuantity,
		false,
		true,
	); err != nil {

		return err
	}

	return validateInventoryQuantity(
		input.SafetyStockQuantity,
		false,
		true,
	)
}

func validateInventoryFilters(
	f inventoryFilters,
) error {

	if f.StoreID <= 0 {
		return inventoryBad(
			"Invalid store_id",
		)
	}

	if f.Limit != nil &&
		(*f.Limit < 1 || *f.Limit > 200) {

		return inventoryBad(
			"Limit must be 1 to 200",
		)
	}

	if f.Offset != nil && *f.Offset < 0 {
		return inventoryBad(
			"Invalid offset",
		)
	}

	if f.Q != nil &&
		utf8.RuneCountInString(*f.Q) > 100 {

		return inventoryBad(
			"Search text is too long",
		)
	}

	if f.IngredientID != nil &&
		*f.IngredientID <= 0 {

		return inventoryBad(
			"Invalid ingredient_id",
		)
	}

	if f.SaleID != nil && *f.SaleID <= 0 {

		return inventoryBad(
			"Invalid sale_id",
		)
	}

	if f.StockStatus != nil {

		switch *f.StockStatus {

		case "uninitialized",
			"normal",
			"low",
			"negative":

		default:

			return inventoryBad(
				"Invalid stock_status",
			)
		}
	}

	if f.MovementType != nil {

		switch *f.MovementType {

		case "opening",
			"receipt",
			"manual_issue",
			"waste",
			"adjustment",
			"stocktake",
			"sale",
			"sale_reversal":

		default:

			return inventoryBad(
				"Invalid movement_type",
			)
		}
	}

	// 期間は両方指定するか、両方省略する。
	if (f.DateFrom == nil) != (f.DateTo == nil) {

		return inventoryBad(
			"date_from and date_to must be supplied together",
		)
	}

	if f.DateFrom != nil {

		from, err := time.Parse(
			"2006-01-02",
			*f.DateFrom,
		)

		if err != nil || from.Year() < 1 {

			return inventoryBad(
				"Invalid date_from",
			)
		}

		to, err := time.Parse(
			"2006-01-02",
			*f.DateTo,
		)

		if err != nil || to.Year() < 1 {

			return inventoryBad(
				"Invalid date_to",
			)
		}

		if to.Before(from) {

			return inventoryBad(
				"Invalid date range",
			)
		}

		if to.After(from.AddDate(0, 0, 365)) {

			return inventoryBad(
				"Date range must be within 366 days",
			)
		}
	}

	return nil
}

func inventoryPage(
	f inventoryFilters,
) (int, int64) {

	limit := 50

	offset := int64(0)

	if f.Limit != nil {
		limit = *f.Limit
	}

	if f.Offset != nil {
		offset = *f.Offset
	}

	return limit, offset
}

func inventoryActiveOnly(
	f inventoryFilters,
) bool {

	return f.ActiveOnly != nil &&
		*f.ActiveOnly
}

// 参照時は無効店舗の履歴も取得可能。
// 更新時は有効店舗のみ許可する。
func inventoryRequireStore(
	ctx context.Context,
	db inventoryQueryer,
	storeID int64,
	write bool,
) error {

	if storeID <= 0 {

		return inventoryBad(
			"Invalid store_id",
		)
	}

	query := `
		SELECT is_active
		  FROM stores
		 WHERE id = $1
	`

	if write {
		query += ` FOR SHARE`
	}

	var active bool

	err := db.QueryRow(
		ctx,
		query,
		storeID,
	).Scan(&active)

	if errors.Is(err, pgx.ErrNoRows) {

		return inventoryNotFound(
			"Store not found",
		)
	}

	if err != nil {
		return err
	}

	if write && !active {

		return inventoryConflict(
			"Store is inactive",
		)
	}

	return nil
}

func inventoryRequireIngredient(
	ctx context.Context,
	db inventoryQueryer,
	storeID int64,
	ingredientID int64,
	requireActive bool,
) error {

	var active bool

	err := db.QueryRow(
		ctx,
		`
		SELECT is_active
		  FROM ingredients
		 WHERE store_id = $1
		   AND id = $2
		 FOR SHARE
		`,
		storeID,
		ingredientID,
	).Scan(&active)

	if errors.Is(err, pgx.ErrNoRows) {

		return inventoryNotFound(
			"Ingredient not found",
		)
	}

	if err != nil {
		return err
	}

	if requireActive && !active {

		return inventoryConflict(
			"Ingredient is inactive",
		)
	}

	return nil
}

func inventoryErrorStatus(
	err error,
) (int, string) {

	switch {

	case errors.Is(
		err,
		errInventoryBadRequest,
	):

		return 400, err.Error()

	case errors.Is(
		err,
		errInventoryNotFound,
	):

		return 404, err.Error()

	case errors.Is(err, pgx.ErrNoRows):

		return 404, "Inventory item not found"

	case errors.Is(
		err,
		errInventoryConflict,
	):

		return 409, err.Error()
	}

	var pgErr *pgconn.PgError

	if errors.As(err, &pgErr) {

		switch pgErr.Code {

		case "23505",
			"40001",
			"40P01",
			"55P03":

			return 409,
				"Inventory data conflict; reload before retrying"

		case "22001",
			"22003",
			"22007",
			"22008",
			"22P02",
			"23514":

			return 400,
				"Invalid inventory data or quantity"
		}
	}

	log.Printf(
		"inventory: %v",
		err,
	)

	return 500,
		"Inventory operation failed"
}

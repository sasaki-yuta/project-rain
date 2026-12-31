package main

import "testing"

func inventoryTestPointer[T any](
	value T,
) *T {

	return &value
}

// =====================================================
// 数量検証テスト
// =====================================================

func TestInventoryQuantity(t *testing.T) {

	tests := []struct {
		name          string
		value         string
		allowNegative bool
		allowZero     bool
		valid         bool
	}{
		{
			name:  "positive",
			value: "1000.000",
			valid: true,
		},
		{
			name:  "decimal_precision",
			value: "0.000000001",
			valid: true,
		},
		{
			name:  "maximum_integer_digits",
			value: "999999999999999999999.999999999",
			valid: true,
		},
		{
			name:  "too_many_integer_digits",
			value: "1000000000000000000000",
			valid: false,
		},
		{
			name:      "zero_allowed",
			value:     "0.000",
			allowZero: true,
			valid:     true,
		},
		{
			name:  "zero_rejected",
			value: "0",
			valid: false,
		},
		{
			name:          "negative_allowed",
			value:         "-100.000",
			allowNegative: true,
			valid:         true,
		},
		{
			name:  "negative_rejected",
			value: "-100.000",
			valid: false,
		},
		{
			name:          "negative_zero_rejected",
			value:         "-0.000",
			allowNegative: true,
			valid:         false,
		},
		{
			name:  "invalid_precision",
			value: "1.0000000001",
			valid: false,
		},
		{
			name:  "invalid_exponent",
			value: "1e3",
			valid: false,
		},
		{
			name:  "invalid_text",
			value: "abc",
			valid: false,
		},
		{
			name:  "empty",
			value: "",
			valid: false,
		},
		{
			name:  "whitespace",
			value: " 100 ",
			valid: false,
		},
	}

	for _, tc := range tests {

		t.Run(tc.name, func(t *testing.T) {

			err := validateInventoryQuantity(
				tc.value,
				tc.allowNegative,
				tc.allowZero,
			)

			if tc.valid && err != nil {

				t.Fatalf(
					"unexpected error: %v",
					err,
				)
			}

			if !tc.valid && err == nil {

				t.Fatal(
					"expected validation error",
				)
			}
		})
	}
}

// =====================================================
// 在庫移動入力テスト
// =====================================================

func TestInventoryMovementValidation(
	t *testing.T,
) {

	base := inventoryMovementInput{
		StoreID:         1,
		IngredientID:    1,
		Quantity:        "100.000",
		QuantityDelta:   "-10.000",
		CountedQuantity: "1000.000",
		ExpectedVersion: 1,
		Reason:          "テスト",
	}

	tests := []struct {
		name  string
		kind  string
		edit  func(*inventoryMovementInput)
		valid bool
	}{
		{
			name:  "opening",
			kind:  "opening",
			valid: true,
		},
		{
			name: "opening_zero",
			kind: "opening",
			edit: func(
				v *inventoryMovementInput,
			) {
				v.CountedQuantity = "0"
			},
			valid: true,
		},
		{
			name:  "receipt",
			kind:  "receipt",
			valid: true,
		},
		{
			name:  "issue",
			kind:  "manual_issue",
			valid: true,
		},
		{
			name:  "waste",
			kind:  "waste",
			valid: true,
		},
		{
			name:  "adjustment",
			kind:  "adjustment",
			valid: true,
		},
		{
			name:  "stocktake",
			kind:  "stocktake",
			valid: true,
		},
		{
			name: "invalid_store",
			kind: "receipt",
			edit: func(
				v *inventoryMovementInput,
			) {
				v.StoreID = 0
			},
			valid: false,
		},
		{
			name: "invalid_ingredient",
			kind: "receipt",
			edit: func(
				v *inventoryMovementInput,
			) {
				v.IngredientID = 0
			},
			valid: false,
		},
		{
			name: "invalid_reason",
			kind: "receipt",
			edit: func(
				v *inventoryMovementInput,
			) {
				v.Reason = "   "
			},
			valid: false,
		},
		{
			name: "negative_receipt",
			kind: "receipt",
			edit: func(
				v *inventoryMovementInput,
			) {
				v.Quantity = "-100"
			},
			valid: false,
		},
		{
			name: "zero_adjustment",
			kind: "adjustment",
			edit: func(
				v *inventoryMovementInput,
			) {
				v.QuantityDelta = "0"
			},
			valid: false,
		},
		{
			name: "negative_stocktake",
			kind: "stocktake",
			edit: func(
				v *inventoryMovementInput,
			) {
				v.CountedQuantity = "-10"
			},
			valid: false,
		},
		{
			name: "invalid_stocktake_version",
			kind: "stocktake",
			edit: func(
				v *inventoryMovementInput,
			) {
				v.ExpectedVersion = 0
			},
			valid: false,
		},
		{
			name:  "manual_sale_not_allowed",
			kind:  "sale",
			valid: false,
		},
	}

	for _, tc := range tests {

		t.Run(tc.name, func(t *testing.T) {

			input := base

			if tc.edit != nil {
				tc.edit(&input)
			}

			err := validateInventoryMovement(
				tc.kind,
				input,
			)

			if tc.valid && err != nil {

				t.Fatalf(
					"unexpected error: %v",
					err,
				)
			}

			if !tc.valid && err == nil {

				t.Fatal(
					"expected validation error",
				)
			}
		})
	}
}

// =====================================================
// 在庫設定テスト
// =====================================================

func TestInventorySettingsValidation(
	t *testing.T,
) {

	valid := inventorySettingsInput{
		MinimumStockQuantity: "3000.000",
		SafetyStockQuantity:  "1000.000",
	}

	if err := validateInventorySettings(
		valid,
	); err != nil {

		t.Fatal(err)
	}

	valid.SafetyStockQuantity = "0"

	if err := validateInventorySettings(
		valid,
	); err != nil {

		t.Fatal(err)
	}

	invalid := inventorySettingsInput{
		MinimumStockQuantity: "-100",
		SafetyStockQuantity:  "0",
	}

	if err := validateInventorySettings(
		invalid,
	); err == nil {

		t.Fatal(
			"negative minimum stock must be rejected",
		)
	}
}

// =====================================================
// 検索条件テスト
// =====================================================

func TestInventoryFilters(t *testing.T) {

	tests := []struct {
		name    string
		filters inventoryFilters
		valid   bool
	}{
		{
			name: "valid_store",
			filters: inventoryFilters{
				StoreID: 1,
			},
			valid: true,
		},
		{
			name: "invalid_store",
			filters: inventoryFilters{
				StoreID: 0,
			},
			valid: false,
		},
		{
			name: "valid_limit",
			filters: inventoryFilters{
				StoreID: 1,
				Limit: inventoryTestPointer(
					200,
				),
			},
			valid: true,
		},
		{
			name: "invalid_limit",
			filters: inventoryFilters{
				StoreID: 1,
				Limit: inventoryTestPointer(
					201,
				),
			},
			valid: false,
		},
		{
			name: "valid_stock_status",
			filters: inventoryFilters{
				StoreID: 1,
				StockStatus: inventoryTestPointer(
					"low",
				),
			},
			valid: true,
		},
		{
			name: "invalid_stock_status",
			filters: inventoryFilters{
				StoreID: 1,
				StockStatus: inventoryTestPointer(
					"unknown",
				),
			},
			valid: false,
		},
		{
			name: "valid_date_range",
			filters: inventoryFilters{
				StoreID: 1,
				DateFrom: inventoryTestPointer(
					"2026-12-01",
				),
				DateTo: inventoryTestPointer(
					"2026-12-31",
				),
			},
			valid: true,
		},
		{
			name: "missing_date_to",
			filters: inventoryFilters{
				StoreID: 1,
				DateFrom: inventoryTestPointer(
					"2026-12-01",
				),
			},
			valid: false,
		},
		{
			name: "reversed_date_range",
			filters: inventoryFilters{
				StoreID: 1,
				DateFrom: inventoryTestPointer(
					"2026-12-31",
				),
				DateTo: inventoryTestPointer(
					"2026-12-01",
				),
			},
			valid: false,
		},
		{
			name: "invalid_date",
			filters: inventoryFilters{
				StoreID: 1,
				DateFrom: inventoryTestPointer(
					"2026-02-30",
				),
				DateTo: inventoryTestPointer(
					"2026-03-01",
				),
			},
			valid: false,
		},
		{
			name: "long_date_range",
			filters: inventoryFilters{
				StoreID: 1,
				DateFrom: inventoryTestPointer(
					"2026-01-01",
				),
				DateTo: inventoryTestPointer(
					"2027-01-02",
				),
			},
			valid: false,
		},
	}

	for _, tc := range tests {

		t.Run(tc.name, func(t *testing.T) {

			err := validateInventoryFilters(
				tc.filters,
			)

			if tc.valid && err != nil {

				t.Fatalf(
					"unexpected error: %v",
					err,
				)
			}

			if !tc.valid && err == nil {

				t.Fatal(
					"expected validation error",
				)
			}
		})
	}
}

// =====================================================
// エラーステータス確認
// =====================================================

func TestInventoryErrorStatus(
	t *testing.T,
) {

	tests := []struct {
		err    error
		status int
	}{
		{
			err:    inventoryBad("invalid quantity"),
			status: 400,
		},
		{
			err:    inventoryNotFound("not found"),
			status: 404,
		},
		{
			err:    inventoryConflict("conflict"),
			status: 409,
		},
	}

	for _, tc := range tests {

		actual, _ :=
			inventoryErrorStatus(tc.err)

		if actual != tc.status {

			t.Fatalf(
				"expected %d, actual %d",
				tc.status,
				actual,
			)
		}
	}
}

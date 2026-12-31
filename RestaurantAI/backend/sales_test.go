package main

import (
	"testing"

	"restaurant-ai/backend/internal/api"
)

// テスト用ポインタ生成
func salesTestPointer[T any](v T) *T {
	return &v
}

// ========================================
// 売上入力チェックテスト
// ========================================

func TestSalesValidateInput(t *testing.T) {

	valid := saleInputData{
		StoreID:       1,
		PaymentMethod: "cash",
		CustomerCount: salesTestPointer(2),

		Items: []api.SaleItemInput{
			{
				ProductId: 1,
				Quantity:  3,

				UnitPrice: salesTestPointer("1200.00"),

				DiscountAmount: salesTestPointer("300.00"),
			},
		},
	}

	if err := validateSaleInput(valid); err != nil {
		t.Fatal(err)
	}

	tests := []struct {
		name string
		edit func(*saleInputData)
	}{
		{
			"invalid store",
			func(v *saleInputData) {
				v.StoreID = 0
			},
		},
		{
			"invalid payment",
			func(v *saleInputData) {
				v.PaymentMethod = "bad"
			},
		},
		{
			"invalid customers",
			func(v *saleInputData) {
				v.CustomerCount =
					salesTestPointer(0)
			},
		},
		{
			"empty items",
			func(v *saleInputData) {
				v.Items = nil
			},
		},
		{
			"invalid quantity",
			func(v *saleInputData) {
				v.Items[0].Quantity = 0
			},
		},
		{
			"negative price",
			func(v *saleInputData) {
				v.Items[0].UnitPrice =
					salesTestPointer("-1")
			},
		},
		{
			"invalid precision",
			func(v *saleInputData) {
				v.Items[0].UnitPrice =
					salesTestPointer("1.001")
			},
		},
		{
			"invalid exponent",
			func(v *saleInputData) {
				v.Items[0].DiscountAmount =
					salesTestPointer("1e2")
			},
		},
	}

	for _, tc := range tests {

		t.Run(
			tc.name,
			func(t *testing.T) {

				input := valid

				input.Items = append(
					[]api.SaleItemInput(nil),
					valid.Items...,
				)

				tc.edit(&input)

				if err := validateSaleInput(
					input,
				); err == nil {

					t.Fatal(
						"expected invalid input",
					)
				}
			},
		)
	}
}

// ========================================
// 売上検索期間テスト
// ========================================

func TestSalesValidateFilters(t *testing.T) {

	tests := []struct {
		from string
		to   string
		ok   bool
	}{
		{
			"2026-12-01",
			"2026-12-31",
			true,
		},
		{
			"2026-12-30",
			"2026-12-30",
			true,
		},
		{
			"2024-01-01",
			"2024-12-31",
			true,
		},
		{
			"2026-12-31",
			"2026-12-01",
			false,
		},
		{
			"2026-01-01",
			"2027-01-02",
			false,
		},
		{
			"2026-02-30",
			"2026-03-01",
			false,
		},
	}

	for _, tc := range tests {

		err := validateSalesFilters(
			salesFilters{
				StoreID:  1,
				DateFrom: &tc.from,
				DateTo:   &tc.to,
			},
			true,
		)

		if (err == nil) != tc.ok {

			t.Errorf(
				"%s to %s: %v",
				tc.from,
				tc.to,
				err,
			)
		}
	}
}

// ========================================
// CSV数式実行対策テスト
// ========================================

func TestSalesCSVText(t *testing.T) {

	tests := []struct {
		input string
		want  string
	}{
		{
			"ペペロンチーノ",
			"ペペロンチーノ",
		},
		{
			"=1+1",
			"'=1+1",
		},
		{
			"  +1",
			"'  +1",
		},
		{
			"@SUM(A1)",
			"'@SUM(A1)",
		},
		{
			"\tdata",
			"'\tdata",
		},
		{
			"",
			"",
		},
	}

	for _, tc := range tests {

		if got := salesCSVText(
			tc.input,
		); got != tc.want {

			t.Errorf(
				"got %q want %q",
				got,
				tc.want,
			)
		}
	}
}

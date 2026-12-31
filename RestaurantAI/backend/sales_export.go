package main

import (
	"bytes"
	"context"
	"encoding/csv"
	"fmt"
	"net/http"
	"strings"

	"restaurant-ai/backend/internal/api"
)

// ========================================
// CSVレスポンス
// ========================================

type salesCSVResponse struct {
	filename string
	data     []byte
}

// oapi-codegenのStrictレスポンスを実装する
func (r salesCSVResponse) VisitExportSalesResponse(
	w http.ResponseWriter,
) error {

	w.Header().Set(
		"Content-Type",
		"text/csv; charset=utf-8",
	)

	w.Header().Set(
		"Content-Disposition",
		fmt.Sprintf(
			"attachment; filename=%q",
			r.filename,
		),
	)

	w.WriteHeader(http.StatusOK)

	_, err := w.Write(r.data)

	return err
}

var _ api.ExportSalesResponseObject = salesCSVResponse{}

// ========================================
// CSV数式インジェクション対策
// ========================================

func salesCSVText(s string) string {

	trimmed := strings.TrimLeft(
		s,
		" \t\r\n\v\f",
	)

	if (len(trimmed) > 0 &&
		strings.ContainsRune(
			"=+-@",
			rune(trimmed[0]),
		)) ||
		strings.HasPrefix(s, "\t") ||
		strings.HasPrefix(s, "\r") ||
		strings.HasPrefix(s, "\n") {

		return "'" + s
	}

	return s
}

// ========================================
// GET /api/sales/export
// ========================================

func (s *Server) ExportSales(
	ctx context.Context,
	request api.ExportSalesRequestObject,
) (api.ExportSalesResponseObject, error) {

	f, err := salesConvert[salesFilters](
		request.Params,
	)

	if err != nil {
		return api.ExportSales400JSONResponse{
			Error: "Invalid export parameters",
		}, nil
	}

	if err = validateSalesFilters(
		f,
		true,
	); err != nil {

		return api.ExportSales400JSONResponse{
			Error: err.Error(),
		}, nil
	}

	rows, err := s.db.Query(
		ctx,
		`
		SELECT

			to_char(
				s.business_date,
				'YYYY-MM-DD'
			),

			s.sale_number,

			to_char(
				s.sold_at AT TIME ZONE st.timezone,
				'YYYY-MM-DD HH24:MI:SS'
			),

			s.payment_method,

			COALESCE(
				s.customer_count::text,
				''
			),

			si.product_code,
			si.product_name,
			si.quantity::text,
			si.unit_price::text,
			si.discount_amount::text,
			si.gross_amount::text,
			si.net_amount::text,

			COALESCE(
				si.unit_food_cost::text,
				''
			),

			COALESCE(
				si.food_cost_amount::text,
				''
			),

			COALESCE(
				si.food_cost_margin::text,
				''
			),

			si.cost_status,

			COALESCE(s.notes, ''),

			COALESCE(si.notes, '')

		FROM sales s

		JOIN stores st
			ON st.id = s.store_id

		JOIN sale_items si
			ON si.store_id = s.store_id
			AND si.sale_id = s.id

		WHERE s.store_id = $1

			AND s.status = 'completed'

			AND s.business_date BETWEEN
				$2::text::date
				AND $3::text::date

		ORDER BY
			s.business_date,
			s.sold_at,
			s.id,
			si.sort_order,
			si.id

		LIMIT 100001
		`,
		f.StoreID,
		f.DateFrom,
		f.DateTo,
	)

	if err != nil {

		salesErrorStatus(err)

		return api.ExportSales500JSONResponse{
			Error: "Failed to export sales",
		}, nil
	}

	defer rows.Close()

	// CSVデータの生成
	var buf bytes.Buffer

	// Excelで日本語を読み込むためのBOM
	buf.WriteString("\uFEFF")

	writer := csv.NewWriter(&buf)

	writer.UseCRLF = true

	// CSVヘッダー
	header := []string{
		"営業日",
		"会計番号",
		"販売日時（店舗現地時刻）",
		"支払方法",
		"来店人数（会計単位）",
		"商品コード",
		"商品名",
		"数量",
		"販売単価",
		"値引き",
		"値引き前売上",
		"売上金額",
		"1食原価",
		"食材原価",
		"原価差引額",
		"原価状態",
		"会計備考",
		"明細備考",
	}

	if err = writer.Write(header); err != nil {
		return api.ExportSales500JSONResponse{
			Error: "Failed to export sales",
		}, nil
	}

	count := 0

	for rows.Next() {

		count++

		if count > 100000 {
			return api.ExportSales400JSONResponse{
				Error: "Export exceeds 100000 rows; shorten date range",
			}, nil
		}

		record := make(
			[]string,
			len(header),
		)

		target := make(
			[]any,
			len(header),
		)

		for i := range record {
			target[i] = &record[i]
		}

		if err = rows.Scan(target...); err != nil {

			salesErrorStatus(err)

			return api.ExportSales500JSONResponse{
				Error: "Failed to export sales",
			}, nil
		}

		// 文字列項目の数式実行対策
		for _, i := range []int{
			1, 3, 5, 6, 15, 16, 17,
		} {
			record[i] = salesCSVText(record[i])
		}

		if err = writer.Write(record); err != nil {
			return api.ExportSales500JSONResponse{
				Error: "Failed to export sales",
			}, nil
		}

		// メモリ使用量の制限
		if buf.Len() > 32*1024*1024 {
			return api.ExportSales400JSONResponse{
				Error: "Export exceeds 32 MiB; shorten date range",
			}, nil
		}
	}

	writer.Flush()

	if err = rows.Err(); err != nil {

		salesErrorStatus(err)

		return api.ExportSales500JSONResponse{
			Error: "Failed to export sales",
		}, nil
	}

	if writer.Error() != nil {
		return api.ExportSales500JSONResponse{
			Error: "Failed to export sales",
		}, nil
	}

	return salesCSVResponse{

		filename: fmt.Sprintf(
			"sales_%d_%s_%s.csv",
			f.StoreID,
			*f.DateFrom,
			*f.DateTo,
		),

		data: buf.Bytes(),
	}, nil
}

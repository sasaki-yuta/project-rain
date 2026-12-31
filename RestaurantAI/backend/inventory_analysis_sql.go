package main

// 売上・手動出庫・廃棄の集計
const inventoryAnalysisOutflowSQL = `
    COALESCE(
        SUM(-m.quantity_delta)
            FILTER (WHERE m.movement_type = 'sale'),
        0
    ) AS sale_quantity,

    COALESCE(
        SUM(-m.quantity_delta)
            FILTER (WHERE m.movement_type = 'manual_issue'),
        0
    ) AS manual_issue_quantity,

    COALESCE(
        SUM(-m.quantity_delta)
            FILTER (WHERE m.movement_type = 'waste'),
        0
    ) AS waste_quantity
`

// 売上取消済みの出庫は消費量に含めない。
const inventoryAnalysisMovementFilterSQL = `
    AND m.movement_type IN (
        'sale',
        'manual_issue',
        'waste'
    )
    AND (
        m.movement_type <> 'sale'
        OR NOT EXISTS (
            SELECT 1
            FROM inventory_movements r
            WHERE r.store_id = m.store_id
              AND r.movement_type = 'sale_reversal'
              AND r.reversal_of_movement_id = m.id
        )
    )
`

// $1: store_id
// $2: 店舗の現在日付
// $3: タイムゾーン
// $4: 分析日数
// $5: 在庫確保日数
// $6: 有効食材のみ
const inventoryAnalysisSQL = `
WITH period AS (
    SELECT
        $2::text::date AS today,
        ($2::text::date - $4::integer) AS date_from,
        $3::text AS tz,
        $5::integer AS cover_days
),

base AS (
    SELECT
        v.store_id,
        v.ingredient_id,
        i.code AS ingredient_code,
        i.name AS ingredient_name,
        i.is_active,
        v.unit,
        v.is_tracking,
        v.stock_status,
        v.current_quantity,

        COALESCE(
            v.minimum_stock_quantity, 0
        ) AS minimum_stock_quantity,

        COALESCE(
            v.safety_stock_quantity, 0
        ) AS safety_stock_quantity,

        i.standard_unit_cost,

        p.today,
        p.tz,
        p.cover_days,

        CASE
            WHEN v.is_tracking THEN
                GREATEST(
                    p.date_from,
                    (
                        v.tracking_started_at
                        AT TIME ZONE p.tz
                    )::date + 1
                )
        END AS observed_from

    FROM v_inventory_levels v

    INNER JOIN ingredients i
        ON i.store_id = v.store_id
       AND i.id = v.ingredient_id

    CROSS JOIN period p

    WHERE v.store_id = $1
      AND (
          NOT $6::boolean
          OR i.is_active
      )
),

observed AS (
    SELECT
        b.*,

        CASE
            WHEN observed_from IS NULL THEN 0
            ELSE GREATEST(today - observed_from, 0)
        END AS observed_days

    FROM base b
),

usage_stats AS (
    SELECT
        o.*,
        a.sale_quantity,
        a.manual_issue_quantity,
        a.waste_quantity,

        a.sale_quantity
        + a.manual_issue_quantity
        + a.waste_quantity
            AS total_outflow_quantity

    FROM observed o

    LEFT JOIN LATERAL (
        SELECT
            ` + inventoryAnalysisOutflowSQL + `

        FROM inventory_movements m

        WHERE m.store_id = o.store_id
          AND m.ingredient_id = o.ingredient_id
          AND o.observed_days > 0

          AND m.created_at >= (
              o.observed_from::timestamp
              AT TIME ZONE o.tz
          )

          AND m.created_at < (
              o.today::timestamp
              AT TIME ZONE o.tz
          )

          ` + inventoryAnalysisMovementFilterSQL + `
    ) a ON TRUE
),

rates AS (
    SELECT
        u.*,

        total_outflow_quantity
            / NULLIF(observed_days, 0)
            AS average_daily_outflow,

        CASE
            WHEN observed_days > 0 THEN
                ROUND(
                    waste_quantity
                    / NULLIF(total_outflow_quantity, 0)
                    * 100,
                    2
                )
        END AS waste_rate

    FROM usage_stats u
),

calculated AS (
    SELECT
        r.*,

        CASE
            WHEN is_tracking
             AND observed_days >= 7
             AND average_daily_outflow > 0
            THEN ROUND(
                GREATEST(current_quantity, 0)
                    / average_daily_outflow,
                2
            )
        END AS remaining_days,

        CASE
            WHEN is_tracking
             AND is_active
             AND observed_days >= 7
            THEN ROUND(
                CEIL(
                    GREATEST(
                        GREATEST(
                            minimum_stock_quantity,
                            safety_stock_quantity
                            + average_daily_outflow * cover_days
                        )
                        - current_quantity,
                        0
                    ) * 1000
                ) / 1000,
                3
            )
        END AS recommended_quantity,

        CASE
            WHEN is_tracking
             AND current_quantity >= 0
             AND standard_unit_cost IS NOT NULL
            THEN ROUND(
                current_quantity * standard_unit_cost,
                2
            )
        END AS valuation_amount

    FROM rates r
),

result_rows AS (
    SELECT
        ingredient_id,
        ingredient_code,
        ingredient_name,
        is_active,
        unit,
        is_tracking,
        stock_status,

        current_quantity::text
            AS current_quantity,

        minimum_stock_quantity::text
            AS minimum_stock_quantity,

        safety_stock_quantity::text
            AS safety_stock_quantity,

        standard_unit_cost::text
            AS standard_unit_cost,

        observed_days,

        CASE WHEN observed_days > 0
            THEN sale_quantity::text
        END AS sale_quantity,

        CASE WHEN observed_days > 0
            THEN manual_issue_quantity::text
        END AS manual_issue_quantity,

        CASE WHEN observed_days > 0
            THEN waste_quantity::text
        END AS waste_quantity,

        CASE WHEN observed_days > 0
            THEN total_outflow_quantity::text
        END AS total_outflow_quantity,

        waste_rate::text AS waste_rate,

        ROUND(average_daily_outflow, 9)::text
            AS average_daily_outflow,

        remaining_days::text AS remaining_days,

        recommended_quantity::text
            AS recommended_quantity,

        valuation_amount::text
            AS valuation_amount

    FROM calculated
),

sync_alerts AS (
    SELECT
        a.sale_id,
        s.sale_number,
        a.sync_status,
        a.applied_movement_count,
        a.uninitialized_ingredient_count,
        a.before_tracking_ingredient_count,
        a.missing_snapshot_item_count,
        a.skipped_ingredients,
        a.processed_at

    FROM sale_inventory_sync a

    INNER JOIN sales s
        ON s.store_id = a.store_id
       AND s.id = a.sale_id

    CROSS JOIN period p

    WHERE a.store_id = $1
      AND s.status = 'completed'
      AND a.sync_status <> 'complete'

      AND a.processed_at >= (
          p.date_from::timestamp
          AT TIME ZONE p.tz
      )
)

SELECT jsonb_build_object(
    'store_id', $1::bigint,
    'date_from', to_char(p.date_from, 'YYYY-MM-DD'),
    'date_to', to_char(p.today - 1, 'YYYY-MM-DD'),
    'days', $4::integer,
    'cover_days', p.cover_days,

    'summary', (
        SELECT jsonb_build_object(
            'ingredient_count', COUNT(*),

            'tracked_count',
                COUNT(*) FILTER (
                    WHERE is_tracking
                ),

            'low_stock_count',
                COUNT(*) FILTER (
                    WHERE stock_status = 'low'
                ),

            'negative_stock_count',
                COUNT(*) FILTER (
                    WHERE stock_status = 'negative'
                ),

            'uninitialized_count',
                COUNT(*) FILTER (
                    WHERE NOT is_tracking
                ),

            'valuation_amount',
                SUM(valuation_amount)::text,

            'valuation_unavailable_count',
                COUNT(*) FILTER (
                    WHERE valuation_amount IS NULL
                )
        )
        FROM calculated
    ),

    'items', COALESCE((
        SELECT jsonb_agg(
            to_jsonb(r)

            ORDER BY
                CASE r.stock_status
                    WHEN 'negative' THEN 1
                    WHEN 'low' THEN 2
                    WHEN 'uninitialized' THEN 3
                    ELSE 4
                END,
                r.ingredient_code,
                r.ingredient_id
        )
        FROM result_rows r
    ), '[]'::jsonb),

    'sync_alert_count', (
        SELECT COUNT(*)
        FROM sync_alerts
    ),

    'sync_alerts', COALESCE((
        SELECT jsonb_agg(
            to_jsonb(a)
            ORDER BY a.processed_at DESC, a.sale_id DESC
        )
        FROM (
            SELECT *
            FROM sync_alerts
            ORDER BY processed_at DESC, sale_id DESC
            LIMIT 30
        ) a
    ), '[]'::jsonb)
)

FROM period p
`

// 食材別の日次在庫推移
//
// $1: store_id
// $2: 店舗の現在日付
// $3: タイムゾーン
// $4: 分析日数
// $5: ingredient_id
const inventoryAnalysisDailySQL = `
WITH period AS (
    SELECT
        $2::text::date AS today,
        ($2::text::date - $4::integer) AS date_from,
        $3::text AS tz
),

target AS (
    SELECT
        v.store_id,
        v.ingredient_id,
        v.ingredient_name,
        v.unit,
        v.tracking_started_at

    FROM v_inventory_levels v

    WHERE v.store_id = $1
      AND v.ingredient_id = $5
),

dates AS (
    SELECT
        p.date_from + g.n AS day

    FROM period p

    CROSS JOIN generate_series(
        0,
        $4::integer - 1
    ) AS g(n)
),

daily AS (
    SELECT
        d.day,

        (
            t.tracking_started_at IS NOT NULL
            AND d.day >= (
                t.tracking_started_at
                AT TIME ZONE p.tz
            )::date + 1
        ) AS is_observed,

        (
            SELECT m.quantity_after

            FROM inventory_movements m

            WHERE m.store_id = t.store_id
              AND m.ingredient_id = t.ingredient_id

              AND m.created_at < (
                  (d.day + 1)::timestamp
                  AT TIME ZONE p.tz
              )

            ORDER BY m.sequence_no DESC

            LIMIT 1
        ) AS closing_quantity,

        a.sale_quantity,
        a.manual_issue_quantity,
        a.waste_quantity

    FROM dates d

    CROSS JOIN target t
    CROSS JOIN period p

    LEFT JOIN LATERAL (
        SELECT
            ` + inventoryAnalysisOutflowSQL + `

        FROM inventory_movements m

        WHERE m.store_id = t.store_id
          AND m.ingredient_id = t.ingredient_id

          AND m.created_at >= (
              d.day::timestamp
              AT TIME ZONE p.tz
          )

          AND m.created_at < (
              (d.day + 1)::timestamp
              AT TIME ZONE p.tz
          )

          ` + inventoryAnalysisMovementFilterSQL + `
    ) a ON TRUE
)

SELECT jsonb_build_object(
    'store_id', t.store_id,
    'ingredient_id', t.ingredient_id,
    'ingredient_name', t.ingredient_name,
    'unit', t.unit,

    'date_from',
        to_char(p.date_from, 'YYYY-MM-DD'),

    'date_to',
        to_char(p.today - 1, 'YYYY-MM-DD'),

    'items', COALESCE((
        SELECT jsonb_agg(
            jsonb_build_object(
                'date', to_char(day, 'YYYY-MM-DD'),
                'is_observed', is_observed,

                'closing_quantity',
                    closing_quantity::text,

                'sale_quantity',
                    CASE WHEN is_observed
                         THEN sale_quantity::text
                    END,

                'manual_issue_quantity',
                    CASE WHEN is_observed
                         THEN manual_issue_quantity::text
                    END,

                'waste_quantity',
                    CASE WHEN is_observed
                         THEN waste_quantity::text
                    END
            )
            ORDER BY day
        )
        FROM daily
    ), '[]'::jsonb)
)

FROM target t
CROSS JOIN period p
`

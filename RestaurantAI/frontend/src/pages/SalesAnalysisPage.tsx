import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import {
  ChartNoAxesCombined,
  Download,
  CalendarDays,
  RefreshCw,
  AlertTriangle,
} from 'lucide-react'

import { api } from '../api/client'
import { useStore } from '../contexts/StoreContext'

import {
  formatSalesMoney,
  formatSalesNumber,
  formatSalesRate,
  todayAtStore,
} from '../features/sales/salesUtils'

import {
  buildMonthlySales,
  getReportRange,
  getSalesShare,
  sortProductsBySales,
  validateReportRange,
} from '../features/sales/salesReportUtils'

import type {
  ReportRange,
  ReportPreset,
  SalesReportData,
  SalesByDayItem,
  SalesByProductItem,
  SalesByHourItem,
  SaleTotals,
} from '../features/sales/salesReportUtils'

import './SalesAnalysisPage.css'

type ChartPoint = {
  label: string
  amount: string
}

type ReportChartProps = {
  points: ChartPoint[]
  kind: 'line' | 'bar'
  label: string
}

type AnalysisContentProps = {
  storeId: number
  storeName: string
  timezone: string
}

function getErrorMessage(
  error: unknown,
): string {
  if (error instanceof Error) {
    return error.message
  }

  if (typeof error === 'string') {
    return error
  }

  if (
    error &&
    typeof error === 'object' &&
    'error' in error &&
    typeof error.error === 'string'
  ) {
    return error.error
  }

  return 'データの取得に失敗しました。'
}

function readResult<T>(
  result: {
    data?: T
    error?: unknown
  },
  label: string,
): T {
  if (
    result.error !== undefined ||
    result.data == null
  ) {
    throw new Error(
      `${label}: ${getErrorMessage(result.error)}`,
    )
  }

  return result.data
}

function readRows<T>(
  value: T[] | { items: T[] },
): T[] {
  return Array.isArray(value)
    ? value
    : value.items
}

function number(value: number): string {
  return formatSalesNumber(value, 0)
}

function money(
  value: string | null,
): string {
  return value === null
    ? '未確定'
    : formatSalesMoney(value)
}

function rate(
  value: string | null,
): string {
  return value === null
    ? '—'
    : formatSalesRate(value)
}

function MetricCard({
  label,
  value,
  description,
  highlight = false,
}: {
  label: string
  value: string
  description?: string
  highlight?: boolean
}) {
  return (
    <div
      className={
        `sa-metric ${
          highlight
            ? 'sa-metric-highlight'
            : ''
        }`
      }
    >
      <div className="sa-metric-label">
        {label}
      </div>

      <div className="sa-metric-value">
        {value}
      </div>

      {description && (
        <div className="sa-metric-description">
          {description}
        </div>
      )}
    </div>
  )
}

function CostValue({
  totals,
}: {
  totals: SaleTotals
}) {
  if (
    totals.is_cost_complete &&
    totals.food_cost_amount !== null
  ) {
    return (
      <>
        {formatSalesMoney(
          totals.food_cost_amount,
        )}
      </>
    )
  }

  return (
    <div>
      <span className="sa-warning-text">
        未確定
      </span>

      <small className="sa-known-cost">
        判明分：
        {formatSalesMoney(
          totals.known_food_cost_amount,
        )}
      </small>
    </div>
  )
}

function ReportChart({
  points,
  kind,
  label,
}: ReportChartProps) {
  if (points.length === 0) {
    return (
      <div className="sa-empty">
        集計データがありません。
      </div>
    )
  }

  const width = 840
  const height = 250

  const left = 86
  const right = 22
  const top = 20
  const bottom = 36

  const plotWidth =
    width - left - right

  const plotHeight =
    height - top - bottom

  // Numberはグラフの描画にのみ使用する。
  // 金額の集計には使用しない。
  const values = points.map((point) => {
    const value = Number(point.amount)

    return Number.isFinite(value)
      ? Math.max(0, value)
      : 0
  })

  const maximum = Math.max(
    100,
    ...values,
  )

  const chartMax =
    Math.ceil(maximum / 4) * 4

  const step =
    plotWidth / points.length

  const x = (index: number) =>
    left + step * (index + 0.5)

  const y = (value: number) =>
    top +
    plotHeight -
    (value / chartMax) * plotHeight

  const baseline = y(0)

  const linePoints = values
    .map((value, index) =>
      `${x(index)},${y(value)}`,
    )
    .join(' ')

  const labelIndexes = [
    ...new Set(
      [
        0,
        0.25,
        0.5,
        0.75,
        1,
      ].map((ratio) =>
        Math.round(
          (points.length - 1) * ratio,
        ),
      ),
    ),
  ]

  const currencyFormatter =
    new Intl.NumberFormat('ja-JP', {
      style: 'currency',
      currency: 'JPY',
      notation: 'compact',
      maximumFractionDigits: 1,
    })

  return (
    <div className="sa-chart-scroll">
      <svg
        className="sa-chart"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={label}
      >
        {[0, 1, 2, 3, 4].map((index) => {
          const value =
            chartMax * index / 4

          const position = y(value)

          return (
            <g key={index}>
              <line
                x1={left}
                x2={width - right}
                y1={position}
                y2={position}
                className="sa-chart-grid"
              />

              <text
                x={left - 12}
                y={position + 4}
                textAnchor="end"
                className="sa-chart-label"
              >
                {currencyFormatter.format(
                  value,
                )}
              </text>
            </g>
          )
        })}

        {kind === 'bar' ? (
          values.map((value, index) => {
            const barWidth = Math.min(
              34,
              step * 0.72,
            )

            return (
              <rect
                key={index}
                x={x(index) - barWidth / 2}
                y={y(value)}
                width={barWidth}
                height={baseline - y(value)}
                rx={3}
                className="sa-chart-bar"
              >
                <title>
                  {points[index].label}
                  {' : '}
                  {formatSalesMoney(
                    points[index].amount,
                  )}
                </title>
              </rect>
            )
          })
        ) : (
          <>
            <polyline
              points={linePoints}
              className="sa-chart-line"
            />

            {points.length <= 31 &&
              values.map((value, index) => (
                <circle
                  key={index}
                  cx={x(index)}
                  cy={y(value)}
                  r={3}
                  className="sa-chart-dot"
                >
                  <title>
                    {points[index].label}
                    {' : '}
                    {formatSalesMoney(
                      points[index].amount,
                    )}
                  </title>
                </circle>
              ))}
          </>
        )}

        {labelIndexes.map((index) => (
          <text
            key={index}
            x={x(index)}
            y={height - 12}
            textAnchor="middle"
            className="sa-chart-label"
          >
            {points[index].label}
          </text>
        ))}
      </svg>
    </div>
  )
}

function ReportContents({
  data,
}: {
  data: SalesReportData
}) {
  const { summary } = data
  const totals = summary.totals

  const days = useMemo(
    () => [...data.days].sort(
      (a, b) =>
        a.business_date.localeCompare(
          b.business_date,
        ),
    ),
    [data.days],
  )

  const months = useMemo(
    () => buildMonthlySales(days),
    [days],
  )

  const products = useMemo(
    () => sortProductsBySales(
      data.products,
    ),
    [data.products],
  )

  const hours = useMemo(
    () => [...data.hours].sort(
      (a, b) => a.hour - b.hour,
    ),
    [data.hours],
  )

  const unknownCustomers =
    summary.unknown_customer_sale_count

  return (
    <>
      {!totals.is_cost_complete && (
        <div className="sa-notice sa-notice-warning">
          <AlertTriangle size={20} />

          <div>
            <strong>
              原価未確定の売上があります
            </strong>

            <p>
              対象明細：
              {totals.unknown_cost_item_count}
              件。正確な原価率と食材原価差引額は、
              すべての対象売上の原価が
              確定してから評価してください。
            </p>
          </div>
        </div>
      )}

      {unknownCustomers > 0 && (
        <div className="sa-notice sa-notice-warning">
          <AlertTriangle size={20} />

          <div>
            客数未登録の会計が
            {unknownCustomers}件あります。
            来店客数は確認できた人数のみを表示し、
            客単価は未確定として扱います。
          </div>
        </div>
      )}

      <div className="sa-metrics">
        <MetricCard
          label="売上高"
          value={formatSalesMoney(
            totals.net_amount,
          )}
          description="値引後売上高"
          highlight
        />

        <MetricCard
          label="食材原価"
          value={money(
            totals.food_cost_amount,
          )}
          description={
            totals.is_cost_complete
              ? '売上登録時の原価'
              : `判明分 ${formatSalesMoney(
                  totals.known_food_cost_amount,
                )}`
          }
        />

        <MetricCard
          label="食材原価差引額"
          value={money(
            totals.food_cost_margin,
          )}
          description="売上高 − 食材原価"
          highlight
        />

        <MetricCard
          label="食材原価率"
          value={rate(
            totals.food_cost_rate,
          )}
          description="食材原価 ÷ 売上高"
        />

        <MetricCard
          label="会計件数"
          value={
            `${number(summary.sale_count)} 件`
          }
        />

        <MetricCard
          label="来店客数"
          value={
            `${number(summary.customer_count)} 人`
          }
          description="登録済み客数の合計"
        />

        <MetricCard
          label="平均会計額"
          value={
            summary.average_sale_amount
              === null
              ? '—'
              : formatSalesMoney(
                  summary.average_sale_amount,
                )
          }
        />

        <MetricCard
          label="客単価"
          value={
            unknownCustomers > 0 ||
            summary.average_customer_amount
              === null
              ? '—'
              : formatSalesMoney(
                  summary.average_customer_amount,
                )
          }
        />
      </div>

      {/* 日別売上 */}

      <section className="sa-panel">
        <div className="sa-panel-heading">
          <h2>日別売上推移</h2>
          <p>日ごとの値引後売上高</p>
        </div>

        <ReportChart
          kind="line"
          label="日別売上推移"
          points={days.map((day) => ({
            label:
              day.business_date.slice(5),
            amount:
              day.totals.net_amount,
          }))}
        />

        <details className="sa-details">
          <summary>
            日別集計の詳細を表示
          </summary>

          <div className="sa-table-scroll">
            <table className="sa-table">
              <thead>
                <tr>
                  <th>日付</th>
                  <th>会計件数</th>
                  <th>客数</th>
                  <th>売上高</th>
                  <th>食材原価</th>
                  <th>原価差引額</th>
                  <th>原価率</th>
                </tr>
              </thead>

              <tbody>
                {days.map((day) => (
                  <tr key={day.business_date}>
                    <td>
                      {day.business_date}
                    </td>

                    <td>
                      {number(day.sale_count)}
                    </td>

                    <td>
                      {number(day.customer_count)}
                    </td>

                    <td>
                      {formatSalesMoney(
                        day.totals.net_amount,
                      )}
                    </td>

                    <td>
                      <CostValue
                        totals={day.totals}
                      />
                    </td>

                    <td>
                      {money(
                        day.totals.food_cost_margin,
                      )}
                    </td>

                    <td>
                      {rate(
                        day.totals.food_cost_rate,
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>

      {/* 月別売上 */}

      <section className="sa-panel">
        <div className="sa-panel-heading">
          <h2>月別売上推移</h2>

          <p>
            指定した集計期間内の月別集計
          </p>
        </div>

        <ReportChart
          kind="bar"
          label="月別売上推移"
          points={months.map((month) => ({
            label: month.month,
            amount: month.netAmount,
          }))}
        />

        <div className="sa-table-scroll">
          <table className="sa-table">
            <thead>
              <tr>
                <th>年月</th>
                <th>会計件数</th>
                <th>客数</th>
                <th>売上高</th>
                <th>食材原価</th>
                <th>原価差引額</th>
                <th>原価率</th>
              </tr>
            </thead>

            <tbody>
              {months.map((month) => (
                <tr key={month.month}>
                  <td>{month.month}</td>

                  <td>
                    {number(month.saleCount)}
                  </td>

                  <td>
                    {number(month.customerCount)}
                  </td>

                  <td>
                    {formatSalesMoney(
                      month.netAmount,
                    )}
                  </td>

                  <td>
                    {money(month.foodCostAmount)}

                    {!month.isCostComplete && (
                      <small className="sa-known-cost">
                        判明分：
                        {formatSalesMoney(
                          month.knownFoodCostAmount,
                        )}
                      </small>
                    )}
                  </td>

                  <td>
                    {money(month.foodCostMargin)}
                  </td>

                  <td>
                    {rate(month.foodCostRate)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 商品別売上 */}

      <section className="sa-panel">
        <div className="sa-panel-heading">
          <h2>商品別売上ランキング</h2>

          <p>
            売上高の上位10商品と売上構成比
          </p>
        </div>

        {products.length === 0 ? (
          <div className="sa-empty">
            商品別売上データがありません。
          </div>
        ) : (
          <>
            <div className="sa-ranking">
              {products
                .slice(0, 10)
                .map((product, index) => {
                  const share = getSalesShare(
                    product.totals.net_amount,
                    totals.net_amount,
                  )

                  return (
                    <div
                      key={product.product_id}
                      className="sa-ranking-item"
                    >
                      <div className="sa-ranking-heading">
                        <span className="sa-ranking-name">
                          {index + 1}.
                          {' '}
                          {product.product_name}
                        </span>

                        <strong>
                          {formatSalesMoney(
                            product.totals.net_amount,
                          )}
                        </strong>
                      </div>

                      <div className="sa-ranking-track">
                        <div
                          className="sa-ranking-fill"
                          style={{
                            width: `${share}%`,
                          }}
                        />
                      </div>

                      <div className="sa-ranking-description">
                        売上構成比
                        {' '}
                        {share.toFixed(1)}%
                      </div>
                    </div>
                  )
                })}
            </div>

            <details className="sa-details">
              <summary>
                全商品の集計詳細を表示
              </summary>

              <div className="sa-table-scroll">
                <table className="sa-table">
                  <thead>
                    <tr>
                      <th>商品コード</th>
                      <th>商品名</th>
                      <th>販売数</th>
                      <th>売上高</th>
                      <th>食材原価</th>
                      <th>原価差引額</th>
                      <th>原価率</th>
                    </tr>
                  </thead>

                  <tbody>
                    {products.map((product) => (
                      <tr key={product.product_id}>
                        <td>
                          {product.product_code}
                        </td>

                        <td>
                          {product.product_name}
                        </td>

                        <td>
                          {formatSalesNumber(
                            product.totals.total_quantity,
                            0,
                          )}
                        </td>

                        <td>
                          {formatSalesMoney(
                            product.totals.net_amount,
                          )}
                        </td>

                        <td>
                          <CostValue
                            totals={product.totals}
                          />
                        </td>

                        <td>
                          {money(
                            product.totals.food_cost_margin,
                          )}
                        </td>

                        <td>
                          {rate(
                            product.totals.food_cost_rate,
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        )}
      </section>

      {/* 時間帯別売上 */}

      <section className="sa-panel">
        <div className="sa-panel-heading">
          <h2>時間帯別売上</h2>

          <p>
            店舗の現地時間に基づく
            0時から23時までの集計
          </p>
        </div>

        <ReportChart
          kind="bar"
          label="時間帯別売上"
          points={hours.map((hour) => ({
            label: `${hour.hour}時`,
            amount: hour.totals.net_amount,
          }))}
        />

        <details className="sa-details">
          <summary>
            時間帯別の集計詳細を表示
          </summary>

          <div className="sa-table-scroll">
            <table className="sa-table">
              <thead>
                <tr>
                  <th>時間帯</th>
                  <th>会計件数</th>
                  <th>客数</th>
                  <th>売上高</th>
                  <th>食材原価</th>
                  <th>原価差引額</th>
                  <th>原価率</th>
                </tr>
              </thead>

              <tbody>
                {hours.map((hour) => (
                  <tr key={hour.hour}>
                    <td>
                      {String(hour.hour)
                        .padStart(2, '0')}
                      :00〜
                    </td>

                    <td>
                      {number(hour.sale_count)}
                    </td>

                    <td>
                      {number(hour.customer_count)}
                    </td>

                    <td>
                      {formatSalesMoney(
                        hour.totals.net_amount,
                      )}
                    </td>

                    <td>
                      <CostValue
                        totals={hour.totals}
                      />
                    </td>

                    <td>
                      {money(
                        hour.totals.food_cost_margin,
                      )}
                    </td>

                    <td>
                      {rate(
                        hour.totals.food_cost_rate,
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>

      <p className="sa-footnote">
        取消済みの売上は集計対象外です。
        食材原価差引額には人件費や家賃などの
        経費は含まれていません。
        売上0円の日は休業日または
        売上未登録日の可能性があります。
      </p>
    </>
  )
}

function SalesAnalysisContent({
  storeId,
  storeName,
  timezone,
}: AnalysisContentProps) {
  const today = todayAtStore(timezone)

  const [draft, setDraft] =
    useState<ReportRange>(
      () => getReportRange(
        'thisMonth',
        today,
      ),
    )

  const [range, setRange] =
    useState<ReportRange>(draft)

  const [report, setReport] =
    useState<{
      range: ReportRange
      data: SalesReportData
    } | null>(null)

  const [loadError, setLoadError] =
    useState<{
      range: ReportRange
      message: string
    } | null>(null)

  const [validationError, setValidationError] =
    useState('')

  const [exportError, setExportError] =
    useState('')

  const [exporting, setExporting] =
    useState(false)

  const exportRequest =
    useRef<AbortController | null>(null)

  const data =
    report?.range === range
      ? report.data
      : null

  const error =
    loadError?.range === range
      ? loadError.message
      : ''

  const loading =
    data === null && !error

  useEffect(() => {
    const controller =
      new AbortController()

    async function loadReport() {
      setLoadError(null)

      const query = {
        store_id: storeId,
        date_from: range.from,
        date_to: range.to,
      }

      const options = {
        params: { query },
        signal: controller.signal,
      }

      try {
        const [
          summaryResponse,
          daysResponse,
          productsResponse,
          hoursResponse,
        ] = await Promise.all([
          api.GET(
            '/api/sales/summary',
            options,
          ),

          api.GET(
            '/api/sales/by-day',
            options,
          ),

          api.GET(
            '/api/sales/by-product',
            options,
          ),

          api.GET(
            '/api/sales/by-hour',
            options,
          ),
        ])

        if (controller.signal.aborted) {
          return
        }

        const summary = readResult(
          summaryResponse,
          '売上サマリー',
        )

        const days =
          readRows<SalesByDayItem>(
            readResult(
              daysResponse,
              '日別集計',
            ),
          )

        const products =
          readRows<SalesByProductItem>(
            readResult(
              productsResponse,
              '商品別集計',
            ),
          )

        const hours =
          readRows<SalesByHourItem>(
            readResult(
              hoursResponse,
              '時間帯別集計',
            ),
          )

        setReport({
          range,
          data: {
            summary,
            days,
            products,
            hours,
          },
        })
      } catch (error) {
        if (!controller.signal.aborted) {
          setLoadError({
            range,
            message: getErrorMessage(error),
          })
        }
      }
    }

    void loadReport()

    return () => {
      controller.abort()
    }
  }, [storeId, range])

  useEffect(() => {
    return () => {
      exportRequest.current?.abort()
    }
  }, [])

  function applyRange(
    next: ReportRange,
  ) {
    const message =
      validateReportRange(next)

    if (message) {
      setValidationError(message)
      return
    }

    setValidationError('')
    setExportError('')
    setRange({ ...next })
  }

  function applyPreset(
    preset: ReportPreset,
  ) {
    const next = getReportRange(
      preset,
      todayAtStore(timezone),
    )

    setDraft(next)
    applyRange(next)
  }

  async function exportCsv() {
    if (exportRequest.current) {
      return
    }

    const controller =
      new AbortController()

    exportRequest.current = controller

    setExporting(true)
    setExportError('')

    try {
      const query = new URLSearchParams({
        store_id: String(storeId),
        date_from: range.from,
        date_to: range.to,
      })

      const response = await fetch(
        `/api/sales/export?${query.toString()}`,
        {
          signal: controller.signal,
        },
      )

      if (!response.ok) {
        throw new Error(
          `CSV出力に失敗しました。HTTP ${response.status}`,
        )
      }

      const contentType =
        response.headers.get('content-type') ?? ''

      if (!contentType.includes('text/csv')) {
        throw new Error(
          'CSV形式のレスポンスが返されませんでした。',
        )
      }

      const blob = await response.blob()

      if (controller.signal.aborted) {
        return
      }

      const url = URL.createObjectURL(blob)

      const anchor =
        document.createElement('a')

      anchor.href = url

      anchor.download =
        `sales_store_${storeId}_${range.from}_${range.to}.csv`

      document.body.appendChild(anchor)

      anchor.click()
      anchor.remove()

      window.setTimeout(() => {
        URL.revokeObjectURL(url)
      }, 1000)
    } catch (error) {
      if (!controller.signal.aborted) {
        setExportError(
          getErrorMessage(error),
        )
      }
    } finally {
      if (
        exportRequest.current === controller
      ) {
        exportRequest.current = null
      }

      if (!controller.signal.aborted) {
        setExporting(false)
      }
    }
  }

  return (
    <div className="sales-analysis-page">
      <header className="sa-page-header">
        <div>
          <div className="sa-page-title">
            <ChartNoAxesCombined size={28} />
            <h1>売上分析</h1>
          </div>

          <p>
            {storeName} の売上・原価分析
          </p>
        </div>

        <button
          type="button"
          className="sa-button sa-button-primary"
          disabled={loading || !data || exporting}
          onClick={() => void exportCsv()}
        >
          <Download size={18} />

          {exporting
            ? '出力中...'
            : 'CSV出力'}
        </button>
      </header>

      <section className="sa-panel">
        <div className="sa-filter-heading">
          <CalendarDays size={20} />
          <h2>集計期間</h2>
        </div>

        <div className="sa-presets">
          <button
            type="button"
            className="sa-button"
            onClick={() => applyPreset('today')}
          >
            今日
          </button>

          <button
            type="button"
            className="sa-button"
            onClick={() => applyPreset('thisMonth')}
          >
            今月
          </button>

          <button
            type="button"
            className="sa-button"
            onClick={() => applyPreset('lastMonth')}
          >
            先月
          </button>

          <button
            type="button"
            className="sa-button"
            onClick={() => applyPreset('last30Days')}
          >
            直近30日
          </button>
        </div>

        <form
          className="sa-filters"
          onSubmit={(event) => {
            event.preventDefault()
            applyRange(draft)
          }}
        >
          <label>
            開始日

            <input
              type="date"
              required
              value={draft.from}
              onChange={(event) =>
                setDraft((previous) => ({
                  ...previous,
                  from: event.target.value,
                }))
              }
            />
          </label>

          <label>
            終了日

            <input
              type="date"
              required
              value={draft.to}
              onChange={(event) =>
                setDraft((previous) => ({
                  ...previous,
                  to: event.target.value,
                }))
              }
            />
          </label>

          <button
            type="submit"
            className="sa-button sa-button-primary"
          >
            集計する
          </button>

          <button
            type="button"
            className="sa-button"
            onClick={() => applyRange(range)}
          >
            <RefreshCw size={16} />
            再取得
          </button>
        </form>

        {validationError && (
          <div
            className="sa-error"
            role="alert"
          >
            {validationError}
          </div>
        )}

        <p className="sa-applied-range">
          集計対象：
          {range.from}
          {' 〜 '}
          {range.to}
        </p>
      </section>

      {exportError && (
        <div
          className="sa-error"
          role="alert"
        >
          {exportError}
        </div>
      )}

      {loading && (
        <div
          className="sa-loading"
          role="status"
        >
          売上データを集計しています...
        </div>
      )}

      {error && (
        <div
          className="sa-error"
          role="alert"
        >
          {error}
        </div>
      )}

      {data && (
        <ReportContents data={data} />
      )}
    </div>
  )
}

export default function SalesAnalysisPage() {
  const {
    storeId,
    selectedStore,
    loading,
    error,
  } = useStore()

  if (loading) {
    return (
      <div className="sa-loading">
        店舗情報を取得しています...
      </div>
    )
  }

  if (error) {
    return (
      <div className="sa-error">
        {getErrorMessage(error)}
      </div>
    )
  }

  if (!storeId) {
    return (
      <div className="sa-empty">
        店舗を選択してください。
      </div>
    )
  }

  return (
    <SalesAnalysisContent
      key={storeId}
      storeId={storeId}
      storeName={
        selectedStore?.name ??
        `店舗 ${storeId}`
      }
      timezone={
        selectedStore?.timezone ??
        'Asia/Tokyo'
      }
    />
  )
}
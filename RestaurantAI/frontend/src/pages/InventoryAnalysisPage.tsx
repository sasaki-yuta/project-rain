import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ChartColumnIncreasing,
  RefreshCw,
  AlertTriangle,
  Wallet,
  Package,
  PackageMinus,
} from 'lucide-react'

import Decimal from 'decimal.js'

import { api } from '../api/client'
import type { components } from '../api/schema'
import { useStore } from '../contexts/StoreContext'

import './InventoryAnalysisPage.css'

type Analysis =
  components['schemas']['InventoryAnalysisResponse']

type AnalysisItem =
  components['schemas']['InventoryAnalysisItem']

type DailyAnalysis =
  components['schemas']['InventoryAnalysisDailyResponse']

type AnalysisDay =
  components['schemas']['InventoryAnalysisDay']

const D = Decimal.clone({
  precision: 50,
})

const statusLabels: Record<string, string> = {
  normal: '正常',
  low: '在庫不足',
  negative: 'マイナス在庫',
  uninitialized: '未初期化',
}

const skipReasonLabels: Record<string, string> = {
  not_initialized: '在庫未初期化',
  before_tracking_start: '在庫管理開始前',
}

// 小数表示
function formatNumber(
  value: string | null | undefined,
  digits = 3,
) {
  if (value == null) {
    return '—'
  }

  const formatted = new D(value).toFixed(digits)

  const [integer, fraction] = formatted.split('.')

  const grouped = integer.replace(
    /\B(?=(\d{3})+(?!\d))/g,
    ',',
  )

  const decimals = fraction?.replace(/0+$/, '')

  return decimals
    ? `${grouped}.${decimals}`
    : grouped
}

// 数量表示
function formatQuantity(
  value: string | null,
  unit: string,
) {
  if (value == null) {
    return '—'
  }

  return `${formatNumber(value)} ${unit}`
}

// 金額表示
function formatMoney(value: string | null) {
  if (value == null) {
    return '—'
  }

  return `¥${formatNumber(value, 2)}`
}

function isPositive(value: string | null) {
  return value != null && new D(value).gt(0)
}

// 日別の総出庫量
function getDailyOutflow(
  day: AnalysisDay,
): string | null {
  if (!day.is_observed) {
    return null
  }

  return new D(day.sale_quantity ?? '0')
    .plus(day.manual_issue_quantity ?? '0')
    .plus(day.waste_quantity ?? '0')
    .toFixed()
}

// グラフ表示用の割合
function getBarWidth(
  value: string | null,
  maximum: number,
) {
  if (value == null || maximum <= 0) {
    return 0
  }

  return Math.min(
    Math.abs(Number(value)) / maximum * 100,
    100,
  )
}

// 日別在庫分析コンポーネント
function DailyInventoryChart({
  data,
}: {
  data: DailyAnalysis
}) {
  const maxStock = Math.max(
    1,
    ...data.items.map(item =>
      Math.abs(Number(item.closing_quantity ?? 0)),
    ),
  )

  const maxOutflow = Math.max(
    1,
    ...data.items.map(item =>
      Number(getDailyOutflow(item) ?? 0),
    ),
  )

  return (
    <section className="ia-panel">
      <h2>
        {data.ingredient_name}の日次分析
      </h2>

      <p className="ia-muted">
        {data.date_from} ～ {data.date_to}
        {' / '}
        単位：{data.unit}
      </p>

      <div className="ia-table-scroll">
        <table className="ia-table">
          <thead>
            <tr>
              <th>日付</th>
              <th>日末在庫</th>
              <th>総出庫量</th>
              <th>売上消費量</th>
              <th>手動出庫量</th>
              <th>廃棄量</th>
            </tr>
          </thead>

          <tbody>
            {data.items.map(day => {
              const outflow = getDailyOutflow(day)

              const negative =
                day.closing_quantity != null &&
                new D(day.closing_quantity).lt(0)

              return (
                <tr key={day.date}>
                  <td>
                    {day.date}

                    {!day.is_observed && (
                      <small className="ia-muted">
                        観測対象外
                      </small>
                    )}
                  </td>

                  <td className="ia-chart-cell">
                    <span>
                      {formatNumber(
                        day.closing_quantity,
                      )}
                    </span>

                    <div className="ia-bar-track">
                      <div
                        className={
                          negative
                            ? 'ia-bar ia-bar-danger'
                            : 'ia-bar'
                        }
                        style={{
                          width:
                            `${getBarWidth(
                              day.closing_quantity,
                              maxStock,
                            )}%`,
                        }}
                      />
                    </div>
                  </td>

                  <td className="ia-chart-cell">
                    <span>
                      {formatNumber(outflow)}
                    </span>

                    <div className="ia-bar-track">
                      <div
                        className="ia-bar ia-bar-outflow"
                        style={{
                          width:
                            `${getBarWidth(
                              outflow,
                              maxOutflow,
                            )}%`,
                        }}
                      />
                    </div>
                  </td>

                  <td>
                    {formatNumber(day.sale_quantity)}
                  </td>

                  <td>
                    {formatNumber(
                      day.manual_issue_quantity,
                    )}
                  </td>

                  <td>
                    {formatNumber(day.waste_quantity)}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

// 店舗別在庫分析画面
function StoreInventoryAnalysis({
  storeId,
  storeName,
}: {
  storeId: number
  storeName: string
}) {
  const [days, setDays] = useState(30)

  const [coverDays, setCoverDays] = useState(7)

  const [activeOnly, setActiveOnly] = useState(false)

  const [search, setSearch] = useState('')

  const [filter, setFilter] = useState('all')

  const [refresh, setRefresh] = useState(0)

  const [data, setData] =
    useState<Analysis | null>(null)

  const [loading, setLoading] = useState(true)

  const [error, setError] = useState('')

  const [selectedId, setSelectedId] =
    useState<number | null>(null)

  const [dailyData, setDailyData] =
    useState<DailyAnalysis | null>(null)

  const [dailyLoading, setDailyLoading] =
    useState(false)

  const [dailyError, setDailyError] =
    useState('')

  // 在庫分析取得
  useEffect(() => {
    const controller = new AbortController()

    setLoading(true)
    setError('')
    setData(null)

    async function loadAnalysis() {
      try {
        const result = await api.GET(
          '/api/inventory/analysis',
          {
            params: {
              query: {
                store_id: storeId,
                days,
                cover_days: coverDays,
                active_only: activeOnly,
              },
            },
            signal: controller.signal,
          },
        )

        if (!result.response.ok || !result.data) {
          throw new Error(
            result.error?.error ??
            '在庫分析の取得に失敗しました。',
          )
        }

        if (!controller.signal.aborted) {
          setData(result.data)
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : '通信エラーが発生しました。',
          )
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false)
        }
      }
    }

    void loadAnalysis()

    return () => controller.abort()
  }, [
    storeId,
    days,
    coverDays,
    activeOnly,
    refresh,
  ])

  // 食材別の在庫推移取得
  useEffect(() => {
    setDailyData(null)
    setDailyError('')

    if (selectedId == null) {
      setDailyLoading(false)
      return
    }

    const controller = new AbortController()

    setDailyLoading(true)

    async function loadDaily(ingredientId: number) {
      try {
        const result = await api.GET(
          '/api/inventory/analysis/{ingredient_id}/daily',
          {
            params: {
              path: {
                ingredient_id: ingredientId,
              },
              query: {
                store_id: storeId,
                days,
              },
            },
            signal: controller.signal,
          },
        )

        if (!result.response.ok || !result.data) {
          throw new Error(
            result.error?.error ??
            '日次分析の取得に失敗しました。',
          )
        }

        if (!controller.signal.aborted) {
          setDailyData(result.data)
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setDailyError(
            err instanceof Error
              ? err.message
              : '通信エラーが発生しました。',
          )
        }
      } finally {
        if (!controller.signal.aborted) {
          setDailyLoading(false)
        }
      }
    }

    void loadDaily(selectedId)

    return () => controller.abort()
  }, [
    storeId,
    selectedId,
    days,
    refresh,
  ])

  // 表示対象の絞り込み
  const items = (data?.items ?? []).filter(item => {
    const keyword = search.trim().toLowerCase()

    const matchesSearch =
      item.ingredient_name
        .toLowerCase()
        .includes(keyword) ||
      item.ingredient_code
        .toLowerCase()
        .includes(keyword)

    if (!matchesSearch) {
      return false
    }

    if (filter === 'recommended') {
      return isPositive(
        item.recommended_quantity,
      )
    }

    if (filter !== 'all') {
      return item.stock_status === filter
    }

    return true
  })

  function renderRecommendation(
    item: AnalysisItem,
  ) {
    if (!item.is_active) {
      return '対象外'
    }

    if (!item.is_tracking) {
      return '未初期化'
    }

    if (item.observed_days < 7) {
      return 'データ不足'
    }

    return formatQuantity(
      item.recommended_quantity,
      item.unit,
    )
  }

  return (
    <div className="inventory-analysis-page">

      <header className="ia-page-header">
        <div>
          <h1>
            <ChartColumnIncreasing />
            在庫分析
          </h1>

          <p>{storeName}</p>
        </div>

        <div className="ia-header-actions">
          <Link
            to="/inventory"
            className="ia-button"
          >
            在庫管理
          </Link>

          <button
            type="button"
            className="ia-button"
            onClick={() =>
              setRefresh(value => value + 1)
            }
            disabled={loading}
          >
            <RefreshCw size={16} />
            更新
          </button>
        </div>
      </header>

      <section className="ia-panel ia-filters">

        <label>
          分析期間

          <select
            value={days}
            onChange={event =>
              setDays(Number(event.target.value))
            }
          >
            <option value={7}>過去7日</option>
            <option value={14}>過去14日</option>
            <option value={30}>過去30日</option>
            <option value={60}>過去60日</option>
            <option value={90}>過去90日</option>
          </select>
        </label>

        <label>
          在庫確保日数

          <select
            value={coverDays}
            onChange={event =>
              setCoverDays(
                Number(event.target.value),
              )
            }
          >
            <option value={3}>3日分</option>
            <option value={7}>7日分</option>
            <option value={14}>14日分</option>
            <option value={30}>30日分</option>
          </select>
        </label>

        <label className="ia-checkbox">
          <input
            type="checkbox"
            checked={activeOnly}
            onChange={event => {
              setActiveOnly(event.target.checked)
              setSelectedId(null)
            }}
          />

          有効食材のみ
        </label>
      </section>

      {loading && (
        <p role="status">
          在庫分析データを取得しています...
        </p>
      )}

      {error && (
        <div className="ia-error" role="alert">
          {error}
        </div>
      )}

      {data && (
        <>
          <p className="ia-muted">
            分析期間：{data.date_from}
            {' ～ '}
            {data.date_to}
            {'（昨日まで）'}
          </p>

          {/* KPIカード */}
          <div className="ia-summary-grid">

            <div className="ia-summary-card">
              <span>
                <Wallet size={18} />
                在庫参考評価額
              </span>

              <strong>
                {formatMoney(
                  data.summary.valuation_amount,
                )}
              </strong>

              <small>
                評価対象外：
                {data.summary.valuation_unavailable_count}
                品目
              </small>
            </div>

            <div className="ia-summary-card">
              <span>
                <Package size={18} />
                管理中食材
              </span>

              <strong>
                {data.summary.tracked_count} 品目
              </strong>

              <small>
                全{data.summary.ingredient_count}品目
              </small>
            </div>

            <div
              className="ia-summary-card ia-warning"
            >
              <span>
                <AlertTriangle size={18} />
                在庫不足
              </span>

              <strong>
                {data.summary.low_stock_count} 品目
              </strong>
            </div>

            <div
              className="ia-summary-card ia-danger"
            >
              <span>
                <PackageMinus size={18} />
                マイナス在庫
              </span>

              <strong>
                {data.summary.negative_stock_count}
                {' 品目'}
              </strong>
            </div>

            <div className="ia-summary-card">
              <span>在庫未初期化</span>

              <strong>
                {data.summary.uninitialized_count}
                {' 品目'}
              </strong>
            </div>

            <div
              className="ia-summary-card ia-warning"
            >
              <span>未連携売上</span>

              <strong>
                {data.sync_alert_count} 件
              </strong>
            </div>
          </div>

          {data.sync_alert_count > 0 && (
            <div
              className="ia-alert"
              role="alert"
            >
              <AlertTriangle size={22} />

              <div>
                <strong>
                  在庫連携漏れがあります
                </strong>

                <p>
                  食材消費量が過少集計されている
                  可能性があります。
                  仕入推奨数量は参考値として
                  使用してください。
                </p>
              </div>
            </div>
          )}

          {/* 在庫分析・仕入推奨一覧 */}
          <section className="ia-panel">

            <div className="ia-section-header">
              <h2>食材別在庫分析・仕入推奨</h2>

              <div className="ia-table-filters">
                <input
                  type="search"
                  placeholder="食材名・コードを検索"
                  aria-label="食材検索"
                  value={search}
                  onChange={event =>
                    setSearch(event.target.value)
                  }
                />

                <select
                  aria-label="在庫状態"
                  value={filter}
                  onChange={event =>
                    setFilter(event.target.value)
                  }
                >
                  <option value="all">
                    すべて
                  </option>

                  <option value="low">
                    在庫不足
                  </option>

                  <option value="negative">
                    マイナス在庫
                  </option>

                  <option value="normal">
                    正常
                  </option>

                  <option value="uninitialized">
                    未初期化
                  </option>

                  <option value="recommended">
                    仕入推奨あり
                  </option>
                </select>
              </div>
            </div>

            <p className="ia-muted">
              7日以上の観測データがある食材を
              仕入推奨の対象とします。
            </p>

            <div className="ia-table-scroll">
              <table className="ia-table">
                <thead>
                  <tr>
                    <th>食材</th>
                    <th>状態</th>
                    <th>現在庫</th>
                    <th>最低在庫</th>
                    <th>安全在庫</th>
                    <th>観測日数</th>
                    <th>売上消費量</th>
                    <th>手動出庫量</th>
                    <th>廃棄量</th>
                    <th>廃棄率</th>
                    <th>平均出庫量/日</th>
                    <th>残存日数</th>
                    <th>仕入推奨数量</th>
                    <th>参考評価額</th>
                    <th>操作</th>
                  </tr>
                </thead>

                <tbody>
                  {items.map(item => (
                    <tr key={item.ingredient_id}>

                      <td>
                        <strong>
                          {item.ingredient_name}
                        </strong>

                        <small className="ia-muted">
                          {item.ingredient_code}

                          {!item.is_active &&
                            ' / 無効'}
                        </small>
                      </td>

                      <td>
                        <span
                          className={
                            `ia-status ia-status-${item.stock_status}`
                          }
                        >
                          {statusLabels[
                            item.stock_status
                          ] ?? item.stock_status}
                        </span>
                      </td>

                      <td>
                        {formatQuantity(
                          item.current_quantity,
                          item.unit,
                        )}
                      </td>

                      <td>
                        {formatQuantity(
                          item.minimum_stock_quantity,
                          item.unit,
                        )}
                      </td>

                      <td>
                        {formatQuantity(
                          item.safety_stock_quantity,
                          item.unit,
                        )}
                      </td>

                      <td>
                        {item.observed_days}日
                      </td>

                      <td>
                        {formatQuantity(
                          item.sale_quantity,
                          item.unit,
                        )}
                      </td>

                      <td>
                        {formatQuantity(
                          item.manual_issue_quantity,
                          item.unit,
                        )}
                      </td>

                      <td>
                        {formatQuantity(
                          item.waste_quantity,
                          item.unit,
                        )}
                      </td>

                      <td>
                        {item.waste_rate == null
                          ? '—'
                          : `${formatNumber(
                              item.waste_rate,
                              2,
                            )}%`}
                      </td>

                      <td>
                        {formatQuantity(
                          item.average_daily_outflow,
                          item.unit,
                        )}
                      </td>

                      <td>
                        {item.remaining_days == null
                          ? '—'
                          : `${formatNumber(
                              item.remaining_days,
                              2,
                            )}日`}
                      </td>

                      <td>
                        <strong
                          className={
                            isPositive(
                              item.recommended_quantity,
                            )
                              ? 'ia-recommended'
                              : ''
                          }
                        >
                          {renderRecommendation(item)}
                        </strong>
                      </td>

                      <td>
                        {formatMoney(
                          item.valuation_amount,
                        )}
                      </td>

                      <td>
                        <button
                          type="button"
                          className="ia-button"
                          onClick={() =>
                            setSelectedId(
                              item.ingredient_id,
                            )
                          }
                        >
                          推移
                        </button>
                      </td>
                    </tr>
                  ))}

                  {items.length === 0 && (
                    <tr>
                      <td colSpan={15}>
                        対象の食材がありません。
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {selectedId != null && (
            <div className="ia-detail">
              <div className="ia-detail-actions">
                <button
                  type="button"
                  className="ia-button"
                  onClick={() =>
                    setSelectedId(null)
                  }
                >
                  日次分析を閉じる
                </button>
              </div>

              {dailyLoading && (
                <p role="status">
                  日次分析を取得しています...
                </p>
              )}

              {dailyError && (
                <p
                  className="ia-error"
                  role="alert"
                >
                  {dailyError}
                </p>
              )}

              {dailyData && (
                <DailyInventoryChart
                  data={dailyData}
                />
              )}
            </div>
          )}

          {/* 売上と在庫の未連携警告 */}
          <section className="ia-panel">
            <h2>売上・在庫連携アラート</h2>

            {data.sync_alert_count === 0 ? (
              <p className="ia-success">
                対象期間の未連携売上はありません。
              </p>
            ) : (
              <>
                <p className="ia-muted">
                  {data.sync_alert_count}件中、
                  最新{data.sync_alerts.length}件を
                  表示しています。
                  当日の売上も含みます。
                </p>

                <div className="ia-table-scroll">
                  <table className="ia-table">
                    <thead>
                      <tr>
                        <th>売上番号</th>
                        <th>連携状態</th>
                        <th>未初期化食材</th>
                        <th>開始前食材</th>
                        <th>食材情報なし明細</th>
                        <th>対象食材・理由</th>
                      </tr>
                    </thead>

                    <tbody>
                      {data.sync_alerts.map(alert => (
                        <tr key={alert.sale_id}>
                          <td>
                            {alert.sale_number}
                          </td>

                          <td>
                            <span
                              className="ia-status ia-status-low"
                            >
                              {alert.sync_status ===
                                'partial'
                                ? '一部未連携'
                                : '未連携'}
                            </span>
                          </td>

                          <td>
                            {
                              alert.uninitialized_ingredient_count
                            }
                          </td>

                          <td>
                            {
                              alert.before_tracking_ingredient_count
                            }
                          </td>

                          <td>
                            {
                              alert.missing_snapshot_item_count
                            }
                          </td>

                          <td>
                            {alert.skipped_ingredients.map(
                              skipped => {
                                const name =
                                  data.items.find(
                                    item =>
                                      item.ingredient_id ===
                                      skipped.ingredient_id,
                                  )?.ingredient_name

                                return (
                                  <div
                                    key={
                                      skipped.ingredient_id
                                    }
                                  >
                                    {name ??
                                      `食材ID:${skipped.ingredient_id}`}
                                    {'：'}
                                    {skipReasonLabels[
                                      skipped.reason
                                    ] ?? skipped.reason}
                                  </div>
                                )
                              },
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        </>
      )}
    </div>
  )
}

// 店舗選択機能との連携
export default function InventoryAnalysisPage() {
  const {
    storeId,
    selectedStore,
    loading,
    error,
  } = useStore()

  if (loading) {
    return <p>店舗情報を取得しています...</p>
  }

  if (error) {
    return <p>{String(error)}</p>
  }

  if (!storeId) {
    return <p>店舗を選択してください。</p>
  }

  return (
    <StoreInventoryAnalysis
      key={storeId}
      storeId={storeId}
      storeName={
        selectedStore?.name ??
        `店舗 ${storeId}`
      }
    />
  )
}
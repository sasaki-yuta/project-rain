import {
  useEffect,
  useState,
} from 'react'

import {
  Receipt,
  Plus,
  RefreshCw,
  Search,
  Eye,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'

import { api } from '../api/client'
import { useStore } from '../contexts/StoreContext'

import SaleForm from '../features/sales/SaleForm'
import SaleDetail from '../features/sales/SaleDetail'

import {
  todayAtStore,
  formatSaleDateTime,
  formatSalesMoney,
  formatSalesRate,
  paymentLabels,
  statusLabels,
  salesError,
} from '../features/sales/salesUtils'

import type {
  Sale,
  SaleSummary,
  SalesSummary,
  Product,
  SaleStatus,
} from '../features/sales/salesUtils'

import './SalesPage.css'

// ========================================
// 店舗選択対応
// ========================================

export default function SalesPage() {

  const {
    storeId,
    selectedStore,
    loading,
    error,
  } = useStore()

  if (loading) {
    return <p>店舗情報を読み込み中...</p>
  }

  if (error) {
    return <div className="sl-error">{error}</div>
  }

  if (!storeId) {
    return <p>有効な店舗を登録してください。</p>
  }

  const timezone =
    selectedStore?.timezone ?? 'Asia/Tokyo'

  return (
    <SalesContent
      key={storeId}
      storeId={storeId}
      storeName={selectedStore?.name ?? ''}
      timezone={timezone}
    />
  )
}

// ========================================
// ページ型定義
// ========================================

type ContentProps = {
  storeId: number
  storeName: string
  timezone: string
}

type SalesFilters = {
  dateFrom: string
  dateTo: string
  productId: string
  status: SaleStatus | ''
}

const PAGE_LIMIT = 50

// ========================================
// 売上管理コンテンツ
// ========================================

function SalesContent({
  storeId,
  storeName,
  timezone,
}: ContentProps) {

  const [filters, setFilters] =
    useState<SalesFilters>(() => {

      let today: string

      try {
        today = todayAtStore(timezone)
      } catch {
        today = todayAtStore('Asia/Tokyo')
      }

      return {
        dateFrom: today,
        dateTo: today,
        productId: '',
        status: '',
      }
    })

  const [appliedFilters, setAppliedFilters] =
    useState<SalesFilters>(filters)

  const [sales, setSales] =
    useState<SaleSummary[]>([])

  const [products, setProducts] =
    useState<Product[]>([])

  const [summary, setSummary] =
    useState<SalesSummary | null>(null)

  const [totalCount, setTotalCount] =
    useState(0)

  const [offset, setOffset] =
    useState(0)

  const [revision, setRevision] =
    useState(0)

  const [loading, setLoading] =
    useState(true)

  const [error, setError] =
    useState('')

  const [filterError, setFilterError] =
    useState('')

  const [summaryError, setSummaryError] =
    useState('')

  const [message, setMessage] =
    useState('')

  const [formOpen, setFormOpen] =
    useState(false)

  const [selectedSale, setSelectedSale] =
    useState<Sale | null>(null)

  const [detailLoading, setDetailLoading] =
    useState(false)

  const [cancelling, setCancelling] =
    useState(false)

  // ========================================
  // データ取得
  // ========================================

  useEffect(() => {

    const controller = new AbortController()

    async function loadData() {

      setLoading(true)
      setError('')
      setSummaryError('')

      try {

        const [
          salesResult,
          productsResult,
          summaryResult,
        ] = await Promise.all([

          // 売上一覧
          api.GET('/api/sales', {
            params: {
              query: {
                store_id: storeId,
                date_from: appliedFilters.dateFrom,
                date_to: appliedFilters.dateTo,

                product_id:
                  appliedFilters.productId
                    ? Number(appliedFilters.productId)
                    : undefined,

                status:
                  appliedFilters.status || undefined,

                limit: PAGE_LIMIT,
                offset,
              },
            },
            signal: controller.signal,
          }),

          // 商品マスター
          api.GET('/api/products', {
            params: {
              query: {
                store_id: storeId,
              },
            },
            signal: controller.signal,
          }),

          // 期間集計
          api.GET('/api/sales/summary', {
            params: {
              query: {
                store_id: storeId,
                date_from: appliedFilters.dateFrom,
                date_to: appliedFilters.dateTo,
              },
            },
            signal: controller.signal,
          }),

        ])

        if (controller.signal.aborted) {
          return
        }

        if (salesResult.error || !salesResult.data) {

          setSales([])
          setTotalCount(0)

          throw new Error(
            salesError(salesResult.error),
          )
        }

        setSales(salesResult.data.items)

        setTotalCount(
          salesResult.data.total_count,
        )

        if (
          productsResult.error ||
          !productsResult.data
        ) {

          setProducts([])

          throw new Error(
            salesError(productsResult.error),
          )
        }

        setProducts(productsResult.data)

        if (
          summaryResult.error ||
          !summaryResult.data
        ) {

          setSummary(null)

          setSummaryError(
            salesError(summaryResult.error),
          )

        } else {

          setSummary(summaryResult.data)

        }

      } catch (err) {

        if (!controller.signal.aborted) {

          setError(salesError(err))
          setSummary(null)

        }

      } finally {

        if (!controller.signal.aborted) {
          setLoading(false)
        }

      }
    }

    void loadData()

    return () => controller.abort()

  }, [
    storeId,
    appliedFilters,
    offset,
    revision,
  ])

  // ========================================
  // 検索条件適用
  // ========================================

  function applyFilters() {

    setFilterError('')

    if (!filters.dateFrom || !filters.dateTo) {
      setFilterError(
        '開始日と終了日を指定してください。',
      )
      return
    }

    const start = Date.parse(
      `${filters.dateFrom}T00:00:00Z`,
    )

    const end = Date.parse(
      `${filters.dateTo}T00:00:00Z`,
    )

    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      end < start
    ) {
      setFilterError(
        '集計期間を正しく指定してください。',
      )
      return
    }

    if (
      end - start >
      365 * 24 * 60 * 60 * 1000
    ) {
      setFilterError(
        '集計期間は最大366日です。',
      )
      return
    }

    setSelectedSale(null)
    setOffset(0)

    setAppliedFilters({
      ...filters,
    })
  }

  // ========================================
  // 一覧更新
  // ========================================

  function refreshList() {

    setOffset(0)
    setRevision(current => current + 1)
  }

  // ========================================
  // 売上詳細取得
  // ========================================

  async function openDetail(id: number) {

    setDetailLoading(true)
    setSelectedSale(null)
    setError('')
    setMessage('')

    try {

      const result = await api.GET(
        '/api/sales/{id}',
        {
          params: {
            path: { id },
            query: {
              store_id: storeId,
            },
          },
        },
      )

      if (result.error || !result.data) {
        throw new Error(
          salesError(result.error),
        )
      }

      setSelectedSale(result.data)

    } catch (err) {

      setError(salesError(err))

    } finally {

      setDetailLoading(false)

    }
  }

  // ========================================
  // 新規登録完了
  // ========================================

  function handleCreated(sale: Sale) {

    setFormOpen(false)
    setSelectedSale(sale)

    setMessage(
      `売上を登録しました。会計番号：${sale.sale_number}`,
    )

    refreshList()
  }

  // ========================================
  // 売上取消
  // ========================================

  async function cancelSelectedSale(
    reason: string,
  ) {

    if (!selectedSale || cancelling) return

    setCancelling(true)
    setMessage('')

    try {

      const result = await api.POST(
        '/api/sales/{id}/cancel',
        {
          params: {
            path: {
              id: selectedSale.id,
            },
            query: {
              store_id: storeId,
            },
          },

          body: {
            reason,
          },
        },
      )

      if (result.error || !result.data) {

        throw new Error(
          salesError(result.error),
        )
      }

      setSelectedSale(result.data)

      setMessage(
        '売上を取り消しました。',
      )

      refreshList()

    } finally {

      setCancelling(false)

    }
  }

  // ========================================
  // ページング計算
  // ========================================

  const pageCount = Math.max(
    1,
    Math.ceil(totalCount / PAGE_LIMIT),
  )

  const currentPage =
    Math.floor(offset / PAGE_LIMIT) + 1

  const pageStart =
    sales.length === 0 ? 0 : offset + 1

  const pageEnd =
    offset + sales.length

  const blocked =
    formOpen || detailLoading || cancelling

  const canCreate = products.some(
    product => product.is_active,
  )

  const currentSummary =
    loading ? null : summary

  // ========================================
  // 画面描画
  // ========================================

  return (
    <div className="sales-page">

      <div className="sl-heading sl-page-heading">

        <div>

          <h1>
            <Receipt size={28} />
            売上管理
          </h1>

          <p className="sl-muted">
            {storeName}
          </p>

        </div>

        <div className="sl-actions">

          <button
            className="sl-button"
            disabled={loading || blocked}
            onClick={() => {
              setSelectedSale(null)
              refreshList()
            }}
          >
            <RefreshCw size={17} />
            更新
          </button>

          <button
            className="sl-button sl-primary"
            disabled={
              loading ||
              blocked ||
              !canCreate ||
              error !== ''
            }
            onClick={() => {
              setSelectedSale(null)
              setMessage('')
              setError('')
              setFormOpen(true)
            }}
          >
            <Plus size={18} />
            売上登録
          </button>

        </div>

      </div>

      {/* ==================================
          期間別売上集計
          ================================== */}

      <section className="sl-summary-section">

        <div className="sl-heading">

          <h2>期間売上</h2>

          <span className="sl-muted">
            {appliedFilters.dateFrom}
            {' 〜 '}
            {appliedFilters.dateTo}
          </span>

        </div>

        <div className="sl-stats">

          <div className="sl-stat">
            <span>売上金額</span>
            <strong>
              {formatSalesMoney(
                currentSummary?.totals.net_amount,
              )}
            </strong>
          </div>

          <div className="sl-stat">
            <span>会計件数</span>
            <strong>
              {currentSummary
                ? `${currentSummary.sale_count}件`
                : '—'}
            </strong>
          </div>

          <div className="sl-stat">
            <span>販売数量</span>
            <strong>
              {currentSummary
                ? `${currentSummary.totals.total_quantity}点`
                : '—'}
            </strong>
          </div>

          <div className="sl-stat">
            <span>判明している来店人数</span>
            <strong>
              {currentSummary
                ? `${currentSummary.customer_count}人`
                : '—'}
            </strong>
          </div>

          <div className="sl-stat">
            <span>平均会計金額</span>
            <strong>
              {formatSalesMoney(
                currentSummary?.average_sale_amount,
              )}
            </strong>
          </div>

          <div className="sl-stat">
            <span>客単価</span>
            <strong>
              {formatSalesMoney(
                currentSummary?.average_customer_amount,
              )}
            </strong>
          </div>

          <div className="sl-stat">
            <span>食材原価</span>
            <strong>
              {formatSalesMoney(
                currentSummary?.totals.food_cost_amount,
              )}
            </strong>
          </div>

          <div className="sl-stat">
            <span>原価差引額</span>
            <strong>
              {formatSalesMoney(
                currentSummary?.totals.food_cost_margin,
              )}
            </strong>
          </div>

        </div>

        <p className="sl-muted">
          期間内の完了済み会計全体を集計しています。
          商品・状態フィルターは一覧にのみ適用されます。
        </p>

        {currentSummary &&
          !currentSummary.totals.is_cost_complete && (

          <div className="sl-warning">

            原価不明の商品が
            {currentSummary.totals.unknown_cost_item_count}
            明細あります。

            判明分の食材原価：
            {formatSalesMoney(
              currentSummary.totals.known_food_cost_amount,
            )}

          </div>

        )}

        {currentSummary &&
          currentSummary.unknown_customer_sale_count > 0 && (

          <p className="sl-muted">

            来店人数不明の会計が
            {currentSummary.unknown_customer_sale_count}
            件あるため、
            期間全体の客単価は算出していません。

          </p>

        )}

        {summaryError && (

          <div className="sl-error" role="alert">
            集計：{summaryError}
          </div>

        )}

      </section>

      {/* ==================================
          エラー・成功メッセージ
          ================================== */}

      {error && (

        <div className="sl-error" role="alert">
          {error}
        </div>

      )}

      {message && (

        <div className="sl-success" role="status">
          {message}
        </div>

      )}

      {!loading && !canCreate && (

        <p className="sl-muted">
          売上登録には有効な商品が必要です。
        </p>

      )}

      {/* ==================================
          売上登録フォーム
          ================================== */}

      {formOpen && (

        <SaleForm
          storeId={storeId}
          timezone={timezone}
          products={products}
          onCreated={handleCreated}
          onCancel={() => {
            setFormOpen(false)
            refreshList()
          }}
        />

      )}

      {/* ==================================
          売上詳細
          ================================== */}

      {detailLoading && (

        <p className="sl-empty">
          売上詳細を読み込み中...
        </p>

      )}

      {selectedSale && (

        <SaleDetail
          key={selectedSale.id}
          sale={selectedSale}
          timezone={timezone}
          cancelling={cancelling}
          onClose={() =>
            setSelectedSale(null)
          }
          onCancelSale={cancelSelectedSale}
        />

      )}

      {/* ==================================
          売上一覧
          ================================== */}

      <section className="sl-panel">

        <div className="sl-heading">

          <h2>売上一覧</h2>

          <span className="sl-muted">
            {totalCount}件
          </span>

        </div>

        <div className="sl-filters">

          <label>

            開始営業日

            <input
              type="date"
              disabled={blocked}
              value={filters.dateFrom}
              onChange={event =>

                setFilters(current => ({
                  ...current,

                  dateFrom:
                    event.target.value,
                }))

              }
            />

          </label>

          <label>

            終了営業日

            <input
              type="date"
              disabled={blocked}
              value={filters.dateTo}
              onChange={event =>

                setFilters(current => ({
                  ...current,

                  dateTo:
                    event.target.value,
                }))

              }
            />

          </label>

          <label>

            商品

            <select
              disabled={blocked}
              value={filters.productId}
              onChange={event =>

                setFilters(current => ({
                  ...current,

                  productId:
                    event.target.value,
                }))

              }
            >

              <option value="">
                すべての商品
              </option>

              {products.map(product => (

                <option
                  key={product.id}
                  value={String(product.id)}
                >

                  {product.code} — {product.name}

                  {!product.is_active
                    ? '（無効）'
                    : ''}

                </option>

              ))}

            </select>

          </label>

          <label>

            状態

            <select
              disabled={blocked}
              value={filters.status}
              onChange={event =>

                setFilters(current => ({
                  ...current,

                  status:
                    event.target.value as SaleStatus | '',
                }))

              }
            >

              <option value="">
                すべての状態
              </option>

              <option value="completed">
                完了
              </option>

              <option value="cancelled">
                取消済み
              </option>

            </select>

          </label>

          <button
            className="sl-button sl-primary"
            disabled={loading || blocked}
            onClick={applyFilters}
          >
            <Search size={17} />
            検索
          </button>

        </div>

        {filterError && (

          <div className="sl-error" role="alert">
            {filterError}
          </div>

        )}

        {loading ? (

          <p className="sl-empty">
            売上データを読み込み中...
          </p>

        ) : sales.length === 0 ? (

          <p className="sl-empty">
            該当する売上データがありません。
          </p>

        ) : (

          <div className="sl-table-wrapper">

            <table className="sl-table">

              <thead>
                <tr>
                  <th>会計番号・販売日時</th>
                  <th>支払方法</th>
                  <th>来店人数</th>
                  <th>販売数量</th>
                  <th>売上金額</th>
                  <th>食材原価</th>
                  <th>原価差引額</th>
                  <th>原価率</th>
                  <th>状態</th>
                  <th>操作</th>
                </tr>
              </thead>

              <tbody>

                {sales.map(sale => (

                  <tr key={sale.id}>

                    <td data-label="会計情報">

                      <div className="sl-sale-number">

                        <strong>
                          {formatSaleDateTime(
                            sale.sold_at,
                            timezone,
                          )}
                        </strong>

                        <small>
                          {sale.sale_number}
                        </small>

                      </div>

                    </td>

                    <td data-label="支払方法">

                      {paymentLabels[
                        sale.payment_method
                      ]}

                    </td>

                    <td data-label="来店人数">

                      {sale.customer_count === null
                        ? '不明'
                        : `${sale.customer_count}人`}

                    </td>

                    <td data-label="販売数量">

                      {sale.totals.total_quantity}点

                    </td>

                    <td
                      data-label="売上金額"
                      className="sl-gold"
                    >

                      {formatSalesMoney(
                        sale.totals.net_amount,
                      )}

                    </td>

                    <td data-label="食材原価">

                      {formatSalesMoney(
                        sale.totals.food_cost_amount,
                      )}

                    </td>

                    <td data-label="原価差引額">

                      {formatSalesMoney(
                        sale.totals.food_cost_margin,
                      )}

                    </td>

                    <td data-label="原価率">

                      {formatSalesRate(
                        sale.totals.food_cost_rate,
                      )}

                    </td>

                    <td data-label="状態">

                      <span className={
                        sale.status === 'completed'

                          ? 'sl-status sl-status-completed'

                          : 'sl-status sl-status-cancelled'
                      }>

                        {statusLabels[sale.status]}

                      </span>

                    </td>

                    <td data-label="操作">

                      <button
                        className="sl-button"
                        disabled={blocked}
                        onClick={() =>

                          void openDetail(sale.id)

                        }
                      >
                        <Eye size={16} />
                        詳細
                      </button>

                    </td>

                  </tr>

                ))}

              </tbody>

            </table>

          </div>

        )}

        {/* ==================================
            ページング
            ================================== */}

        <div className="sl-pagination">

          <span className="sl-muted">
            {pageStart}〜{pageEnd}件
            {' / '}
            {totalCount}件
          </span>

          <div className="sl-actions">

            <button
              className="sl-button"
              disabled={
                offset === 0 ||
                loading ||
                blocked
              }
              onClick={() => {

                setSelectedSale(null)

                setOffset(value =>
                  Math.max(
                    0,
                    value - PAGE_LIMIT,
                  ),
                )

              }}
            >
              <ChevronLeft size={17} />
              前へ
            </button>

            <span>
              {currentPage} / {pageCount}
            </span>

            <button
              className="sl-button"
              disabled={
                offset + PAGE_LIMIT >= totalCount ||
                loading ||
                blocked
              }
              onClick={() => {

                setSelectedSale(null)

                setOffset(value =>
                  value + PAGE_LIMIT,
                )

              }}
            >
              次へ
              <ChevronRight size={17} />
            </button>

          </div>

        </div>

      </section>

    </div>
  )
}

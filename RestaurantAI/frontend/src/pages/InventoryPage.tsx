import {
  useEffect,
  useRef,
  useState,
} from 'react'

import {
  Package,
  PackagePlus,
  PackageMinus,
  Trash2,
  ClipboardCheck,
  SlidersHorizontal,
  Settings,
  Search,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react'

import { api } from '../api/client'

import { useStore } from '../contexts/StoreContext'

import InventoryMovementForm
  from '../features/inventory/InventoryMovementForm'

import InventorySettingsForm
  from '../features/inventory/InventorySettingsForm'

import InventoryMovementHistory
  from '../features/inventory/InventoryMovementHistory'

import {
  canRegisterMovement,
  formatInventoryDateTime,
  formatInventoryDelta,
  formatInventoryQuantity,
  inventoryErrorMessage,
  inventoryQuantityText,
  movementTypeLabels,
  readInventoryResponse,
  stockStatusLabels,
} from '../features/inventory/inventoryUtils'

import type {
  InventoryFilterStatus,
  InventoryLevel,
  InventoryList,
  InventoryMovementResult,
  InventoryStockStatus,
  InventorySummary,
  ManualMovementKind,
} from '../features/inventory/inventoryUtils'

import './InventoryPage.css'

type ListQuery = {
  status: InventoryFilterStatus
  q: string
  activeOnly: boolean
  offset: number
}

type DetailMode =
  | ManualMovementKind
  | 'settings'
  | null

type PageData = {
  summary: InventorySummary
  list: InventoryList
}

type ContentProps = {
  storeId: number
  storeName: string
  timezone: string
}

const PAGE_SIZE = 50

const filters: {
  value: InventoryFilterStatus
  label: string
}[] = [
  { value: 'all', label: 'すべて' },
  { value: 'alerts', label: 'アラート' },
  { value: 'normal', label: '正常' },
  { value: 'low', label: '在庫不足' },
  { value: 'negative', label: 'マイナス在庫' },
  { value: 'uninitialized', label: '未登録' },
]

const movementActions = [
  {
    kind: 'opening',
    label: '初期在庫',
    icon: PackagePlus,
  },
  {
    kind: 'receipt',
    label: '入庫',
    icon: PackagePlus,
  },
  {
    kind: 'manual_issue',
    label: '出庫',
    icon: PackageMinus,
  },
  {
    kind: 'waste',
    label: '廃棄',
    icon: Trash2,
  },
  {
    kind: 'adjustment',
    label: '在庫調整',
    icon: SlidersHorizontal,
  },
  {
    kind: 'stocktake',
    label: '棚卸',
    icon: ClipboardCheck,
  },
] as const

function StockBadge({
  status,
}: {
  status: InventoryStockStatus
}) {
  return (
    <span
      className={
        `inv-status inv-status-${status}`
      }
    >
      {stockStatusLabels[status]}
    </span>
  )
}

function InventoryMetric({
  label,
  value,
  tone,
}: {
  label: string
  value?: number
  tone?: 'warning' | 'danger'
}) {
  return (
    <div className="inv-metric">
      <span className="inv-metric-label">
        {label}
      </span>

      <strong className={
        tone === 'warning'
          ? 'inv-warning-text'
          : tone === 'danger'
            ? 'inv-negative-text'
            : ''
      }>
        {value === undefined
          ? '—'
          : value.toLocaleString('ja-JP')}

        <small> 品目</small>
      </strong>
    </div>
  )
}

function InventoryContent({
  storeId,
  storeName,
  timezone,
}: ContentProps) {
  const [draftSearch, setDraftSearch] =
    useState('')

  const [query, setQuery] =
    useState<ListQuery>({
      status: 'all',
      q: '',
      activeOnly: false,
      offset: 0,
    })

  const [refreshKey, setRefreshKey] =
    useState(0)

  const [loaded, setLoaded] =
    useState<{
      query: ListQuery
      refreshKey: number
      data: PageData
    } | null>(null)

  const [failure, setFailure] =
    useState<{
      query: ListQuery
      refreshKey: number
      message: string
    } | null>(null)

  const [selectedId, setSelectedId] =
    useState<number | null>(null)

  const [detailMode, setDetailMode] =
    useState<DetailMode>(null)

  const [detailState, setDetailState] =
    useState<{
      id: number
      refreshKey: number
      level: InventoryLevel
    } | null>(null)

  const [detailFailure, setDetailFailure] =
    useState<{
      id: number
      refreshKey: number
      message: string
    } | null>(null)

  const [notice, setNotice] =
    useState('')

  const [
    selectedHistoryOnly,
    setSelectedHistoryOnly,
  ] = useState(false)

  const detailRef =
    useRef<HTMLElement | null>(null)

  const data =
    loaded?.query === query &&
    loaded.refreshKey === refreshKey
      ? loaded.data
      : null

  const error =
    failure?.query === query &&
    failure.refreshKey === refreshKey
      ? failure.message
      : ''

  const loading =
    data === null && !error

  const detail =
    detailState !== null &&
    detailState.id === selectedId &&
    detailState.refreshKey === refreshKey
      ? detailState.level
      : null

  const detailError =
    detailFailure !== null &&
    detailFailure.id === selectedId &&
    detailFailure.refreshKey === refreshKey
      ? detailFailure.message
      : ''

  // 在庫一覧・サマリー取得
  useEffect(() => {
    const controller =
      new AbortController()

    async function loadInventory() {
      const common = {
        store_id: storeId,

        active_only: query.activeOnly,

        limit: PAGE_SIZE,

        offset: query.offset,
      }

      try {
        const [
          summaryResponse,
          listResponse,
        ] = await Promise.all([

          api.GET(
            '/api/inventory/summary',
            {
              params: {
                query: {
                  store_id: storeId,

                  active_only:
                    query.activeOnly,
                },
              },

              signal: controller.signal,
            },
          ),

          query.status === 'alerts'

            ? api.GET(
                '/api/inventory/alerts',
                {
                  params: {
                    query: common,
                  },

                  signal: controller.signal,
                },
              )

            : api.GET(
                '/api/inventory',
                {
                  params: {
                    query: {
                      ...common,

                      ...(query.status !== 'all'
                        ? {
                            stock_status:
                              query.status,
                          }
                        : {}),

                      ...(query.q
                        ? { q: query.q }
                        : {}),
                    },
                  },

                  signal: controller.signal,
                },
              ),

        ])

        const summary =
          readInventoryResponse<InventorySummary>(
            summaryResponse,
            '在庫サマリー',
          )

        const list =
          readInventoryResponse<InventoryList>(
            listResponse,
            '在庫一覧',
          )

        if (
          summary.store_id !== storeId ||
          list.items.some(
            (item) => item.store_id !== storeId,
          )
        ) {
          throw new Error(
            '取得した在庫の店舗IDが一致していません。',
          )
        }

        if (!controller.signal.aborted) {
          setLoaded({
            query,

            refreshKey,

            data: {
              summary,
              list,
            },
          })
        }

      } catch (error) {
        if (!controller.signal.aborted) {
          setFailure({
            query,

            refreshKey,

            message:
              inventoryErrorMessage(error),
          })
        }
      }
    }

    void loadInventory()

    return () => {
      controller.abort()
    }

  }, [
    storeId,
    query,
    refreshKey,
  ])

  // 選択食材の最新在庫を取得
  useEffect(() => {
    if (selectedId === null) {
      return
    }

    const id = selectedId

    const controller =
      new AbortController()

    async function loadDetail() {
      try {
        const response = await api.GET(
          '/api/inventory/{ingredient_id}',
          {
            params: {
              path: {
                ingredient_id: id,
              },

              query: {
                store_id: storeId,
              },
            },

            signal: controller.signal,
          },
        )

        const result =
          readInventoryResponse<InventoryLevel>(
            response,
            '在庫詳細',
          )

        if (
          result.store_id !== storeId ||
          result.ingredient_id !== id
        ) {
          throw new Error(
            '取得した食材情報が一致していません。',
          )
        }

        if (!controller.signal.aborted) {
          setDetailState({
            id,

            refreshKey,

            level: result,
          })
        }

      } catch (error) {
        if (!controller.signal.aborted) {
          setDetailFailure({
            id,

            refreshKey,

            message:
              inventoryErrorMessage(error),
          })
        }
      }
    }

    void loadDetail()

    return () => {
      controller.abort()
    }

  }, [
    storeId,
    selectedId,
    refreshKey,
  ])

  // スマートフォンでも選択した詳細へ移動する。
  useEffect(() => {
    if (selectedId !== null) {
      detailRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      })
    }
  }, [selectedId])

  function refresh() {
    setRefreshKey(
      (previous) => previous + 1,
    )
  }

  function changeStatus(
    status: InventoryFilterStatus,
  ) {
    if (status === 'alerts') {
      setDraftSearch('')
    }

    setQuery((previous) => ({
      ...previous,

      status,

      q:
        status === 'alerts'
          ? ''
          : previous.q,

      offset: 0,
    }))
  }

  function selectIngredient(
    ingredientId: number,
  ) {
    if (detailMode !== null) {
      return
    }

    setSelectedId(ingredientId)

    setNotice('')

    setDetailMode(null)
  }

  function closeDetail() {
    if (detailMode !== null) {
      return
    }

    setSelectedId(null)

    setSelectedHistoryOnly(false)
  }

  function closeForm() {
    setDetailMode(null)

    // 競合や通信失敗の場合も
    // 最新の在庫情報を再取得する。
    refresh()
  }

  function movementSaved(
    result: InventoryMovementResult,
  ) {
    setNotice(
      `${result.inventory.ingredient_name}の` +
      `${movementTypeLabels[
        result.movement.movement_type
      ]}を登録しました。` +
      ` 増減：${formatInventoryDelta(
        result.movement.quantity_delta,
      )} ${result.inventory.unit}、` +
      `現在庫：${inventoryQuantityText(
        result.inventory.current_quantity,
        result.inventory.unit,
      )}`,
    )

    setDetailMode(null)

    refresh()
  }

  function settingsSaved(
    result: InventoryLevel,
  ) {
    setNotice(
      `${result.ingredient_name}の在庫設定を保存しました。`,
    )

    setDetailMode(null)

    refresh()
  }

  const historyIngredientId =
    selectedHistoryOnly &&
    selectedId !== null

      ? selectedId

      : undefined

  return (
    <div className="inventory-page">

      {/* ページヘッダー */}

      <header className="inv-page-header">
        <div>
          <div className="inv-page-title">
            <Package size={28} />

            <h1>在庫管理</h1>
          </div>

          <p>{storeName}</p>
        </div>

        <button
          type="button"
          className="inv-button"
          disabled={
            loading ||
            detailMode !== null
          }
          onClick={() => {
            setNotice('')
            refresh()
          }}
        >
          <RefreshCw size={17} />
          再取得
        </button>
      </header>

      {notice && (
        <div
          className="inv-success"
          role="status"
        >
          {notice}
        </div>
      )}

      {/* 在庫サマリー */}

      <div className="inv-metrics">
        <InventoryMetric
          label="在庫管理中"
          value={
            data?.summary.tracked_count
          }
        />

        <InventoryMetric
          label="在庫不足"
          value={
            data?.summary.low_stock_count
          }
          tone="warning"
        />

        <InventoryMetric
          label="マイナス在庫"
          value={
            data?.summary.negative_stock_count
          }
          tone="danger"
        />

        <InventoryMetric
          label="在庫未登録"
          value={
            data?.summary.uninitialized_count
          }
        />
      </div>

      {/* 在庫一覧 */}

      <section className="inv-panel">
        <div className="inv-section-heading">
          <h2>食材別在庫一覧</h2>

          <p>
            食材を選択して入出庫・棚卸を行います
          </p>
        </div>

        <div className="inv-tabs">
          {filters.map((item) => (
            <button
              key={item.value}
              type="button"
              className={
                `inv-tab ${
                  query.status === item.value
                    ? 'inv-tab-active'
                    : ''
                }`
              }
              aria-pressed={
                query.status === item.value
              }
              onClick={() =>
                changeStatus(item.value)
              }
            >
              {item.label}
            </button>
          ))}
        </div>

        <form
          className="inv-filters"
          onSubmit={(event) => {
            event.preventDefault()

            if (query.status === 'alerts') {
              return
            }

            setQuery((previous) => ({
              ...previous,

              q: draftSearch.trim(),

              offset: 0,
            }))
          }}
        >
          <label className="inv-search-field">
            食材検索

            <input
              type="search"
              placeholder="食材名・食材コード"
              maxLength={100}
              value={draftSearch}
              disabled={query.status === 'alerts'}
              onChange={(event) =>
                setDraftSearch(
                  event.target.value,
                )
              }
            />
          </label>

          <button
            type="submit"
            className="inv-button inv-primary"
            disabled={query.status === 'alerts'}
          >
            <Search size={16} />
            検索
          </button>

          <label className="inv-check-label">
            <input
              type="checkbox"
              checked={query.activeOnly}
              onChange={(event) =>
                setQuery((previous) => ({
                  ...previous,

                  activeOnly:
                    event.target.checked,

                  offset: 0,
                }))
              }
            />

            有効食材のみ
          </label>
        </form>

        {query.status === 'alerts' && (
          <p className="inv-help">
            アラート一覧は在庫不足・マイナス在庫のみ表示します。
            食材名検索は通常の一覧で使用できます。
          </p>
        )}

        {loading && (
          <div
            className="inv-empty"
            role="status"
          >
            在庫情報を取得しています...
          </div>
        )}

        {error && (
          <div
            className="inv-error"
            role="alert"
          >
            {error}
          </div>
        )}

        {data && (
          <>
            <div className="inv-table-scroll">
              <table className="inv-table">
                <thead>
                  <tr>
                    <th>食材コード</th>
                    <th>食材名</th>
                    <th>現在庫</th>
                    <th>最低在庫</th>
                    <th>安全在庫</th>
                    <th>状態</th>
                    <th>操作</th>
                  </tr>
                </thead>

                <tbody>
                  {data.list.items.map((item) => (
                    <tr
                      key={item.ingredient_id}
                      className={
                        item.ingredient_id === selectedId
                          ? 'inv-selected-row'
                          : ''
                      }
                    >
                      <td>
                        {item.ingredient_code}
                      </td>

                      <td>
                        {item.ingredient_name}

                        {!item.ingredient_is_active && (
                          <small className="inv-subtext">
                            無効食材
                          </small>
                        )}
                      </td>

                      <td className={
                        item.stock_status === 'negative'
                          ? 'inv-negative-text'
                          : item.stock_status === 'low'
                            ? 'inv-warning-text'
                            : ''
                      }>
                        {inventoryQuantityText(
                          item.current_quantity,
                          item.unit,
                        )}
                      </td>

                      <td>
                        {formatInventoryQuantity(
                          item.minimum_stock_quantity,
                        )}
                        {' '}
                        {item.unit}
                      </td>

                      <td>
                        {formatInventoryQuantity(
                          item.safety_stock_quantity,
                        )}
                        {' '}
                        {item.unit}
                      </td>

                      <td>
                        <StockBadge
                          status={item.stock_status}
                        />
                      </td>

                      <td>
                        <button
                          type="button"
                          className="inv-button inv-small-button"
                          disabled={detailMode !== null}
                          aria-pressed={
                            selectedId === item.ingredient_id
                          }
                          onClick={() =>
                            selectIngredient(
                              item.ingredient_id,
                            )
                          }
                        >
                          {selectedId === item.ingredient_id
                            ? '選択中'
                            : '詳細・操作'}
                        </button>
                      </td>
                    </tr>
                  ))}

                  {data.list.items.length === 0 && (
                    <tr>
                      <td colSpan={7}>
                        <div className="inv-empty">
                          対象の食材がありません。
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="inv-pagination">
              <span>
                全 {data.list.total_count} 件
              </span>

              <button
                type="button"
                className="inv-button"
                disabled={query.offset === 0}
                onClick={() =>
                  setQuery((previous) => ({
                    ...previous,

                    offset: Math.max(
                      0,
                      previous.offset - PAGE_SIZE,
                    ),
                  }))
                }
              >
                <ChevronLeft size={16} />
                前へ
              </button>

              <span>
                {Math.floor(
                  query.offset / PAGE_SIZE,
                ) + 1}
                {' / '}
                {Math.max(
                  1,
                  Math.ceil(
                    data.list.total_count /
                    PAGE_SIZE,
                  ),
                )}
              </span>

              <button
                type="button"
                className="inv-button"
                disabled={
                  query.offset + PAGE_SIZE >=
                  data.list.total_count
                }
                onClick={() =>
                  setQuery((previous) => ({
                    ...previous,

                    offset:
                      previous.offset + PAGE_SIZE,
                  }))
                }
              >
                次へ
                <ChevronRight size={16} />
              </button>
            </div>
          </>
        )}
      </section>

      {/* 選択食材の詳細 */}

      {selectedId !== null && (
        <section
          ref={detailRef}
          className="inv-panel inv-detail-panel"
        >
          <div className="inv-section-heading inv-heading-row">
            <div>
              <h2>食材別在庫詳細</h2>

              {detail && (
                <p>
                  {detail.ingredient_code}
                  {' / '}
                  {detail.ingredient_name}
                </p>
              )}
            </div>

            <button
              type="button"
              className="inv-button"
              disabled={detailMode !== null}
              onClick={closeDetail}
            >
              <X size={17} />
              閉じる
            </button>
          </div>

          {!detail && !detailError && (
            <div
              className="inv-empty"
              role="status"
            >
              最新の在庫を取得しています...
            </div>
          )}

          {detailError && (
            <div
              className="inv-error"
              role="alert"
            >
              {detailError}
            </div>
          )}

          {detail && (
            <>
              <div className="inv-detail-stock">
                <div>
                  <span>現在庫</span>

                  <strong>
                    {inventoryQuantityText(
                      detail.current_quantity,
                      detail.unit,
                    )}
                  </strong>
                </div>

                <StockBadge
                  status={detail.stock_status}
                />
              </div>

              <div className="inv-detail-grid">
                <div>
                  <span>最低在庫</span>

                  <strong>
                    {formatInventoryQuantity(
                      detail.minimum_stock_quantity,
                    )}
                    {' '}
                    {detail.unit}
                  </strong>
                </div>

                <div>
                  <span>安全在庫</span>

                  <strong>
                    {formatInventoryQuantity(
                      detail.safety_stock_quantity,
                    )}
                    {' '}
                    {detail.unit}
                  </strong>
                </div>

                <div>
                  <span>管理開始日時</span>

                  <strong>
                    {formatInventoryDateTime(
                      detail.tracking_started_at,
                      timezone,
                    )}
                  </strong>
                </div>

                <div>
                  <span>最終在庫移動</span>

                  <strong>
                    {formatInventoryDateTime(
                      detail.last_movement_at,
                      timezone,
                    )}
                  </strong>
                </div>
              </div>

              {!detail.is_tracking && (
                <p className="inv-warning">
                  初期在庫を登録すると
                  この食材の在庫管理が開始されます。
                </p>
              )}

              {!detail.ingredient_is_active && (
                <p className="inv-warning">
                  この食材は無効です。
                  初期在庫登録と入庫はできません。
                </p>
              )}

              <div className="inv-action-grid">
                {movementActions
                  .filter((action) =>
                    detail.is_tracking
                      ? action.kind !== 'opening'
                      : action.kind === 'opening',
                  )
                  .map((action) => {
                    const Icon = action.icon

                    return (
                      <button
                        key={action.kind}
                        type="button"
                        className="inv-action-button"
                        disabled={
                          detailMode !== null ||
                          !canRegisterMovement(
                            detail,
                            action.kind,
                          )
                        }
                        onClick={() => {
                          setNotice('')

                          setDetailMode(
                            action.kind,
                          )
                        }}
                      >
                        <Icon size={23} />

                        {action.label}
                      </button>
                    )
                  })}

                <button
                  type="button"
                  className="inv-action-button"
                  disabled={detailMode !== null}
                  onClick={() => {
                    setNotice('')
                    setDetailMode('settings')
                  }}
                >
                  <Settings size={23} />
                  在庫設定
                </button>
              </div>

              {detailMode === 'settings' && (
                <InventorySettingsForm
                  key={
                    `${detail.ingredient_id}-settings`
                  }
                  storeId={storeId}
                  level={detail}
                  onSaved={settingsSaved}
                  onCancel={closeForm}
                />
              )}

              {detailMode !== null &&
                detailMode !== 'settings' && (
                  <InventoryMovementForm
                    key={
                      `${detail.ingredient_id}-${detailMode}`
                    }
                    storeId={storeId}
                    level={detail}
                    kind={detailMode}
                    onSaved={movementSaved}
                    onCancel={closeForm}
                  />
                )}
            </>
          )}
        </section>
      )}

      {/* 在庫移動履歴 */}

      <div className="inv-history-filter">
        <label className="inv-check-label">
          <input
            type="checkbox"
            checked={
              selectedHistoryOnly &&
              selectedId !== null
            }
            disabled={selectedId === null}
            onChange={(event) =>
              setSelectedHistoryOnly(
                event.target.checked,
              )
            }
          />

          選択した食材の履歴のみ表示
        </label>
      </div>

      <InventoryMovementHistory
        key={
          `${storeId}-${historyIngredientId ?? 'all'}`
        }
        storeId={storeId}
        ingredientId={historyIngredientId}
        timezone={timezone}
        refreshKey={refreshKey}
      />
    </div>
  )
}

export default function InventoryPage() {
  const {
    storeId,
    selectedStore,
    loading,
    error,
  } = useStore()

  if (loading) {
    return (
      <div className="inventory-page">
        <div className="inv-empty">
          店舗情報を取得しています...
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="inventory-page">
        <div className="inv-error">
          {inventoryErrorMessage(error)}
        </div>
      </div>
    )
  }

  if (!storeId) {
    return (
      <div className="inventory-page">
        <div className="inv-empty">
          店舗を選択してください。
        </div>
      </div>
    )
  }

  return (
    <InventoryContent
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
import {
  useEffect,
  useState,
} from 'react'

import {
  ChevronLeft,
  ChevronRight,
  History,
  RefreshCw,
} from 'lucide-react'

import { api } from '../../api/client'

import {
  InventoryDecimal,
  formatInventoryDateTime,
  formatInventoryDelta,
  formatInventoryQuantity,
  inventoryErrorMessage,
  movementTypeLabels,
  readInventoryResponse,
  validateInventoryDateRange,
} from './inventoryUtils'

import type {
  InventoryMovementList,
  InventoryMovementType,
} from './inventoryUtils'

type Props = {
  storeId: number
  ingredientId?: number
  timezone: string
  refreshKey: number
}

type HistoryFilter = {
  type: InventoryMovementType | 'all'
  from: string
  to: string
  offset: number
}

const PAGE_SIZE = 50

function initialFilter(): HistoryFilter {
  return {
    type: 'all',
    from: '',
    to: '',
    offset: 0,
  }
}

export default function InventoryMovementHistory({
  storeId,
  ingredientId,
  timezone,
  refreshKey,
}: Props) {
  const [draft, setDraft] =
    useState<HistoryFilter>(initialFilter)

  const [filter, setFilter] =
    useState<HistoryFilter>(initialFilter)

  const [report, setReport] =
    useState<{
      filter: HistoryFilter
      refreshKey: number
      data: InventoryMovementList
    } | null>(null)

  const [failure, setFailure] =
    useState<{
      filter: HistoryFilter
      refreshKey: number
      message: string
    } | null>(null)

  const [validationError, setValidationError] =
    useState('')

  const data =
    report?.filter === filter &&
    report.refreshKey === refreshKey
      ? report.data
      : null

  const error =
    failure?.filter === filter &&
    failure.refreshKey === refreshKey
      ? failure.message
      : ''

  const loading = !data && !error

  useEffect(() => {
    const controller =
      new AbortController()

    async function load() {
      try {
        const response = await api.GET(
          '/api/inventory/movements',
          {
            params: {
              query: {
                store_id: storeId,

                ...(ingredientId !== undefined
                  ? { ingredient_id: ingredientId }
                  : {}),

                ...(filter.type !== 'all'
                  ? { movement_type: filter.type }
                  : {}),

                ...(filter.from
                  ? { date_from: filter.from }
                  : {}),

                ...(filter.to
                  ? { date_to: filter.to }
                  : {}),

                limit: PAGE_SIZE,

                offset: filter.offset,
              },
            },

            signal: controller.signal,
          },
        )

        const result =
          readInventoryResponse<InventoryMovementList>(
            response,
            '在庫移動履歴',
          )

        if (!controller.signal.aborted) {
          setReport({
            filter,
            refreshKey,
            data: result,
          })
        }

      } catch (error) {
        if (!controller.signal.aborted) {
          setFailure({
            filter,
            refreshKey,
            message: inventoryErrorMessage(error),
          })
        }
      }
    }

    void load()

    return () => controller.abort()

  }, [
    storeId,
    ingredientId,
    filter,
    refreshKey,
  ])

  function applyFilter() {
    const error =
      validateInventoryDateRange(
        draft.from,
        draft.to,
      )

    if (error) {
      setValidationError(error)
      return
    }

    setValidationError('')

    setFilter({
      ...draft,
      offset: 0,
    })
  }

  function resetFilter() {
    const next = initialFilter()

    setDraft(next)
    setFilter(next)
    setValidationError('')
  }

  return (
    <section className="inv-panel">
      <div className="inv-section-heading inv-heading-row">
        <div>
          <h2>
            <History size={20} />
            在庫移動履歴
          </h2>

          <p>
            {ingredientId === undefined
              ? '現在の店舗の全食材'
              : `食材ID：${ingredientId}`}
          </p>
        </div>

        <button
          type="button"
          className="inv-button"
          onClick={() =>
            setFilter((previous) => ({
              ...previous,
            }))
          }
        >
          <RefreshCw size={16} />
          再取得
        </button>
      </div>

      <form
        className="inv-filters"
        onSubmit={(event) => {
          event.preventDefault()
          applyFilter()
        }}
      >
        <label>
          移動種別

          <select
            value={draft.type}
            onChange={(event) =>
              setDraft((previous) => ({
                ...previous,
                type: event.target.value as
                  HistoryFilter['type'],
              }))
            }
          >
            <option value="all">
              すべて
            </option>

            {Object.entries(
              movementTypeLabels,
            ).map(([value, label]) => (
              <option
                key={value}
                value={value}
              >
                {label}
              </option>
            ))}
          </select>
        </label>

        <label>
          登録開始日

          <input
            type="date"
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
          登録終了日

          <input
            type="date"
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
          className="inv-button inv-primary"
        >
          検索
        </button>

        <button
          type="button"
          className="inv-button"
          onClick={resetFilter}
        >
          リセット
        </button>
      </form>

      {validationError && (
        <div
          className="inv-error"
          role="alert"
        >
          {validationError}
        </div>
      )}

      {loading && (
        <div
          className="inv-empty"
          role="status"
        >
          在庫移動履歴を取得しています...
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
                  <th>登録日時</th>
                  <th>食材</th>
                  <th>移動種別</th>
                  <th>移動前</th>
                  <th>増減数量</th>
                  <th>移動後</th>
                  <th>実測数量</th>
                  <th>理由・備考</th>
                </tr>
              </thead>

              <tbody>
                {data.items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      {formatInventoryDateTime(
                        item.created_at,
                        timezone,
                      )}
                    </td>

                    <td>
                      {item.ingredient_name}

                      <small className="inv-subtext">
                        {item.ingredient_code}
                      </small>
                    </td>

                    <td>
                      <span className="inv-type-badge">
                        {movementTypeLabels[
                          item.movement_type
                        ]}
                      </span>
                    </td>

                    <td>
                      {formatInventoryQuantity(
                        item.quantity_before,
                      )}
                      {' '}
                      {item.unit}
                    </td>

                    <td className={
                      new InventoryDecimal(
                        item.quantity_delta,
                      ).gt(0)
                        ? 'inv-positive-text'
                        : new InventoryDecimal(
                            item.quantity_delta,
                          ).lt(0)
                          ? 'inv-negative-text'
                          : ''
                    }>
                      {formatInventoryDelta(
                        item.quantity_delta,
                      )}
                      {' '}
                      {item.unit}
                    </td>

                    <td>
                      {formatInventoryQuantity(
                        item.quantity_after,
                      )}
                      {' '}
                      {item.unit}
                    </td>

                    <td>
                      {item.counted_quantity === null
                        ? '—'
                        : (
                            formatInventoryQuantity(
                              item.counted_quantity,
                            ) + ` ${item.unit}`
                          )}
                    </td>

                    <td className="inv-wrap">
                      {item.reason}

                      {item.notes && (
                        <small className="inv-subtext">
                          {item.notes}
                        </small>
                      )}

                      {item.sale_id !== null && (
                        <small className="inv-subtext">
                          売上ID：{item.sale_id}
                        </small>
                      )}
                    </td>
                  </tr>
                ))}

                {data.items.length === 0 && (
                  <tr>
                    <td colSpan={8}>
                      <div className="inv-empty">
                        対象の在庫移動履歴がありません。
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="inv-pagination">
            <span>
              全 {data.total_count} 件
            </span>

            <button
              type="button"
              className="inv-button"
              disabled={filter.offset === 0}
              onClick={() =>
                setFilter((previous) => ({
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
                filter.offset / PAGE_SIZE,
              ) + 1}
              {' / '}
              {Math.max(
                1,
                Math.ceil(
                  data.total_count / PAGE_SIZE,
                ),
              )}
            </span>

            <button
              type="button"
              className="inv-button"
              disabled={
                filter.offset + PAGE_SIZE >=
                data.total_count
              }
              onClick={() =>
                setFilter((previous) => ({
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
  )
}
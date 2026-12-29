import {
  useState,
  useEffect,
  useCallback,
} from 'react'

import Decimal from 'decimal.js'

import {
  Plus,
  Search,
  Pencil,
  RefreshCw,
} from 'lucide-react'

import { api } from '../api/client'
import { useStore } from '../contexts/StoreContext'

import SupplierIngredientForm from
  '../features/supplier-ingredients/SupplierIngredientForm'

import {
  conditionError,
  formatDecimal,
  toConditionUpdate,
  unitLabel,
} from '../features/supplier-ingredients/supplierIngredientUtils'

import type {
  Condition,
  ConditionUpdate,
  Supplier,
  Ingredient,
} from '../features/supplier-ingredients/supplierIngredientUtils'

import './SupplierIngredientsPage.css'

export default function SupplierIngredientsPage() {
  const {
    storeId,
    loading,
    error,
  } = useStore()

  if (loading) {
    return <p>店舗情報を読み込み中...</p>
  }

  if (error) {
    return <div className="si-error">{error}</div>
  }

  if (!storeId) {
    return <p>有効な店舗を選択してください。</p>
  }

  return (
    <SupplierIngredientsContent
      key={storeId}
      storeId={storeId}
    />
  )
}

function SupplierIngredientsContent({
  storeId,
}: {
  storeId: number
}) {
  const [conditions, setConditions] =
    useState<Condition[]>([])

  const [suppliers, setSuppliers] =
    useState<Supplier[]>([])

  const [ingredients, setIngredients] =
    useState<Ingredient[]>([])

  const [search, setSearch] = useState('')
  const [supplierFilter, setSupplierFilter] =
    useState('all')

  const [ingredientFilter, setIngredientFilter] =
    useState('all')

  const [statusFilter, setStatusFilter] =
    useState('all')

  const [sortOrder, setSortOrder] =
    useState('default')

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const [formOpen, setFormOpen] = useState(false)

  const [editing, setEditing] =
    useState<Condition | null>(null)

  const loadData = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true)
      setError('')

      try {
        const options = {
          params: {
            query: {
              store_id: storeId,
            },
          },
          signal,
        }

        const [
          conditionResult,
          supplierResult,
          ingredientResult,
        ] = await Promise.all([
          api.GET('/api/supplier-ingredients', options),
          api.GET('/api/suppliers', options),
          api.GET('/api/ingredients', options),
        ])

        if (signal?.aborted) return

        if (conditionResult.error) {
          throw conditionResult.error
        }

        if (supplierResult.error) {
          throw supplierResult.error
        }

        if (ingredientResult.error) {
          throw ingredientResult.error
        }

        setConditions(conditionResult.data ?? [])
        setSuppliers(supplierResult.data ?? [])
        setIngredients(ingredientResult.data ?? [])
      } catch (err) {
        if (!signal?.aborted) {
          setError(conditionError(err))
        }
      } finally {
        if (!signal?.aborted) {
          setLoading(false)
        }
      }
    },
    [storeId],
  )

  useEffect(() => {
    const controller = new AbortController()

    void loadData(controller.signal)

    return () => controller.abort()
  }, [loadData])

  const filtered = conditions.filter(condition => {
    const keyword = search.trim().toLowerCase()

    const matchesSearch =
      condition.ingredient_name
        .toLowerCase()
        .includes(keyword) ||
      condition.supplier_name
        .toLowerCase()
        .includes(keyword)

    const matchesSupplier =
      supplierFilter === 'all' ||
      condition.supplier_id === Number(supplierFilter)

    const matchesIngredient =
      ingredientFilter === 'all' ||
      condition.ingredient_id === Number(ingredientFilter)

    const matchesStatus =
      statusFilter === 'all' ||
      (statusFilter === 'available' &&
        condition.is_available) ||
      (statusFilter === 'unavailable' &&
        !condition.is_available) ||
      (statusFilter === 'inactive' &&
        !condition.is_active)

    return (
      matchesSearch &&
      matchesSupplier &&
      matchesIngredient &&
      matchesStatus
    )
  })

  filtered.sort((a, b) => {
    if (
      sortOrder === 'unit-price' &&
      ingredientFilter !== 'all'
    ) {
      return new Decimal(a.unit_price)
        .comparedTo(b.unit_price)
    }

    if (sortOrder === 'minimum-amount') {
      return new Decimal(a.minimum_order_amount)
        .comparedTo(b.minimum_order_amount)
    }

    if (sortOrder === 'lead-time') {
      return a.lead_time_days - b.lead_time_days
    }

    return 0
  })

  async function saveCondition(
    data: ConditionUpdate,
  ) {
    setSaving(true)
    setMessage('')

    try {
      if (editing) {
        const result = await api.PUT(
          '/api/supplier-ingredients/{id}',
          {
            params: {
              path: { id: editing.id },
              query: { store_id: storeId },
            },
            body: data,
          },
        )

        if (result.error) throw result.error

        setMessage('仕入条件を更新しました。')
      } else {
        const result = await api.POST(
          '/api/supplier-ingredients',
          {
            body: {
              store_id: storeId,
              supplier_id: data.supplier_id,
              ingredient_id: data.ingredient_id,
              package_quantity: data.package_quantity,
              package_price: data.package_price,
              minimum_order_packages:
                data.minimum_order_packages,
              lead_time_days: data.lead_time_days,
            },
          },
        )

        if (result.error) throw result.error

        setMessage('仕入条件を登録しました。')
      }

      setFormOpen(false)
      setEditing(null)

      await loadData()
    } finally {
      setSaving(false)
    }
  }

  async function changeActive(condition: Condition) {
    const action = condition.is_active
      ? '無効化'
      : '再有効化'

    if (
      !window.confirm(
        `${condition.ingredient_name}の仕入条件を` +
        `${action}しますか？`,
      )
    ) {
      return
    }

    setSaving(true)
    setError('')
    setMessage('')

    try {
      if (condition.is_active) {
        const result = await api.DELETE(
          '/api/supplier-ingredients/{id}',
          {
            params: {
              path: { id: condition.id },
              query: { store_id: storeId },
            },
          },
        )

        if (result.error) throw result.error
      } else {
        const result = await api.PUT(
          '/api/supplier-ingredients/{id}',
          {
            params: {
              path: { id: condition.id },
              query: { store_id: storeId },
            },
            body: {
              ...toConditionUpdate(condition),
              is_active: true,
            },
          },
        )

        if (result.error) throw result.error
      }

      setMessage(`${action}しました。`)
      await loadData()
    } catch (err) {
      setError(conditionError(err))
    } finally {
      setSaving(false)
    }
  }

  const availableCount = conditions.filter(
    c => c.is_available,
  ).length

  const supplierCount = new Set(
    conditions
      .filter(c => c.is_available)
      .map(c => c.supplier_id),
  ).size

  const canCreate =
    suppliers.some(s => s.is_active) &&
    ingredients.some(i => i.is_active)

  return (
    <div className="supplier-ingredients-page">
      <div className="si-heading">
        <div>
          <h1>仕入条件管理</h1>
          <p>食材ごとの仕入先・価格・発注条件を管理</p>
        </div>

        <div className="si-actions">
          <button
            className="si-secondary"
            disabled={loading || saving || formOpen}
            onClick={() => void loadData()}
          >
            <RefreshCw size={16} />
            更新
          </button>

          <button
            className="si-primary"
            disabled={
              loading ||
              saving ||
              formOpen ||
              !canCreate
            }
            onClick={() => {
              setEditing(null)
              setFormOpen(true)
              setMessage('')
            }}
          >
            <Plus size={18} />
            新規登録
          </button>
        </div>
      </div>

      <div className="si-stats">
        <div>
          <small>登録件数</small>
          <strong>{conditions.length}</strong>
        </div>

        <div>
          <small>利用可能</small>
          <strong>{availableCount}</strong>
        </div>

        <div>
          <small>利用可能な仕入先数</small>
          <strong>{supplierCount}</strong>
        </div>

        <div>
          <small>利用不可</small>
          <strong>
            {conditions.length - availableCount}
          </strong>
        </div>
      </div>

      {error && (
        <div className="si-error">{error}</div>
      )}

      {message && (
        <div className="si-success">{message}</div>
      )}

      {formOpen && (
        <SupplierIngredientForm
          key={editing?.id ?? 'new'}
          condition={editing}
          suppliers={suppliers}
          ingredients={ingredients}
          saving={saving}
          onSave={saveCondition}
          onCancel={() => {
            setFormOpen(false)
            setEditing(null)
          }}
        />
      )}

      <section className="si-panel">
        <div className="si-filters">
          <label>
            検索
            <div className="si-search">
              <Search size={18} />
              <input
                placeholder="食材・仕入先名"
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
            </div>
          </label>

          <label>
            仕入先
            <select
              value={supplierFilter}
              onChange={e =>
                setSupplierFilter(e.target.value)
              }
            >
              <option value="all">すべて</option>

              {suppliers.map(s => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>

          <label>
            食材
            <select
              value={ingredientFilter}
              onChange={e => {
                setIngredientFilter(e.target.value)

                if (e.target.value === 'all') {
                  setSortOrder('default')
                }
              }}
            >
              <option value="all">すべて</option>

              {ingredients.map(i => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
            </select>
          </label>

          <label>
            利用状態
            <select
              value={statusFilter}
              onChange={e =>
                setStatusFilter(e.target.value)
              }
            >
              <option value="all">すべて</option>
              <option value="available">利用可能</option>
              <option value="unavailable">利用不可</option>
              <option value="inactive">条件無効</option>
            </select>
          </label>

          <label>
            並べ替え
            <select
              value={sortOrder}
              onChange={e =>
                setSortOrder(e.target.value)
              }
            >
              <option value="default">標準</option>

              <option
                value="unit-price"
                disabled={ingredientFilter === 'all'}
              >
                仕入単価が安い順
              </option>

              <option value="minimum-amount">
                最低発注金額が安い順
              </option>

              <option value="lead-time">
                納品日数が短い順
              </option>
            </select>
          </label>
        </div>

        <p className="si-muted">
          {filtered.length}件 / 全{conditions.length}件
        </p>

        {loading ? (
          <p>読み込み中...</p>
        ) : (
          <div className="si-table-wrapper">
            <table className="si-table">
              <thead>
                <tr>
                  <th>食材</th>
                  <th>仕入先</th>
                  <th>包装数量</th>
                  <th>包装価格</th>
                  <th>仕入単価</th>
                  <th>最低発注</th>
                  <th>最低発注金額</th>
                  <th>納品日数</th>
                  <th>利用状態</th>
                  <th>操作</th>
                </tr>
              </thead>

              <tbody>
                {filtered.map(c => (
                  <tr key={c.id}>
                    <td data-label="食材">
                      <strong>{c.ingredient_name}</strong>
                    </td>

                    <td data-label="仕入先">
                      {c.supplier_name}
                    </td>

                    <td data-label="包装数量">
                      {formatDecimal(c.package_quantity)}
                      {unitLabel(c.unit)}
                    </td>

                    <td data-label="包装価格">
                      {formatDecimal(c.package_price)}円
                    </td>

                    <td
                      data-label="仕入単価"
                      className="si-price"
                    >
                      {formatDecimal(c.unit_price)}
                      円/{unitLabel(c.unit)}
                    </td>

                    <td data-label="最低発注">
                      {c.minimum_order_packages}包装
                      <small>
                        {formatDecimal(
                          c.minimum_order_quantity,
                        )}
                        {unitLabel(c.unit)}
                      </small>
                    </td>

                    <td data-label="最低発注金額">
                      {formatDecimal(
                        c.minimum_order_amount,
                      )}
                      円
                    </td>

                    <td data-label="納品日数">
                      {c.lead_time_days}日
                    </td>

                    <td data-label="利用状態">
                      <span
                        className={
                          c.is_available
                            ? 'si-active'
                            : 'si-inactive'
                        }
                      >
                        {c.is_available
                          ? '利用可能'
                          : !c.is_active
                            ? '条件無効'
                            : '親マスター無効'}
                      </span>
                    </td>

                    <td data-label="操作">
                      <div className="si-actions">
                        <button
                          className="si-secondary"
                          disabled={saving || formOpen}
                          onClick={() => {
                            setEditing(c)
                            setFormOpen(true)
                            setMessage('')
                            window.scrollTo({
                              top: 0,
                              behavior: 'smooth',
                            })
                          }}
                        >
                          <Pencil size={14} />
                          編集
                        </button>

                        <button
                          className="si-secondary"
                          disabled={saving || formOpen}
                          onClick={() =>
                            void changeActive(c)
                          }
                        >
                          {c.is_active
                            ? '無効化'
                            : '有効化'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}

                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={10} className="si-empty">
                      該当する仕入条件がありません。
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

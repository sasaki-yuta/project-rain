import {
  useCallback,
  useEffect,
  useState,
} from 'react'

import { api } from '../api/client'
import type { components } from '../api/schema'

import IngredientForm from
  '../features/ingredients/IngredientForm'

import {
  formatDecimal,
  ingredientError,
  unitLabels,
  storageLabels,
} from '../features/ingredients/ingredientUtils'

import './IngredientsPage.css'
import { useStore } from '../contexts/StoreContext'

type Ingredient =
  components['schemas']['Ingredient']

type IngredientCategory =
  components['schemas']['IngredientCategory']

type IngredientUpdate =
  components['schemas']['IngredientUpdate']

export default function IngredientsPage() {
  const { storeId, loading, error } = useStore()

  // デバッグ用に追加
  console.log('IngredientsPage storeId:', storeId)

  if (loading) {
    return <p>店舗情報を読み込み中...</p>
  }

  if (error) {
    return <p role="alert">{error}</p>
  }

  if (!storeId) {
    return <p>店舗を選択してください。</p>
  }

  return (
    <IngredientsContent
      key={storeId}
      storeId={storeId}
    />
  )
}

function IngredientsContent({
  storeId,
}: {
  storeId: number
}) {
  const [ingredients, setIngredients] =
    useState<Ingredient[]>([])

  const [categories, setCategories] =
    useState<IngredientCategory[]>([])

  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] =
    useState('all')

  const [statusFilter, setStatusFilter] =
    useState('all')

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const [formOpen, setFormOpen] = useState(false)

  const [editing, setEditing] =
    useState<Ingredient | null>(null)

  const loadData = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true)
      setError('')

      try {
        const [ingredientResult, categoryResult] =
          await Promise.all([
            api.GET('/api/ingredients', {
              params: {
                query: { store_id: storeId },
              },
              signal,
            }),

            api.GET('/api/ingredient-categories', {
              params: {
                query: { store_id: storeId },
              },
              signal,
            }),
          ])

        if (
          ingredientResult.error ||
          !ingredientResult.data
        ) {
          throw new Error('食材一覧の取得に失敗しました。')
        }

        if (
          categoryResult.error ||
          !categoryResult.data
        ) {
          throw new Error(
            '食材カテゴリの取得に失敗しました。',
          )
        }

        if (!signal?.aborted) {
          setIngredients(ingredientResult.data)
          setCategories(categoryResult.data)
        }
      } catch (e) {
        if (!signal?.aborted) {
          setError(
            e instanceof Error
              ? e.message
              : 'データ取得に失敗しました。',
          )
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

  function openCreate() {
    setEditing(null)
    setMessage('')
    setFormOpen(true)
  }

  function openEdit(item: Ingredient) {
    setEditing(item)
    setMessage('')
    setFormOpen(true)
  }

  async function saveIngredient(
    data: IngredientUpdate,
  ) {
    setSaving(true)
    setMessage('')

    try {
      if (editing) {
        const result = await api.PUT(
          '/api/ingredients/{id}',
          {
            params: {
              path: { id: editing.id },
              query: { store_id: storeId },
            },
            body: data,
          },
        )

        if (!result.response.ok) {
          throw new Error(
            ingredientError(
              result.error?.error ?? '更新に失敗しました。',
            ),
          )
        }
      } else {
        const result = await api.POST(
          '/api/ingredients',
          {
            body: {
              store_id: storeId,
              category_id: data.category_id,
              code: data.code,
              name: data.name,
              unit: data.unit,
              standard_unit_cost: data.standard_unit_cost,
              minimum_stock: data.minimum_stock,
              shelf_life_days: data.shelf_life_days,
              storage_type: data.storage_type,
            },
          },
        )

        if (!result.response.ok) {
          throw new Error(
            ingredientError(
              result.error?.error ?? '登録に失敗しました。',
            ),
          )
        }
      }

      setFormOpen(false)
      setEditing(null)
      setMessage('食材を保存しました。')

      await loadData()
    } finally {
      setSaving(false)
    }
  }

  async function changeActive(item: Ingredient) {
    const action = item.is_active
      ? '無効化'
      : '有効化'

    if (
      !window.confirm(
        `${item.name}を${action}しますか？`,
      )
    ) {
      return
    }

    setSaving(true)
    setError('')
    setMessage('')

    try {
      if (item.is_active) {
        const result = await api.DELETE(
          '/api/ingredients/{id}',
          {
            params: {
              path: { id: item.id },
              query: { store_id: storeId },
            },
          },
        )

        if (!result.response.ok) {
          throw new Error(
            ingredientError(
              result.error?.error ?? '無効化に失敗しました。',
            ),
          )
        }
      } else {
        const result = await api.PUT(
          '/api/ingredients/{id}',
          {
            params: {
              path: { id: item.id },
              query: { store_id: storeId },
            },
            body: {
              category_id: item.category_id,
              code: item.code,
              name: item.name,
              unit: item.unit,
              standard_unit_cost: item.standard_unit_cost,
              minimum_stock: item.minimum_stock,
              shelf_life_days: item.shelf_life_days,
              storage_type: item.storage_type,
              is_active: true,
            },
          },
        )

        if (!result.response.ok) {
          throw new Error(
            ingredientError(
              result.error?.error ?? '有効化に失敗しました。',
            ),
          )
        }
      }

      setMessage(`${item.name}を${action}しました。`)
      await loadData()
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : '状態変更に失敗しました。',
      )
    } finally {
      setSaving(false)
    }
  }

  const activeCount = ingredients.filter(
    item => item.is_active,
  ).length

  const filtered = ingredients.filter(item => {
    const keyword = search.trim().toLowerCase()

    const matchesSearch =
      item.name.toLowerCase().includes(keyword) ||
      item.code.toLowerCase().includes(keyword)

    const matchesCategory =
      categoryFilter === 'all' ||
      item.category_id === Number(categoryFilter)

    const matchesStatus =
      statusFilter === 'all' ||
      item.is_active === (statusFilter === 'active')

    return (
      matchesSearch &&
      matchesCategory &&
      matchesStatus
    )
  })

  return (
    <section className="ingredients-page">
      <div className="ing-page-header">
        <div>
          <p className="ing-hint">
            マスター管理 / 食材管理
          </p>

          <h1>食材管理</h1>

          <p className="ing-hint">
            店舗ID：{storeId}
          </p>
        </div>

        <button
          disabled={
            loading ||
            saving ||
            formOpen ||
            !categories.some(c => c.is_active)
          }
          onClick={openCreate}
        >
          ＋ 新規食材登録
        </button>
      </div>

      <div className="ing-stats">
        <div>
          <span>登録食材</span>
          <strong>{ingredients.length}</strong>
        </div>

        <div>
          <span>有効食材</span>
          <strong className="ing-active">
            {activeCount}
          </strong>
        </div>

        <div>
          <span>無効食材</span>
          <strong>
            {ingredients.length - activeCount}
          </strong>
        </div>
      </div>

      {error && (
        <div role="alert" className="ing-error">
          {error}
        </div>
      )}

      {message && (
        <div role="status" className="ing-success">
          {message}
        </div>
      )}

      {formOpen && (
        <IngredientForm
          key={editing?.id ?? 'new'}
          ingredient={editing}
          categories={categories}
          saving={saving}
          onSave={saveIngredient}
          onCancel={() => {
            setFormOpen(false)
            setEditing(null)
          }}
        />
      )}

      <div className="ing-filters">
        <input
          aria-label="食材検索"
          value={search}
          placeholder="食材名・コードで検索"
          onChange={e => setSearch(e.target.value)}
        />

        <select
          aria-label="カテゴリ"
          value={categoryFilter}
          onChange={e =>
            setCategoryFilter(e.target.value)
          }
        >
          <option value="all">
            すべてのカテゴリ
          </option>

          {categories.map(c => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          aria-label="状態"
          value={statusFilter}
          onChange={e =>
            setStatusFilter(e.target.value)
          }
        >
          <option value="all">すべての状態</option>
          <option value="active">有効</option>
          <option value="inactive">無効</option>
        </select>

        <button
          className="ing-secondary"
          disabled={loading || saving || formOpen}
          onClick={() => void loadData()}
        >
          更新
        </button>
      </div>

      {loading ? (
        <p>読み込み中...</p>
      ) : (
        <>
          <p className="ing-hint">
            {filtered.length} 件の食材
          </p>

          <div className="ing-table-wrapper">
            <table className="ing-table">
              <thead>
                <tr>
                  <th>コード</th>
                  <th>食材名</th>
                  <th>カテゴリ</th>
                  <th>基準単価</th>
                  <th>最低在庫量</th>
                  <th>保存方法</th>
                  <th>保存日数</th>
                  <th>状態</th>
                  <th>操作</th>
                </tr>
              </thead>

              <tbody>
                {filtered.map(item => (
                  <tr key={item.id}>
                    <td data-label="コード">
                      {item.code}
                    </td>

                    <td data-label="食材名">
                      <strong>{item.name}</strong>
                    </td>

                    <td data-label="カテゴリ">
                      {item.category_name}
                    </td>

                    <td data-label="基準単価">
                      <span className="ing-price">
                        {formatDecimal(
                          item.standard_unit_cost,
                        )}
                        円/{unitLabels[item.unit]}
                      </span>
                    </td>

                    <td data-label="最低在庫量">
                      {formatDecimal(item.minimum_stock)}
                      {' '}
                      {unitLabels[item.unit]}
                    </td>

                    <td data-label="保存方法">
                      {storageLabels[item.storage_type]}
                    </td>

                    <td data-label="保存日数">
                      {item.shelf_life_days === null
                        ? '未設定'
                        : `${item.shelf_life_days}日`}
                    </td>

                    <td data-label="状態">
                      <span
                        className={
                          item.is_active
                            ? 'ing-active'
                            : 'ing-inactive'
                        }
                      >
                        {item.is_active ? '有効' : '無効'}
                      </span>
                    </td>

                    <td data-label="操作">
                      <div className="ing-row-actions">
                        <button
                          className="ing-secondary"
                          disabled={saving || formOpen}
                          onClick={() => openEdit(item)}
                        >
                          編集
                        </button>

                        <button
                          className="ing-secondary"
                          disabled={saving || formOpen}
                          onClick={() =>
                            void changeActive(item)
                          }
                        >
                          {item.is_active
                            ? '無効化'
                            : '有効化'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}

                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={9}>
                      該当する食材がありません。
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}

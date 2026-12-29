import {
  useCallback,
  useEffect,
  useState,
} from 'react'

import {
  Plus,
  Pencil,
  RefreshCw,
  Search,
} from 'lucide-react'

import { api } from '../api/client'
import { useStore } from '../contexts/StoreContext'
import IngredientCategoryForm from '../features/ingredient-categories/IngredientCategoryForm'
import type { components } from '../api/schema'

type Category =
  components['schemas']['IngredientCategory']

type CategoryUpdate =
  components['schemas']['IngredientCategoryUpdate']

function errorMessage(message?: string) {
  switch (message) {
    case 'Category contains active ingredients':
      return '有効な所属食材があるため無効化できません'

    case 'Category name already exists':
      return '同じカテゴリ名が登録されています'

    case 'Invalid category data':
      return '入力内容を確認してください'

    case 'Category not found':
      return 'カテゴリが見つかりません'

    default:
      return message ?? '処理に失敗しました'
  }
}

export default function IngredientCategoriesPage() {
  const { storeId, loading } = useStore()

  if (!storeId) {
    return (
      <p>
        {loading ? '店舗情報を取得中...' : '店舗が未登録です'}
      </p>
    )
  }

  return (
    <CategoryManager
      key={storeId}
      storeId={storeId}
    />
  )
}

function CategoryManager({ storeId }: { storeId: number }) {
  const [categories, setCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Category | null>(null)

  const loadData = useCallback(async () => {
    setLoading(true)
    setError('')

    try {
      const result = await api.GET('/api/ingredient-categories', {
        params: {
          query: { store_id: storeId },
        },
      })

      if (!result.response.ok || !result.data) {
        throw new Error('カテゴリ取得に失敗しました')
      }

      setCategories(result.data)
    } catch {
      setError('カテゴリ取得に失敗しました')
    } finally {
      setLoading(false)
    }
  }, [storeId])

  useEffect(() => {
    void loadData()
  }, [loadData])

  async function saveCategory(data: CategoryUpdate) {
    setSaving(true)
    setMessage('')

    try {
      if (editing) {
        const result = await api.PUT(
          '/api/ingredient-categories/{id}',
          {
            params: {
              path: { id: editing.id },
              query: { store_id: storeId },
            },
            body: data,
          },
        )

        if (!result.response.ok) {
          throw new Error(errorMessage(result.error?.error))
        }
      } else {
        const result = await api.POST(
          '/api/ingredient-categories',
          {
            body: {
              store_id: storeId,
              name: data.name,
              description: data.description,
              sort_order: data.sort_order,
            },
          },
        )

        if (!result.response.ok) {
          throw new Error(errorMessage(result.error?.error))
        }
      }

      setFormOpen(false)
      setEditing(null)
      setMessage('カテゴリを保存しました')

      await loadData()
    } finally {
      setSaving(false)
    }
  }

  async function toggleActive(category: Category) {
    const action = category.is_active ? '無効化' : '有効化'

    if (!window.confirm(
      `${category.name}を${action}しますか？`,
    )) {
      return
    }

    setSaving(true)
    setError('')
    setMessage('')

    try {
      if (category.is_active) {
        const result = await api.DELETE(
          '/api/ingredient-categories/{id}',
          {
            params: {
              path: { id: category.id },
              query: { store_id: storeId },
            },
          },
        )

        if (!result.response.ok) {
          throw new Error(errorMessage(result.error?.error))
        }
      } else {
        const result = await api.PUT(
          '/api/ingredient-categories/{id}',
          {
            params: {
              path: { id: category.id },
              query: { store_id: storeId },
            },
            body: {
              name: category.name,
              description: category.description,
              sort_order: category.sort_order,
              is_active: true,
            },
          },
        )

        if (!result.response.ok) {
          throw new Error(errorMessage(result.error?.error))
        }
      }

      setMessage(`カテゴリを${action}しました`)
      await loadData()
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : '操作に失敗しました',
      )
    } finally {
      setSaving(false)
    }
  }

  const activeCount =
    categories.filter(c => c.is_active).length

  const nextSortOrder = Math.min(
    999999,
    Math.max(0, ...categories.map(c => c.sort_order)) + 10,
  )

  const filtered = categories
    .filter(c => {
      const matchesSearch = c.name
        .toLowerCase()
        .includes(search.trim().toLowerCase())

      const matchesStatus =
        statusFilter === 'all' ||
        (statusFilter === 'active' && c.is_active) ||
        (statusFilter === 'inactive' && !c.is_active)

      return matchesSearch && matchesStatus
    })
    .sort((a, b) =>
      a.sort_order - b.sort_order || a.id - b.id,
    )

  return (
    <div>
      <div className="page-heading heading-actions">
        <div>
          <h1>食材カテゴリ管理</h1>
          <p>食材の分類と表示順を管理します</p>
        </div>

        <button
          className="button-primary"
          disabled={loading || saving || formOpen}
          onClick={() => {
            setEditing(null)
            setMessage('')
            setFormOpen(true)
          }}
        >
          <Plus size={18} />
          新規カテゴリ登録
        </button>
      </div>

      <div className="stats-grid">
        <div className="stat-card">
          <span>登録カテゴリ</span>
          <strong>{categories.length}</strong>
        </div>

        <div className="stat-card">
          <span>有効カテゴリ</span>
          <strong className="text-success">
            {activeCount}
          </strong>
        </div>

        <div className="stat-card">
          <span>無効カテゴリ</span>
          <strong>{categories.length - activeCount}</strong>
        </div>
      </div>

      {error && (
        <div className="error-message">{error}</div>
      )}

      {message && (
        <div className="success-message">{message}</div>
      )}

      {formOpen && (
        <IngredientCategoryForm
          key={editing?.id ?? 'new'}
          category={editing}
          nextSortOrder={nextSortOrder}
          saving={saving}
          onSave={saveCategory}
          onCancel={() => setFormOpen(false)}
        />
      )}

      <section className="panel">
        <div className="filter-bar">
          <div className="search-box">
            <Search size={18} />

            <input
              value={search}
              placeholder="カテゴリ名で検索"
              onChange={e => setSearch(e.target.value)}
            />
          </div>

          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
          >
            <option value="all">すべて</option>
            <option value="active">有効</option>
            <option value="inactive">無効</option>
          </select>

          <button
            className="button-secondary"
            disabled={loading || saving || formOpen}
            onClick={() => void loadData()}
          >
            <RefreshCw size={16} />
            更新
          </button>
        </div>

        {loading ? (
          <p>データ取得中...</p>
        ) : (
          <>
            <p className="muted">
              {filtered.length}件のカテゴリ
            </p>

            <div className="table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>表示順</th>
                    <th>カテゴリ名</th>
                    <th>説明</th>
                    <th>状態</th>
                    <th>操作</th>
                  </tr>
                </thead>

                <tbody>
                  {filtered.map(c => (
                    <tr key={c.id}>
                      <td>{c.sort_order}</td>
                      <td>{c.name}</td>
                      <td>{c.description ?? '—'}</td>

                      <td>
                        <span className={
                          c.is_active
                            ? 'status-active'
                            : 'status-inactive'
                        }>
                          {c.is_active ? '有効' : '無効'}
                        </span>
                      </td>

                      <td>
                        <div className="table-actions">
                          <button
                            className="button-secondary"
                            disabled={saving || formOpen}
                            onClick={() => {
                              setEditing(c)
                              setMessage('')
                              setFormOpen(true)
                            }}
                          >
                            <Pencil size={15} />
                            編集
                          </button>

                          <button
                            className="button-secondary"
                            disabled={saving || formOpen}
                            onClick={() => void toggleActive(c)}
                          >
                            {c.is_active ? '無効化' : '有効化'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {filtered.length === 0 && (
              <p className="empty-message">
                該当するカテゴリがありません
              </p>
            )}
          </>
        )}
      </section>
    </div>
  )
}

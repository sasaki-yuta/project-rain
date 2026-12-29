import {
  useCallback,
  useEffect,
  useMemo,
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
import ProductForm from '../features/products/ProductForm'
import type { components } from '../api/schema'

type Product = components['schemas']['Product']
type Category = components['schemas']['ProductCategory']
type ProductUpdate = components['schemas']['ProductUpdate']

export default function ProductsPage() {
  const { storeId } = useStore()

  // 店舗切替時にフォームと一覧をリセットする
  if (!storeId) {
    return <p>店舗情報を取得中...</p>
  }

  return (
    <ProductManager
      key={storeId}
      storeId={storeId}
    />
  )
}

function ProductManager({ storeId }: { storeId: number }) {
  const [products, setProducts] = useState<Product[]>([])
  const [categories, setCategories] = useState<Category[]>([])

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Product | null>(null)

  const loadData = useCallback(async () => {
    setLoading(true)
    setError('')

    try {
      const [p, c] = await Promise.all([
        api.GET('/api/products', {
          params: { query: { store_id: storeId } },
        }),
        api.GET('/api/product-categories', {
          params: { query: { store_id: storeId } },
        }),
      ])

      if (!p.response.ok || !c.response.ok || !p.data || !c.data) {
        throw new Error('商品情報の取得に失敗しました')
      }

      setProducts(p.data)
      setCategories(c.data)
    } catch {
      setError('商品情報の取得に失敗しました')
    } finally {
      setLoading(false)
    }
  }, [storeId])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const filtered = useMemo(() => {
    const keyword = search.trim().toLowerCase()

    return products.filter(p => {
      const matchesSearch =
        `${p.code} ${p.name}`.toLowerCase().includes(keyword)

      const matchesCategory =
        categoryFilter === 'all' ||
        p.category_id === Number(categoryFilter)

      const matchesStatus =
        statusFilter === 'all' ||
        (statusFilter === 'active' && p.is_active) ||
        (statusFilter === 'inactive' && !p.is_active)

      return matchesSearch && matchesCategory && matchesStatus
    })
  }, [products, search, categoryFilter, statusFilter])

  function openCreate() {
    setEditing(null)
    setFormOpen(true)
    setMessage('')
  }

  function openEdit(product: Product) {
    setEditing(product)
    setFormOpen(true)
    setMessage('')
  }

  async function saveProduct(data: ProductUpdate) {
    setSaving(true)
    setMessage('')

    try {
      if (editing) {
        const result = await api.PUT('/api/products/{id}', {
          params: {
            path: { id: editing.id },
            query: { store_id: storeId },
          },
          body: data,
        })

        if (!result.response.ok) {
          throw new Error(
            result.error?.error ?? '商品更新に失敗しました',
          )
        }
      } else {
        const result = await api.POST('/api/products', {
          body: {
            store_id: storeId,
            category_id: data.category_id,
            code: data.code,
            name: data.name,
            description: data.description,
            selling_price: data.selling_price,
          },
        })

        if (!result.response.ok) {
          throw new Error(
            result.error?.error ?? '商品登録に失敗しました',
          )
        }
      }

      setFormOpen(false)
      setEditing(null)
      setMessage('商品を保存しました')

      await loadData()
    } finally {
      setSaving(false)
    }
  }

  async function toggleActive(product: Product) {
    const action = product.is_active ? '無効化' : '有効化'

    if (!window.confirm(
      `${product.name}を${action}しますか？`,
    )) {
      return
    }

    setSaving(true)
    setError('')
    setMessage('')

    try {
      if (product.is_active) {
        const result = await api.DELETE('/api/products/{id}', {
          params: {
            path: { id: product.id },
            query: { store_id: storeId },
          },
        })

        if (!result.response.ok) {
          throw new Error('商品無効化に失敗しました')
        }
      } else {
        const result = await api.PUT('/api/products/{id}', {
          params: {
            path: { id: product.id },
            query: { store_id: storeId },
          },
          body: {
            category_id: product.category_id,
            code: product.code,
            name: product.name,
            description: product.description,
            selling_price: product.selling_price,
            is_active: true,
          },
        })

        if (!result.response.ok) {
          throw new Error('商品有効化に失敗しました')
        }
      }

      setMessage(`商品を${action}しました`)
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

  const activeCount = products.filter(p => p.is_active).length

  return (
    <div>
      <div className="page-heading heading-actions">
        <div>
          <h1>商品管理</h1>
          <p>販売する料理・飲料の商品マスター管理</p>
        </div>

        <button
          className="button-primary"
          onClick={openCreate}
          disabled={saving || loading || formOpen}
        >
          <Plus size={18} />
          新規商品登録
        </button>
      </div>

      <div className="stats-grid">
        <div className="stat-card">
          <span>登録商品</span>
          <strong>{products.length}</strong>
        </div>

        <div className="stat-card">
          <span>有効商品</span>
          <strong className="text-success">{activeCount}</strong>
        </div>

        <div className="stat-card">
          <span>無効商品</span>
          <strong>{products.length - activeCount}</strong>
        </div>
      </div>

      {error && <div className="error-message">{error}</div>}

      {message && (
        <div className="success-message">{message}</div>
      )}

      {formOpen && (
        <ProductForm
          key={editing?.id ?? 'new'}
          product={editing}
          categories={categories}
          saving={saving}
          onSave={saveProduct}
          onCancel={() => setFormOpen(false)}
        />
      )}

      <section className="panel">
        <div className="filter-bar">
          <div className="search-box">
            <Search size={18} />
            <input
              value={search}
              placeholder="商品名・コードで検索"
              onChange={e => setSearch(e.target.value)}
            />
          </div>

          <select
            value={categoryFilter}
            onChange={e => setCategoryFilter(e.target.value)}
          >
            <option value="all">全カテゴリ</option>
            {categories.map(c => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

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
            <p className="muted">{filtered.length}件の商品</p>

            <div className="table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>コード</th>
                    <th>商品名</th>
                    <th>カテゴリ</th>
                    <th>販売価格</th>
                    <th>状態</th>
                    <th>操作</th>
                  </tr>
                </thead>

                <tbody>
                  {filtered.map(p => (
                    <tr key={p.id}>
                      <td>{p.code}</td>
                      <td>{p.name}</td>
                      <td>{p.category_name}</td>
                      <td className="price">
                        ¥{Number(p.selling_price).toLocaleString(
                          'ja-JP',
                          { maximumFractionDigits: 2 },
                        )}
                      </td>

                      <td>
                        <span className={
                          p.is_active
                            ? 'status-active'
                            : 'status-inactive'
                        }>
                          {p.is_active ? '有効' : '無効'}
                        </span>
                      </td>

                      <td>
                        <div className="table-actions">
                          <button
                            className="button-secondary"
                            disabled={saving || formOpen}
                            onClick={() => openEdit(p)}
                          >
                            <Pencil size={15} />
                            編集
                          </button>

                          <button
                            className="button-secondary"
                            disabled={saving || formOpen}
                            onClick={() => void toggleActive(p)}
                          >
                            {p.is_active ? '無効化' : '有効化'}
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
                該当する商品がありません
              </p>
            )}
          </>
        )}
      </section>
    </div>
  )
}

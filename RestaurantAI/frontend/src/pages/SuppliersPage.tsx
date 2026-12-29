import {
  useCallback,
  useEffect,
  useState,
} from 'react'

import { api } from '../api/client'
import type { components } from '../api/schema'

import { useStore } from '../contexts/StoreContext'

import SupplierForm from
  '../features/suppliers/SupplierForm'

import {
  supplierError,
  toSupplierUpdate,
} from '../features/suppliers/supplierUtils'

import './SuppliersPage.css'

type Supplier = components['schemas']['Supplier']

type SupplierUpdate =
  components['schemas']['SupplierUpdate']

export default function SuppliersPage() {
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
    return <p role="alert">{error}</p>
  }

  if (!storeId || !selectedStore) {
    return <p>店舗を選択してください。</p>
  }

  return (
    <SuppliersContent
      key={storeId}
      storeId={storeId}
      storeName={selectedStore.name}
    />
  )
}

type ContentProps = {
  storeId: number
  storeName: string
}

function SuppliersContent({
  storeId,
  storeName,
}: ContentProps) {
  const [suppliers, setSuppliers] =
    useState<Supplier[]>([])

  const [search, setSearch] = useState('')

  const [statusFilter, setStatusFilter] =
    useState('all')

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const [formOpen, setFormOpen] =
    useState(false)

  const [editing, setEditing] =
    useState<Supplier | null>(null)

  const loadData = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true)
      setError('')

      try {
        const result = await api.GET(
          '/api/suppliers',
          {
            params: {
              query: {
                store_id: storeId,
              },
            },
            signal,
          },
        )

        if (signal?.aborted) {
          return
        }

        if (!result.response.ok || !result.data) {
          throw new Error(
            supplierError(
              result.error?.error ??
                '仕入先一覧の取得に失敗しました。',
            ),
          )
        }

        setSuppliers(result.data)
      } catch (e) {
        if (!signal?.aborted) {
          setError(
            e instanceof Error
              ? e.message
              : '仕入先一覧の取得に失敗しました。',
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

  const activeCount = suppliers.filter(
    supplier => supplier.is_active,
  ).length

  const filtered = suppliers.filter(supplier => {
    const keyword = search.trim().toLowerCase()

    const matchesSearch = [
      supplier.code,
      supplier.name,
      supplier.contact_name,
      supplier.address,
      supplier.phone,
      supplier.email,
    ].some(value =>
      (value ?? '')
        .toLowerCase()
        .includes(keyword),
    )

    const matchesStatus =
      statusFilter === 'all' ||
      supplier.is_active ===
        (statusFilter === 'active')

    return matchesSearch && matchesStatus
  })

  function openCreate() {
    setEditing(null)
    setError('')
    setMessage('')
    setFormOpen(true)
  }

  function openEdit(supplier: Supplier) {
    setEditing(supplier)
    setError('')
    setMessage('')
    setFormOpen(true)
  }

  async function saveSupplier(
    data: SupplierUpdate,
  ) {
    setSaving(true)
    setError('')
    setMessage('')

    try {
      if (editing) {
        if (
          editing.is_active &&
          !data.is_active &&
          !window.confirm(
            `${editing.name}を無効化しますか？`,
          )
        ) {
          return
        }

        const result = await api.PUT(
          '/api/suppliers/{id}',
          {
            params: {
              path: {
                id: editing.id,
              },
              query: {
                store_id: storeId,
              },
            },
            body: data,
          },
        )

        if (!result.response.ok) {
          throw new Error(
            supplierError(
              result.error?.error ??
                '仕入先情報の更新に失敗しました。',
            ),
          )
        }
      } else {
        const result = await api.POST(
          '/api/suppliers',
          {
            body: {
              store_id: storeId,
              code: data.code,
              name: data.name,
              contact_name: data.contact_name,
              phone: data.phone,
              email: data.email,
              address: data.address,
              notes: data.notes,
            },
          },
        )

        if (!result.response.ok) {
          throw new Error(
            supplierError(
              result.error?.error ??
                '仕入先の登録に失敗しました。',
            ),
          )
        }
      }

      setFormOpen(false)
      setEditing(null)

      setMessage(
        '仕入先情報を保存しました。',
      )

      await loadData()
    } finally {
      setSaving(false)
    }
  }

  async function changeActive(
    supplier: Supplier,
  ) {
    const action = supplier.is_active
      ? '無効化'
      : '有効化'

    if (
      !window.confirm(
        `${supplier.name}を${action}しますか？`,
      )
    ) {
      return
    }

    setSaving(true)
    setError('')
    setMessage('')

    try {
      if (supplier.is_active) {
        const result = await api.DELETE(
          '/api/suppliers/{id}',
          {
            params: {
              path: {
                id: supplier.id,
              },
              query: {
                store_id: storeId,
              },
            },
          },
        )

        if (!result.response.ok) {
          throw new Error(
            supplierError(
              result.error?.error ??
                '仕入先の無効化に失敗しました。',
            ),
          )
        }
      } else {
        const result = await api.PUT(
          '/api/suppliers/{id}',
          {
            params: {
              path: {
                id: supplier.id,
              },
              query: {
                store_id: storeId,
              },
            },
            body: {
              ...toSupplierUpdate(supplier),
              is_active: true,
            },
          },
        )

        if (!result.response.ok) {
          throw new Error(
            supplierError(
              result.error?.error ??
                '仕入先の有効化に失敗しました。',
            ),
          )
        }
      }

      setMessage(
        `${supplier.name}を${action}しました。`,
      )

      await loadData()
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : '仕入先状態の変更に失敗しました。',
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="suppliers-page">
      <div className="sup-page-header">
        <div>
          <p className="sup-hint">
            マスター管理 / 仕入先管理
          </p>

          <h1>仕入先管理</h1>

          <p className="sup-hint">
            管理対象店舗：{storeName}
            （ID：{storeId}）
          </p>
        </div>

        <button
          disabled={
            saving || loading || formOpen
          }
          onClick={openCreate}
        >
          ＋ 新規仕入先登録
        </button>
      </div>

      <div className="sup-stats">
        <div>
          <span>登録仕入先</span>
          <strong>{suppliers.length}</strong>
        </div>

        <div>
          <span>有効仕入先</span>
          <strong className="sup-active">
            {activeCount}
          </strong>
        </div>

        <div>
          <span>無効仕入先</span>
          <strong>
            {suppliers.length - activeCount}
          </strong>
        </div>
      </div>

      {error && (
        <div className="sup-error" role="alert">
          {error}
        </div>
      )}

      {message && (
        <div className="sup-success" role="status">
          {message}
        </div>
      )}

      {formOpen && (
        <SupplierForm
          key={editing?.id ?? 'new'}
          supplier={editing}
          saving={saving}
          onSave={saveSupplier}
          onCancel={() => {
            setFormOpen(false)
            setEditing(null)
          }}
        />
      )}

      <div className="sup-filters">
        <input
          aria-label="仕入先検索"
          placeholder="仕入先名・コード・担当者など"
          value={search}
          onChange={e =>
            setSearch(e.target.value)
          }
        />

        <select
          aria-label="仕入先状態"
          value={statusFilter}
          onChange={e =>
            setStatusFilter(e.target.value)
          }
        >
          <option value="all">
            すべての状態
          </option>

          <option value="active">
            有効
          </option>

          <option value="inactive">
            無効
          </option>
        </select>

        <button
          className="sup-secondary"
          disabled={
            loading || saving || formOpen
          }
          onClick={() => {
            setMessage('')
            void loadData()
          }}
        >
          更新
        </button>
      </div>

      {loading ? (
        <p>読み込み中...</p>
      ) : (
        <>
          <p className="sup-hint">
            {filtered.length} 件の仕入先
          </p>

          <div className="sup-table-wrapper">
            <table className="sup-table">
              <thead>
                <tr>
                  <th>コード</th>
                  <th>仕入先名</th>
                  <th>担当者</th>
                  <th>電話番号</th>
                  <th>メールアドレス</th>
                  <th>所在地</th>
                  <th>状態</th>
                  <th>操作</th>
                </tr>
              </thead>

              <tbody>
                {filtered.map(supplier => (
                  <tr key={supplier.id}>
                    <td data-label="コード">
                      {supplier.code}
                    </td>

                    <td data-label="仕入先名">
                      <strong>
                        {supplier.name}
                      </strong>
                    </td>

                    <td data-label="担当者">
                      {supplier.contact_name ??
                        '未設定'}
                    </td>

                    <td data-label="電話番号">
                      {supplier.phone ??
                        '未設定'}
                    </td>

                    <td data-label="メール">
                      {supplier.email ??
                        '未設定'}
                    </td>

                    <td data-label="所在地">
                      {supplier.address ??
                        '未設定'}
                    </td>

                    <td data-label="状態">
                      <span
                        className={
                          supplier.is_active
                            ? 'sup-active'
                            : 'sup-inactive'
                        }
                      >
                        {supplier.is_active
                          ? '有効'
                          : '無効'}
                      </span>
                    </td>

                    <td data-label="操作">
                      <div className="sup-row-actions">
                        <button
                          className="sup-secondary"
                          disabled={
                            saving || formOpen
                          }
                          onClick={() =>
                            openEdit(supplier)
                          }
                        >
                          編集
                        </button>

                        <button
                          className="sup-secondary"
                          disabled={
                            saving || formOpen
                          }
                          onClick={() =>
                            void changeActive(
                              supplier,
                            )
                          }
                        >
                          {supplier.is_active
                            ? '無効化'
                            : '有効化'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}

                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={8}>
                      該当する仕入先がありません。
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

import { useState } from 'react'

import { api } from '../api/client'
import type { components } from '../api/schema'

import { useStore } from '../contexts/StoreContext'

import StoreForm from '../features/stores/StoreForm'

import {
  storeError,
  toStoreUpdate,
} from '../features/stores/storeUtils'

import './StoresPage.css'

type Store = components['schemas']['Store']

type StoreUpdate =
  components['schemas']['StoreUpdate']

export default function StoresPage() {
  const {
    stores,
    storeId,
    refreshStores,
    loading,
    error: contextError,
  } = useStore()

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] =
    useState('all')

  const [formOpen, setFormOpen] = useState(false)

  const [editing, setEditing] =
    useState<Store | null>(null)

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const activeCount = stores.filter(
    store => store.is_active,
  ).length

  const filtered = stores.filter(store => {
    const keyword = search.trim().toLowerCase()

    const matchesSearch =
      store.code.toLowerCase().includes(keyword) ||
      store.name.toLowerCase().includes(keyword) ||
      (store.address ?? '')
        .toLowerCase()
        .includes(keyword)

    const matchesStatus =
      statusFilter === 'all' ||
      store.is_active ===
        (statusFilter === 'active')

    return matchesSearch && matchesStatus
  })

  function openCreate() {
    setEditing(null)
    setError('')
    setMessage('')
    setFormOpen(true)
  }

  function openEdit(store: Store) {
    setEditing(store)
    setError('')
    setMessage('')
    setFormOpen(true)
  }

  async function reloadAfterSave() {
    try {
      await refreshStores()
    } catch {
      setError(
        '保存は完了しましたが、店舗一覧の更新に失敗しました。更新ボタンを押してください。',
      )
    }
  }

  async function saveStore(data: StoreUpdate) {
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
          '/api/stores/{id}',
          {
            params: {
              path: { id: editing.id },
            },
            body: data,
          },
        )

        if (!result.response.ok) {
          throw new Error(
            storeError(
              result.error?.error ??
                '店舗情報の更新に失敗しました。',
            ),
          )
        }
      } else {
        const result = await api.POST(
          '/api/stores',
          {
            body: {
              code: data.code,
              name: data.name,
              address: data.address,
              phone: data.phone,
              email: data.email,
              latitude: data.latitude,
              longitude: data.longitude,
              timezone: data.timezone,
              seating_capacity:
                data.seating_capacity,
              opened_on: data.opened_on,
              notes: data.notes,
            },
          },
        )

        if (!result.response.ok) {
          throw new Error(
            storeError(
              result.error?.error ??
                '店舗登録に失敗しました。',
            ),
          )
        }
      }

      setFormOpen(false)
      setEditing(null)
      setMessage('店舗情報を保存しました。')

      await reloadAfterSave()
    } finally {
      setSaving(false)
    }
  }

  async function changeActive(store: Store) {
    const action = store.is_active
      ? '無効化'
      : '有効化'

    if (
      !window.confirm(
        `${store.name}を${action}しますか？`,
      )
    ) {
      return
    }

    setSaving(true)
    setError('')
    setMessage('')

    try {
      if (store.is_active) {
        const result = await api.DELETE(
          '/api/stores/{id}',
          {
            params: {
              path: { id: store.id },
            },
          },
        )

        if (!result.response.ok) {
          throw new Error(
            storeError(
              result.error?.error ??
                '店舗の無効化に失敗しました。',
            ),
          )
        }
      } else {
        const result = await api.PUT(
          '/api/stores/{id}',
          {
            params: {
              path: { id: store.id },
            },
            body: {
              ...toStoreUpdate(store),
              is_active: true,
            },
          },
        )

        if (!result.response.ok) {
          throw new Error(
            storeError(
              result.error?.error ??
                '店舗の有効化に失敗しました。',
            ),
          )
        }
      }

      setMessage(
        `${store.name}を${action}しました。`,
      )

      await reloadAfterSave()
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : '店舗状態の変更に失敗しました。',
      )
    } finally {
      setSaving(false)
    }
  }

  async function handleRefresh() {
    setError('')
    setMessage('')

    try {
      await refreshStores()
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : '店舗一覧の更新に失敗しました。',
      )
    }
  }

  return (
    <section className="stores-page">
      <div className="st-page-header">
        <div>
          <p className="st-hint">
            マスター管理 / 店舗管理
          </p>

          <h1>店舗管理</h1>

          <p className="st-hint">
            全店舗の登録・編集・状態管理
          </p>
        </div>

        <button
          disabled={saving || formOpen || loading}
          onClick={openCreate}
        >
          ＋ 新規店舗登録
        </button>
      </div>

      <div className="st-stats">
        <div>
          <span>登録店舗</span>
          <strong>{stores.length}</strong>
        </div>

        <div>
          <span>有効店舗</span>
          <strong className="st-active">
            {activeCount}
          </strong>
        </div>

        <div>
          <span>無効店舗</span>
          <strong>
            {stores.length - activeCount}
          </strong>
        </div>
      </div>

      {(error || contextError) && (
        <div className="st-error" role="alert">
          {error || contextError}
        </div>
      )}

      {message && (
        <div className="st-success" role="status">
          {message}
        </div>
      )}

      {formOpen && (
        <StoreForm
          key={editing?.id ?? 'new'}
          store={editing}
          saving={saving}
          onSave={saveStore}
          onCancel={() => {
            setFormOpen(false)
            setEditing(null)
          }}
        />
      )}

      <div className="st-filters">
        <input
          aria-label="店舗検索"
          placeholder="店舗名・コード・所在地で検索"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />

        <select
          aria-label="店舗状態"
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
          className="st-secondary"
          disabled={loading || saving || formOpen}
          onClick={() => void handleRefresh()}
        >
          更新
        </button>
      </div>

      {loading ? (
        <p>読み込み中...</p>
      ) : (
        <>
          <p className="st-hint">
            {filtered.length} 件の店舗
          </p>

          <div className="st-table-wrapper">
            <table className="st-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>店舗コード</th>
                  <th>店舗名</th>
                  <th>所在地</th>
                  <th>電話番号</th>
                  <th>座席数</th>
                  <th>開店日</th>
                  <th>状態</th>
                  <th>操作</th>
                </tr>
              </thead>

              <tbody>
                {filtered.map(store => (
                  <tr key={store.id}>
                    <td data-label="ID">
                      {store.id}
                    </td>

                    <td data-label="店舗コード">
                      {store.code}
                    </td>

                    <td data-label="店舗名">
                      <strong>{store.name}</strong>

                      {store.id === storeId &&
                        store.is_active && (
                          <span className="st-selected">
                            選択中
                          </span>
                        )}
                    </td>

                    <td data-label="所在地">
                      {store.address ?? '未設定'}
                    </td>

                    <td data-label="電話番号">
                      {store.phone ?? '未設定'}
                    </td>

                    <td data-label="座席数">
                      {store.seating_capacity === null
                        ? '未設定'
                        : `${store.seating_capacity}席`}
                    </td>

                    <td data-label="開店日">
                      {store.opened_on ?? '未設定'}
                    </td>

                    <td data-label="状態">
                      <span
                        className={
                          store.is_active
                            ? 'st-active'
                            : 'st-inactive'
                        }
                      >
                        {store.is_active
                          ? '有効'
                          : '無効'}
                      </span>
                    </td>

                    <td data-label="操作">
                      <div className="st-row-actions">
                        <button
                          className="st-secondary"
                          disabled={saving || formOpen}
                          onClick={() =>
                            openEdit(store)
                          }
                        >
                          編集
                        </button>

                        <button
                          className="st-secondary"
                          disabled={saving || formOpen}
                          onClick={() =>
                            void changeActive(store)
                          }
                        >
                          {store.is_active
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
                      該当する店舗がありません。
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

import { useEffect, useState } from 'react'
import {
  Utensils,
  Tags,
  CheckCircle,
  Database,
} from 'lucide-react'

import { api } from '../api/client'
import { useStore } from '../contexts/StoreContext'

export default function DashboardPage() {
  const { storeId } = useStore()

  const [productCount, setProductCount] =
    useState<number | null>(null)

  const [activeCount, setActiveCount] =
    useState<number | null>(null)

  const [categoryCount, setCategoryCount] =
    useState<number | null>(null)

  const [status, setStatus] = useState('確認中')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!storeId) return

    let cancelled = false

    async function load() {
      setError('')
      setStatus('確認中')
      setProductCount(null)
      setActiveCount(null)
      setCategoryCount(null)

      try {
        const [products, categories, health] =
          await Promise.all([
            api.GET('/api/products', {
              params: { query: { store_id: storeId } },
            }),
            api.GET('/api/product-categories', {
              params: { query: { store_id: storeId } },
            }),
            api.GET('/api/health'),
          ])

        if (cancelled) return

        if (
          !products.response.ok ||
          !categories.response.ok ||
          !products.data ||
          !categories.data
        ) {
          throw new Error('集計データの取得に失敗しました')
        }

        setProductCount(products.data.length)

        setActiveCount(
          products.data.filter(p => p.is_active).length,
        )

        setCategoryCount(categories.data.length)

        setStatus(
          health.data?.status === 'ok'
            ? '正常稼働'
            : '接続異常',
        )
      } catch {
        if (!cancelled) {
          setStatus('確認失敗')
          setError('ダッシュボードの取得に失敗しました')
        }
      }
    }

    void load()

    return () => {
      cancelled = true
    }
  }, [storeId])

  return (
    <div>
      <div className="page-heading">
        <h1>ダッシュボード</h1>
        <p>店舗の経営状況とシステム情報</p>
      </div>

      {error && <div className="error-message">{error}</div>}

      <div className="stats-grid">
        <div className="stat-card">
          <Utensils />
          <span>登録商品数</span>
          <strong>{productCount ?? '—'}</strong>
        </div>

        <div className="stat-card">
          <CheckCircle />
          <span>有効商品数</span>
          <strong>{activeCount ?? '—'}</strong>
        </div>

        <div className="stat-card">
          <Tags />
          <span>商品カテゴリ数</span>
          <strong>{categoryCount ?? '—'}</strong>
        </div>

        <div className="stat-card">
          <Database />
          <span>システム状態</span>
          <strong className="status-text">{status}</strong>
        </div>
      </div>

      <section className="panel">
        <h2>経営ダッシュボード</h2>
        <p>
          売上・原価・利益・AI需要予測は
          今後のフェーズで追加します。
        </p>
      </section>
    </div>
  )
}

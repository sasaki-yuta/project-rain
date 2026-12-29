import {
  Menu,
  Store,
  UserCircle,
} from 'lucide-react'

import { useStore } from '../../contexts/StoreContext'

type Props = {
  onMenuClick: () => void
}

export default function Header({
  onMenuClick,
}: Props) {
  const {
    activeStores,
    storeId,
    setStoreId,
    loading,
  } = useStore()

  return (
    <header className="app-header">
      <div className="header-left">
        <button
          className="mobile-menu-button"
          onClick={onMenuClick}
          aria-label="メニューを開く"
        >
          <Menu size={24} />
        </button>

        <div className="store-selector">
          <Store size={18} />

          <select
            aria-label="管理対象店舗"
            value={storeId}
            disabled={
              loading || activeStores.length === 0
            }
            onChange={e =>
              setStoreId(Number(e.target.value))
            }
          >
            {loading ? (
              <option value={storeId}>
                読み込み中...
              </option>
            ) : activeStores.length === 0 ? (
              <option value={0}>
                有効な店舗がありません
              </option>
            ) : (
              activeStores.map(store => (
                <option
                  key={store.id}
                  value={store.id}
                >
                  {store.name}
                </option>
              ))
            )}
          </select>
        </div>
      </div>

      <div className="header-right">
        <UserCircle size={24} />
        <span>管理者</span>
      </div>
    </header>
  )
}

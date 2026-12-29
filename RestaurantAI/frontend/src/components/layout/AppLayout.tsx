import { useState } from 'react'
import { Outlet } from 'react-router-dom'

import Sidebar from './Sidebar'
import Header from './Header'
import { useStore } from '../../contexts/StoreContext'

export default function AppLayout() {
  const [menuOpen, setMenuOpen] = useState(false)
  const { error } = useStore()

  return (
    <div className="app-layout">
      <Sidebar
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
      />

      {menuOpen && (
        <button
          className="sidebar-overlay"
          aria-label="メニューを閉じる"
          onClick={() => setMenuOpen(false)}
        />
      )}

      <div className="app-main">
        <Header
          onMenuClick={() => setMenuOpen(v => !v)}
        />

        <main className="page-content">
          {error && (
            <div className="error-message">{error}</div>
          )}

          <Outlet />
        </main>
      </div>
    </div>
  )
}

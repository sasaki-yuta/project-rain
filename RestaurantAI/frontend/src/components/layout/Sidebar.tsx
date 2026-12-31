import { NavLink } from 'react-router-dom'

import {
  LayoutDashboard,
  Store,
  Utensils,
  Tags,
  Carrot,
  Truck,
  BookOpen,
  Package,
  ShoppingCart,
  Receipt,
  ChartNoAxesCombined,
  Calculator,
  Brain,
  Settings,
  ClipboardList,
  ChartColumnIncreasing,
} from 'lucide-react'

const menus = [
  {
    title: 'メイン',
    items: [
      {
        path: '/',
        label: 'ダッシュボード',
        icon: LayoutDashboard,
      },
    ],
  },
  {
    title: 'マスター管理',
    items: [
      { path: '/stores', label: '店舗管理', icon: Store },
      { path: '/products', label: '商品管理', icon: Utensils },
      { path: '/categories', label: '商品カテゴリ', icon: Tags },
      { path: '/ingredient-categories', label: '食材カテゴリ', icon: Tags,},
      { path: '/ingredients', label: '食材管理', icon: Carrot },
      { path: '/suppliers', label: '仕入先管理', icon: Truck },
      { label: '仕入条件管理', path: '/supplier-ingredients', icon: ClipboardList },
    ],
  },
  {
    title: '店舗運営',
    items: [
      { path: '/recipes', label: 'レシピ管理', icon: BookOpen },
      { path: '/sales', label: '売上管理', icon: Receipt },
      { path: '/sales-analysis', label: '売上分析', icon: ChartNoAxesCombined },
      { path: '/inventory', label: '在庫管理', icon: Package },
      { path: '/inventory-analysis', label: '在庫分析', icon: ChartColumnIncreasing },
      { path: '/purchases', label: '仕入れ管理', icon: ShoppingCart },
    ],
  },
  {
    title: '経営分析',
    items: [
      { path: '/simulation', label: '利益分析', icon: Calculator },
      { path: '/ai', label: 'AI経営支援', icon: Brain },
    ],
  },
  {
    title: 'システム',
    items: [
      { path: '/settings', label: 'システム設定', icon: Settings },
    ],
  },
]

type Props = {
  open: boolean
  onClose: () => void
}

export default function Sidebar({
  open,
  onClose,
}: Props) {
  return (
    <aside className={`sidebar ${open ? 'sidebar-open' : ''}`}>
      <div className="sidebar-brand">
        <Utensils size={28} />
        <div>
          <strong>Restaurant AI</strong>
          <small>Management System</small>
        </div>
      </div>

      <nav className="sidebar-nav">
        {menus.map(group => (
          <section key={group.title}>
            <div className="menu-group-title">
              {group.title}
            </div>

            {group.items.map(item => (
              <NavLink
                key={item.path}
                to={item.path}
                end={item.path === '/'}
                onClick={onClose}
                className={({ isActive }) =>
                  `menu-item ${isActive ? 'active' : ''}`
                }
              >
                <item.icon size={19} />
                <span>{item.label}</span>
              </NavLink>
            ))}
          </section>
        ))}
      </nav>

      <div className="sidebar-footer">
        Restaurant AI v0.11.0
      </div>
    </aside>
  )
}

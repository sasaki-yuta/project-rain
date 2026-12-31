import { BrowserRouter, Routes, Route } from 'react-router-dom'

import { StoreProvider } from './contexts/StoreContext'
import AppLayout from './components/layout/AppLayout'
import DashboardPage from './pages/DashboardPage'
import ProductsPage from './pages/ProductsPage'
import PlaceholderPage from './pages/PlaceholderPage'
import ProductCategoriesPage from './pages/ProductCategoriesPage'
import IngredientCategoriesPage from './pages/IngredientCategoriesPage'
import IngredientsPage from './pages/IngredientsPage'
import StoresPage from './pages/StoresPage'
import SuppliersPage from './pages/SuppliersPage'
import SupplierIngredientsPage from './pages/SupplierIngredientsPage'
import RecipesPage from './pages/RecipesPage'
import SalesPage from './pages/SalesPage'
import SalesAnalysisPage from './pages/SalesAnalysisPage'
import InventoryPage from './pages/InventoryPage'
import InventoryAnalysisPage from './pages/InventoryAnalysisPage'

import './styles/layout.css'

export default function App() {
  return (
    <StoreProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<AppLayout />}>
            <Route index element={<DashboardPage />} />

            <Route path="products" element={<ProductsPage />} />

            <Route
              path="stores"
              element={<StoresPage />}
            />

            <Route
              path="categories"
              element={<ProductCategoriesPage />}
            />

            <Route
              path="ingredient-categories"
              element={<IngredientCategoriesPage />}
            />

            <Route
              path="ingredients"
              element={<IngredientsPage />}
            />

            <Route
              path="suppliers"
              element={<SuppliersPage />}
            />

            <Route
              path="supplier-ingredients"
              element={<SupplierIngredientsPage />}
            />

            <Route
              path="recipes"
              element={<RecipesPage />}
            />

            <Route
              path="sales"
              element={<SalesPage />}
            />

            <Route
              path="sales-analysis"
              element={<SalesAnalysisPage />}
            />

            <Route
              path="inventory"
              element={<InventoryPage />}
            />

            <Route
              path="inventory-analysis"
              element={<InventoryAnalysisPage />}
            />

            <Route path="purchases" element={
              <PlaceholderPage title="仕入れ管理" />
            } />

            <Route path="simulation" element={
              <PlaceholderPage title="利益分析" />
            } />

            <Route path="ai" element={
              <PlaceholderPage title="AI経営支援" />
            } />

            <Route path="settings" element={
              <PlaceholderPage title="システム設定" />
            } />

            <Route path="*" element={
              <PlaceholderPage title="ページが見つかりません" />
            } />
          </Route>
        </Routes>
      </BrowserRouter>
    </StoreProvider>
  )
}

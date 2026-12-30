import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react'

import {
  BookOpen,
  Plus,
  Pencil,
  Ban,
  RotateCcw,
  Search,
  RefreshCw,
} from 'lucide-react'

import { api } from '../api/client'
import { useStore } from '../contexts/StoreContext'

import RecipeForm from '../features/recipes/RecipeForm'

import {
  averageDecimal,
  compareDecimal,
  formatMoney,
  formatNumber,
  formatRate,
  recipeError,
  toRecipeUpdate,
} from '../features/recipes/recipeUtils'

import type {
  Recipe,
  RecipeSummary,
  RecipeUpdate,
  RecipeCreate,
  Product,
  Ingredient,
} from '../features/recipes/recipeUtils'

import './RecipesPage.css'

export default function RecipesPage() {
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
    return <div className="rc-error">{error}</div>
  }

  if (!storeId) {
    return <p>有効な店舗を登録してください。</p>
  }

  return (
    <RecipesContent
      key={storeId}
      storeId={storeId}
      storeName={selectedStore?.name ?? ''}
    />
  )
}

type ContentProps = {
  storeId: number
  storeName: string
}

function RecipesContent({
  storeId,
  storeName,
}: ContentProps) {
  const [recipes, setRecipes] =
    useState<RecipeSummary[]>([])

  const [products, setProducts] =
    useState<Product[]>([])

  const [ingredients, setIngredients] =
    useState<Ingredient[]>([])

  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [sort, setSort] = useState('code')

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Recipe | null>(null)

  const loadData = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true)
      setError('')

      try {
        const [recipeResult, productResult, ingredientResult] =
          await Promise.all([
            api.GET('/api/recipes', {
              params: {
                query: { store_id: storeId },
              },
              signal,
            }),

            api.GET('/api/products', {
              params: {
                query: { store_id: storeId },
              },
              signal,
            }),

            api.GET('/api/ingredients', {
              params: {
                query: { store_id: storeId },
              },
              signal,
            }),
          ])

        if (signal?.aborted) return

        if (recipeResult.error || !recipeResult.data) {
          throw new Error(recipeError(recipeResult.error))
        }

        if (productResult.error || !productResult.data) {
          throw new Error(recipeError(productResult.error))
        }

        if (
          ingredientResult.error ||
          !ingredientResult.data
        ) {
          throw new Error(recipeError(ingredientResult.error))
        }

        setRecipes(recipeResult.data)
        setProducts(productResult.data)
        setIngredients(ingredientResult.data)
      } catch (err) {
        if (!signal?.aborted) {
          setError(recipeError(err))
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

  const registeredProductIds = useMemo(
    () => recipes.map(recipe => recipe.product_id),
    [recipes],
  )

  const availableRecipes = recipes.filter(
    recipe => recipe.is_available,
  )

  const averageRate = averageDecimal(
    availableRecipes.map(recipe => recipe.food_cost_rate),
  )

  const averageCost = averageDecimal(
    availableRecipes.map(recipe => recipe.cost_per_serving),
  )

  const canCreate =
    products.some(
      product =>
        product.is_active &&
        !registeredProductIds.includes(product.id),
    ) &&
    ingredients.some(ingredient => ingredient.is_active)

  const filteredRecipes = useMemo(() => {
    const keyword = search.trim().toLowerCase()

    const result = recipes.filter(recipe => {
      const matchesSearch = [
        recipe.product_code,
        recipe.product_name,
        recipe.name,
      ].some(value =>
        value.toLowerCase().includes(keyword),
      )

      const matchesStatus =
        status === 'all' ||
        (
          status === 'available' &&
          recipe.is_available
        ) ||
        (
          status === 'unavailable' &&
          recipe.is_active &&
          !recipe.is_available
        ) ||
        (
          status === 'inactive' &&
          !recipe.is_active
        )

      return matchesSearch && matchesStatus
    })

    return result.sort((a, b) => {
      switch (sort) {
        case 'cost-asc':
          return compareDecimal(
            a.cost_per_serving,
            b.cost_per_serving,
          )

        case 'cost-desc':
          return compareDecimal(
            a.cost_per_serving,
            b.cost_per_serving,
            true,
          )

        case 'rate-asc':
          return compareDecimal(
            a.food_cost_rate,
            b.food_cost_rate,
          )

        case 'rate-desc':
          return compareDecimal(
            a.food_cost_rate,
            b.food_cost_rate,
            true,
          )

        case 'margin-desc':
          return compareDecimal(
            a.food_cost_margin,
            b.food_cost_margin,
            true,
          )

        default:
          return a.product_code.localeCompare(
            b.product_code,
            'ja',
          )
      }
    })
  }, [recipes, search, status, sort])

  function openCreate() {
    setEditing(null)
    setError('')
    setMessage('')
    setFormOpen(true)
  }

  async function fetchRecipe(id: number): Promise<Recipe> {
    const result = await api.GET('/api/recipes/{id}', {
      params: {
        path: { id },
        query: { store_id: storeId },
      },
    })

    if (result.error || !result.data) {
      throw new Error(recipeError(result.error))
    }

    return result.data
  }

  async function openEdit(id: number) {
    setSaving(true)
    setError('')
    setMessage('')

    try {
      const recipe = await fetchRecipe(id)

      setEditing(recipe)
      setFormOpen(true)
    } catch (err) {
      setError(recipeError(err))
    } finally {
      setSaving(false)
    }
  }

  function closeForm() {
    setFormOpen(false)
    setEditing(null)
  }

  async function saveRecipe(data: RecipeUpdate) {
    setSaving(true)
    setError('')
    setMessage('')

    try {
      if (editing) {
        const result = await api.PUT(
          '/api/recipes/{id}',
          {
            params: {
              path: { id: editing.id },
              query: { store_id: storeId },
            },
            body: data,
          },
        )

        if (result.error || !result.response.ok) {
          throw new Error(recipeError(result.error))
        }

        setMessage('レシピを更新しました。')
      } else {
        const body: RecipeCreate = {
          store_id: storeId,
          product_id: data.product_id,
          name: data.name,
          servings: data.servings,
          instructions: data.instructions,
          preparation_minutes: data.preparation_minutes,
          notes: data.notes,
          items: data.items,
        }

        const result = await api.POST('/api/recipes', {
          body,
        })

        if (result.error || !result.response.ok) {
          throw new Error(recipeError(result.error))
        }

        setMessage('レシピを登録しました。')
      }

      closeForm()
      await loadData()
    } finally {
      setSaving(false)
    }
  }

  async function changeActive(recipe: RecipeSummary) {
    const action = recipe.is_active
      ? '無効化'
      : '再有効化'

    if (!window.confirm(
      `${recipe.name}を${action}しますか？`,
    )) {
      return
    }

    setSaving(true)
    setError('')
    setMessage('')

    try {
      if (recipe.is_active) {
        const result = await api.DELETE(
          '/api/recipes/{id}',
          {
            params: {
              path: { id: recipe.id },
              query: { store_id: storeId },
            },
          },
        )

        if (result.error || !result.response.ok) {
          throw new Error(recipeError(result.error))
        }
      } else {
        const detail = await fetchRecipe(recipe.id)

        const result = await api.PUT(
          '/api/recipes/{id}',
          {
            params: {
              path: { id: recipe.id },
              query: { store_id: storeId },
            },
            body: {
              ...toRecipeUpdate(detail),
              is_active: true,
            },
          },
        )

        if (result.error || !result.response.ok) {
          throw new Error(recipeError(result.error))
        }
      }

      setMessage(`レシピを${action}しました。`)
      await loadData()
    } catch (err) {
      setError(recipeError(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="recipes-page">
      <div className="rc-heading rc-page-heading">
        <div>
          <h1>
            <BookOpen size={27} />
            レシピ管理
          </h1>

          <p className="rc-muted">
            {storeName} — レシピ・食材原価管理
          </p>
        </div>

        <div className="rc-actions">
          <button
            className="rc-button"
            disabled={loading || saving || formOpen}
            onClick={() => void loadData()}
          >
            <RefreshCw size={17} />
            更新
          </button>

          <button
            className="rc-button rc-primary"
            disabled={
              loading ||
              saving ||
              formOpen ||
              !canCreate
            }
            onClick={openCreate}
          >
            <Plus size={18} />
            新規登録
          </button>
        </div>
      </div>

      <div className="rc-stats">
        <div className="rc-stat">
          <span>登録レシピ</span>
          <strong>{recipes.length}件</strong>
        </div>

        <div className="rc-stat">
          <span>利用可能</span>
          <strong>{availableRecipes.length}件</strong>
        </div>

        <div className="rc-stat">
          <span>平均食材原価率</span>
          <strong>{formatRate(averageRate)}</strong>
        </div>

        <div className="rc-stat">
          <span>平均1人前原価</span>
          <strong>{formatMoney(averageCost)}</strong>
        </div>
      </div>

      <p className="rc-muted rc-stats-note">
        平均値は利用可能なレシピの単純平均です。
        販売数量による加重平均ではありません。
      </p>

      {error && (
        <div className="rc-error" role="alert">
          {error}
        </div>
      )}

      {message && (
        <div className="rc-success" role="status">
          {message}
        </div>
      )}

      {!loading && !canCreate && !formOpen && (
        <p className="rc-muted">
          新規登録には、未登録の有効な商品と
          有効な食材が必要です。
        </p>
      )}

      {formOpen && (
        <RecipeForm
          key={editing?.id ?? 'new'}
          storeId={storeId}
          recipe={editing}
          products={products}
          ingredients={ingredients}
          registeredProductIds={registeredProductIds}
          saving={saving}
          onSave={saveRecipe}
          onCancel={closeForm}
        />
      )}

      <section className="rc-panel">
        <div className="rc-heading">
          <h2>レシピ一覧</h2>
          <span className="rc-muted">
            {filteredRecipes.length}件
          </span>
        </div>

        <div className="rc-filters">
          <div className="rc-search">
            <Search size={18} />

            <input
              aria-label="レシピ検索"
              placeholder="商品名・レシピ名・コード"
              value={search}
              onChange={event =>
                setSearch(event.target.value)
              }
            />
          </div>

          <select
            aria-label="状態で絞り込み"
            value={status}
            onChange={event =>
              setStatus(event.target.value)
            }
          >
            <option value="all">すべての状態</option>
            <option value="available">利用可能</option>
            <option value="unavailable">利用不可</option>
            <option value="inactive">無効</option>
          </select>

          <select
            aria-label="並べ替え"
            value={sort}
            onChange={event =>
              setSort(event.target.value)
            }
          >
            <option value="code">
              商品コード順
            </option>
            <option value="cost-asc">
              1人前原価が安い順
            </option>
            <option value="cost-desc">
              1人前原価が高い順
            </option>
            <option value="rate-asc">
              原価率が低い順
            </option>
            <option value="rate-desc">
              原価率が高い順
            </option>
            <option value="margin-desc">
              原価差引額が高い順
            </option>
          </select>
        </div>

        {loading ? (
          <p className="rc-empty">
            読み込み中...
          </p>
        ) : filteredRecipes.length === 0 ? (
          <p className="rc-empty">
            該当するレシピがありません。
          </p>
        ) : (
          <div className="rc-table-wrapper">
            <table className="rc-table">
              <thead>
                <tr>
                  <th>商品・レシピ</th>
                  <th>仕込み人数</th>
                  <th>食材数</th>
                  <th>販売価格</th>
                  <th>仕込み原価</th>
                  <th>1人前原価</th>
                  <th>原価差引額</th>
                  <th>原価率</th>
                  <th>状態</th>
                  <th>操作</th>
                </tr>
              </thead>

              <tbody>
                {filteredRecipes.map(recipe => (
                  <tr key={recipe.id}>
                    <td data-label="商品・レシピ">
                      <div className="rc-product-name">
                        <small>{recipe.product_code}</small>
                        <strong>{recipe.product_name}</strong>
                        <small>{recipe.name}</small>
                      </div>
                    </td>

                    <td data-label="仕込み人数">
                      {formatNumber(recipe.servings, 3)}人前
                    </td>

                    <td data-label="食材数">
                      {recipe.ingredient_count}件
                    </td>

                    <td data-label="販売価格">
                      {formatMoney(recipe.selling_price)}
                    </td>

                    <td data-label="仕込み原価">
                      {formatMoney(recipe.total_recipe_cost)}
                    </td>

                    <td
                      data-label="1人前原価"
                      className="rc-gold"
                    >
                      {formatMoney(recipe.cost_per_serving)}
                    </td>

                    <td
                      data-label="原価差引額"
                      className={
                        recipe.food_cost_margin !== null &&
                        Number(recipe.food_cost_margin) < 0
                          ? 'rc-danger'
                          : ''
                      }
                    >
                      {formatMoney(recipe.food_cost_margin)}
                    </td>

                    <td data-label="原価率">
                      <div className="rc-table-rate">
                        <strong>
                          {formatRate(recipe.food_cost_rate)}
                        </strong>

                        {recipe.food_cost_rate !== null && (
                          <div className="rc-rate-track">
                            <div
                              className={
                                Number(recipe.food_cost_rate) > 100
                                  ? 'rc-rate-fill rc-rate-over'
                                  : 'rc-rate-fill'
                              }
                              style={{
                                width: `${
                                  Math.min(
                                    100,
                                    Math.max(
                                      0,
                                      Number(recipe.food_cost_rate),
                                    ),
                                  )
                                }%`,
                              }}
                            />
                          </div>
                        )}
                      </div>
                    </td>

                    <td data-label="状態">
                      <span className={
                        recipe.is_available
                          ? 'rc-status rc-status-active'
                          : recipe.is_active
                            ? 'rc-status rc-status-warning'
                            : 'rc-status rc-status-inactive'
                      }>
                        {recipe.is_available
                          ? '利用可能'
                          : recipe.is_active
                            ? '利用不可'
                            : '無効'}
                      </span>
                    </td>

                    <td data-label="操作">
                      <div className="rc-actions">
                        <button
                          className="rc-button"
                          disabled={saving || formOpen}
                          onClick={() =>
                            void openEdit(recipe.id)
                          }
                          title="編集"
                        >
                          <Pencil size={15} />
                          編集
                        </button>

                        <button
                          className="rc-button"
                          disabled={saving || formOpen}
                          onClick={() =>
                            void changeActive(recipe)
                          }
                        >
                          {recipe.is_active
                            ? <Ban size={15} />
                            : <RotateCcw size={15} />}
                          {recipe.is_active
                            ? '無効化'
                            : '再有効化'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

import { useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import {
  Plus,
  Trash2,
  Calculator,
  Save,
  X,
} from 'lucide-react'

import { api } from '../../api/client'
import RecipeCostPanel from './RecipeCostPanel'

import {
  calculateLocalRecipe,
  formatMoney,
  formatRate,
  nullableText,
  positiveDecimal,
  quantityPattern,
  servingsPattern,
  recipeError,
  unitLabels,
} from './recipeUtils'

import type {
  Recipe,
  RecipeUpdate,
  RecipeItemInput,
  RecipeCalculation,
  Product,
  Ingredient,
} from './recipeUtils'

type Props = {
  storeId: number
  recipe: Recipe | null
  products: Product[]
  ingredients: Ingredient[]
  registeredProductIds: number[]
  saving: boolean
  onSave: (data: RecipeUpdate) => Promise<void>
  onCancel: () => void
}

type FormItem = {
  key: number
  ingredientId: number
  quantity: string
  notes: string
}

export default function RecipeForm({
  storeId,
  recipe,
  products,
  ingredients,
  registeredProductIds,
  saving,
  onSave,
  onCancel,
}: Props) {
  const availableProducts = products.filter(
    product =>
      product.id === recipe?.product_id ||
      (
        product.is_active &&
        !registeredProductIds.includes(product.id)
      ),
  )

  const [productId, setProductId] = useState(
    recipe?.product_id ??
    availableProducts[0]?.id ??
    0,
  )

  const [name, setName] = useState(
    recipe?.name ??
    (
      availableProducts[0]
        ? `${availableProducts[0].name} 基本レシピ`
        : ''
    ),
  )

  const [servings, setServings] = useState(
    recipe?.servings ?? '1.000',
  )

  const [instructions, setInstructions] = useState(
    recipe?.instructions ?? '',
  )

  const [minutes, setMinutes] = useState(
    recipe?.preparation_minutes?.toString() ?? '',
  )

  const [notes, setNotes] = useState(
    recipe?.notes ?? '',
  )

  const [isActive, setIsActive] = useState(
    recipe?.is_active ?? true,
  )

  const [items, setItems] = useState<FormItem[]>(
    () => recipe?.items.map((item, index) => ({
      key: index + 1,
      ingredientId: item.ingredient_id,
      quantity: item.quantity,
      notes: item.notes ?? '',
    })) ?? [],
  )

  const nextKey = useRef(items.length + 1)

  const [error, setError] = useState('')
  const [calculating, setCalculating] = useState(false)

  const [serverResult, setServerResult] =
    useState<RecipeCalculation | null>(null)

  const selectedProduct = products.find(
    product => product.id === productId,
  )

  const ingredientMap = useMemo(
    () => new Map(
      ingredients.map(item => [item.id, item]),
    ),
    [ingredients],
  )

  const inputItems = useMemo<RecipeItemInput[]>(
    () => items.map((item, index) => ({
      ingredient_id: item.ingredientId,
      quantity: item.quantity,
      sort_order: (index + 1) * 10,
      notes: nullableText(item.notes),
    })),
    [items],
  )

  const preview = useMemo(
    () => calculateLocalRecipe(
      selectedProduct,
      servings,
      inputItems,
      ingredients,
    ),
    [
      selectedProduct,
      servings,
      inputItems,
      ingredients,
    ],
  )

  const busy = saving || calculating

  function clearResult() {
    setServerResult(null)
    setError('')
  }

  function changeProduct(id: number) {
    setProductId(id)

    const product = products.find(p => p.id === id)

    if (product) {
      setName(`${product.name} 基本レシピ`)
    }

    clearResult()
  }

  function addItem() {
    const usedIds = new Set(
      items.map(item => item.ingredientId),
    )

    const ingredient = ingredients.find(
      item => item.is_active && !usedIds.has(item.id),
    )

    if (!ingredient || items.length >= 200) return

    setItems(current => [
      ...current,
      {
        key: nextKey.current++,
        ingredientId: ingredient.id,
        quantity: '1.000',
        notes: '',
      },
    ])

    clearResult()
  }

  function changeItem(
    key: number,
    patch: Partial<FormItem>,
  ) {
    setItems(current => current.map(
      item => item.key === key
        ? { ...item, ...patch }
        : item,
    ))

    clearResult()
  }

  function removeItem(key: number) {
    setItems(current =>
      current.filter(item => item.key !== key),
    )

    clearResult()
  }

  function validate(requireActive: boolean): string {
    if (!selectedProduct) {
      return '商品を選択してください。'
    }

    if (requireActive && !selectedProduct.is_active) {
      return '無効な商品は使用できません。'
    }

    if (
      !name.trim() ||
      Array.from(name.trim()).length > 150
    ) {
      return 'レシピ名は1〜150文字で入力してください。'
    }

    if (!positiveDecimal(servings, servingsPattern)) {
      return '仕込み人数を正しく入力してください。'
    }

    if (minutes !== '') {
      const value = Number(minutes)

      if (
        !/^\d+$/.test(minutes) ||
        !Number.isInteger(value) ||
        value < 0 ||
        value > 2147483647
      ) {
        return '調理時間を正しく入力してください。'
      }
    }

    if (items.length === 0 || items.length > 200) {
      return '食材を1〜200件登録してください。'
    }

    const seen = new Set<number>()

    for (const item of items) {
      const ingredient =
        ingredientMap.get(item.ingredientId)

      if (!ingredient) {
        return '食材を選択してください。'
      }

      if (requireActive && !ingredient.is_active) {
        return `${ingredient.name}は無効な食材です。`
      }

      if (seen.has(item.ingredientId)) {
        return '同じ食材を重複登録できません。'
      }

      seen.add(item.ingredientId)

      if (!positiveDecimal(
        item.quantity,
        quantityPattern,
      )) {
        return `${ingredient.name}の使用量を確認してください。`
      }
    }

    return ''
  }

  async function requestCalculation() {
    const validation = validate(true)

    if (validation) {
      throw new Error(validation)
    }

    const result = await api.POST(
      '/api/recipes/calculate',
      {
        body: {
          store_id: storeId,
          product_id: productId,
          servings,
          items: inputItems,
        },
      },
    )

    if (result.error || !result.data) {
      throw new Error(recipeError(result.error))
    }

    return result.data
  }

  async function calculateOnServer() {
    setError('')
    setServerResult(null)
    setCalculating(true)

    try {
      const result = await requestCalculation()
      setServerResult(result)
    } catch (err) {
      setError(recipeError(err))
    } finally {
      setCalculating(false)
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (busy) return

    setError('')

    const validation = validate(isActive)

    if (validation) {
      setError(validation)
      return
    }

    setCalculating(true)

    try {
      // 有効なレシピは保存前にBackendで計算する
      if (isActive) {
        const result = await requestCalculation()
        setServerResult(result)
      }

      await onSave({
        product_id: productId,
        name: name.trim(),
        servings,
        instructions: nullableText(instructions),
        preparation_minutes:
          minutes === '' ? null : Number(minutes),
        notes: nullableText(notes),
        is_active: isActive,
        items: inputItems,
      })
    } catch (err) {
      setError(recipeError(err))
    } finally {
      setCalculating(false)
    }
  }

  const canAddItem =
    items.length < 200 &&
    ingredients.some(
      ingredient =>
        ingredient.is_active &&
        !items.some(
          item => item.ingredientId === ingredient.id,
        ),
    )

  return (
    <section className="rc-panel rc-form-panel">
      <div className="rc-heading">
        <h2>
          {recipe ? 'レシピ編集' : 'レシピ新規登録'}
        </h2>

        <button
          type="button"
          className="rc-button"
          disabled={busy}
          onClick={onCancel}
        >
          <X size={17} />
          閉じる
        </button>
      </div>

      {error && (
        <div className="rc-error" role="alert">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit}>
        <fieldset disabled={busy}>
          <div className="rc-editor-grid">
            <div className="rc-editor-main">
              <h3>基本情報</h3>

              <div className="rc-form-grid">
                <label className="rc-full">
                  商品
                  <select
                    value={productId}
                    disabled={recipe !== null}
                    onChange={event =>
                      changeProduct(Number(event.target.value))
                    }
                    required
                  >
                    <option value={0}>
                      商品を選択
                    </option>

                    {availableProducts.map(product => (
                      <option
                        key={product.id}
                        value={product.id}
                      >
                        {product.code} — {product.name}
                        {!product.is_active ? '（無効）' : ''}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="rc-full">
                  レシピ名
                  <input
                    value={name}
                    maxLength={150}
                    onChange={event =>
                      setName(event.target.value)
                    }
                    required
                  />
                </label>

                <label>
                  仕込み人数
                  <input
                    value={servings}
                    inputMode="decimal"
                    onChange={event => {
                      setServings(event.target.value)
                      clearResult()
                    }}
                    required
                  />
                </label>

                <label>
                  調理時間（分）
                  <input
                    type="number"
                    min={0}
                    max={2147483647}
                    step={1}
                    value={minutes}
                    onChange={event =>
                      setMinutes(event.target.value)
                    }
                  />
                </label>

                <label className="rc-full">
                  調理手順
                  <textarea
                    rows={4}
                    value={instructions}
                    onChange={event =>
                      setInstructions(event.target.value)
                    }
                  />
                </label>

                <label className="rc-full">
                  備考
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={event =>
                      setNotes(event.target.value)
                    }
                  />
                </label>

                {recipe && (
                  <label className="rc-checkbox">
                    <input
                      type="checkbox"
                      checked={isActive}
                      onChange={event => {
                        setIsActive(event.target.checked)
                        clearResult()
                      }}
                    />
                    レシピを有効にする
                  </label>
                )}
              </div>

              <div className="rc-heading rc-items-heading">
                <h3>使用食材（{items.length}件）</h3>

                <button
                  type="button"
                  className="rc-button rc-primary"
                  disabled={!canAddItem}
                  onClick={addItem}
                >
                  <Plus size={17} />
                  食材追加
                </button>
              </div>

              {items.length === 0 && (
                <p className="rc-empty">
                  「食材追加」から使用食材を登録してください。
                </p>
              )}

              <div className="rc-ingredient-list">
                {items.map((item, index) => {
                  const ingredient =
                    ingredientMap.get(item.ingredientId)

                  const usedIds = new Set(
                    items
                      .filter(other => other.key !== item.key)
                      .map(other => other.ingredientId),
                  )

                  const options = ingredients.filter(
                    value =>
                      value.id === item.ingredientId ||
                      (
                        value.is_active &&
                        !usedIds.has(value.id)
                      ),
                  )

                  const itemCost = preview?.items.find(
                    value =>
                      value.ingredientId === item.ingredientId,
                  )

                  return (
                    <div
                      className="rc-ingredient-card"
                      key={item.key}
                    >
                      <div className="rc-heading">
                        <span>食材 {index + 1}</span>

                        <button
                          type="button"
                          className="rc-button rc-danger"
                          onClick={() => removeItem(item.key)}
                          aria-label={`食材${index + 1}を削除`}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>

                      <label>
                        食材
                        <select
                          value={item.ingredientId}
                          onChange={event =>
                            changeItem(item.key, {
                              ingredientId:
                                Number(event.target.value),
                            })
                          }
                          required
                        >
                          {options.map(value => (
                            <option
                              key={value.id}
                              value={value.id}
                            >
                              {value.code} — {value.name}
                              {!value.is_active
                                ? '（無効）'
                                : ''}
                            </option>
                          ))}
                        </select>
                      </label>

                      <div className="rc-form-grid">
                        <label>
                          使用量（
                          {unitLabels[ingredient?.unit ?? '']
                            ?? ingredient?.unit ?? '—'}
                          ）
                          <input
                            inputMode="decimal"
                            value={item.quantity}
                            onChange={event =>
                              changeItem(item.key, {
                                quantity: event.target.value,
                              })
                            }
                            required
                          />
                        </label>

                        <div className="rc-item-price">
                          <span>食材原価</span>
                          <strong>
                            {formatMoney(itemCost?.cost)}
                          </strong>
                        </div>
                      </div>

                      <small className="rc-muted">
                        標準原価：
                        {ingredient?.standard_unit_cost ?? '—'}
                        円/
                        {unitLabels[ingredient?.unit ?? '']
                          ?? ingredient?.unit ?? '—'}
                      </small>

                      <label>
                        食材備考
                        <input
                          value={item.notes}
                          placeholder="下処理・切り方など"
                          onChange={event =>
                            changeItem(item.key, {
                              notes: event.target.value,
                            })
                          }
                        />
                      </label>
                    </div>
                  )
                })}
              </div>
            </div>

            <aside className="rc-editor-side">
              <RecipeCostPanel preview={preview} />

              <button
                type="button"
                className="rc-button rc-calculate"
                disabled={!preview || busy}
                onClick={calculateOnServer}
              >
                <Calculator size={18} />
                {calculating
                  ? '計算中...'
                  : 'サーバー原価計算'}
              </button>

              {serverResult && (
                <div className="rc-success">
                  <strong>サーバー原価計算結果</strong>

                  <p>
                    仕込み全体：
                    {formatMoney(serverResult.total_recipe_cost)}
                  </p>

                  <p>
                    1人前：
                    {formatMoney(serverResult.cost_per_serving)}
                  </p>

                  <p>
                    原価率：
                    {formatRate(serverResult.food_cost_rate)}
                  </p>
                </div>
              )}
            </aside>
          </div>

          <div className="rc-form-actions">
            <button
              type="button"
              className="rc-button"
              onClick={onCancel}
            >
              キャンセル
            </button>

            <button
              type="submit"
              className="rc-button rc-primary"
              disabled={busy}
            >
              <Save size={18} />
              {busy ? '処理中...' : '保存する'}
            </button>
          </div>
        </fieldset>
      </form>
    </section>
  )
}

import { useState } from 'react'
import type { FormEvent } from 'react'

import type { components } from '../../api/schema'

import {
  calculateUnitCost,
  costPattern,
  stockPattern,
  unitLabels,
  storageLabels,
} from './ingredientUtils'

type Ingredient =
  components['schemas']['Ingredient']

type IngredientCategory =
  components['schemas']['IngredientCategory']

type IngredientUpdate =
  components['schemas']['IngredientUpdate']

type Props = {
  ingredient: Ingredient | null
  categories: IngredientCategory[]
  saving: boolean
  onSave: (data: IngredientUpdate) => Promise<void>
  onCancel: () => void
}

export default function IngredientForm({
  ingredient,
  categories,
  saving,
  onSave,
  onCancel,
}: Props) {
  const [code, setCode] = useState(
    ingredient?.code ?? '',
  )

  const [name, setName] = useState(
    ingredient?.name ?? '',
  )

  const [categoryId, setCategoryId] = useState(
    String(
      ingredient?.category_id ??
      categories.find(c => c.is_active)?.id ??
      '',
    ),
  )

  const [unit, setUnit] =
    useState<IngredientUpdate['unit']>(
      ingredient?.unit ?? 'g',
    )

  const [cost, setCost] = useState(
    ingredient?.standard_unit_cost ?? '0.000000',
  )

  const [minimumStock, setMinimumStock] =
    useState(
      ingredient?.minimum_stock ?? '0',
    )

  const [shelfLife, setShelfLife] = useState(
    ingredient?.shelf_life_days?.toString() ?? '',
  )

  const [storage, setStorage] =
    useState<IngredientUpdate['storage_type']>(
      ingredient?.storage_type ?? 'ambient',
    )

  const [active, setActive] = useState(
    ingredient?.is_active ?? true,
  )

  const [purchasePrice, setPurchasePrice] =
    useState('')

  const [purchaseQuantity, setPurchaseQuantity] =
    useState('')

  const [error, setError] = useState('')

  const calculated = calculateUnitCost(
    purchasePrice,
    purchaseQuantity,
  )

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault()
    setError('')

    const selectedCategory = categories.find(
      c => c.id === Number(categoryId),
    )

    if (
      !code.trim() ||
      [...code.trim()].length > 50 ||
      !name.trim() ||
      [...name.trim()].length > 150
    ) {
      setError('食材コードと食材名を確認してください。')
      return
    }

    if (
      !selectedCategory ||
      (active && !selectedCategory.is_active)
    ) {
      setError('有効な食材カテゴリを選択してください。')
      return
    }

    if (!costPattern.test(cost)) {
      setError('基準単価を確認してください。')
      return
    }

    if (!stockPattern.test(minimumStock)) {
      setError('最低在庫量を確認してください。')
      return
    }

    const days =
      shelfLife === '' ? null : Number(shelfLife)

    if (
      days !== null &&
      (
        !Number.isInteger(days) ||
        days <= 0 ||
        days > 2147483647
      )
    ) {
      setError('保存可能日数は正の整数で入力してください。')
      return
    }

    try {
      await onSave({
        category_id: Number(categoryId),
        code: code.trim(),
        name: name.trim(),
        unit,
        standard_unit_cost: cost,
        minimum_stock: minimumStock,
        shelf_life_days: days,
        storage_type: storage,
        is_active: active,
      })
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : '保存に失敗しました。',
      )
    }
  }

  return (
    <form
      className="ingredient-form"
      onSubmit={handleSubmit}
    >
      <h2>
        {ingredient ? '食材編集' : '新規食材登録'}
      </h2>

      {error && (
        <div role="alert" className="ing-error">
          {error}
        </div>
      )}

      <fieldset disabled={saving}>
        <h3>基本情報</h3>

        <div className="ing-form-grid">
          <label>
            食材コード
            <input
              required
              maxLength={50}
              value={code}
              placeholder="I014"
              onChange={e => setCode(e.target.value)}
            />
          </label>

          <label>
            食材名
            <input
              required
              maxLength={150}
              value={name}
              placeholder="鶏もも肉"
              onChange={e => setName(e.target.value)}
            />
          </label>

          <label>
            食材カテゴリ
            <select
              required
              value={categoryId}
              onChange={e =>
                setCategoryId(e.target.value)
              }
            >
              <option value="">選択してください</option>

              {categories
                .filter(c =>
                  c.is_active ||
                  c.id === ingredient?.category_id,
                )
                .map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {!c.is_active && '（無効）'}
                  </option>
                ))}
            </select>
          </label>

          <label>
            基準単位
            <select
              value={unit}
              disabled={ingredient !== null}
              onChange={e =>
                setUnit(
                  e.target.value as IngredientUpdate['unit'],
                )
              }
            >
              <option value="g">グラム（g）</option>
              <option value="ml">ミリリットル（ml）</option>
              <option value="piece">個</option>
            </select>
          </label>
        </div>

        {ingredient && (
          <p className="ing-hint">
            登録済み食材の基準単位は変更できません。
          </p>
        )}

        <h3>原価情報</h3>

        <div className="ing-calculator">
          <div className="ing-form-grid">
            <label>
              仕入れ価格（円）
              <input
                inputMode="decimal"
                value={purchasePrice}
                placeholder="1200"
                onChange={e =>
                  setPurchasePrice(e.target.value)
                }
              />
            </label>

            <label>
              仕入れ数量（{unitLabels[unit]}）
              <input
                inputMode="decimal"
                value={purchaseQuantity}
                placeholder="1000"
                onChange={e =>
                  setPurchaseQuantity(e.target.value)
                }
              />
            </label>
          </div>

          <div className="ing-cost-result">
            <span>計算結果</span>

            <strong>
              {calculated ?? '—'}
              {' 円/'}
              {unitLabels[unit]}
            </strong>

            <button
              type="button"
              disabled={calculated === null}
              onClick={() => {
                if (calculated !== null) {
                  setCost(calculated)
                }
              }}
            >
              基準単価に反映
            </button>
          </div>
        </div>

        <label>
          基準単価（円/{unitLabels[unit]}）
          <input
            required
            inputMode="decimal"
            value={cost}
            onChange={e => setCost(e.target.value)}
          />
        </label>

        <p className="ing-hint">
          小数点以下6桁まで登録できます。
        </p>

        <h3>在庫・保存情報</h3>

        <div className="ing-form-grid">
          <label>
            最低在庫量（{unitLabels[unit]}）
            <input
              required
              inputMode="decimal"
              value={minimumStock}
              onChange={e =>
                setMinimumStock(e.target.value)
              }
            />
          </label>

          <label>
            保存可能日数
            <input
              type="number"
              min="1"
              step="1"
              value={shelfLife}
              placeholder="未設定"
              onChange={e =>
                setShelfLife(e.target.value)
              }
            />
          </label>

          <label>
            保存方法
            <select
              value={storage}
              onChange={e =>
                setStorage(
                  e.target.value as
                    IngredientUpdate['storage_type'],
                )
              }
            >
              {Object.entries(storageLabels).map(
                ([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ),
              )}
            </select>
          </label>

          {ingredient && (
            <label>
              状態
              <select
                value={String(active)}
                onChange={e =>
                  setActive(e.target.value === 'true')
                }
              >
                <option value="true">有効</option>
                <option value="false">無効</option>
              </select>
            </label>
          )}
        </div>

        <div className="ing-actions">
          <button
            type="button"
            className="ing-secondary"
            onClick={onCancel}
          >
            キャンセル
          </button>

          <button type="submit" disabled={saving}>
            {saving
              ? '保存中...'
              : ingredient
                ? '更新する'
                : '登録する'}
          </button>
        </div>
      </fieldset>
    </form>
  )
}

import { useState } from 'react'
import type { FormEvent } from 'react'

import {
  calculateCondition,
  conditionError,
  formatDecimal,
  unitLabel,
} from './supplierIngredientUtils'

import type {
  Condition,
  ConditionUpdate,
  Supplier,
  Ingredient,
} from './supplierIngredientUtils'

type Props = {
  condition: Condition | null
  suppliers: Supplier[]
  ingredients: Ingredient[]
  saving: boolean
  onSave: (data: ConditionUpdate) => Promise<void>
  onCancel: () => void
}

export default function SupplierIngredientForm({
  condition,
  suppliers,
  ingredients,
  saving,
  onSave,
  onCancel,
}: Props) {
  const [supplierId, setSupplierId] = useState(
    condition?.supplier_id ??
      suppliers.find(s => s.is_active)?.id ??
      0,
  )

  const [ingredientId, setIngredientId] = useState(
    condition?.ingredient_id ??
      ingredients.find(i => i.is_active)?.id ??
      0,
  )

  const [quantity, setQuantity] = useState(
    condition?.package_quantity ?? '1000',
  )

  const [price, setPrice] = useState(
    condition?.package_price ?? '0',
  )

  const [minimum, setMinimum] = useState(
    String(condition?.minimum_order_packages ?? 1),
  )

  const [leadTime, setLeadTime] = useState(
    String(condition?.lead_time_days ?? 1),
  )

  const [isActive, setIsActive] = useState(
    condition?.is_active ?? true,
  )

  const [error, setError] = useState('')

  const supplier = suppliers.find(
    s => s.id === supplierId,
  )

  const ingredient = ingredients.find(
    i => i.id === ingredientId,
  )

  const unit = unitLabel(ingredient?.unit ?? '')

  const calculated = calculateCondition(
    quantity,
    price,
    Number(minimum),
  )

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault()
    setError('')

    if (!supplier || !ingredient) {
      setError('仕入先と食材を選択してください。')
      return
    }

    if (!calculated) {
      setError('包装数量・価格・最低発注数を確認してください。')
      return
    }

    const days = Number(leadTime)

    if (
      leadTime.trim() === '' ||
      !Number.isInteger(days) ||
      days < 0 ||
      days > 2147483647
    ) {
      setError('納品日数は0以上の整数で入力してください。')
      return
    }

    if (
      isActive &&
      (!supplier.is_active || !ingredient.is_active)
    ) {
      setError('無効な仕入先・食材は利用できません。')
      return
    }

    try {
      await onSave({
        supplier_id: supplierId,
        ingredient_id: ingredientId,
        package_quantity: quantity,
        package_price: price,
        minimum_order_packages: Number(minimum),
        lead_time_days: days,
        is_active: isActive,
      })
    } catch (err) {
      setError(conditionError(err))
    }
  }

  return (
    <section className="si-panel">
      <h2>
        {condition ? '仕入条件編集' : '仕入条件新規登録'}
      </h2>

      {error && (
        <div className="si-error">{error}</div>
      )}

      <form onSubmit={handleSubmit}>
        <fieldset
          disabled={saving}
          className="si-fieldset"
        >
          <div className="si-form-grid">
            <label>
              仕入先
              <select
                value={supplierId}
                disabled={condition !== null}
                onChange={e =>
                  setSupplierId(Number(e.target.value))
                }
                required
              >
                <option value={0}>選択してください</option>

                {suppliers
                  .filter(s =>
                    s.is_active ||
                    s.id === condition?.supplier_id,
                  )
                  .map(s => (
                    <option key={s.id} value={s.id}>
                      {s.code} {s.name}
                      {!s.is_active ? '（無効）' : ''}
                    </option>
                  ))}
              </select>
            </label>

            <label>
              食材
              <select
                value={ingredientId}
                disabled={condition !== null}
                onChange={e =>
                  setIngredientId(Number(e.target.value))
                }
                required
              >
                <option value={0}>選択してください</option>

                {ingredients
                  .filter(i =>
                    i.is_active ||
                    i.id === condition?.ingredient_id,
                  )
                  .map(i => (
                    <option key={i.id} value={i.id}>
                      {i.code} {i.name}
                      {!i.is_active ? '（無効）' : ''}
                    </option>
                  ))}
              </select>
            </label>

            <label>
              包装数量（{unit}）
              <input
                value={quantity}
                inputMode="decimal"
                onChange={e => setQuantity(e.target.value)}
                required
              />
            </label>

            <label>
              包装価格（円）
              <input
                value={price}
                inputMode="decimal"
                onChange={e => setPrice(e.target.value)}
                required
              />
            </label>

            <label>
              最低発注包装数
              <input
                type="number"
                min={1}
                max={2147483647}
                step={1}
                value={minimum}
                onChange={e => setMinimum(e.target.value)}
                required
              />
            </label>

            <label>
              納品リードタイム（日）
              <input
                type="number"
                min={0}
                max={2147483647}
                step={1}
                value={leadTime}
                onChange={e => setLeadTime(e.target.value)}
                required
              />
            </label>

            {condition && (
              <label>
                有効状態
                <select
                  value={String(isActive)}
                  onChange={e =>
                    setIsActive(e.target.value === 'true')
                  }
                >
                  <option value="true">有効</option>
                  <option value="false">無効</option>
                </select>
              </label>
            )}
          </div>

          <div className="si-calculator">
            <h3>仕入条件自動計算</h3>

            {calculated ? (
              <div className="si-stats">
                <div>
                  <small>仕入単価</small>
                  <strong>
                    {formatDecimal(calculated.unitPrice)}
                    円/{unit}
                  </strong>
                </div>

                <div>
                  <small>最低発注数量</small>
                  <strong>
                    {formatDecimal(
                      calculated.minimumQuantity,
                    )}
                    {unit}
                  </strong>
                </div>

                <div>
                  <small>最低発注金額</small>
                  <strong>
                    {formatDecimal(
                      calculated.minimumAmount,
                    )}
                    円
                  </strong>
                </div>

                {ingredient && (
                  <div>
                    <small>食材標準原価</small>
                    <strong>
                      {formatDecimal(
                        ingredient.standard_unit_cost,
                      )}
                      円/{unit}
                    </strong>
                  </div>
                )}
              </div>
            ) : (
              <p>正しい数量と価格を入力してください。</p>
            )}
          </div>

          <div className="si-actions">
            <button
              type="button"
              className="si-secondary"
              onClick={onCancel}
            >
              キャンセル
            </button>

            <button
              type="submit"
              className="si-primary"
              disabled={saving || !calculated}
            >
              {saving ? '保存中...' : '保存'}
            </button>
          </div>
        </fieldset>
      </form>
    </section>
  )
}

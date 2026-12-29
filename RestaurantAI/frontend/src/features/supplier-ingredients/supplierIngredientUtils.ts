import Decimal from 'decimal.js'
import type { components } from '../../api/schema'

const PreciseDecimal = Decimal.clone({
  precision: 40,
  rounding: Decimal.ROUND_HALF_UP,
})

export type Condition =
  components['schemas']['SupplierIngredient']

export type ConditionUpdate =
  components['schemas']['SupplierIngredientUpdate']

export type Supplier =
  components['schemas']['Supplier']

export type Ingredient =
  components['schemas']['Ingredient']

export const quantityPattern =
  /^[0-9]{1,11}(\.[0-9]{1,3})?$/

export const pricePattern =
  /^[0-9]{1,10}(\.[0-9]{1,2})?$/

export function unitLabel(unit: string): string {
  return unit === 'piece' ? '個' : unit
}

export function formatDecimal(value: string): string {
  const [integer, fraction] =
    new PreciseDecimal(value).toFixed().split('.')

  const formatted = integer.replace(
    /\B(?=(\d{3})+(?!\d))/g,
    ',',
  )

  return fraction
    ? `${formatted}.${fraction}`
    : formatted
}

export function calculateCondition(
  quantity: string,
  price: string,
  minimum: number,
) {
  if (
    !quantityPattern.test(quantity) ||
    !pricePattern.test(price) ||
    !Number.isInteger(minimum) ||
    minimum < 1 ||
    minimum > 2147483647
  ) {
    return null
  }

  const q = new PreciseDecimal(quantity)
  const p = new PreciseDecimal(price)

  if (q.lte(0) || p.lt(0)) {
    return null
  }

  return {
    unitPrice: p.div(q).toFixed(6),
    minimumQuantity: q.mul(minimum).toFixed(3),
    minimumAmount: p.mul(minimum).toFixed(2),
  }
}

export function toConditionUpdate(
  condition: Condition,
): ConditionUpdate {
  return {
    supplier_id: condition.supplier_id,
    ingredient_id: condition.ingredient_id,
    package_quantity: condition.package_quantity,
    package_price: condition.package_price,
    minimum_order_packages:
      condition.minimum_order_packages,
    lead_time_days: condition.lead_time_days,
    is_active: condition.is_active,
  }
}

export function conditionError(error: unknown): string {
  let message = ''

  if (
    typeof error === 'object' &&
    error !== null &&
    'error' in error
  ) {
    message = String(error.error)
  } else if (error instanceof Error) {
    message = error.message
  }

  const messages: Record<string, string> = {
    'Supplier ingredient already exists':
      'この仕入先と食材の組み合わせは登録済みです。',

    'Invalid supplier ingredient data':
      '入力内容を確認してください。',

    'Store, supplier or ingredient is inactive or invalid':
      '店舗・仕入先・食材が無効、または存在しません。',

    'Supplier and ingredient cannot be changed':
      '登録済みの仕入先・食材は変更できません。',

    'Supplier ingredient not found':
      '仕入条件が見つかりません。',

    'Failed to retrieve supplier ingredients':
      '仕入条件の取得に失敗しました。',

    'Failed to retrieve supplier ingredient':
      '仕入条件の取得に失敗しました。',

    'Failed to create supplier ingredient':
      '仕入条件の登録に失敗しました。',

    'Failed to update supplier ingredient':
      '仕入条件の更新に失敗しました。',

    'Failed to deactivate supplier ingredient':
      '仕入条件の無効化に失敗しました。',
  }

  return messages[message] ||
    message ||
    '処理に失敗しました。'
}

import Decimal from 'decimal.js'
import type { components } from '../../api/schema'

export type InventoryLevel =
  components['schemas']['InventoryLevel']

export type InventorySummary =
  components['schemas']['InventorySummary']

export type InventoryList =
  components['schemas']['InventoryList']

export type InventoryMovement =
  components['schemas']['InventoryMovement']

export type InventoryMovementList =
  components['schemas']['InventoryMovementList']

export type InventoryMovementResult =
  components['schemas']['InventoryMovementResult']

export type InventoryStockStatus =
  components['schemas']['InventoryStockStatus']

export type InventoryMovementType =
  components['schemas']['InventoryMovementType']

export type InventoryFilterStatus =
  | InventoryStockStatus
  | 'all'
  | 'alerts'

export type ManualMovementKind =
  | 'opening'
  | 'receipt'
  | 'manual_issue'
  | 'waste'
  | 'adjustment'
  | 'stocktake'

export type QuantityMode =
  | 'nonnegative'
  | 'positive'
  | 'signedNonzero'

export const InventoryDecimal = Decimal.clone({
  precision: 50,
})

export const stockStatusLabels:
  Record<InventoryStockStatus, string> = {
    uninitialized: '未登録',
    normal: '正常',
    low: '在庫不足',
    negative: 'マイナス在庫',
  }

export const movementTypeLabels:
  Record<InventoryMovementType, string> = {
    opening: '初期在庫',
    receipt: '入庫',
    manual_issue: '手動出庫',
    waste: '廃棄',
    adjustment: '在庫調整',
    stocktake: '棚卸',
    sale: '売上連動出庫',
    sale_reversal: '売上出庫取消',
  }

export const quantityModeByMovement:
  Record<ManualMovementKind, QuantityMode> = {
    opening: 'nonnegative',
    receipt: 'positive',
    manual_issue: 'positive',
    waste: 'positive',
    adjustment: 'signedNonzero',
    stocktake: 'nonnegative',
  }

export function formatInventoryQuantity(
  value: string | null | undefined,
): string {
  if (value == null) {
    return '—'
  }

  const fixed = new InventoryDecimal(value)
    .toFixed(9)
    .replace(/\.?0+$/, '')

  const [integer, fraction] = fixed.split('.')

  const grouped = integer.replace(
    /\B(?=(\d{3})+(?!\d))/g,
    ',',
  )

  return fraction
    ? `${grouped}.${fraction}`
    : grouped
}

export function inventoryQuantityText(
  value: string | null,
  unit: string,
): string {
  if (value === null) {
    return '未登録'
  }

  return `${formatInventoryQuantity(value)} ${unit}`
}

export function formatInventoryDelta(
  value: string,
): string {
  const number = new InventoryDecimal(value)

  return (
    `${number.gt(0) ? '+' : ''}` +
    formatInventoryQuantity(value)
  )
}

export function formatInventoryDateTime(
  value: string | null | undefined,
  timezone: string,
): string {
  if (!value) {
    return '—'
  }

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return '—'
  }

  try {
    return new Intl.DateTimeFormat('ja-JP', {
      timeZone: timezone,

      year: 'numeric',
      month: '2-digit',
      day: '2-digit',

      hour: '2-digit',
      minute: '2-digit',

      hourCycle: 'h23',
    }).format(date)

  } catch {
    return date.toLocaleString('ja-JP')
  }
}

export function validateInventoryQuantity(
  raw: string,
  mode: QuantityMode,
): string | null {
  const value = raw.trim()

  const pattern =
    mode === 'signedNonzero'
      ? /^-?[0-9]{1,21}(\.[0-9]{1,9})?$/
      : /^[0-9]{1,21}(\.[0-9]{1,9})?$/

  if (!pattern.test(value)) {
    return '数量は整数部21桁、小数部9桁以内で入力してください。'
  }

  const quantity = new InventoryDecimal(value)

  if (
    mode === 'positive' &&
    quantity.lte(0)
  ) {
    return '数量は0より大きい値を入力してください。'
  }

  if (
    mode === 'nonnegative' &&
    quantity.lt(0)
  ) {
    return '数量は0以上で入力してください。'
  }

  if (
    mode === 'signedNonzero' &&
    quantity.isZero()
  ) {
    return '調整数量は0以外を入力してください。'
  }

  return null
}

export function canRegisterMovement(
  level: InventoryLevel,
  kind: ManualMovementKind,
): boolean {
  if (kind === 'opening') {

    return (
      !level.is_tracking &&
      level.ingredient_is_active
    )
  }

  if (!level.is_tracking) {
    return false
  }

  if (kind === 'receipt') {
    return level.ingredient_is_active
  }

  return true
}

export function estimateInventoryAfter(
  level: InventoryLevel,
  kind: ManualMovementKind,
  raw: string,
): string | null {
  const error = validateInventoryQuantity(
    raw,
    quantityModeByMovement[kind],
  )

  if (error) {
    return null
  }

  const amount =
    new InventoryDecimal(raw.trim())

  if (
    kind === 'opening' ||
    kind === 'stocktake'
  ) {
    return amount.toFixed(9)
  }

  if (level.current_quantity === null) {
    return null
  }

  const before = new InventoryDecimal(
    level.current_quantity,
  )

  const after =
    kind === 'manual_issue' ||
    kind === 'waste'
      ? before.minus(amount)
      : before.plus(amount)

  return after.toFixed(9)
}

export function validateInventoryDateRange(
  from: string,
  to: string,
): string | null {
  if (!from && !to) {
    return null
  }

  if (!from || !to) {
    return '開始日と終了日の両方を指定してください。'
  }

  function parse(value: string): number {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      value.startsWith('0000')
    ) {
      return NaN
    }

    const timestamp = Date.parse(
      `${value}T00:00:00Z`,
    )

    if (!Number.isFinite(timestamp)) {
      return NaN
    }

    return new Date(timestamp)
      .toISOString()
      .slice(0, 10) === value
      ? timestamp
      : NaN
  }

  const start = parse(from)
  const end = parse(to)

  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end)
  ) {
    return '日付を正しく指定してください。'
  }

  if (start > end) {
    return '終了日は開始日以降を指定してください。'
  }

  if ((end - start) / 86400000 + 1 > 366) {
    return '検索期間は366日以内にしてください。'
  }

  return null
}

export class InventoryApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)

    this.name = 'InventoryApiError'

    this.status = status
  }
}

export function inventoryErrorMessage(
  error: unknown,
): string {
  if (
    error &&
    typeof error === 'object' &&
    'error' in error &&
    typeof error.error === 'string'
  ) {
    return error.error
  }

  if (error instanceof Error) {
    return error.message
  }

  if (typeof error === 'string') {
    return error
  }

  return '在庫管理処理に失敗しました。'
}

export function readInventoryResponse<T>(
  result: {
    data?: T
    error?: unknown
    response: Response
  },
  label: string,
): T {
  if (
    !result.response.ok ||
    result.data == null
  ) {
    throw new InventoryApiError(
      `${label}: ${inventoryErrorMessage(result.error)}`,
      result.response.status,
    )
  }

  return result.data
}
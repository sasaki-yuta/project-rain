import Decimal from 'decimal.js'
import type { components } from '../../api/schema'

// ========================================
// OpenAPI生成型
// ========================================

export type Sale =
  components['schemas']['Sale']

export type SaleSummary =
  components['schemas']['SaleSummary']

export type SaleCreate =
  components['schemas']['SaleCreate']

export type SaleItemInput =
  components['schemas']['SaleItemInput']

export type SalePreview =
  components['schemas']['SalePreview']

export type SaleTotals =
  components['schemas']['SaleTotals']

export type SalesSummary =
  components['schemas']['SalesSummary']

export type Product =
  components['schemas']['Product']

export type PaymentMethod =
  SaleCreate['payment_method']

export type SaleStatus =
  SaleSummary['status']

// ========================================
// 小数計算
// ========================================

export const SalesDecimal = Decimal.clone({
  precision: 50,
  rounding: Decimal.ROUND_HALF_UP,
})

export const pricePattern =
  /^[0-9]{1,10}(\.[0-9]{1,2})?$/

export const discountPattern =
  /^[0-9]{1,14}(\.[0-9]{1,2})?$/

// ========================================
// 支払方法
// ========================================

export const paymentLabels:
  Record<PaymentMethod, string> = {
    cash: '現金',
    credit_card: 'クレジットカード',
    electronic_money: '電子マネー',
    qr_payment: 'QR決済',
    other: 'その他',
    unknown: '不明',
  }

export const paymentMethods =
  Object.keys(paymentLabels) as PaymentMethod[]

export const statusLabels:
  Record<SaleStatus, string> = {
    completed: '完了',
    cancelled: '取消済み',
  }

export const unitLabels: Record<string, string> = {
  g: 'g',
  ml: 'ml',
  piece: '個',
}

// ========================================
// 表示フォーマット
// ========================================

export function formatSalesNumber(
  value: string | number | null | undefined,
  digits = 2,
): string {
  if (value == null) return '—'

  try {
    const [integer, fraction] =
      new SalesDecimal(value)
        .toFixed(digits)
        .split('.')

    const grouped = integer.replace(
      /\B(?=(\d{3})+(?!\d))/g,
      ',',
    )

    return fraction === undefined
      ? grouped
      : `${grouped}.${fraction}`

  } catch {
    return '—'
  }
}

export function formatSalesMoney(
  value: string | null | undefined,
): string {
  if (value == null) return '—'

  return `${formatSalesNumber(value)}円`
}

export function formatSalesRate(
  value: string | null | undefined,
): string {
  if (value == null) return '—'

  return `${formatSalesNumber(value)}%`
}

export function formatSalesQuantity(
  value: string | number,
): string {
  try {
    return new SalesDecimal(value)
      .toFixed(9)
      .replace(/\.?0+$/, '')
      .replace(/^$/, '0')
  } catch {
    return '—'
  }
}

// ========================================
// 日時処理
// ========================================

export function todayAtStore(
  timezone: string,
): string {

  const parts = new Intl.DateTimeFormat(
    'en-CA',
    {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    },
  ).formatToParts(new Date())

  const value = (type: string) =>
    parts.find(p => p.type === type)?.value ?? ''

  return `${value('year')}-${value('month')}-${value('day')}`
}

export function formatSaleDateTime(
  value: string | null | undefined,
  timezone: string,
): string {

  if (!value) return '—'

  try {
    return new Intl.DateTimeFormat(
      'ja-JP',
      {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      },
    ).format(new Date(value))

  } catch {
    return value
  }
}

// ========================================
// 入力値変換
// ========================================

export function nullableSalesText(
  value: string,
): string | null {

  return value.trim() || null
}

// ========================================
// APIエラーメッセージ
// ========================================

export function salesError(
  error: unknown,
): string {

  let message = ''

  if (error instanceof Error) {
    message = error.message
  } else if (typeof error === 'string') {
    message = error
  } else if (
    error &&
    typeof error === 'object' &&
    'error' in error
  ) {
    message = String(error.error)
  }

  const messages: Record<string, string> = {

    'Sale not found':
      '売上データが見つかりません。',

    'Sale already cancelled':
      'この売上は既に取消済みです。',

    'Invalid sale data':
      '売上入力内容を確認してください。',

    'Invalid sales filters':
      '検索条件を確認してください。',

    'Invalid sale data or numeric range':
      '数量・販売価格・値引きの範囲を確認してください。',

    'Failed to preview sale':
      '売上の原価計算に失敗しました。',

    'Failed to create sale':
      '売上登録に失敗しました。',

    'Failed to retrieve sale':
      '売上詳細を取得できませんでした。',

    'Failed to retrieve sales':
      '売上一覧を取得できませんでした。',

    'Failed to cancel sale':
      '売上取消に失敗しました。',

    'Failed to summarize sales':
      '売上集計に失敗しました。',

    'Sale data conflict; reload before retrying':
      'データが競合しました。一覧を更新してください。',

    'Cancellation reason must be 1 to 1000 characters':
      '取消理由は1〜1000文字で入力してください。',
  }

  if (message.startsWith('invalid sale data:')) {
    return `入力内容を確認してください。(${message})`
  }

  return messages[message] ||
    message ||
    '処理に失敗しました。'
}

import Decimal from 'decimal.js'

export const unitLabels = {
  g: 'g',
  ml: 'ml',
  piece: '個',
} as const

export const storageLabels = {
  ambient: '常温',
  refrigerated: '冷蔵',
  frozen: '冷凍',
} as const

export const costPattern =
  /^[0-9]{1,8}(\.[0-9]{1,6})?$/

export const stockPattern =
  /^[0-9]{1,11}(\.[0-9]{1,3})?$/

export function calculateUnitCost(
  price: string,
  quantity: string,
): string | null {
  try {
    if (
      !/^\d+(\.\d+)?$/.test(price) ||
      !/^\d+(\.\d+)?$/.test(quantity)
    ) {
      return null
    }

    const p = new Decimal(price)
    const q = new Decimal(quantity)

    if (!p.isFinite() || !q.isFinite()) {
      return null
    }

    if (p.isNegative() || q.lte(0)) {
      return null
    }

    const result = p
      .div(q)
      .toFixed(6, Decimal.ROUND_HALF_UP)

    return costPattern.test(result)
      ? result
      : null
  } catch {
    return null
  }
}

export function formatDecimal(value: string): string {
  try {
    return new Decimal(value).toFixed()
  } catch {
    return value
  }
}

export function ingredientError(message: string): string {
  const messages: Record<string, string> = {
    'Ingredient code already exists':
      '同じ食材コードが登録されています。',
    'Ingredient unit cannot be changed':
      '登録済み食材の基準単位は変更できません。',
    'Invalid ingredient data':
      '食材の入力内容を確認してください。',
    'Invalid ingredient or category':
      '食材情報またはカテゴリが正しくありません。',
    'Ingredient not found':
      '対象の食材が見つかりません。',
  }

  return messages[message] ?? message
}

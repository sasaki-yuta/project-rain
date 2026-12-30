import Decimal from 'decimal.js'
import type { components } from '../../api/schema'

export type Recipe = components['schemas']['Recipe']
export type RecipeSummary = components['schemas']['RecipeSummary']
export type RecipeCreate = components['schemas']['RecipeCreate']
export type RecipeUpdate = components['schemas']['RecipeUpdate']
export type RecipeItemInput = components['schemas']['RecipeItemInput']
export type RecipeCalculation = components['schemas']['RecipeCalculation']
export type Product = components['schemas']['Product']
export type Ingredient = components['schemas']['Ingredient']

const D = Decimal.clone({
  precision: 50,
  rounding: Decimal.ROUND_HALF_UP,
})

export const quantityPattern =
  /^[0-9]{1,11}(\.[0-9]{1,3})?$/

export const servingsPattern =
  /^[0-9]{1,7}(\.[0-9]{1,3})?$/

export const unitLabels: Record<string, string> = {
  g: 'g',
  ml: 'ml',
  piece: '個',
}

export function positiveDecimal(
  value: string,
  pattern: RegExp,
): boolean {
  return pattern.test(value) && new D(value).gt(0)
}

export function formatNumber(
  value: string | null | undefined,
  digits = 2,
): string {
  if (value == null) return '—'

  try {
    const [integer, fraction] =
      new D(value).toFixed(digits).split('.')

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

export function formatMoney(
  value: string | null | undefined,
): string {
  return value == null
    ? '—'
    : `${formatNumber(value)}円`
}

export function formatRate(
  value: string | null | undefined,
): string {
  return value == null
    ? '—'
    : `${formatNumber(value)}%`
}

export function nullableText(value: string) {
  return value.trim() || null
}

export function recipeError(error: unknown): string {
  let message = ''

  if (error instanceof Error) {
    message = error.message
  } else if (
    error &&
    typeof error === 'object' &&
    'error' in error
  ) {
    message = String(error.error)
  } else if (typeof error === 'string') {
    message = error
  }

  const messages: Record<string, string> = {
    'Invalid recipe data':
      'レシピの入力内容を確認してください。',
    'Invalid store ID':
      '店舗IDが不正です。',
    'Invalid product ID':
      '商品IDが不正です。',
    'Recipe not found':
      'レシピが見つかりません。',
    'Recipe already exists for this product':
      'この商品には既にレシピが登録されています。',
    'Recipe product cannot be changed':
      '登録済みレシピの商品は変更できません。',
    'Store, product or ingredient is inactive or invalid':
      '店舗・商品・食材の状態を確認してください。',
    'Recipe data conflict':
      'データが競合しました。再読み込みしてください。',
    'Failed to retrieve recipes':
      'レシピ一覧の取得に失敗しました。',
    'Failed to retrieve recipe':
      'レシピ詳細の取得に失敗しました。',
    'Failed to create recipe':
      'レシピの登録に失敗しました。',
    'Failed to update recipe':
      'レシピの更新に失敗しました。',
    'Failed to deactivate recipe':
      'レシピの無効化に失敗しました。',
    'Failed to calculate recipe':
      '原価計算に失敗しました。',
  }

  return messages[message] ||
    message ||
    '処理に失敗しました。'
}

export type CostItem = {
  ingredientId: number
  name: string
  unit: string
  quantity: string
  unitCost: string
  cost: string
  percentage: number
}

export type CostPreview = {
  sellingPrice: string
  totalCost: string
  costPerServing: string
  margin: string
  rate: string | null
  items: CostItem[]
}

export function calculateLocalRecipe(
  product: Product | undefined,
  servings: string,
  items: RecipeItemInput[],
  ingredients: Ingredient[],
): CostPreview | null {
  if (
    !product ||
    !positiveDecimal(servings, servingsPattern) ||
    items.length === 0 ||
    items.length > 200
  ) {
    return null
  }

  try {
    const seen = new Set<number>()
    const ingredientMap = new Map(
      ingredients.map(i => [i.id, i]),
    )

    const costs: {
      item: CostItem
      exact: Decimal
    }[] = []

    let total = new D(0)

    for (const item of items) {
      const ingredient =
        ingredientMap.get(item.ingredient_id)

      if (
        !ingredient ||
        seen.has(item.ingredient_id) ||
        !positiveDecimal(
          item.quantity,
          quantityPattern,
        )
      ) {
        return null
      }

      seen.add(item.ingredient_id)

      const unitCost =
        new D(ingredient.standard_unit_cost)

      const cost =
        new D(item.quantity).mul(unitCost)

      total = total.plus(cost)

      costs.push({
        exact: cost,
        item: {
          ingredientId: ingredient.id,
          name: ingredient.name,
          unit: ingredient.unit,
          quantity: item.quantity,
          unitCost: unitCost.toFixed(6),
          cost: cost.toFixed(2),
          percentage: 0,
        },
      })
    }

    const price = new D(product.selling_price)
    const perServing = total.div(servings)
    const margin = price.minus(perServing)

    return {
      sellingPrice: price.toFixed(2),
      totalCost: total.toFixed(2),
      costPerServing: perServing.toFixed(2),
      margin: margin.toFixed(2),
      rate: price.isZero()
        ? null
        : perServing.div(price).mul(100).toFixed(2),
      items: costs.map(({ item, exact }) => ({
        ...item,
        percentage: total.isZero()
          ? 0
          : exact.div(total).mul(100).toNumber(),
      })),
    }
  } catch {
    return null
  }
}

export function toRecipeUpdate(
  recipe: Recipe,
): RecipeUpdate {
  return {
    product_id: recipe.product_id,
    name: recipe.name,
    servings: recipe.servings,
    instructions: recipe.instructions,
    preparation_minutes: recipe.preparation_minutes,
    notes: recipe.notes,
    is_active: recipe.is_active,
    items: recipe.items.map(item => ({
      ingredient_id: item.ingredient_id,
      quantity: item.quantity,
      sort_order: item.sort_order,
      notes: item.notes,
    })),
  }
}

export function averageDecimal(
  values: (string | null)[],
): string | null {
  const valid = values.filter(
    (v): v is string => v !== null,
  )

  if (valid.length === 0) return null

  return valid
    .reduce((sum, v) => sum.plus(v), new D(0))
    .div(valid.length)
    .toFixed(2)
}

export function compareDecimal(
  a: string | null,
  b: string | null,
  descending = false,
): number {
  if (a === null && b === null) return 0
  if (a === null) return 1
  if (b === null) return -1

  const result = new D(a).cmp(b)

  return descending ? -result : result
}

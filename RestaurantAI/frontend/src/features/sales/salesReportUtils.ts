import type { components } from '../../api/schema'
import { SalesDecimal } from './salesUtils'

export type SalesSummary =
  components['schemas']['SalesSummary']

export type SalesByDayItem =
  components['schemas']['SalesByDayItem']

export type SalesByProductItem =
  components['schemas']['SalesByProductItem']

export type SalesByHourItem =
  components['schemas']['SalesByHourItem']

export type SaleTotals =
  components['schemas']['SaleTotals']

export type ReportRange = {
  from: string
  to: string
}

export type ReportPreset =
  | 'today'
  | 'thisMonth'
  | 'lastMonth'
  | 'last30Days'

export type SalesReportData = {
  summary: SalesSummary
  days: SalesByDayItem[]
  products: SalesByProductItem[]
  hours: SalesByHourItem[]
}

export type MonthlySales = {
  month: string
  saleCount: number
  customerCount: number
  unknownCustomerSaleCount: number
  netAmount: string
  knownFoodCostAmount: string
  foodCostAmount: string | null
  foodCostMargin: string | null
  foodCostRate: string | null
  isCostComplete: boolean
}

type DecimalValue =
  InstanceType<typeof SalesDecimal>

type MonthlyAccumulator = {
  month: string
  saleCount: number
  customerCount: number
  unknownCustomerSaleCount: number
  netAmount: DecimalValue
  knownFoodCost: DecimalValue
  foodCost: DecimalValue
  isCostComplete: boolean
}

const DAY_MS = 24 * 60 * 60 * 1000

function parseDate(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return NaN
  }

  const timestamp = Date.parse(
    `${value}T00:00:00Z`,
  )

  if (!Number.isFinite(timestamp)) {
    return NaN
  }

  const normalized = new Date(timestamp)
    .toISOString()
    .slice(0, 10)

  return normalized === value
    ? timestamp
    : NaN
}

export function shiftDate(
  date: string,
  days: number,
): string {
  return new Date(
    parseDate(date) + days * DAY_MS,
  )
    .toISOString()
    .slice(0, 10)
}

export function getReportRange(
  preset: ReportPreset,
  today: string,
): ReportRange {
  const monthStart =
    `${today.slice(0, 7)}-01`

  switch (preset) {
    case 'today':
      return {
        from: today,
        to: today,
      }

    case 'thisMonth':
      return {
        from: monthStart,
        to: today,
      }

    case 'lastMonth': {
      const lastDay =
        shiftDate(monthStart, -1)

      return {
        from: `${lastDay.slice(0, 7)}-01`,
        to: lastDay,
      }
    }

    case 'last30Days':
      return {
        from: shiftDate(today, -29),
        to: today,
      }
  }
}

export function validateReportRange(
  range: ReportRange,
): string | null {
  const from = parseDate(range.from)
  const to = parseDate(range.to)

  if (
    !Number.isFinite(from) ||
    !Number.isFinite(to)
  ) {
    return '集計期間を正しく指定してください。'
  }

  if (from > to) {
    return '終了日は開始日以降を指定してください。'
  }

  const days =
    (to - from) / DAY_MS + 1

  if (days > 366) {
    return '集計期間は366日以内にしてください。'
  }

  return null
}

export function buildMonthlySales(
  days: SalesByDayItem[],
): MonthlySales[] {
  const groups =
    new Map<string, MonthlyAccumulator>()

  for (const day of days) {
    const month =
      day.business_date.slice(0, 7)

    let group = groups.get(month)

    if (!group) {
      group = {
        month,
        saleCount: 0,
        customerCount: 0,
        unknownCustomerSaleCount: 0,

        netAmount: new SalesDecimal(0),

        knownFoodCost:
          new SalesDecimal(0),

        foodCost: new SalesDecimal(0),

        isCostComplete: true,
      }

      groups.set(month, group)
    }

    group.saleCount += day.sale_count

    group.customerCount +=
      day.customer_count

    group.unknownCustomerSaleCount +=
      day.unknown_customer_sale_count

    group.netAmount =
      group.netAmount.plus(
        day.totals.net_amount,
      )

    group.knownFoodCost =
      group.knownFoodCost.plus(
        day.totals.known_food_cost_amount,
      )

    if (
      !day.totals.is_cost_complete ||
      day.totals.food_cost_amount === null
    ) {
      group.isCostComplete = false
    } else {
      group.foodCost =
        group.foodCost.plus(
          day.totals.food_cost_amount,
        )
    }
  }

  return [...groups.values()]
    .sort((a, b) =>
      a.month.localeCompare(b.month),
    )
    .map((group) => {
      const margin =
        group.netAmount.minus(
          group.foodCost,
        )

      const rate =
        group.isCostComplete &&
        group.netAmount.gt(0)
          ? group.foodCost
              .div(group.netAmount)
              .mul(100)
              .toFixed(2)
          : null

      return {
        month: group.month,

        saleCount: group.saleCount,

        customerCount:
          group.customerCount,

        unknownCustomerSaleCount:
          group.unknownCustomerSaleCount,

        netAmount:
          group.netAmount.toFixed(2),

        knownFoodCostAmount:
          group.knownFoodCost.toFixed(2),

        foodCostAmount:
          group.isCostComplete
            ? group.foodCost.toFixed(2)
            : null,

        foodCostMargin:
          group.isCostComplete
            ? margin.toFixed(2)
            : null,

        foodCostRate: rate,

        isCostComplete:
          group.isCostComplete,
      }
    })
}

export function sortProductsBySales(
  products: SalesByProductItem[],
): SalesByProductItem[] {
  return [...products].sort((a, b) => {
    const compared =
      new SalesDecimal(
        b.totals.net_amount,
      ).comparedTo(a.totals.net_amount)

    if (compared !== 0) {
      return compared
    }

    return a.product_id - b.product_id
  })
}

export function getSalesShare(
  amount: string,
  totalAmount: string,
): number {
  const total =
    new SalesDecimal(totalAmount)

  if (total.lte(0)) {
    return 0
  }

  const result =
    new SalesDecimal(amount)
      .div(total)
      .mul(100)
      .toNumber()

  return Math.max(
    0,
    Math.min(100, result),
  )
}
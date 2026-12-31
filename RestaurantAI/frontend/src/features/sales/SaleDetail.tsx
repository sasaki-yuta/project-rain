import { useState } from 'react'

import {
  X,
  Ban,
  AlertTriangle,
  Receipt,
} from 'lucide-react'

import {
  formatSalesMoney,
  formatSalesRate,
  formatSalesQuantity,
  formatSaleDateTime,
  formatSalesNumber,
  paymentLabels,
  statusLabels,
  salesError,
  unitLabels,
  SalesDecimal,
} from './salesUtils'

import type { Sale } from './salesUtils'

type Props = {
  sale: Sale
  timezone: string
  cancelling: boolean
  onClose: () => void
  onCancelSale: (reason: string) => Promise<void>
}

export default function SaleDetail({
  sale,
  timezone,
  cancelling,
  onClose,
  onCancelSale,
}: Props) {

  const [reason, setReason] = useState('')
  const [cancelOpen, setCancelOpen] =
    useState(false)

  const [error, setError] = useState('')

  const cancelled =
    sale.status === 'cancelled'

  const averageCustomerAmount =
    sale.customer_count !== null &&
    sale.customer_count > 0

        ? formatSalesMoney(
            new SalesDecimal(sale.totals.net_amount)
            .div(sale.customer_count)
            .toFixed(2),
        )

        : '—'

  // ========================================
  // 売上取消処理
  // ========================================

  async function cancelSale() {

    if (cancelling || cancelled) return

    const value = reason.trim()

    if (
      value === '' ||
      Array.from(value).length > 1000
    ) {
      setError(
        '取消理由は1〜1000文字で入力してください。',
      )
      return
    }

    if (!window.confirm(
      'この売上を取り消しますか？取消した売上は集計対象外となります。',
    )) {
      return
    }

    setError('')

    try {

      await onCancelSale(value)

      setCancelOpen(false)
      setReason('')

    } catch (err) {

      setError(salesError(err))

    }
  }

  // ========================================
  // 画面描画
  // ========================================

  return (
    <section className="sl-panel sl-detail-panel">

      <div className="sl-heading">

        <h2>
          <Receipt size={21} />
          売上詳細
        </h2>

        <button
          className="sl-button"
          disabled={cancelling}
          onClick={onClose}
        >
          <X size={17} />
          閉じる
        </button>

      </div>

      <div className="sl-detail-header">

        <div>
          <span className="sl-muted">
            会計番号
          </span>
          <strong>{sale.sale_number}</strong>
        </div>

        <span className={
          cancelled
            ? 'sl-status sl-status-cancelled'
            : 'sl-status sl-status-completed'
        }>
          {statusLabels[sale.status]}
        </span>

      </div>

      {cancelled && (

        <div className="sl-warning">

          <strong>
            この会計は取消済みです。
          </strong>

          <p>
            取消日時：
            {formatSaleDateTime(
              sale.cancelled_at,
              timezone,
            )}
          </p>

          <p>
            取消理由：
            {sale.cancellation_reason ?? '—'}
          </p>

          <p>
            売上一覧には履歴として残りますが、
            売上集計には含まれません。
          </p>

        </div>

      )}

      <div className="sl-detail-grid">

        <div>
          <span>営業日</span>
          <strong>{sale.business_date}</strong>
        </div>

        <div>
          <span>販売日時</span>
          <strong>
            {formatSaleDateTime(
              sale.sold_at,
              timezone,
            )}
          </strong>
        </div>

        <div>
          <span>支払方法</span>
          <strong>
            {paymentLabels[sale.payment_method]}
          </strong>
        </div>

        <div>
          <span>来店人数</span>
          <strong>
            {sale.customer_count === null
              ? '不明'
              : `${sale.customer_count}人`}
          </strong>
        </div>

        <div>
          <span>客単価</span>
          <strong>{averageCustomerAmount}</strong>
        </div>

        <div>
          <span>販売数量</span>
          <strong>
            {sale.totals.total_quantity}点
          </strong>
        </div>

      </div>

      <div className="sl-detail-note">
        <span>会計備考</span>
        <p>{sale.notes ?? '—'}</p>
      </div>

      <div className="sl-cost-grid">

        <div className="sl-stat">
          <span>値引き前売上</span>
          <strong>
            {formatSalesMoney(
              sale.totals.gross_amount,
            )}
          </strong>
        </div>

        <div className="sl-stat">
          <span>値引き金額</span>
          <strong>
            {formatSalesMoney(
              sale.totals.discount_amount,
            )}
          </strong>
        </div>

        <div className="sl-stat">
          <span>売上金額</span>
          <strong>
            {formatSalesMoney(
              sale.totals.net_amount,
            )}
          </strong>
        </div>

        <div className="sl-stat">
          <span>食材原価</span>
          <strong>
            {formatSalesMoney(
              sale.totals.food_cost_amount,
            )}
          </strong>
        </div>

        <div className="sl-stat">
          <span>原価差引額</span>
          <strong>
            {formatSalesMoney(
              sale.totals.food_cost_margin,
            )}
          </strong>
        </div>

        <div className="sl-stat">
          <span>食材原価率</span>
          <strong>
            {formatSalesRate(
              sale.totals.food_cost_rate,
            )}
          </strong>
        </div>

      </div>

      {!sale.totals.is_cost_complete && (

        <div className="sl-warning">

          <AlertTriangle size={18} />

          原価不明の商品が
          {sale.totals.unknown_cost_item_count}
          明細あります。

          <p>
            判明分の食材原価：
            {formatSalesMoney(
              sale.totals.known_food_cost_amount,
            )}
          </p>

        </div>

      )}

      <h3 className="sl-items-heading">
        販売商品・食材消費量
      </h3>

      <div className="sl-item-list">

        {sale.items.map(item => (

          <details
            className="sl-item-card sl-detail-item"
            key={item.id}
          >

            <summary className="sl-heading">

              <div className="sl-product-name">
                <small>{item.product_code}</small>
                <strong>{item.product_name}</strong>
              </div>

              <div className="sl-detail-price">
                <strong>
                  {formatSalesMoney(item.net_amount)}
                </strong>
                <small>{item.quantity}点</small>
              </div>

            </summary>

            <div className="sl-detail-grid">

              <div>
                <span>販売単価</span>
                <strong>
                  {formatSalesMoney(item.unit_price)}
                </strong>
              </div>

              <div>
                <span>販売数量</span>
                <strong>{item.quantity}点</strong>
              </div>

              <div>
                <span>値引き額</span>
                <strong>
                  {formatSalesMoney(
                    item.discount_amount,
                  )}
                </strong>
              </div>

              <div>
                <span>食材原価</span>
                <strong>
                  {formatSalesMoney(
                    item.food_cost_amount,
                  )}
                </strong>
              </div>

              <div>
                <span>1点原価</span>
                <strong>
                  {formatSalesMoney(
                    item.unit_food_cost,
                  )}
                </strong>
              </div>

              <div>
                <span>原価差引額</span>
                <strong>
                  {formatSalesMoney(
                    item.food_cost_margin,
                  )}
                </strong>
              </div>

            </div>

            <p className="sl-muted">
              レシピ：
              {item.recipe_name ?? '未登録・利用不可'}
            </p>

            {item.notes && (

              <p className="sl-muted">
                備考：{item.notes}
              </p>

            )}

            {item.cost_status === 'unavailable' ? (

              <div className="sl-warning">
                この商品の原価は登録時に
                計算できませんでした。
              </div>

            ) : (

              <div className="sl-table-wrapper">

                <table className="sl-table sl-ingredient-table">

                  <thead>
                    <tr>
                      <th>食材</th>
                      <th>消費量</th>
                      <th>登録時単価</th>
                      <th>食材原価</th>
                    </tr>
                  </thead>

                  <tbody>

                    {item.ingredients.map(ingredient => (

                      <tr key={ingredient.id}>

                        <td data-label="食材">

                          <div className="sl-product-name">
                            <small>
                              {ingredient.ingredient_code}
                            </small>
                            <strong>
                              {ingredient.ingredient_name}
                            </strong>
                          </div>

                        </td>

                        <td data-label="消費量">

                          {formatSalesQuantity(
                            ingredient.quantity,
                          )}

                          {' '}

                          {unitLabels[ingredient.unit]
                            ?? ingredient.unit}

                        </td>

                        <td data-label="登録時単価">

                          {formatSalesNumber(
                            ingredient.standard_unit_cost,
                            6,
                          )}

                          円/

                          {unitLabels[ingredient.unit]
                            ?? ingredient.unit}

                        </td>

                        <td data-label="食材原価">

                          {formatSalesMoney(
                            ingredient.food_cost_amount,
                          )}

                        </td>

                      </tr>

                    ))}

                  </tbody>

                </table>

              </div>

            )}

          </details>

        ))}

      </div>

      <p className="sl-muted">
        原価と食材消費量は売上登録時の保存値です。
        現在の仕入先価格とは異なる場合があります。
        丸めの関係で食材別原価の合計と
        明細原価に差が生じることがあります。
      </p>

      {!cancelled && (

        <div className="sl-cancel-section">

          {error && (

            <div className="sl-error">
              {error}
            </div>

          )}

          {!cancelOpen ? (

            <button
              className="sl-button sl-danger"
              disabled={cancelling}
              onClick={() => setCancelOpen(true)}
            >
              <Ban size={17} />
              売上を取り消す
            </button>

          ) : (

            <>

              <h3>売上取消</h3>

              <label>
                取消理由

                <textarea
                  rows={3}
                  value={reason}
                  disabled={cancelling}
                  maxLength={1000}
                  placeholder="入力誤りなど"
                  onChange={event =>
                    setReason(event.target.value)
                  }
                />

              </label>

              <p className="sl-muted">
                会計全体が取り消されます。
                実際の決済・返金処理は行いません。
              </p>

              <div className="sl-form-actions">

                <button
                  className="sl-button"
                  disabled={cancelling}
                  onClick={() => {
                    setCancelOpen(false)
                    setError('')
                  }}
                >
                  戻る
                </button>

                <button
                  className="sl-button sl-danger"
                  disabled={
                    cancelling ||
                    reason.trim() === ''
                  }
                  onClick={() => void cancelSale()}
                >
                  <Ban size={17} />

                  {cancelling
                    ? '取消処理中...'
                    : '取消を確定する'}

                </button>

              </div>

            </>

          )}

        </div>

      )}

    </section>
  )
}

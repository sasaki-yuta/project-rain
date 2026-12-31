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

import {
  SalesDecimal,
  pricePattern,
  discountPattern,
  paymentLabels,
  paymentMethods,
  formatSalesMoney,
  formatSalesRate,
  formatSalesQuantity,
  formatSaleDateTime,
  nullableSalesText,
  salesError,
  unitLabels,
} from './salesUtils'

import type {
  Sale,
  SaleCreate,
  SalePreview,
  Product,
  PaymentMethod,
} from './salesUtils'

// ========================================
// コンポーネント型定義
// ========================================

type Props = {
  storeId: number
  timezone: string
  products: Product[]
  onCreated: (sale: Sale) => void
  onCancel: () => void
}

type FormLine = {
  key: number
  productId: number
  quantity: string
  unitPrice: string
  discount: string
  notes: string
}

// ========================================
// 売上登録フォーム
// ========================================

export default function SaleForm({
  storeId,
  timezone,
  products,
  onCreated,
  onCancel,
}: Props) {

  const activeProducts = products.filter(
    product => product.is_active,
  )

  const firstProduct = activeProducts[0]

  const nextKey = useRef(2)

  const [soldAt, setSoldAt] = useState('')
  const [customerCount, setCustomerCount] =
    useState('')

  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethod>('cash')

  const [notes, setNotes] = useState('')

  const [items, setItems] =
    useState<FormLine[]>(() =>

      firstProduct
        ? [{
            key: 1,
            productId: firstProduct.id,
            quantity: '1',
            unitPrice: firstProduct.selling_price,
            discount: '0.00',
            notes: '',
          }]
        : [],
    )

  const [error, setError] = useState('')

  const [busy, setBusy] =
    useState<'preview' | 'save' | null>(null)

  const [preview, setPreview] =
    useState<SalePreview | null>(null)

  const [confirmedBody, setConfirmedBody] =
    useState<SaleCreate | null>(null)

  const [saveUncertain, setSaveUncertain] =
    useState(false)

  const working = busy !== null
  const locked = working || saveUncertain

  const productMap = useMemo(
    () => new Map(
      products.map(product => [
        product.id,
        product,
      ]),
    ),
    [products],
  )

  // ========================================
  // プレビューの無効化
  // ========================================

  function clearPreview() {
    setPreview(null)
    setConfirmedBody(null)
    setError('')
  }

  // ========================================
  // 商品明細追加
  // ========================================

  function addItem() {

    const product = activeProducts[0]

    if (!product || items.length >= 200) {
      return
    }

    setItems(current => [
      ...current,
      {
        key: nextKey.current++,
        productId: product.id,
        quantity: '1',
        unitPrice: product.selling_price,
        discount: '0.00',
        notes: '',
      },
    ])

    clearPreview()
  }

  // ========================================
  // 商品明細変更
  // ========================================

  function changeItem(
    key: number,
    patch: Partial<FormLine>,
  ) {
    setItems(current => current.map(
      item => item.key === key
        ? { ...item, ...patch }
        : item,
    ))

    clearPreview()
  }

  function changeProduct(
    key: number,
    productId: number,
  ) {

    const product = productMap.get(productId)

    if (!product) return

    changeItem(key, {
      productId,
      unitPrice: product.selling_price,
      discount: '0.00',
    })
  }

  function removeItem(key: number) {

    setItems(current =>
      current.filter(item => item.key !== key),
    )

    clearPreview()
  }

  // ========================================
  // Frontend売上金額のプレビュー
  // 食材原価はBackendで計算
  // ========================================

  const localTotals = useMemo(() => {

    try {
      let gross = new SalesDecimal(0)
      let discount = new SalesDecimal(0)

      for (const item of items) {

        if (
          !/^\d+$/.test(item.quantity) ||
          Number(item.quantity) <= 0 ||
          Number(item.quantity) > 2147483647 ||
          !pricePattern.test(item.unitPrice) ||
          !discountPattern.test(item.discount)
        ) {
          return null
        }

        const itemGross =
          new SalesDecimal(item.unitPrice)
            .mul(item.quantity)

        const itemDiscount =
          new SalesDecimal(item.discount)

        if (itemDiscount.gt(itemGross)) {
          return null
        }

        gross = gross.plus(itemGross)

        discount =
          discount.plus(itemDiscount)
      }

      return {
        gross: gross.toFixed(2),
        discount: discount.toFixed(2),

        net: gross
          .minus(discount)
          .toFixed(2),
      }

    } catch {
      return null
    }

  }, [items])

  // ========================================
  // 入力チェック・リクエスト生成
  // ========================================

  function buildRequest(): SaleCreate {

    if (items.length < 1 || items.length > 200) {
      throw new Error(
        '商品を1〜200件登録してください。',
      )
    }

    let customers: number | null = null

    if (customerCount.trim() !== '') {

      customers = Number(customerCount)

      if (
        !/^\d+$/.test(customerCount) ||
        !Number.isInteger(customers) ||
        customers < 1 ||
        customers > 2147483647
      ) {
        throw new Error(
          '来店人数を正しく入力してください。',
        )
      }
    }

    const requestItems =
      items.map((item, index) => {

        const product =
          productMap.get(item.productId)

        if (!product?.is_active) {
          throw new Error(
            `${index + 1}行目の商品が無効です。`,
          )
        }

        const quantity = Number(item.quantity)

        if (
          !/^\d+$/.test(item.quantity) ||
          !Number.isInteger(quantity) ||
          quantity < 1 ||
          quantity > 2147483647
        ) {
          throw new Error(
            `${product.name}の数量を確認してください。`,
          )
        }

        if (!pricePattern.test(item.unitPrice)) {
          throw new Error(
            `${product.name}の販売単価を確認してください。`,
          )
        }

        if (!discountPattern.test(item.discount)) {
          throw new Error(
            `${product.name}の値引きを確認してください。`,
          )
        }

        const gross =
          new SalesDecimal(item.unitPrice)
            .mul(quantity)

        if (
          new SalesDecimal(item.discount)
            .gt(gross)
        ) {
          throw new Error(
            `${product.name}の値引きが売上金額を超えています。`,
          )
        }

        return {
          product_id: item.productId,
          quantity,
          unit_price: item.unitPrice,
          discount_amount: item.discount,

          notes: nullableSalesText(
            item.notes,
          ),
        }
      })

    const request: SaleCreate = {
      store_id: storeId,
      customer_count: customers,
      payment_method: paymentMethod,
      notes: nullableSalesText(notes),
      items: requestItems,
    }

    // 未指定の場合はBackendの現在日時を利用
    if (soldAt) {

      const date = new Date(soldAt)

      if (Number.isNaN(date.getTime())) {
        throw new Error(
          '販売日時を確認してください。',
        )
      }

      request.sold_at = date.toISOString()
    }

    return request
  }

  // ========================================
  // 登録前原価計算API
  // ========================================

  async function calculatePreview(
    event: FormEvent,
  ) {
    event.preventDefault()

    if (locked) return

    setError('')
    setPreview(null)
    setConfirmedBody(null)

    setBusy('preview')

    try {
      const body = buildRequest()

      const result = await api.POST(
        '/api/sales/preview',
        {
          body,
        },
      )

      if (result.error || !result.data) {
        throw new Error(
          salesError(result.error),
        )
      }

      setPreview(result.data)

      // プレビュー時点の販売日時を確定する
      setConfirmedBody({
        ...body,
        sold_at: result.data.sold_at,
      })

    } catch (err) {
      setError(salesError(err))

    } finally {
      setBusy(null)
    }
  }

  // ========================================
  // 売上登録API
  // ========================================

  async function saveSale() {

    if (
      locked ||
      !preview ||
      !confirmedBody
    ) {
      return
    }

    if (!window.confirm(
      'この内容で売上を登録しますか？',
    )) {
      return
    }

    setError('')
    setBusy('save')

    let savedSale: Sale | null = null

    try {

      const result = await api.POST(
        '/api/sales',
        {
          body: confirmedBody,
        },
      )

      if (result.error || !result.data) {

        if (result.response.status >= 500) {
          setSaveUncertain(true)
        }

        setPreview(null)
        setConfirmedBody(null)

        setError(salesError(result.error))

        return
      }

      savedSale = result.data

    } catch (err) {

      // 通信切断時には保存結果が不明な場合がある。
      // 二重送信を避けるため一覧確認を促す。
      setSaveUncertain(true)
      setError(salesError(err))

    } finally {
      setBusy(null)
    }

    if (savedSale) {
      onCreated(savedSale)
    }
  }

  // ========================================
  // 画面描画
  // ========================================

  return (
    <section className="sl-panel sl-form-panel">

      <div className="sl-heading">
        <h2>売上新規登録</h2>

        <button
          type="button"
          className="sl-button"
          disabled={working}
          onClick={onCancel}
        >
          <X size={17} />
          閉じる
        </button>
      </div>

      {error && (
        <div className="sl-error" role="alert">
          {error}
        </div>
      )}

      {saveUncertain && (
        <div className="sl-warning">
          登録結果を確認できませんでした。
          二重登録を防ぐため、フォームを閉じて
          売上一覧を更新してください。
        </div>
      )}

      <form onSubmit={calculatePreview}>

        <fieldset disabled={locked}>

          <div className="sl-editor-grid">

            <div className="sl-editor-main">

              <h3>会計情報</h3>

              <div className="sl-form-grid">

                <label className="sl-full">

                  販売日時（任意・端末時刻）

                  <input
                    type="datetime-local"
                    value={soldAt}
                    onChange={event => {
                      setSoldAt(event.target.value)
                      clearPreview()
                    }}
                  />

                  <small className="sl-muted">
                    空欄の場合は現在日時を使用します。
                    営業日は店舗のタイムゾーン
                    （{timezone}）で計算されます。
                  </small>

                </label>

                <label>

                  来店人数

                  <input
                    type="number"
                    min={1}
                    step={1}
                    value={customerCount}
                    placeholder="不明の場合は空欄"
                    onChange={event => {
                      setCustomerCount(
                        event.target.value,
                      )
                      clearPreview()
                    }}
                  />

                </label>

                <label>

                  支払方法

                  <select
                    value={paymentMethod}
                    onChange={event => {
                      setPaymentMethod(
                        event.target.value as PaymentMethod,
                      )
                      clearPreview()
                    }}
                  >

                    {paymentMethods.map(method => (
                      <option
                        key={method}
                        value={method}
                      >
                        {paymentLabels[method]}
                      </option>
                    ))}

                  </select>

                </label>

                <label className="sl-full">

                  会計備考

                  <textarea
                    rows={2}
                    value={notes}
                    onChange={event => {
                      setNotes(event.target.value)
                      clearPreview()
                    }}
                  />

                </label>

              </div>

              <div className="sl-heading sl-items-heading">

                <h3>販売商品（{items.length}件）</h3>

                <button
                  type="button"
                  className="sl-button sl-primary"
                  disabled={
                    items.length >= 200 ||
                    activeProducts.length === 0
                  }
                  onClick={addItem}
                >
                  <Plus size={17} />
                  商品追加
                </button>

              </div>

              {items.length === 0 && (
                <p className="sl-empty">
                  販売する商品を追加してください。
                </p>
              )}

              <div className="sl-item-list">

                {items.map((item, index) => {

                  let lineAmount = '—'

                  try {
                    if (
                      /^\d+$/.test(item.quantity) &&
                      Number(item.quantity) > 0 &&
                      pricePattern.test(item.unitPrice) &&
                      discountPattern.test(item.discount)
                    ) {

                      lineAmount =
                        formatSalesMoney(
                          new SalesDecimal(
                            item.unitPrice,
                          )
                            .mul(item.quantity)
                            .minus(item.discount)
                            .toFixed(2),
                        )
                    }
                  } catch {
                    // 不正入力時は未計算表示
                  }

                  return (
                    <div
                      className="sl-item-card"
                      key={item.key}
                    >

                      <div className="sl-heading">

                        <strong>
                          商品 {index + 1}
                        </strong>

                        <button
                          type="button"
                          className="sl-button sl-danger"
                          aria-label={`商品${index + 1}を削除`}
                          onClick={() =>
                            removeItem(item.key)
                          }
                        >
                          <Trash2 size={16} />
                        </button>

                      </div>

                      <label>

                        商品

                        <select
                          value={item.productId}
                          required
                          onChange={event =>
                            changeProduct(
                              item.key,
                              Number(event.target.value),
                            )
                          }
                        >

                          {activeProducts.map(product => (
                            <option
                              key={product.id}
                              value={product.id}
                            >
                              {product.code} — {product.name}
                            </option>
                          ))}

                        </select>

                      </label>

                      <div className="sl-form-grid">

                        <label>

                          販売数量

                          <input
                            type="number"
                            min={1}
                            step={1}
                            value={item.quantity}
                            onChange={event =>
                              changeItem(item.key, {
                                quantity:
                                  event.target.value,
                              })
                            }
                            required
                          />

                        </label>

                        <label>

                          販売単価（円）

                          <input
                            inputMode="decimal"
                            value={item.unitPrice}
                            onChange={event =>
                              changeItem(item.key, {
                                unitPrice:
                                  event.target.value,
                              })
                            }
                            required
                          />

                        </label>

                        <label>

                          明細全体の値引き（円）

                          <input
                            inputMode="decimal"
                            value={item.discount}
                            onChange={event =>
                              changeItem(item.key, {
                                discount:
                                  event.target.value,
                              })
                            }
                            required
                          />

                        </label>

                        <div className="sl-line-amount">
                          <span>売上金額</span>
                          <strong>{lineAmount}</strong>
                        </div>

                        <label className="sl-full">

                          明細備考

                          <input
                            value={item.notes}
                            onChange={event =>
                              changeItem(item.key, {
                                notes:
                                  event.target.value,
                              })
                            }
                          />

                        </label>

                      </div>

                    </div>
                  )
                })}

              </div>

            </div>

            <aside className="sl-editor-side">

              <section className="sl-cost-panel">

                <h3>会計金額</h3>

                <div className="sl-total-row">
                  <span>値引き前売上</span>
                  <strong>
                    {formatSalesMoney(
                      localTotals?.gross,
                    )}
                  </strong>
                </div>

                <div className="sl-total-row">
                  <span>値引き合計</span>
                  <strong>
                    {formatSalesMoney(
                      localTotals?.discount,
                    )}
                  </strong>
                </div>

                <div className="sl-total-row sl-grand-total">
                  <span>売上合計</span>
                  <strong>
                    {formatSalesMoney(
                      localTotals?.net,
                    )}
                  </strong>
                </div>

                <button
                  type="submit"
                  className="sl-button sl-calculate"
                  disabled={
                    working ||
                    !localTotals ||
                    items.length === 0
                  }
                >
                  <Calculator size={18} />

                  {busy === 'preview'
                    ? '原価計算中...'
                    : '売上・原価を確認する'}

                </button>

              </section>

              {preview && (

                <section className="sl-cost-panel">

                  <h3>サーバー原価計算結果</h3>

                  <p className="sl-muted">
                    営業日：{preview.business_date}
                  </p>

                  <p className="sl-muted">
                    販売日時：
                    {formatSaleDateTime(
                      preview.sold_at,
                      timezone,
                    )}
                  </p>

                  <div className="sl-cost-grid">

                    <div className="sl-stat">
                      <span>売上金額</span>
                      <strong>
                        {formatSalesMoney(
                          preview.totals.net_amount,
                        )}
                      </strong>
                    </div>

                    <div className="sl-stat">
                      <span>食材原価</span>
                      <strong>
                        {formatSalesMoney(
                          preview.totals.food_cost_amount,
                        )}
                      </strong>
                    </div>

                    <div className="sl-stat">
                      <span>原価差引額</span>
                      <strong>
                        {formatSalesMoney(
                          preview.totals.food_cost_margin,
                        )}
                      </strong>
                    </div>

                    <div className="sl-stat">
                      <span>食材原価率</span>
                      <strong>
                        {formatSalesRate(
                          preview.totals.food_cost_rate,
                        )}
                      </strong>
                    </div>

                  </div>

                  {!preview.totals.is_cost_complete && (

                    <div className="sl-warning">

                      原価不明の商品が
                      {preview.totals.unknown_cost_item_count}
                      明細あります。

                      <p>
                        判明分の食材原価：
                        {formatSalesMoney(
                          preview.totals.known_food_cost_amount,
                        )}
                      </p>

                    </div>

                  )}

                  <h4>商品別原価</h4>

                  <div className="sl-preview-list">

                    {preview.items.map((item, index) => (

                      <details
                        key={`${item.product_id}-${index}`}
                        className="sl-preview-item"
                      >

                        <summary>
                          <strong>
                            {item.product_name}
                          </strong>

                          <span>
                            {item.quantity}点
                          </span>
                        </summary>

                        <div className="sl-total-row">
                          <span>売上金額</span>
                          <strong>
                            {formatSalesMoney(
                              item.net_amount,
                            )}
                          </strong>
                        </div>

                        <div className="sl-total-row">
                          <span>食材原価</span>
                          <strong>
                            {formatSalesMoney(
                              item.food_cost_amount,
                            )}
                          </strong>
                        </div>

                        {item.cost_status === 'unavailable'
                          ? (
                            <p className="sl-warning">
                              原価未計算
                            </p>
                          )
                          : (

                            <div className="sl-ingredient-list">

                              {item.ingredients.map(
                                ingredient => (

                                  <div
                                    className="sl-ingredient-row"
                                    key={ingredient.ingredient_id}
                                  >
                                    <div>
                                      <strong>
                                        {ingredient.ingredient_name}
                                      </strong>

                                      <small>
                                        {formatSalesQuantity(
                                          ingredient.quantity,
                                        )}
                                        {' '}
                                        {unitLabels[
                                          ingredient.unit
                                        ] ?? ingredient.unit}
                                      </small>
                                    </div>

                                    <span>
                                      {formatSalesMoney(
                                        ingredient.food_cost_amount,
                                      )}
                                    </span>
                                  </div>

                                ),
                              )}

                            </div>

                          )}

                      </details>

                    ))}

                  </div>

                  <p className="sl-muted">
                    保存時に原価を再計算します。
                    食材価格の変更などにより、
                    最終結果が変わる場合があります。
                  </p>

                </section>

              )}

            </aside>

          </div>

          <div className="sl-form-actions">

            <button
              type="button"
              className="sl-button"
              onClick={onCancel}
            >
              キャンセル
            </button>

            <button
              type="button"
              className="sl-button sl-primary"
              disabled={
                working ||
                !preview ||
                !confirmedBody
              }
              onClick={() => void saveSale()}
            >
              <Save size={18} />

              {busy === 'save'
                ? '登録中...'
                : '売上を登録する'}

            </button>

          </div>

        </fieldset>

      </form>

    </section>
  )
}

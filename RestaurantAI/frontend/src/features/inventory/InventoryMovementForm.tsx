import {
  useEffect,
  useRef,
  useState,
} from 'react'

import type { FormEvent } from 'react'

import { api } from '../../api/client'

import {
  InventoryApiError,
  InventoryDecimal,
  canRegisterMovement,
  estimateInventoryAfter,
  formatInventoryDelta,
  formatInventoryQuantity,
  inventoryErrorMessage,
  movementTypeLabels,
  quantityModeByMovement,
  readInventoryResponse,
  validateInventoryQuantity,
} from './inventoryUtils'

import type {
  InventoryLevel,
  InventoryMovementResult,
  ManualMovementKind,
} from './inventoryUtils'

type Props = {
  storeId: number
  level: InventoryLevel
  kind: ManualMovementKind
  onSaved: (
    result: InventoryMovementResult,
  ) => void
  onCancel: () => void
}

export default function InventoryMovementForm({
  storeId,
  level,
  kind,
  onSaved,
  onCancel,
}: Props) {
  const [quantity, setQuantity] = useState('')

  const [reason, setReason] = useState('')

  const [notes, setNotes] = useState('')

  const [busy, setBusy] = useState(false)

  const [blocked, setBlocked] = useState(false)

  const [error, setError] = useState('')

  const [
    acknowledgedNegative,
    setAcknowledgedNegative,
  ] = useState(false)

  const lock = useRef(false)

  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
    }
  }, [])

  const after = estimateInventoryAfter(
    level,
    kind,
    quantity,
  )

  const before =
    kind === 'opening'
      ? '0'
      : level.current_quantity

  const delta =
    after !== null && before !== null
      ? new InventoryDecimal(after)
          .minus(before)
          .toFixed(9)
      : null

  const isNegative =
    after !== null &&
    new InventoryDecimal(after).lt(0)

  const exceedsRange =
    after !== null &&
    new InventoryDecimal(after)
      .abs()
      .gte('1000000000000000000000')

  const quantityLabel =
    kind === 'opening' ||
    kind === 'stocktake'
      ? '実測在庫数量'
      : kind === 'adjustment'
        ? '増減数量'
        : '数量'

  async function registerMovement():
    Promise<InventoryMovementResult> {

    const common = {
      store_id: storeId,

      ingredient_id: level.ingredient_id,

      reason: reason.trim(),

      notes: notes.trim() || null,
    }

    const amount = quantity.trim()

    switch (kind) {

      case 'opening':

        return readInventoryResponse(
          await api.POST('/api/inventory/opening', {
            body: {
              ...common,
              counted_quantity: amount,
            },
          }),
          '初期在庫登録',
        )

      case 'receipt':

        return readInventoryResponse(
          await api.POST('/api/inventory/receipts', {
            body: {
              ...common,
              quantity: amount,
            },
          }),
          '入庫登録',
        )

      case 'manual_issue':

        return readInventoryResponse(
          await api.POST('/api/inventory/issues', {
            body: {
              ...common,
              quantity: amount,
            },
          }),
          '出庫登録',
        )

      case 'waste':

        return readInventoryResponse(
          await api.POST('/api/inventory/waste', {
            body: {
              ...common,
              quantity: amount,
            },
          }),
          '廃棄登録',
        )

      case 'adjustment':

        return readInventoryResponse(
          await api.POST('/api/inventory/adjustments', {
            body: {
              ...common,
              quantity_delta: amount,
            },
          }),
          '在庫調整',
        )

      case 'stocktake':

        return readInventoryResponse(
          await api.POST('/api/inventory/stocktakes', {
            body: {
              ...common,

              counted_quantity: amount,

              expected_version:
                level.movement_version,
            },
          }),
          '棚卸登録',
        )
    }
  }

  async function submit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault()

    if (lock.current || blocked) {
      return
    }

    if (
      level.store_id !== storeId ||
      !canRegisterMovement(level, kind)
    ) {
      setError(
        'この食材に対して選択した操作は実行できません。',
      )
      return
    }

    const quantityError =
      validateInventoryQuantity(
        quantity,
        quantityModeByMovement[kind],
      )

    if (quantityError) {
      setError(quantityError)
      return
    }

    if (
      !reason.trim() ||
      Array.from(reason).length > 1000
    ) {
      setError(
        '理由を1〜1000文字で入力してください。',
      )
      return
    }

    if (Array.from(notes).length > 2000) {
      setError(
        '備考は2000文字以内にしてください。',
      )
      return
    }

    if (after === null || exceedsRange) {
      setError(
        '在庫数量が有効な範囲を超えています。',
      )
      return
    }

    if (
      isNegative &&
      !acknowledgedNegative
    ) {
      setError(
        'マイナス在庫になることを確認してください。',
      )
      return
    }

    lock.current = true

    setBusy(true)
    setError('')

    try {
      const result = await registerMovement()

      if (mounted.current) {

        onSaved(result)
      }

    } catch (error) {
      if (!mounted.current) {
        return
      }

      const status =
        error instanceof InventoryApiError
          ? error.status
          : null

      if (status === 400) {

        setError(
          inventoryErrorMessage(error),
        )

      } else if (
        status === 409 ||
        status === 404
      ) {

        setBlocked(true)

        setError(
          `${inventoryErrorMessage(error)} ` +
          '画面を閉じて最新の在庫を取得してください。',
        )

      } else {

        setBlocked(true)

        setError(
          '登録結果を確認できませんでした。' +
          '二重登録を防ぐため、再登録する前に' +
          '在庫移動履歴を確認してください。',
        )
      }

    } finally {
      lock.current = false

      if (mounted.current) {
        setBusy(false)
      }
    }
  }

  return (
    <form
      className="inv-form"
      onSubmit={submit}
    >
      <div className="inv-section-heading">
        <h3>
          {movementTypeLabels[kind]}登録
        </h3>

        <p>
          {level.ingredient_name}
          {' / '}
          {level.unit}
        </p>
      </div>

      <div className="inv-form-grid">
        <label>
          {quantityLabel}（{level.unit}）

          <input
            type="text"
            inputMode="decimal"
            maxLength={32}
            required
            disabled={busy || blocked}
            value={quantity}
            placeholder={
              kind === 'adjustment'
                ? '例：-50 または 100'
                : '例：1000'
            }
            onChange={(event) => {
              setQuantity(event.target.value)

              setAcknowledgedNegative(false)

              setError('')
            }}
          />
        </label>

        <label>
          理由

          <input
            type="text"
            maxLength={1000}
            required
            disabled={busy || blocked}
            value={reason}
            placeholder="登録理由を入力"
            onChange={(event) =>
              setReason(event.target.value)
            }
          />
        </label>
      </div>

      <label>
        備考（任意）

        <textarea
          rows={3}
          maxLength={2000}
          disabled={busy || blocked}
          value={notes}
          onChange={(event) =>
            setNotes(event.target.value)
          }
        />
      </label>

      <div className="inv-preview">
        <div>
          <span>移動前の在庫</span>

          <strong>
            {formatInventoryQuantity(
              level.current_quantity,
            )}
            {' '}
            {level.unit}
          </strong>
        </div>

        <div>
          <span>増減数量</span>

          <strong>
            {delta === null
              ? '—'
              : formatInventoryDelta(delta)}
            {' '}
            {level.unit}
          </strong>
        </div>

        <div>
          <span>移動後の在庫（予定）</span>

          <strong className={
            isNegative
              ? 'inv-negative-text'
              : ''
          }>
            {formatInventoryQuantity(after)}
            {' '}
            {level.unit}
          </strong>
        </div>
      </div>

      {kind === 'stocktake' && (
        <p className="inv-help">
          棚卸対象：Version
          {' '}
          {level.movement_version}。
          在庫が変更された場合は再取得が必要です。
        </p>
      )}

      {isNegative && (
        <div className="inv-warning">
          <p>
            登録するとマイナス在庫になります。
            入庫漏れなどがないか確認してください。
          </p>

          <label className="inv-check-label">
            <input
              type="checkbox"
              checked={acknowledgedNegative}
              disabled={busy || blocked}
              onChange={(event) =>
                setAcknowledgedNegative(
                  event.target.checked,
                )
              }
            />

            マイナス在庫になることを確認しました
          </label>
        </div>
      )}

      {exceedsRange && (
        <div className="inv-error" role="alert">
          移動後の数量が保存可能な範囲を超えています。
        </div>
      )}

      {error && (
        <div
          className="inv-error"
          role="alert"
        >
          {error}
        </div>
      )}

      <p className="inv-help">
        在庫確定値は登録後のサーバー結果を使用します。
        登録結果が不明な場合は再送信せず、
        履歴を確認してください。
      </p>

      <div className="inv-form-actions">
        <button
          type="button"
          className="inv-button"
          disabled={busy}
          onClick={onCancel}
        >
          閉じる
        </button>

        <button
          type="submit"
          className="inv-button inv-primary"
          disabled={
            busy ||
            blocked ||
            exceedsRange
          }
        >
          {busy
            ? '登録中...'
            : `${movementTypeLabels[kind]}を登録`}
        </button>
      </div>
    </form>
  )
}
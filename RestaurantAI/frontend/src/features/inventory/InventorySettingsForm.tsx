import {
  useEffect,
  useRef,
  useState,
} from 'react'

import type { FormEvent } from 'react'

import { api } from '../../api/client'

import {
  InventoryApiError,
  inventoryErrorMessage,
  readInventoryResponse,
  validateInventoryQuantity,
} from './inventoryUtils'

import type {
  InventoryLevel,
} from './inventoryUtils'

type Props = {
  storeId: number
  level: InventoryLevel
  onSaved: (level: InventoryLevel) => void
  onCancel: () => void
}

export default function InventorySettingsForm({
  storeId,
  level,
  onSaved,
  onCancel,
}: Props) {
  const [minimum, setMinimum] = useState(
    level.minimum_stock_quantity,
  )

  const [safety, setSafety] = useState(
    level.safety_stock_quantity,
  )

  const [busy, setBusy] = useState(false)

  const [blocked, setBlocked] = useState(false)

  const [error, setError] = useState('')

  const lock = useRef(false)

  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
    }
  }, [])

  async function submit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault()

    if (lock.current || blocked) {
      return
    }

    if (level.store_id !== storeId) {
      setError('店舗情報が一致していません。')
      return
    }

    const minimumError =
      validateInventoryQuantity(
        minimum,
        'nonnegative',
      )

    if (minimumError) {
      setError(`最低在庫：${minimumError}`)
      return
    }

    const safetyError =
      validateInventoryQuantity(
        safety,
        'nonnegative',
      )

    if (safetyError) {
      setError(`安全在庫：${safetyError}`)
      return
    }

    lock.current = true

    setBusy(true)
    setError('')

    try {
      const response = await api.PUT(
        '/api/inventory/{ingredient_id}/settings',
        {
          params: {
            path: {
              ingredient_id:
                level.ingredient_id,
            },

            query: {
              store_id: storeId,
            },
          },

          body: {
            minimum_stock_quantity:
              minimum.trim(),

            safety_stock_quantity:
              safety.trim(),
          },
        },
      )

      const result =
        readInventoryResponse<InventoryLevel>(
          response,
          '在庫設定更新',
        )

      if (mounted.current) {
        onSaved(result)
      }

    } catch (error) {
      if (!mounted.current) {
        return
      }

      if (
        error instanceof InventoryApiError &&
        error.status === 400
      ) {
        setError(inventoryErrorMessage(error))

      } else {
        setBlocked(true)

        setError(
          `${inventoryErrorMessage(error)} ` +
          '画面を閉じて最新の設定を確認してください。',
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
        <h3>在庫管理設定</h3>

        <p>
          {level.ingredient_name}
          {' / '}
          {level.unit}
        </p>
      </div>

      <div className="inv-form-grid">
        <label>
          最低在庫数量（{level.unit}）

          <input
            type="text"
            inputMode="decimal"
            maxLength={31}
            required
            disabled={busy || blocked}
            value={minimum}
            onChange={(event) =>
              setMinimum(event.target.value)
            }
          />

          <small>
            この数量以下になると在庫不足として判定します。
          </small>
        </label>

        <label>
          安全在庫数量（{level.unit}）

          <input
            type="text"
            inputMode="decimal"
            maxLength={31}
            required
            disabled={busy || blocked}
            value={safety}
            onChange={(event) =>
              setSafety(event.target.value)
            }
          />

          <small>
            将来のAI仕入提案に使用する在庫基準です。
          </small>
        </label>
      </div>

      {error && (
        <div
          className="inv-error"
          role="alert"
        >
          {error}
        </div>
      )}

      <p className="inv-help">
        在庫設定を変更しても、現在庫数量は変わりません。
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
          disabled={busy || blocked}
        >
          {busy
            ? '保存中...'
            : '設定を保存'}
        </button>
      </div>
    </form>
  )
}
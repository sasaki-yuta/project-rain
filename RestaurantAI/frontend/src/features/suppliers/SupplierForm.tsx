import { useState } from 'react'
import type { FormEvent } from 'react'

import type { components } from '../../api/schema'

import { nullableText } from './supplierUtils'

type Supplier = components['schemas']['Supplier']

type SupplierUpdate =
  components['schemas']['SupplierUpdate']

type Props = {
  supplier: Supplier | null
  saving: boolean
  onSave: (data: SupplierUpdate) => Promise<void>
  onCancel: () => void
}

export default function SupplierForm({
  supplier,
  saving,
  onSave,
  onCancel,
}: Props) {
  const [code, setCode] = useState(
    supplier?.code ?? '',
  )

  const [name, setName] = useState(
    supplier?.name ?? '',
  )

  const [contactName, setContactName] = useState(
    supplier?.contact_name ?? '',
  )

  const [phone, setPhone] = useState(
    supplier?.phone ?? '',
  )

  const [email, setEmail] = useState(
    supplier?.email ?? '',
  )

  const [address, setAddress] = useState(
    supplier?.address ?? '',
  )

  const [notes, setNotes] = useState(
    supplier?.notes ?? '',
  )

  const [isActive, setIsActive] = useState(
    supplier?.is_active ?? true,
  )

  const [error, setError] = useState('')

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')

    if (!code.trim() || !name.trim()) {
      setError(
        '仕入先コードと仕入先名は必須です。',
      )
      return
    }

    try {
      await onSave({
        code: code.trim(),
        name: name.trim(),
        contact_name: nullableText(contactName),
        phone: nullableText(phone),
        email: nullableText(email),
        address: nullableText(address),
        notes: nullableText(notes),
        is_active: isActive,
      })
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : '仕入先情報の保存に失敗しました。',
      )
    }
  }

  return (
    <form
      className="supplier-form"
      onSubmit={handleSubmit}
    >
      <h2>
        {supplier
          ? '仕入先情報編集'
          : '新規仕入先登録'}
      </h2>

      {error && (
        <div className="sup-error" role="alert">
          {error}
        </div>
      )}

      <fieldset disabled={saving}>
        <h3>基本情報</h3>

        <div className="sup-form-grid">
          <label>
            仕入先コード *
            <input
              required
              maxLength={50}
              placeholder="S007"
              value={code}
              onChange={e =>
                setCode(e.target.value)
              }
            />
          </label>

          <label>
            仕入先名 *
            <input
              required
              maxLength={150}
              value={name}
              onChange={e =>
                setName(e.target.value)
              }
            />
          </label>
        </div>

        <h3>連絡先情報</h3>

        <div className="sup-form-grid">
          <label>
            担当者名
            <input
              maxLength={100}
              value={contactName}
              onChange={e =>
                setContactName(e.target.value)
              }
            />
          </label>

          <label>
            電話番号
            <input
              type="tel"
              maxLength={30}
              value={phone}
              onChange={e =>
                setPhone(e.target.value)
              }
            />
          </label>

          <label>
            メールアドレス
            <input
              type="email"
              maxLength={255}
              value={email}
              onChange={e =>
                setEmail(e.target.value)
              }
            />
          </label>

          <label>
            所在地
            <input
              maxLength={255}
              value={address}
              onChange={e =>
                setAddress(e.target.value)
              }
            />
          </label>
        </div>

        <h3>その他</h3>

        <label>
          備考
          <textarea
            rows={4}
            value={notes}
            onChange={e =>
              setNotes(e.target.value)
            }
            placeholder="取扱食材、取引条件など"
          />
        </label>

        {supplier && (
          <label>
            仕入先状態
            <select
              value={
                isActive ? 'active' : 'inactive'
              }
              onChange={e =>
                setIsActive(
                  e.target.value === 'active',
                )
              }
            >
              <option value="active">
                有効
              </option>

              <option value="inactive">
                無効
              </option>
            </select>
          </label>
        )}
      </fieldset>

      <div className="sup-actions">
        <button
          type="button"
          className="sup-secondary"
          disabled={saving}
          onClick={onCancel}
        >
          キャンセル
        </button>

        <button
          type="submit"
          disabled={saving}
        >
          {saving ? '保存中...' : '保存する'}
        </button>
      </div>
    </form>
  )
}

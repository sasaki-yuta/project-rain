import { useState } from 'react'
import type { FormEvent } from 'react'

import type { components } from '../../api/schema'

import { nullableText } from './storeUtils'

type Store = components['schemas']['Store']

type StoreUpdate =
  components['schemas']['StoreUpdate']

type Props = {
  store: Store | null
  saving: boolean
  onSave: (data: StoreUpdate) => Promise<void>
  onCancel: () => void
}

export default function StoreForm({
  store,
  saving,
  onSave,
  onCancel,
}: Props) {
  const [code, setCode] = useState(store?.code ?? '')
  const [name, setName] = useState(store?.name ?? '')

  const [address, setAddress] =
    useState(store?.address ?? '')

  const [phone, setPhone] =
    useState(store?.phone ?? '')

  const [email, setEmail] =
    useState(store?.email ?? '')

  const [latitude, setLatitude] = useState(
    store?.latitude?.toString() ?? '',
  )

  const [longitude, setLongitude] = useState(
    store?.longitude?.toString() ?? '',
  )

  const [timezone, setTimezone] = useState(
    store?.timezone ?? 'Asia/Tokyo',
  )

  const [capacity, setCapacity] = useState(
    store?.seating_capacity?.toString() ?? '',
  )

  const [openedOn, setOpenedOn] =
    useState(store?.opened_on ?? '')

  const [notes, setNotes] =
    useState(store?.notes ?? '')

  const [isActive, setIsActive] =
    useState(store?.is_active ?? true)

  const [error, setError] = useState('')

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')

    if (!code.trim() || !name.trim()) {
      setError('店舗コードと店舗名は必須です。')
      return
    }

    const lat =
      latitude.trim() === ''
        ? null
        : Number(latitude)

    const lng =
      longitude.trim() === ''
        ? null
        : Number(longitude)

    if ((lat === null) !== (lng === null)) {
      setError('緯度と経度は両方入力してください。')
      return
    }

    if (
      lat !== null &&
      (!Number.isFinite(lat) ||
        lat < -90 ||
        lat > 90)
    ) {
      setError('緯度は-90〜90の範囲で入力してください。')
      return
    }

    if (
      lng !== null &&
      (!Number.isFinite(lng) ||
        lng < -180 ||
        lng > 180)
    ) {
      setError(
        '経度は-180〜180の範囲で入力してください。',
      )
      return
    }

    const seats =
      capacity.trim() === ''
        ? null
        : Number(capacity)

    if (
      seats !== null &&
      (!Number.isInteger(seats) ||
        seats < 0 ||
        seats > 2147483647)
    ) {
      setError('座席数は0以上の整数で入力してください。')
      return
    }

    try {
      new Intl.DateTimeFormat('ja-JP', {
        timeZone: timezone,
      })
    } catch {
      setError('タイムゾーンが正しくありません。')
      return
    }

    try {
      await onSave({
        code: code.trim(),
        name: name.trim(),
        address: nullableText(address),
        phone: nullableText(phone),
        email: nullableText(email),
        latitude: lat,
        longitude: lng,
        timezone,
        seating_capacity: seats,
        opened_on: openedOn || null,
        notes: nullableText(notes),
        is_active: isActive,
      })
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : '店舗情報の保存に失敗しました。',
      )
    }
  }

  return (
    <form
      className="store-form"
      onSubmit={handleSubmit}
    >
      <h2>
        {store ? '店舗情報編集' : '新規店舗登録'}
      </h2>

      {error && (
        <div className="st-error" role="alert">
          {error}
        </div>
      )}

      <fieldset disabled={saving}>
        <h3>基本情報</h3>

        <div className="st-form-grid">
          <label>
            店舗コード *
            <input
              required
              maxLength={50}
              value={code}
              placeholder="ST004"
              onChange={e => setCode(e.target.value)}
            />
          </label>

          <label>
            店舗名 *
            <input
              required
              maxLength={100}
              value={name}
              onChange={e => setName(e.target.value)}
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

          <label>
            電話番号
            <input
              type="tel"
              maxLength={30}
              value={phone}
              onChange={e => setPhone(e.target.value)}
            />
          </label>

          <label>
            メールアドレス
            <input
              type="email"
              maxLength={255}
              value={email}
              onChange={e => setEmail(e.target.value)}
            />
          </label>

          <label>
            開店日
            <input
              type="date"
              value={openedOn}
              onChange={e =>
                setOpenedOn(e.target.value)
              }
            />
          </label>
        </div>

        <h3>店舗運営情報</h3>

        <div className="st-form-grid">
          <label>
            座席数
            <input
              type="number"
              min={0}
              max={2147483647}
              step={1}
              value={capacity}
              onChange={e =>
                setCapacity(e.target.value)
              }
            />
          </label>

          <label>
            タイムゾーン *
            <input
              required
              maxLength={100}
              value={timezone}
              onChange={e =>
                setTimezone(e.target.value)
              }
            />
          </label>
        </div>

        <h3>位置情報・AI分析用</h3>

        <p className="st-hint">
          将来の天候分析・需要予測に利用します。
          未設定でも店舗登録は可能です。
        </p>

        <div className="st-form-grid">
          <label>
            緯度
            <input
              type="number"
              step="0.000001"
              min={-90}
              max={90}
              placeholder="35.800000"
              value={latitude}
              onChange={e =>
                setLatitude(e.target.value)
              }
            />
          </label>

          <label>
            経度
            <input
              type="number"
              step="0.000001"
              min={-180}
              max={180}
              placeholder="139.700000"
              value={longitude}
              onChange={e =>
                setLongitude(e.target.value)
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
            onChange={e => setNotes(e.target.value)}
          />
        </label>

        {store && (
          <label>
            店舗状態
            <select
              value={isActive ? 'active' : 'inactive'}
              onChange={e =>
                setIsActive(
                  e.target.value === 'active',
                )
              }
            >
              <option value="active">有効</option>
              <option value="inactive">無効</option>
            </select>
          </label>
        )}
      </fieldset>

      <div className="st-actions">
        <button
          type="button"
          className="st-secondary"
          disabled={saving}
          onClick={onCancel}
        >
          キャンセル
        </button>

        <button type="submit" disabled={saving}>
          {saving ? '保存中...' : '保存する'}
        </button>
      </div>
    </form>
  )
}

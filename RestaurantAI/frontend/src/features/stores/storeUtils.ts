import type { components } from '../../api/schema'

type Store = components['schemas']['Store']

type StoreUpdate =
  components['schemas']['StoreUpdate']

export function storeError(message: string): string {
  switch (message) {
    case 'Store code already exists':
      return 'この店舗コードは既に使用されています。'

    case 'Store not found':
      return '対象の店舗が見つかりません。'

    case 'Invalid store data':
      return '店舗情報の入力内容を確認してください。'

    case 'Failed to create store':
      return '店舗の登録に失敗しました。'

    case 'Failed to update store':
      return '店舗情報の更新に失敗しました。'

    case 'Failed to deactivate store':
      return '店舗の無効化に失敗しました。'

    default:
      return message
  }
}

export function toStoreUpdate(
  store: Store,
): StoreUpdate {
  return {
    code: store.code,
    name: store.name,
    address: store.address,
    phone: store.phone,
    email: store.email,
    latitude: store.latitude,
    longitude: store.longitude,
    timezone: store.timezone,
    seating_capacity: store.seating_capacity,
    opened_on: store.opened_on,
    notes: store.notes,
    is_active: store.is_active,
  }
}

export function nullableText(
  value: string,
): string | null {
  const text = value.trim()

  return text === '' ? null : text
}

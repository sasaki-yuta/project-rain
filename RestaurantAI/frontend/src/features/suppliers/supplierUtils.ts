import type { components } from '../../api/schema'

type Supplier = components['schemas']['Supplier']

type SupplierUpdate =
  components['schemas']['SupplierUpdate']

export function supplierError(message: string): string {
  switch (message) {
    case 'Supplier code already exists':
      return 'この仕入先コードは既に使用されています。'

    case 'Supplier not found':
      return '対象の仕入先が見つかりません。'

    case 'Invalid supplier data':
      return '仕入先情報の入力内容を確認してください。'

    case 'Failed to retrieve suppliers':
      return '仕入先一覧の取得に失敗しました。'

    case 'Failed to retrieve supplier':
      return '仕入先情報の取得に失敗しました。'

    case 'Failed to create supplier':
      return '仕入先の登録に失敗しました。'

    case 'Failed to update supplier':
      return '仕入先情報の更新に失敗しました。'

    case 'Failed to deactivate supplier':
      return '仕入先の無効化に失敗しました。'

    default:
      return message
  }
}

export function nullableText(
  value: string,
): string | null {
  const text = value.trim()

  return text === '' ? null : text
}

export function toSupplierUpdate(
  supplier: Supplier,
): SupplierUpdate {
  return {
    code: supplier.code,
    name: supplier.name,
    contact_name: supplier.contact_name,
    phone: supplier.phone,
    email: supplier.email,
    address: supplier.address,
    notes: supplier.notes,
    is_active: supplier.is_active,
  }
}

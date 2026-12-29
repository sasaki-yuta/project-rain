import { useState, type FormEvent } from 'react'
import type { components } from '../../api/schema'

type Product = components['schemas']['Product']
type Category = components['schemas']['ProductCategory']
type ProductUpdate = components['schemas']['ProductUpdate']

type Props = {
  product: Product | null
  categories: Category[]
  saving: boolean
  onSave: (data: ProductUpdate) => Promise<void>
  onCancel: () => void
}

export default function ProductForm({
  product,
  categories,
  saving,
  onSave,
  onCancel,
}: Props) {
  const [code, setCode] = useState(product?.code ?? '')
  const [name, setName] = useState(product?.name ?? '')

  const [categoryId, setCategoryId] = useState(
    product?.category_id ??
      categories.find(c => c.is_active)?.id ??
      0,
  )

  const [price, setPrice] = useState(
    product?.selling_price ?? '',
  )

  const [description, setDescription] = useState(
    product?.description ?? '',
  )

  const [active, setActive] = useState(
    product?.is_active ?? true,
  )

  const [error, setError] = useState('')

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')

    if (
      !code.trim() ||
      !name.trim() ||
      categoryId <= 0 ||
      !/^[0-9]{1,10}(\.[0-9]{1,2})?$/.test(price)
    ) {
      setError('入力内容を確認してください')
      return
    }

    try {
      await onSave({
        code: code.trim(),
        name: name.trim(),
        category_id: categoryId,
        selling_price: price,
        description: description.trim() || null,
        is_active: active,
      })
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : '保存に失敗しました',
      )
    }
  }

  return (
    <form className="panel product-form" onSubmit={handleSubmit}>
      <h2>{product ? '商品編集' : '新規商品登録'}</h2>

      {error && (
        <div className="error-message">{error}</div>
      )}

      <div className="form-grid">
        <label>
          商品コード
          <input
            value={code}
            maxLength={50}
            required
            onChange={e => setCode(e.target.value)}
          />
        </label>

        <label>
          商品名
          <input
            value={name}
            maxLength={150}
            required
            onChange={e => setName(e.target.value)}
          />
        </label>

        <label>
          商品カテゴリ
          <select
            value={categoryId}
            required
            onChange={e =>
              setCategoryId(Number(e.target.value))
            }
          >
            <option value={0} disabled>選択してください</option>

            {categories
              .filter(c =>
                c.is_active || c.id === product?.category_id,
              )
              .map(c => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
        </label>

        <label>
          販売価格（円）
          <input
            inputMode="decimal"
            value={price}
            required
            onChange={e => setPrice(e.target.value)}
          />
        </label>
      </div>

      <label>
        商品説明
        <textarea
          rows={4}
          value={description}
          onChange={e => setDescription(e.target.value)}
        />
      </label>

      {product && (
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={active}
            onChange={e => setActive(e.target.checked)}
          />
          有効商品
        </label>
      )}

      <div className="form-actions">
        <button
          type="button"
          className="button-secondary"
          disabled={saving}
          onClick={onCancel}
        >
          キャンセル
        </button>

        <button
          type="submit"
          className="button-primary"
          disabled={saving}
        >
          {saving ? '保存中...' : '保存'}
        </button>
      </div>
    </form>
  )
}

import { useState, type FormEvent } from 'react'
import type { components } from '../../api/schema'

type Category =
  components['schemas']['IngredientCategory']

type CategoryUpdate =
  components['schemas']['IngredientCategoryUpdate']

type Props = {
  category: Category | null
  nextSortOrder: number
  saving: boolean
  onSave: (data: CategoryUpdate) => Promise<void>
  onCancel: () => void
}

export default function IngredientCategoryForm({
  category,
  nextSortOrder,
  saving,
  onSave,
  onCancel,
}: Props) {
  const [name, setName] = useState(category?.name ?? '')

  const [description, setDescription] = useState(
    category?.description ?? '',
  )

  const [sortOrder, setSortOrder] = useState(
    String(category?.sort_order ?? nextSortOrder),
  )

  const [active, setActive] = useState(
    category?.is_active ?? true,
  )

  const [error, setError] = useState('')

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')

    const order = Number(sortOrder)

    if (
      !name.trim() ||
      sortOrder.trim() === '' ||
      !Number.isInteger(order) ||
      order < 0 ||
      order > 999999
    ) {
      setError('入力内容を確認してください')
      return
    }

    try {
      await onSave({
        name: name.trim(),
        description: description.trim() || null,
        sort_order: order,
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
    <form
      className="panel product-form"
      onSubmit={handleSubmit}
    >
      <h2>
        {category ? 'カテゴリ編集' : '新規カテゴリ登録'}
      </h2>

      {error && (
        <div className="error-message">{error}</div>
      )}

      <div className="form-grid">
        <label>
          カテゴリ名
          <input
            required
            maxLength={100}
            value={name}
            onChange={e => setName(e.target.value)}
          />
        </label>

        <label>
          表示順
          <input
            required
            type="number"
            min={0}
            max={999999}
            step={1}
            value={sortOrder}
            onChange={e => setSortOrder(e.target.value)}
          />
        </label>
      </div>

      <label>
        説明
        <textarea
          rows={3}
          value={description}
          onChange={e => setDescription(e.target.value)}
        />
      </label>

      {category && (
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={active}
            onChange={e => setActive(e.target.checked)}
          />
          有効カテゴリ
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

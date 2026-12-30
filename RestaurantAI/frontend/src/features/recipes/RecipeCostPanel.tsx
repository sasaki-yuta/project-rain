import {
  formatMoney,
  formatNumber,
  formatRate,
  unitLabels,
} from './recipeUtils'

import type { CostPreview } from './recipeUtils'

type Props = {
  preview: CostPreview | null
}

const colors = [
  '#c9a96e',
  '#60a5fa',
  '#34d399',
  '#f472b6',
  '#a78bfa',
  '#fb923c',
  '#22d3ee',
  '#94a3b8',
]

export default function RecipeCostPanel({
  preview,
}: Props) {
  if (!preview) {
    return (
      <section className="rc-cost-panel">
        <h3>原価計算プレビュー</h3>
        <p className="rc-muted">
          商品・仕込み人数・食材・使用量を
          正しく入力すると原価が表示されます。
        </p>
      </section>
    )
  }

  const rate = preview.rate === null
    ? null
    : Number(preview.rate)

  return (
    <section className="rc-cost-panel">
      <h3>原価計算プレビュー</h3>

      <div className="rc-cost-grid">
        <div className="rc-stat">
          <span>販売価格（1人前）</span>
          <strong>
            {formatMoney(preview.sellingPrice)}
          </strong>
        </div>

        <div className="rc-stat">
          <span>仕込み全体原価</span>
          <strong>
            {formatMoney(preview.totalCost)}
          </strong>
        </div>

        <div className="rc-stat">
          <span>1人前原価</span>
          <strong>
            {formatMoney(preview.costPerServing)}
          </strong>
        </div>

        <div className="rc-stat">
          <span>原価差引額（1人前）</span>
          <strong className={
            Number(preview.margin) < 0
              ? 'rc-danger'
              : 'rc-positive'
          }>
            {formatMoney(preview.margin)}
          </strong>
        </div>

        <div className="rc-stat">
          <span>食材原価率</span>
          <strong>
            {formatRate(preview.rate)}
          </strong>
        </div>

        <div className="rc-stat">
          <span>使用食材数</span>
          <strong>{preview.items.length}種類</strong>
        </div>
      </div>

      {rate !== null && (
        <div className="rc-rate-section">
          <div className="rc-rate-label">
            <span>食材原価率</span>
            <strong>{formatRate(preview.rate)}</strong>
          </div>

          <div
            className="rc-rate-track"
            role="img"
            aria-label={`食材原価率 ${preview.rate}%`}
          >
            <div
              className={
                rate > 100
                  ? 'rc-rate-fill rc-rate-over'
                  : 'rc-rate-fill'
              }
              style={{
                width: `${Math.min(100, Math.max(0, rate))}%`,
              }}
            />
          </div>

          {rate > 100 && (
            <p className="rc-danger">
              食材原価が販売価格を超えています。
            </p>
          )}
        </div>
      )}

      <h4>食材原価構成</h4>

      <div
        className="rc-composition-bar"
        aria-hidden="true"
      >
        {preview.items.map((item, index) => (
          <div
            key={item.ingredientId}
            style={{
              width: `${item.percentage}%`,
              backgroundColor:
                colors[index % colors.length],
            }}
          />
        ))}
      </div>

      <div className="rc-cost-items">
        {preview.items.map((item, index) => (
          <div
            className="rc-cost-item"
            key={item.ingredientId}
          >
            <span
              className="rc-color-dot"
              style={{
                backgroundColor:
                  colors[index % colors.length],
              }}
            />

            <div className="rc-cost-item-name">
              <strong>{item.name}</strong>
              <small>
                {formatNumber(item.quantity, 3)}
                {' '}
                {unitLabels[item.unit] || item.unit}
              </small>
            </div>

            <div className="rc-item-graph">
              <div
                style={{
                  width: `${item.percentage}%`,
                  backgroundColor:
                    colors[index % colors.length],
                }}
              />
            </div>

            <span className="rc-cost-amount">
              {formatMoney(item.cost)}
            </span>

            <span className="rc-cost-percent">
              {item.percentage.toFixed(1)}%
            </span>
          </div>
        ))}
      </div>

      <p className="rc-muted">
        標準食材原価を使用した概算です。
        人件費・家賃・光熱費などは含みません。
      </p>
    </section>
  )
}

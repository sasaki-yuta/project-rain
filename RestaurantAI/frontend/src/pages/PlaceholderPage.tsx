import { Construction } from 'lucide-react'

export default function PlaceholderPage({
  title,
}: {
  title: string
}) {
  return (
    <div>
      <div className="page-heading">
        <h1>{title}</h1>
      </div>

      <div className="panel placeholder">
        <Construction size={48} />
        <h2>今後実装予定</h2>
        <p>Restaurant AIの開発を順次進めています。</p>
      </div>
    </div>
  )
}

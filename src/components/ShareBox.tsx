import { useState } from 'react'
import { shareToLine } from '../share'

interface Props {
  /** 体重を含めるかどうかを受け取って共有する文章を返す */
  build: (includeWeight: boolean) => string
}

export default function ShareBox({ build }: Props) {
  const [open, setOpen] = useState(false)
  const [includeWeight, setIncludeWeight] = useState(false)
  const [copied, setCopied] = useState(false)
  const text = build(includeWeight)

  if (!open) {
    return (
      <button type="button" className="line-btn full" onClick={() => setOpen(true)}>
        💬 LINEで共有
      </button>
    )
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      alert('コピーできませんでした')
    }
  }

  return (
    <div className="share-box">
      <label className="toggle">
        <input type="checkbox" checked={includeWeight} onChange={(e) => setIncludeWeight(e.target.checked)} />
        体重を含める
      </label>
      <pre className="share-preview">{text}</pre>
      <div className="row-buttons">
        <button type="button" className="line-btn" onClick={() => shareToLine(text)}>
          LINEで送る
        </button>
        <button type="button" onClick={copy}>{copied ? 'コピーしました' : 'コピー'}</button>
        <button type="button" onClick={() => setOpen(false)}>閉じる</button>
      </div>
    </div>
  )
}

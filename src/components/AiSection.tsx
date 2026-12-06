import { useState } from 'react'

interface Props {
  apiKey: string
  setApiKey: (key: string) => void
}

const mask = (k: string) => (k.length > 12 ? `${k.slice(0, 7)}…${k.slice(-4)}` : '設定済み')

export default function AiSection({ apiKey, setApiKey }: Props) {
  const [draft, setDraft] = useState('')

  const save = (e: React.FormEvent) => {
    e.preventDefault()
    const k = draft.trim()
    if (!k) return
    setApiKey(k)
    setDraft('')
  }

  return (
    <section className="card">
      <h2>写真でカロリー分析</h2>
      <p className="hint" style={{ marginBottom: 8 }}>
        食事の写真をAI（Anthropic の Claude）に送ってカロリーを推定します。ご自身の Anthropic API キーが必要です（利用料はキーの持ち主に請求されます）。
        キーはこの端末内にのみ保存され、バックアップには含まれません。
      </p>
      {apiKey ? (
        <div className="time-row">
          <span className="grow">🔑 {mask(apiKey)}</span>
          <button
            className="danger"
            onClick={() => {
              if (confirm('APIキーを削除しますか？')) setApiKey('')
            }}
          >
            削除
          </button>
        </div>
      ) : (
        <form className="form" onSubmit={save}>
          <label>
            Anthropic API キー
            <input
              type="password"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="sk-ant-..."
            />
          </label>
          <button className="primary full" type="submit" disabled={!draft.trim()}>
            保存
          </button>
        </form>
      )}
      <p className="hint">キーは console.anthropic.com で作成できます。写真は分析のため Anthropic に送信されます。</p>
    </section>
  )
}

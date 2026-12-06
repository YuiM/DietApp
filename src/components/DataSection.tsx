import { useRef, useState } from 'react'
import { type BackupData, exportCsv, exportJson, readBackup } from '../backup'

interface Props {
  data: Omit<BackupData, 'app' | 'version' | 'exportedAt'>
  onImport: (data: BackupData) => void
  onReset: () => void
}

export default function DataSection({ data, onImport, onReset }: Props) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState<string | null>(null)

  const handleFile = async (file: File | undefined) => {
    if (!file) return
    try {
      const backup = await readBackup(file)
      const summary = `体重 ${backup.weights.length}件・食事 ${backup.meals.length}件・運動 ${backup.exercises.length}件`
      if (confirm(`バックアップ (${summary}) で現在のデータを置き換えます。よろしいですか？`)) {
        onImport(backup)
        setMessage(`読み込みました（${summary}）`)
      }
    } catch (e) {
      setMessage(`読み込めませんでした: ${(e as Error).message}`)
    } finally {
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <section className="card">
      <h2>データ</h2>
      <p className="hint" style={{ marginBottom: 8 }}>
        データはこの端末内にのみ保存されています。機種変更やデータ消失に備えて、定期的にバックアップしてください。
      </p>
      <div className="row-buttons">
        <button onClick={() => exportJson(data)}>💾 バックアップ</button>
        <button onClick={() => fileRef.current?.click()}>📂 復元</button>
      </div>
      <button className="full" onClick={() => exportCsv(data.weights, data.meals, data.exercises)}>
        📊 CSVで書き出す（表計算ソフト用）
      </button>
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => handleFile(e.target.files?.[0])}
      />
      {message && <p className="notice">{message}</p>}
      <button
        className="danger full"
        style={{ marginTop: 16 }}
        onClick={() => {
          if (confirm('すべての記録とプロフィールを削除します。元に戻せません。よろしいですか？')) onReset()
        }}
      >
        すべてのデータを削除
      </button>
    </section>
  )
}

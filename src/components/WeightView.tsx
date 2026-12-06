import { useState } from 'react'
import type { WeightEntry } from '../types'
import { formatDate, newId, today } from '../storage'
import { bmi } from '../calc'
import WeightChart from './WeightChart'

interface Props {
  weights: WeightEntry[] // 日付昇順
  setWeights: (fn: (prev: WeightEntry[]) => WeightEntry[]) => void
  targetWeight: number
  heightCm: number
}

export default function WeightView({ weights, setWeights, targetWeight, heightCm }: Props) {
  const [date, setDate] = useState(today())
  const [value, setValue] = useState('')

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const w = parseFloat(value)
    if (!(w > 20 && w < 400)) return
    // 同じ日付の記録は上書き
    setWeights((prev) => [
      ...prev.filter((x) => x.date !== date),
      { id: newId(), date, weightKg: Math.round(w * 10) / 10 },
    ])
    setValue('')
  }

  const remove = (id: string) => setWeights((prev) => prev.filter((x) => x.id !== id))
  const list = [...weights].reverse()

  return (
    <>
      <form className="card form" onSubmit={submit}>
        <h2>体重を記録</h2>
        <div className="fields">
          <label>
            日付
            <input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} required />
          </label>
          <label>
            体重 (kg)
            <input
              type="number"
              inputMode="decimal"
              step="0.1"
              min="20"
              max="400"
              placeholder="例: 65.4"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              required
            />
          </label>
        </div>
        <button className="primary full" type="submit">記録する</button>
        <p className="hint">同じ日付の記録は上書きされます</p>
      </form>

      <section className="card">
        <h2>推移</h2>
        <WeightChart weights={weights} targetWeight={targetWeight} />
      </section>

      {list.length > 0 && (
        <section className="card">
          <h2>履歴</h2>
          <ul className="list">
            {list.map((w, i) => {
              const prev = list[i + 1]
              const diff = prev ? w.weightKg - prev.weightKg : null
              return (
                <li key={w.id}>
                  <span className="date">{formatDate(w.date)}</span>
                  <span className="grow">
                    <strong>{w.weightKg.toFixed(1)} kg</strong>
                    {w.source === 'health' && <span className="badge">ヘルスケア</span>}
                    <span className="muted"> BMI {bmi(w.weightKg, heightCm).toFixed(1)}</span>
                  </span>
                  {diff !== null && (
                    <span className={diff > 0 ? 'up' : diff < 0 ? 'down' : 'muted'}>
                      {diff > 0 ? '+' : ''}{diff.toFixed(1)}
                    </span>
                  )}
                  <button className="icon-btn" onClick={() => remove(w.id)} aria-label="削除">✕</button>
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </>
  )
}

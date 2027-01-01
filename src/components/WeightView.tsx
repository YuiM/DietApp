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
  /** 手入力で記録したとき（ヘルスケアへの書き込み用） */
  onRecorded?: (date: string, kg: number) => void
}

export default function WeightView({ weights, setWeights, targetWeight, heightCm, onRecorded }: Props) {
  const [date, setDate] = useState(today())
  const [value, setValue] = useState('')
  const [fat, setFat] = useState('')
  const [waist, setWaist] = useState('')
  const [showMore, setShowMore] = useState(false)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const w = parseFloat(value)
    if (!(w > 20 && w < 400)) return
    const f = parseFloat(fat)
    const wc = parseFloat(waist)
    const kg = Math.round(w * 10) / 10
    // 同じ日付の記録は上書き（体脂肪率・ウエストは未入力なら前の値を残す）
    setWeights((prev) => {
      const old = prev.find((x) => x.date === date)
      return [
        ...prev.filter((x) => x.date !== date),
        {
          id: newId(),
          date,
          weightKg: kg,
          bodyFatPct: f > 1 && f < 80 ? Math.round(f * 10) / 10 : old?.bodyFatPct,
          waistCm: wc > 30 && wc < 250 ? Math.round(wc * 10) / 10 : old?.waistCm,
        },
      ]
    })
    onRecorded?.(date, kg)
    setValue('')
    setFat('')
    setWaist('')
  }

  const remove = (id: string) => confirm('この記録を削除しますか？') && setWeights((prev) => prev.filter((x) => x.id !== id))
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
        {showMore ? (
          <div className="fields">
            <label>
              体脂肪率 (%)
              <input
                type="number"
                inputMode="decimal"
                step="0.1"
                min="1"
                max="80"
                placeholder="任意"
                value={fat}
                onChange={(e) => setFat(e.target.value)}
              />
            </label>
            <label>
              ウエスト (cm)
              <input
                type="number"
                inputMode="decimal"
                step="0.1"
                min="30"
                max="250"
                placeholder="任意"
                value={waist}
                onChange={(e) => setWaist(e.target.value)}
              />
            </label>
          </div>
        ) : (
          <button type="button" className="link" onClick={() => setShowMore(true)}>
            ＋ 体脂肪率・ウエストも記録する
          </button>
        )}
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
              // 年をまたいだ最初の行に年を添える（去年の 1/1 と今年の 1/1 を取り違えないように）
              const year = w.date.slice(0, 4)
              const newYear = year !== (list[i - 1]?.date ?? today()).slice(0, 4)
              const diff = prev ? w.weightKg - prev.weightKg : null
              return (
                <li key={w.id}>
                  <span className="date">{newYear && <span className="date-year">{Number(year)}年</span>}{formatDate(w.date)}</span>
                  <span className="grow">
                    <strong>{w.weightKg.toFixed(1)} kg</strong>
                    {w.source === 'health' && <span className="badge">ヘルスケア</span>}
                    <span className="muted"> BMI {bmi(w.weightKg, heightCm).toFixed(1)}</span>
                    {(w.bodyFatPct != null || w.waistCm != null) && (
                      <span className="muted small sub-metrics">
                        {w.bodyFatPct != null && `体脂肪 ${w.bodyFatPct.toFixed(1)}%`}
                        {w.bodyFatPct != null && w.waistCm != null && '・'}
                        {w.waistCm != null && `ウエスト ${w.waistCm.toFixed(1)}cm`}
                      </span>
                    )}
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

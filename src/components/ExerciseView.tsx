import { useState } from 'react'
import type { ExerciseEntry } from '../types'
import { exerciseKcal, exercisePresets } from '../calc'
import { newId, today } from '../storage'
import DateNav from './DateNav'

interface Props {
  exercises: ExerciseEntry[]
  setExercises: (fn: (prev: ExerciseEntry[]) => ExerciseEntry[]) => void
  weightKg: number
}

const CUSTOM = '__custom'

export default function ExerciseView({ exercises, setExercises, weightKg }: Props) {
  const [date, setDate] = useState(today())
  const [preset, setPreset] = useState(exercisePresets[0].name)
  const [customName, setCustomName] = useState('')
  const [minutes, setMinutes] = useState('30')
  const [kcalOverride, setKcalOverride] = useState('')

  const met = exercisePresets.find((p) => p.name === preset)?.met
  const mins = parseInt(minutes, 10) || 0
  const estimated = met ? exerciseKcal(met, weightKg, mins) : 0
  const kcal = kcalOverride !== '' ? parseInt(kcalOverride, 10) || 0 : estimated

  const dayItems = exercises.filter((x) => x.date === date)
  const total = dayItems.reduce((s, x) => s + x.kcal, 0)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const name = preset === CUSTOM ? customName.trim() : preset
    if (!name || mins <= 0) return
    setExercises((prev) => [...prev, { id: newId(), date, name, minutes: mins, kcal }])
    setKcalOverride('')
  }

  const remove = (id: string) => confirm('この記録を削除しますか？') && setExercises((prev) => prev.filter((x) => x.id !== id))

  return (
    <>
      <DateNav date={date} onChange={setDate} />

      <form className="card form" onSubmit={submit}>
        <h2>運動を追加</h2>
        <div className="fields">
          <label className="grow2">
            種目
            <select
              value={preset}
              onChange={(e) => {
                setPreset(e.target.value)
                setKcalOverride('')
              }}
            >
              {exercisePresets.map((p) => (
                <option key={p.name} value={p.name}>{p.name}</option>
              ))}
              <option value={CUSTOM}>その他 (自由入力)</option>
            </select>
          </label>
          <label>
            時間 (分)
            <input
              type="number"
              inputMode="numeric"
              min="1"
              max="1440"
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
              required
            />
          </label>
        </div>
        {preset === CUSTOM && (
          <label>
            運動名
            <input value={customName} onChange={(e) => setCustomName(e.target.value)} placeholder="例: テニス" required />
          </label>
        )}
        <label>
          消費カロリー (kcal)
          <input
            type="number"
            inputMode="numeric"
            min="0"
            value={kcalOverride !== '' ? kcalOverride : preset === CUSTOM ? '' : String(estimated)}
            onChange={(e) => setKcalOverride(e.target.value)}
            placeholder="消費カロリーを入力"
            required
          />
        </label>
        {met && kcalOverride === '' && (
          <p className="hint">METs {met} × 体重 {weightKg}kg × {mins}分 から自動計算（編集可）</p>
        )}
        <button className="primary full" type="submit">追加する</button>
      </form>

      <section className="card">
        <h2>
          合計 <span className="accent">{total.toLocaleString()} kcal</span>
        </h2>
        {dayItems.length === 0 ? (
          <p className="muted center">この日の記録はありません</p>
        ) : (
          <ul className="list">
            {dayItems.map((x) => (
              <li key={x.id}>
                <span className="grow">
                  {x.name} <span className="muted">{x.minutes}分</span>
                </span>
                <span>{x.kcal.toLocaleString()} kcal</span>
                <button className="icon-btn" onClick={() => remove(x.id)} aria-label="削除">✕</button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  )
}

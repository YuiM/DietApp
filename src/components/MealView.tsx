import { useState } from 'react'
import type { MealEntry, MealPreset, MealType } from '../types'
import { newId, today } from '../storage'
import DateNav from './DateNav'

const mealTypes: { id: MealType; label: string }[] = [
  { id: 'breakfast', label: '朝食' },
  { id: 'lunch', label: '昼食' },
  { id: 'dinner', label: '夕食' },
  { id: 'snack', label: '間食' },
]

function defaultMealType(): MealType {
  const h = new Date().getHours()
  if (h < 10) return 'breakfast'
  if (h < 15) return 'lunch'
  if (h < 21) return 'dinner'
  return 'snack'
}

interface Props {
  meals: MealEntry[]
  setMeals: (fn: (prev: MealEntry[]) => MealEntry[]) => void
  presets: MealPreset[]
  setPresets: (fn: (prev: MealPreset[]) => MealPreset[]) => void
}

const presetKcal = (p: MealPreset) => p.items.reduce((s, i) => s + i.kcal, 0)

export default function MealView({ meals, setMeals, presets, setPresets }: Props) {
  const [date, setDate] = useState(today())
  const [type, setType] = useState<MealType>(defaultMealType())
  const [name, setName] = useState('')
  const [kcal, setKcal] = useState('')

  const dayMeals = meals.filter((m) => m.date === date)
  const total = dayMeals.reduce((s, m) => s + m.kcal, 0)

  // よく使う食事を候補として表示
  const recentNames = Array.from(
    new Map([...meals].reverse().map((m) => [m.name, m.kcal])).entries(),
  ).slice(0, 8)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const k = parseInt(kcal, 10)
    if (!name.trim() || !(k >= 0)) return
    setMeals((prev) => [...prev, { id: newId(), date, type, name: name.trim(), kcal: k }])
    setName('')
    setKcal('')
  }

  const remove = (id: string) => setMeals((prev) => prev.filter((m) => m.id !== id))

  const addPreset = (p: MealPreset) =>
    setMeals((prev) => [...prev, ...p.items.map((i) => ({ id: newId(), date, type, ...i }))])

  const saveAsPreset = (t: MealType, items: MealEntry[]) => {
    const label = mealTypes.find((m) => m.id === t)!.label
    const name = prompt('セットの名前を入力してください', `いつもの${label}`)?.trim()
    if (!name) return
    setPresets((prev) => [
      ...prev.filter((p) => p.name !== name),
      { id: newId(), name, items: items.map(({ name, kcal }) => ({ name, kcal })) },
    ])
  }

  const deletePreset = (p: MealPreset) => {
    if (confirm(`セット「${p.name}」を削除しますか？`)) setPresets((prev) => prev.filter((x) => x.id !== p.id))
  }

  return (
    <>
      <DateNav date={date} onChange={setDate} />

      <form className="card form" onSubmit={submit}>
        <h2>食事を追加</h2>
        <div className="segmented">
          {mealTypes.map((t) => (
            <button
              type="button"
              key={t.id}
              className={type === t.id ? 'active' : ''}
              onClick={() => setType(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        {presets.length > 0 && (
          <div className="chips">
            {presets.map((p) => (
              <span key={p.id} className="preset-chip">
                <button type="button" onClick={() => addPreset(p)}>
                  ⭐ {p.name} <span className="muted">{presetKcal(p)}</span>
                </button>
                <button type="button" className="remove" onClick={() => deletePreset(p)} aria-label={`${p.name}を削除`}>
                  ✕
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="fields">
          <label className="grow2">
            メニュー
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="例: 鮭定食" required />
          </label>
          <label>
            カロリー (kcal)
            <input
              type="number"
              inputMode="numeric"
              min="0"
              max="10000"
              value={kcal}
              onChange={(e) => setKcal(e.target.value)}
              placeholder="例: 650"
              required
            />
          </label>
        </div>
        {recentNames.length > 0 && (
          <div className="chips">
            {recentNames.map(([n, k]) => (
              <button
                type="button"
                key={n}
                className="chip"
                onClick={() => {
                  setName(n)
                  setKcal(String(k))
                }}
              >
                {n} <span className="muted">{k}</span>
              </button>
            ))}
          </div>
        )}
        <button className="primary full" type="submit">追加する</button>
      </form>

      <section className="card">
        <h2>
          合計 <span className="accent">{total.toLocaleString()} kcal</span>
        </h2>
        {dayMeals.length === 0 && <p className="muted center">この日の記録はありません</p>}
        {mealTypes.map((t) => {
          const items = dayMeals.filter((m) => m.type === t.id)
          if (items.length === 0) return null
          const sub = items.reduce((s, m) => s + m.kcal, 0)
          return (
            <div key={t.id} className="group">
              <div className="group-head">
                <h3>
                  {t.label} <span className="muted">{sub.toLocaleString()} kcal</span>
                </h3>
                <button className="small-btn" onClick={() => saveAsPreset(t.id, items)}>⭐ セット登録</button>
              </div>
              <ul className="list">
                {items.map((m) => (
                  <li key={m.id}>
                    <span className="grow">{m.name}</span>
                    <span>{m.kcal.toLocaleString()} kcal</span>
                    <button className="icon-btn" onClick={() => remove(m.id)} aria-label="削除">✕</button>
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </section>
    </>
  )
}

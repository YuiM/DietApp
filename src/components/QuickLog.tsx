import { useState } from 'react'
import type { MealEntry, MealType } from '../types'
import { newId } from '../storage'
import { loggedTypes, mealLabel, mealTypeAt, mealTypes, quickSuggestions, type QuickItem } from '../quickLog'

interface Props {
  date: string
  meals: MealEntry[]
  setMeals: (fn: (prev: MealEntry[]) => MealEntry[]) => void
}

const itemsText = (items: QuickItem[]) =>
  items.length > 3 ? `${items.slice(0, 3).map((i) => i.name).join('・')} ほか${items.length - 3}品` : items.map((i) => i.name).join('・')

/** ホームから、いまの食事をワンタップで記録する（食事タブを開かずに済ませる） */
export default function QuickLog({ date, meals, setMeals }: Props) {
  const [type, setType] = useState<MealType>(() => mealTypeAt(new Date().getHours()))
  const [added, setAdded] = useState<{ ids: string[]; text: string } | null>(null)

  const done = loggedTypes(meals, date)
  const { lastSet, frequent } = quickSuggestions(meals, type, date)
  const label = mealLabel(type)

  const add = (items: QuickItem[], text: string) => {
    const entries = items.map((i) => ({ id: newId(), date, type, name: i.name, kcal: i.kcal }))
    setMeals((prev) => [...prev, ...entries])
    const kcal = items.reduce((s, i) => s + i.kcal, 0)
    setAdded({ ids: entries.map((e) => e.id), text: `${label}に「${text}」を記録しました（${kcal.toLocaleString()} kcal）` })
  }

  const undo = () => {
    if (!added) return
    const ids = new Set(added.ids)
    setMeals((prev) => prev.filter((m) => !ids.has(m.id)))
    setAdded(null)
  }

  return (
    <div className="quick-log">
      <h3>ワンタップで記録</h3>
      <div className="segmented meal-status" role="group" aria-label="記録する食事">
        {mealTypes.map((t) => (
          <button
            type="button"
            key={t.id}
            aria-pressed={type === t.id}
            className={type === t.id ? 'active' : ''}
            onClick={() => {
              setType(t.id)
              setAdded(null)
            }}
          >
            {done.has(t.id) ? '✓ ' : ''}
            {t.label}
          </button>
        ))}
      </div>
      {lastSet && (
        <button type="button" className="quick-btn quick-set" onClick={() => add(lastSet.items, itemsText(lastSet.items))}>
          <span className="grow">
            ↻ 前回の{label}と同じ
            <span className="muted small"> {itemsText(lastSet.items)}</span>
          </span>
          <span>{lastSet.kcal.toLocaleString()} kcal</span>
        </button>
      )}
      {frequent.length > 0 ? (
        <div className="quick-items">
          {frequent.map((i) => (
            <button type="button" key={i.name} className="quick-btn" onClick={() => add([i], i.name)} aria-label={`${label}に${i.name}（${i.kcal} kcal）を記録`}>
              <span className="grow">＋ {i.name}</span>
              <span className="muted small">{i.kcal.toLocaleString()}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="hint">{label}を一度記録すると、次からここでワンタップで記録できます。</p>
      )}
      {added && (
        <p className="notice quick-done" role="status">
          <span className="grow">{added.text}</span>
          <button type="button" className="small-btn" onClick={undo}>取り消す</button>
        </p>
      )}
    </div>
  )
}

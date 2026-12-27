import { useState } from 'react'
import type { ExerciseEntry, MealEntry, MealPreset, MealType, QuickPrefs } from '../types'
import type { NextStep } from '../review'
import { newId } from '../storage'
import SpokenLog, { type SpokenGroup } from './SpokenLog'
import {
  ALLOWANCE_LOW,
  FREQUENT_DAYS,
  fitSuggestion,
  hideItem,
  mealAllowance,
  overAllowance,
  loggedNames,
  loggedTypes,
  mealLabel,
  mealTypeAt,
  mealTypes,
  quickExercises,
  quickSuggestions,
  rankPresets,
  suggestedMealType,
  togglePin,
  unhideAll,
  type FitPick,
  type MealAllowance,
  type QuickExercise,
  type QuickItem,
} from '../quickLog'

interface Props {
  date: string
  meals: MealEntry[]
  setMeals: (fn: (prev: MealEntry[]) => MealEntry[]) => void
  presets: MealPreset[]
  exercises: ExerciseEntry[]
  setExercises: (fn: (prev: ExerciseEntry[]) => ExerciseEntry[]) => void
  prefs: QuickPrefs
  setPrefs: (fn: (prev: QuickPrefs) => QuickPrefs) => void
  /** 週の振り返りの「次の一手」。選んでいる区分と同じときだけ1行出す（D-011 段階2） */
  nextStep?: NextStep | null
  /** 今日の残りと目標（体重を記録して目標カロリーが出るときだけ）。この食事の目安を出す（D-018） */
  budget?: { remaining: number; target: number } | null
}

/** ホームに出すセットの数 */
const PRESET_LIMIT = 3

const itemsText = (items: QuickItem[]) =>
  items.length > 3 ? `${items.slice(0, 3).map((i) => i.name).join('・')} ほか${items.length - 3}品` : items.map((i) => i.name).join('・')

const sumKcal = (items: { kcal: number }[]) => items.reduce((s, i) => s + i.kcal, 0)

/** 「目安内なら」の行の状態 */
type FitState = 'open' | 'other' | 'recorded'

/** 直前に記録したもの。続けて押した分は足していき、「取り消す」でまとめて戻す */
interface Added {
  mealIds: string[]
  exerciseIds: string[]
  count: number
  text: string
}

/** ホームから、いまの食事と運動をワンタップで記録する（食事・運動タブを開かずに済ませる） */
export default function QuickLog({ date, meals, setMeals, presets, exercises, setExercises, prefs, setPrefs, nextStep, budget }: Props) {
  // 少し遅れた食事は前の区分を選ぶ（夜遅い夕食が間食にならないように）。そのときは理由を出す
  const [initial] = useState(() => {
    const hour = new Date().getHours()
    const type = suggestedMealType(hour, loggedTypes(meals, date))
    return { type, late: type !== mealTypeAt(hour) }
  })
  const [type, setType] = useState<MealType>(initial.type)
  const [lateNote, setLateNote] = useState(initial.late)
  const [added, setAdded] = useState<Added | null>(null)
  const [editing, setEditing] = useState(false)
  // 「ことばでまとめて記録」から記録した直後（ボタンを「✓ 記録しました」にして残す）
  const [spokenDone, setSpokenDone] = useState(false)
  // 何かを記録したら、出していた「目安内なら」の行をそのまま残す（行が消えると下の候補が指の下に
  // ずれてきて、二度押しで別のものを記録してしまうため）。取り消す・区分を変えると元に戻る。
  // open＝運動を記録しただけ（まだ押せる）、other＝ほかの食事を記録した、recorded＝この行から記録した
  const [keptFit, setKeptFit] = useState<{ pick: FitPick; state: FitState } | null>(null)

  const done = loggedTypes(meals, date)
  const names = loggedNames(meals, type, date)
  const { lastSet, frequent } = quickSuggestions(meals, type, date, 4, prefs)
  const hiddenCount = (prefs.hidden?.[type] ?? []).length
  const shownPresets = rankPresets(presets, meals, type, date).slice(0, PRESET_LIMIT)
  const exerciseItems = quickExercises(exercises, date)
  const exercisedToday = new Set(exercises.filter((e) => e.date === date).map((e) => e.name))
  const label = mealLabel(type)
  const allowance = budget ? mealAllowance(meals, type, date, budget.remaining, budget.target) : null
  const overText = (kcal: number) => {
    const over = overAllowance(kcal, allowance)
    return over > 0 ? `（目安を${over.toLocaleString()} kcal超えます）` : ''
  }
  // 目安内の候補（D-022）：いちばん上に出ている候補が目安を超えるときだけ、先に1つ出す（収まっているなら足さない）
  const topKcal = lastSet?.kcal ?? (shownPresets[0] ? sumKcal(shownPresets[0].items) : frequent[0]?.kcal ?? 0)
  const wantsFit = !done.has(type) && overAllowance(topKcal, allowance) > 0
  const fit = keptFit?.pick ?? (wantsFit ? fitSuggestion(meals, presets, type, date, allowance, prefs) : null)
  const lastSetDone = lastSet !== null && lastSet.items.every((i) => names.has(i.name))

  const remember = (ids: { mealIds?: string[]; exerciseIds?: string[] }, text: string) =>
    setAdded((prev) => ({
      mealIds: [...(prev?.mealIds ?? []), ...(ids.mealIds ?? [])],
      exerciseIds: [...(prev?.exerciseIds ?? []), ...(ids.exerciseIds ?? [])],
      count: (prev?.count ?? 0) + 1,
      text,
    }))

  const addMeal = (items: QuickItem[], text: string, viaFit = false) => {
    if (fit) setKeptFit((k) => (k && k.state !== 'open' ? k : { pick: fit, state: viaFit ? 'recorded' : 'other' }))
    const entries = items.map((i) => ({ id: newId(), date, type, name: i.name, kcal: i.kcal }))
    setMeals((prev) => [...prev, ...entries])
    remember({ mealIds: entries.map((e) => e.id) }, `${label}に「${text}」を記録しました（${sumKcal(items).toLocaleString()} kcal）`)
  }

  /** 「ことばでまとめて記録」：食事ごとに分けて、まとめて1回で記録する */
  const addSpoken = (groups: SpokenGroup[]) => {
    if (groups.length === 1 && groups[0].type === type) return addMeal(groups[0].items, itemsText(groups[0].items))
    if (fit) setKeptFit((k) => (k && k.state !== 'open' ? k : { pick: fit, state: groups.some((g) => g.type === type) ? 'other' : 'open' }))
    const entries = groups.flatMap((g) => g.items.map((i) => ({ id: newId(), date, type: g.type, name: i.name, kcal: i.kcal })))
    setMeals((prev) => [...prev, ...entries])
    const text = groups.map((g) => `${mealLabel(g.type)}に「${itemsText(g.items)}」`).join('、')
    remember({ mealIds: entries.map((e) => e.id) }, `${text}を記録しました（${sumKcal(entries).toLocaleString()} kcal）`)
  }

  const addExercise = (x: QuickExercise) => {
    if (fit) setKeptFit((k) => k ?? { pick: fit, state: 'open' })
    const entry = { id: newId(), date, name: x.name, minutes: x.minutes, kcal: x.kcal }
    setExercises((prev) => [...prev, entry])
    remember({ exerciseIds: [entry.id] }, `運動に「${x.name} ${x.minutes}分」を記録しました（${x.kcal.toLocaleString()} kcal）`)
  }

  const undo = () => {
    if (!added) return
    const mealIds = new Set(added.mealIds)
    const exerciseIds = new Set(added.exerciseIds)
    if (mealIds.size) setMeals((prev) => prev.filter((m) => !mealIds.has(m.id)))
    if (exerciseIds.size) setExercises((prev) => prev.filter((e) => !exerciseIds.has(e.id)))
    setAdded(null)
    setKeptFit(null)
    setSpokenDone(false)
  }

  const nothingToShow = !lastSet && shownPresets.length === 0 && frequent.length === 0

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
              setKeptFit(null)
              setSpokenDone(false)
              setLateNote(false)
              setEditing(false)
            }}
          >
            {done.has(t.id) ? '✓ ' : ''}
            {t.label}
          </button>
        ))}
      </div>
      {lateNote && (!done.has(type) || keptFit) && <p className="hint quick-late">今日の{label}がまだなので、{label}を選んでいます。</p>}
      {nextStep?.todayHint && nextStep.mealType === type && (!done.has(type) || keptFit) && (
        <p className="quick-next">
          <span aria-hidden="true">👉 </span>
          {nextStep.todayHint}
        </p>
      )}
      {allowance && <AllowanceLine allowance={allowance} label={label} />}
      {fit && !editing && (
        <FitButton
          pick={fit}
          label={label}
          state={keptFit?.state ?? 'open'}
          onAdd={() => addMeal(fit.items, fit.presetName ?? itemsText(fit.items), true)}
        />
      )}
      {lastSet && (
        <button
          type="button"
          className="quick-btn quick-set"
          onClick={() => addMeal(lastSet.items, itemsText(lastSet.items))}
          aria-label={`前回の${label}と同じ ${itemsText(lastSet.items)}（${lastSet.kcal} kcal）を記録${lastSetDone ? '（今日は記録済み）' : ''}${overText(lastSet.kcal)}`}
        >
          <span className="grow">
            ↻ 前回の{label}と同じ
            <span className="muted small"> {itemsText(lastSet.items)}</span>
            {lastSetDone && <span className="quick-logged"> ✓ 今日は記録済み</span>}
            <OverMark kcal={lastSet.kcal} allowance={allowance} />
          </span>
          <span>{lastSet.kcal.toLocaleString()} kcal</span>
        </button>
      )}
      {shownPresets.map((p) => {
        const logged = p.items.length > 0 && p.items.every((i) => names.has(i.name))
        return (
          <button
            type="button"
            key={p.id}
            className="quick-btn quick-set"
            onClick={() => addMeal(p.items, p.name)}
            aria-label={`${label}にセット「${p.name}」（${sumKcal(p.items)} kcal）を記録${logged ? '（今日は記録済み）' : ''}${overText(sumKcal(p.items))}`}
          >
            <span className="grow">
              ⭐ {p.name}
              <span className="muted small"> {itemsText(p.items)}</span>
              {logged && <span className="quick-logged"> ✓ 今日は記録済み</span>}
              <OverMark kcal={sumKcal(p.items)} allowance={allowance} />
            </span>
            <span>{sumKcal(p.items).toLocaleString()} kcal</span>
          </button>
        )
      })}
      {frequent.length > 0 && !editing && (
        <div className="quick-items">
          {frequent.map((i) => {
            const logged = names.has(i.name)
            return (
              <button
                type="button"
                key={i.name}
                className={i.pinned ? 'quick-btn quick-pinned' : 'quick-btn'}
                onClick={() => addMeal([i], i.name)}
                aria-label={`${label}に${i.pinned ? 'ピン留めした' : ''}${i.name}（${i.kcal} kcal）を記録${logged ? '（今日は記録済み）' : ''}${overText(i.kcal)}`}
              >
                <span className="grow">
                  {logged ? '✓' : i.pinned ? '📌' : '＋'} {i.name}
                  <OverMark kcal={i.kcal} allowance={allowance} />
                </span>
                <span className="muted small">{i.kcal.toLocaleString()}</span>
              </button>
            )
          })}
        </div>
      )}
      {editing && (
        <ul className="quick-edit" aria-label={`${label}の候補を編集`}>
          {frequent.map((i) => (
            <li key={i.name}>
              <span className="grow">
                {i.name} <span className="muted small">{i.kcal.toLocaleString()} kcal</span>
              </span>
              <button
                type="button"
                className="small-btn"
                aria-pressed={!!i.pinned}
                aria-label={i.pinned ? `${i.name}のピン留めをやめる` : `${i.name}をピン留め`}
                onClick={() => setPrefs((p) => togglePin(p, type, i))}
              >
                {i.pinned ? '📌 ピン留め中' : '📌 ピン留め'}
              </button>
              <button
                type="button"
                className="small-btn"
                aria-label={`${i.name}を候補から外す`}
                onClick={() => setPrefs((p) => hideItem(p, type, i.name))}
              >
                外す
              </button>
            </li>
          ))}
          {frequent.length === 0 && <li className="muted small">出している候補はありません。</li>}
        </ul>
      )}
      {(frequent.length > 0 || hiddenCount > 0) && (
        <div className="quick-edit-bar">
          {editing && hiddenCount > 0 && (
            <button type="button" className="small-btn" onClick={() => setPrefs((p) => unhideAll(p, type))}>
              外した{hiddenCount}件を戻す
            </button>
          )}
          <button
            type="button"
            className="small-btn"
            aria-expanded={editing}
            onClick={() => {
              setEditing((e) => !e)
              setKeptFit(null)
              setSpokenDone(false)
              setAdded(null)
            }}
          >
            {editing ? '完了' : '候補を編集'}
          </button>
        </div>
      )}
      {editing && <p className="hint">ピン留めした候補はいつも先頭に出ます。外しても記録は消えません。</p>}
      {nothingToShow && <p className="hint">{label}を一度記録すると、次からここでワンタップで記録できます。</p>}
      <SpokenLog
        meals={meals}
        type={type}
        recorded={spokenDone}
        onEdit={() => setSpokenDone(false)}
        onAdd={(groups) => {
          addSpoken(groups)
          setSpokenDone(true)
        }}
        renderOver={(kcal) => <OverMark kcal={kcal} allowance={allowance} />}
        overText={overText}
      />
      {exerciseItems.length > 0 && (
        <div className="quick-items" role="group" aria-label="運動">
          {exerciseItems.map((x) => {
            const logged = exercisedToday.has(x.name)
            return (
              <button
                type="button"
                key={x.name}
                className="quick-btn"
                onClick={() => addExercise(x)}
                aria-label={`運動に${x.name}（${x.minutes}分・${x.kcal} kcal）を記録${logged ? '（今日は記録済み）' : ''}`}
              >
                <span className="grow">
                  {logged ? '✓' : '🏃'} {x.name} <span className="muted small">{x.minutes}分</span>
                </span>
                <span className="muted small">消費 {x.kcal.toLocaleString()}</span>
              </button>
            )
          })}
        </div>
      )}
      {added && (
        <p className="notice quick-done" role="status">
          <span className="grow">
            {added.count > 1 && `続けて${added.count}件を記録しました。最後：`}
            {added.text}
          </span>
          <button type="button" className="small-btn" onClick={undo}>
            {added.count > 1 ? `${added.count}件とも取り消す` : '取り消す'}
          </button>
        </p>
      )}
    </div>
  )
}

/**
 * この食事の目安（D-018）。今日の残りから、このあとの食事のふだんの量を取っておいた分を出す。
 * 「残り 800 kcal」だけでは、夕食にいくら使ってよいか（夜の間食の分）を自分で引き算する必要があった
 */
function AllowanceLine({ allowance, label }: { allowance: MealAllowance; label: string }) {
  const { kcal, remaining, reserve, personal } = allowance
  const later = reserve.map((r) => `${mealLabel(r.type)} ${r.kcal.toLocaleString()}`).join('・')
  const detail = reserve.length
    ? `今日の残り ${remaining.toLocaleString()} − このあとの${later} kcal（${personal ? 'ふだんの量' : '目標の配分'}）`
    : '今日の残りの分'
  if (remaining <= 0) {
    return (
      <p className="quick-allowance low">
        <span aria-hidden="true">🍽 </span>
        今日はもう目標を{(-remaining).toLocaleString()} kcal超えています。{label}は軽めにするか、運動で調整しましょう
      </p>
    )
  }
  if (kcal < ALLOWANCE_LOW) {
    return (
      <p className="quick-allowance low">
        <span aria-hidden="true">🍽 </span>
        {label}に使える分はほとんど残っていません（{detail}）。軽めのものにすると目標内に収まります
      </p>
    )
  }
  return (
    <p className="quick-allowance">
      <span aria-hidden="true">🍽 </span>
      {label}の目安：あと <strong>{kcal.toLocaleString()} kcal</strong> まで
      <span className="muted small"> （{detail}）</span>
    </p>
  )
}

/**
 * 目安に収まる候補を先に1つ見せる（D-022）。「目安 +300」の印だけでは、では何なら収まるのかを自分で探す必要があった。
 * 記録したあとは押せない行として残す（aria-disabled。disabled にすると読み上げのフォーカスが飛ぶ）
 */
function FitButton({ pick, label, state, onAdd }: { pick: FitPick; label: string; state: FitState; onAdd: () => void }) {
  const locked = state !== 'open'
  const text = pick.presetName ? `⭐ ${pick.presetName}` : itemsText(pick.items)
  const name = pick.presetName ? `セット「${pick.presetName}」` : text
  return (
    <button
      type="button"
      className="quick-btn quick-fit"
      aria-disabled={locked ? true : undefined}
      onClick={locked ? undefined : onAdd}
      aria-label={`目安に収まる${label}：${name}（${pick.kcal} kcal）${state === 'open' ? 'を記録' : state === 'recorded' ? 'は記録済み' : ''}`}
    >
      <span className="grow">
        <span className="quick-fit-label">{state === 'recorded' ? '✓ 記録済み' : '🍽 目安内なら'}</span> {text}
        {pick.count >= 2 && <span className="muted small"> {FREQUENT_DAYS}日で{pick.count}回</span>}
      </span>
      <span>{pick.kcal.toLocaleString()} kcal</span>
    </button>
  )
}

/** 目安を超える候補に付ける印（色だけに頼らず文字で） */
function OverMark({ kcal, allowance }: { kcal: number; allowance: MealAllowance | null }) {
  const over = overAllowance(kcal, allowance)
  if (over === 0) return null
  return (
    <span className="quick-over" aria-hidden="true">
      {' '}目安 +{over.toLocaleString()}
    </span>
  )
}

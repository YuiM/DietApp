import { useMemo, useState, type ReactNode } from 'react'
import type { MealEntry, MealType } from '../types'
import { SPOKEN_MAX, type SpokenItem } from '../spokenLog'
import { parseSpokenDay, type SpokenSection } from '../spokenMeals'
import { mealLabel, mealTypes, type QuickItem } from '../quickLog'

/** 食事ごとの記録するもの */
export interface SpokenGroup {
  type: MealType
  items: QuickItem[]
}

interface Props {
  meals: MealEntry[]
  /** 画面で選んでいる食事。「朝は」などと言わなかった料理はここに入れる */
  type: MealType
  /** ここから記録した直後か。ボタンを消さずに「✓ 記録しました」にする（下のボタンが指の下にずれて二度押しになるのを防ぐ） */
  recorded: boolean
  onEdit: () => void
  onAdd: (groups: SpokenGroup[]) => void
  /** 目安を超えるときの印と読み上げの文（D-018） */
  renderOver: (kcal: number) => ReactNode
  overText: (kcal: number) => string
}

/** 画面で直した内容。言った言葉（SpokenItem の key）に結び付け、文を書き足しても残す */
interface Edit {
  choice?: string
  kcal?: string
  off?: boolean
}

const MAX_KCAL = 10000

/**
 * ことばでまとめて記録（D-023 段階1）。「おにぎり2個とみそ汁」と打つか、キーボードの音声入力で話すと、
 * 料理ごとのカロリーに分けて一度に記録する。「朝はパン、昼はラーメン」なら食事ごとに分ける（段階2。spokenMeals.ts）。
 *アプリはマイクを使わず、音声も文も外へ送らない
 */
export default function SpokenLog({ meals, type, recorded, onEdit, onAdd, renderOver, overText }: Props) {
  const [text, setText] = useState('')
  const [edits, setEdits] = useState<Record<string, Edit>>({})
  // 見出しで選び直した食事。言った食事（なければ base）に結び付ける
  const [moved, setMoved] = useState<Partial<Record<MealType | 'base', MealType>>>({})
  const { sections, unread } = useMemo(
    () => (text.trim() ? parseSpokenDay(text, meals) : { sections: [], unread: false }),
    [text, meals],
  )
  const items = sections.flatMap((s) => s.items)
  /** 食事ごとの見出しを出すか（1つの食事だけなら、上で選んでいる食事に入るので出さない） */
  const split = sections.some((s) => s.meal !== null)
  const typeOf = (s: SpokenSection) => (split && moved[s.meal ?? 'base']) || (s.meal ?? type)

  const choiceOf = (i: SpokenItem) => i.choices.find((c) => c.name === edits[i.key]?.choice) ?? i.choices[0]
  const kcalText = (i: SpokenItem) => edits[i.key]?.kcal ?? (choiceOf(i) ? String(choiceOf(i).kcal) : '')
  const kcalOf = (i: SpokenItem) => {
    const t = kcalText(i).trim()
    const n = Math.round(Number(t))
    return t !== '' && n >= 0 && n <= MAX_KCAL ? n : null
  }
  const edit = (key: string, patch: Edit) => setEdits((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }))

  const rows = items.filter((i) => !edits[i.key]?.off)
  const missing = rows.filter((i) => kcalOf(i) === null)
  const total = rows.reduce((s, i) => s + (kcalOf(i) ?? 0), 0)
  const ready = rows.length > 0 && missing.length === 0
  const showDone = recorded && text === ''
  const rowsOf = (s: SpokenSection) => s.items.filter((i) => !edits[i.key]?.off)
  // 同じ食事に選び直したものは1つにまとめ、朝食から順に並べる
  const groups: SpokenGroup[] = mealTypes
    .map(({ id }) => ({
      type: id,
      items: sections.filter((s) => typeOf(s) === id).flatMap(rowsOf).map((i) => ({ name: i.name, kcal: kcalOf(i) ?? 0 })),
    }))
    .filter((g) => g.items.length > 0)
  const target =
    groups.length === 1 ? `${mealLabel(groups[0].type)}に${rows.length}品` : groups.map((g) => `${mealLabel(g.type)}${g.items.length}品`).join('・')
  // 目安は、選んでいる食事だけに記録するときに比べられる
  const comparable = groups.length === 1 && groups[0].type === type
  const over = comparable ? overText(total) : ''

  const clear = () => {
    setEdits({})
    setMoved({})
  }

  const add = () => {
    if (!ready) return
    onAdd(groups)
    setText('')
    clear()
  }

  const row = (i: SpokenItem) => {
    // 除いた行も残す（行が消えると、次の行の ✕ が指の下に来て続けて除いてしまう）
    if (edits[i.key]?.off) {
      return (
        <li key={i.key}>
          <span className="spoken-name spoken-off">{i.name}</span>
          <button type="button" className="small-btn" onClick={() => edit(i.key, { off: false })} aria-label={`${i.name}を戻す`}>
            戻す
          </button>
        </li>
      )
    }
    const c = choiceOf(i)
    return (
      <li key={i.key}>
        <span className="spoken-name">{i.name}</span>
        <span className="spoken-kcal">
          <input
            type="number"
            inputMode="numeric"
            min="0"
            max={MAX_KCAL}
            value={kcalText(i)}
            onChange={(e) => edit(i.key, { kcal: e.target.value })}
            aria-label={`${i.name}のカロリー`}
            aria-invalid={kcalOf(i) === null}
          />
          kcal
        </span>
        <button type="button" className="icon-btn" onClick={() => edit(i.key, { off: true })} aria-label={`${i.name}を除く`}>
          ✕
        </button>
        {i.choices.length > 1 && (
          <select
            value={c.name}
            onChange={(e) => edit(i.key, { choice: e.target.value, kcal: undefined })}
            aria-label={`${i.name}の種類`}
          >
            {i.choices.map((o) => (
              <option key={o.name} value={o.name}>
                {o.name}（{o.kcal.toLocaleString()} kcal）
              </option>
            ))}
          </select>
        )}
        {i.match === 'near' && <p className="hint">ぴったりのものがないので、近い「{c.name}」で計算しています。</p>}
        {i.match === 'unknown' && <p className="hint">見つかりませんでした。2品以上なら「、」で区切ってください。1品ならカロリーを入れるか、✕ で除いてください。</p>}
        {c?.unsure && <p className="hint">⚠️ 量は目安です。カロリーを確かめて、違うときは直してください。</p>}
      </li>
    )
  }

  return (
    <form
      className="spoken"
      onSubmit={(e) => {
        // 確定キーでは記録せず、キーボードを閉じて中身を見せる（読み違いのまま記録しないように）
        e.preventDefault()
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      }}
    >
      <label>
        ことばでまとめて記録
        <input
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            if (!e.target.value.trim()) clear()
            onEdit()
          }}
          placeholder="例: 朝はパン、昼はおにぎり2個"
          maxLength={SPOKEN_MAX}
          autoComplete="off"
          enterKeyHint="done"
        />
      </label>
      {items.length === 0 && !showDone && <p className="hint">「朝は…、昼は…」と1日分をまとめても入ります。スマホのキーボードの 🎤（音声入力）でも話せます。</p>}
      {(items.length > 0 || showDone) && (
        <button
          type="button"
          className="primary full spoken-add"
          aria-disabled={ready ? undefined : true}
          onClick={add}
          aria-label={ready ? `${target}（${total} kcal）を記録${over}` : undefined}
        >
          {showDone
            ? '✓ 記録しました'
            : ready
              ? `${target}を記録（${total.toLocaleString()} kcal）`
              : missing.length > 0
                ? `${split ? `「${missing[0].name}」の` : ''}カロリーを入れると記録できます`
                : '記録するものがありません'}
        </button>
      )}
      {ready && over && <p className="spoken-over">合計 {total.toLocaleString()} kcal {renderOver(total)}</p>}
      {unread && items.length > 0 && (
        <p className="hint">⚠️ いつの食事か読み取れませんでした。このまま記録すると、全部、今日の{mealLabel(type)}に入ります。</p>
      )}
      {sections.map((s) => {
        const name = mealLabel(typeOf(s))
        if (!split) return <ul key="base" className="spoken-list" aria-label="読み取った料理">{s.items.map(row)}</ul>
        return (
          <div key={s.meal ?? 'base'} className="spoken-meal">
            <div className="spoken-meal-head">
              <select
                value={typeOf(s)}
                onChange={(e) => {
                  const to = e.target.value as MealType
                  setMoved((prev) => ({ ...prev, [s.meal ?? 'base']: to }))
                }}
                aria-label={`${s.items[0].name}${s.items.length > 1 ? `ほか${s.items.length - 1}品` : ''}を記録する食事`}
              >
                {mealTypes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
              <span className="muted small">{rowsOf(s).reduce((sum, i) => sum + (kcalOf(i) ?? 0), 0).toLocaleString()} kcal</span>
            </div>
            <ul className="spoken-list" aria-label={`${name}の読み取った料理`}>{s.items.map(row)}</ul>
          </div>
        )
      })}
    </form>
  )
}

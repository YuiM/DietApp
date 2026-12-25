import { useMemo, useState, type ReactNode } from 'react'
import type { MealEntry } from '../types'
import { SPOKEN_MAX, parseSpoken, type SpokenItem } from '../spokenLog'
import type { QuickItem } from '../quickLog'

interface Props {
  meals: MealEntry[]
  /** 記録する食事（朝食・昼食など） */
  label: string
  /** ここから記録した直後か。ボタンを消さずに「✓ 記録しました」にする（下のボタンが指の下にずれて二度押しになるのを防ぐ） */
  recorded: boolean
  onEdit: () => void
  onAdd: (items: QuickItem[]) => void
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
 * 料理ごとのカロリーに分けて一度に記録する。アプリはマイクを使わず、音声も文も外へ送らない
 */
export default function SpokenLog({ meals, label, recorded, onEdit, onAdd, renderOver, overText }: Props) {
  const [text, setText] = useState('')
  const [edits, setEdits] = useState<Record<string, Edit>>({})
  const items = useMemo(() => (text.trim() ? parseSpoken(text, meals) : []), [text, meals])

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

  const add = () => {
    if (!ready) return
    onAdd(rows.map((i) => ({ name: i.name, kcal: kcalOf(i)! })))
    setText('')
    setEdits({})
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
            if (!e.target.value.trim()) setEdits({})
            onEdit()
          }}
          placeholder="例: おにぎり2個とみそ汁"
          maxLength={SPOKEN_MAX}
          autoComplete="off"
          enterKeyHint="done"
        />
      </label>
      {items.length === 0 && !showDone && <p className="hint">スマホのキーボードの 🎤（音声入力）で話しても入ります。</p>}
      {(items.length > 0 || showDone) && (
        <button
          type="button"
          className="primary full spoken-add"
          aria-disabled={ready ? undefined : true}
          onClick={add}
          aria-label={ready ? `${label}に${rows.length}品（${total} kcal）を記録${overText(total)}` : undefined}
        >
          {showDone
            ? '✓ 記録しました'
            : ready
              ? `${label}に${rows.length}品を記録（${total.toLocaleString()} kcal）`
              : missing.length > 0
                ? 'カロリーを入れると記録できます'
                : '記録するものがありません'}
        </button>
      )}
      {ready && overText(total) && <p className="spoken-over">合計 {total.toLocaleString()} kcal {renderOver(total)}</p>}
      {items.length > 0 && (
        <ul className="spoken-list" aria-label="読み取った料理">
          {items.map((i) => {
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
          })}
        </ul>
      )}
    </form>
  )
}

import { useEffect, useState } from 'react'
import type { GoalOffer } from '../goal'

const fmt = (n: number) => n.toLocaleString('ja-JP')

interface Props {
  offer: GoalOffer | null
  targetWeightKg: number
  /** はじめの記録から減った量 (kg) */
  lostKg: number
  /** いまの減量ペースと、いまの目標 (kcal) */
  pace: number
  target: number
  onSetPace: (weeklyLossKg: number) => void
  onOpenSettings: () => void
}

/** 目標体重に届いた人に、体重を保つ目標への切り替えをすすめる（D-041）。設定は、本人が押したときだけ変わる */
export default function GoalCard({ offer, targetWeightKg, lostKg, pace, target, onSetPace, onOpenSettings }: Props) {
  /** 切り替える前の減量ペース。この画面にいる間だけ「元に戻す」を出す */
  const [before, setBefore] = useState<number | null>(null)
  // 押した直後は、同じ場所に出たボタンが二度押しで反応しないようにする
  const [locked, setLocked] = useState(false)
  useEffect(() => {
    if (!locked) return
    const t = setTimeout(() => setLocked(false), 800)
    return () => clearTimeout(t)
  }, [locked])
  const change = (to: number, undo: number | null) => {
    if (locked) return
    setLocked(true)
    setBefore(undo)
    onSetPace(to)
  }
  const done = before !== null && pace === 0

  return (
    <>
      <div role="status">
        {done && (
          <section className="card goal-done" data-testid="goal-done">
            <p>体重を保つ目標にしました。1日の目標は {fmt(target)} kcal です。</p>
            <button className="link" disabled={locked} onClick={() => change(before, null)}>元に戻す</button>
          </section>
        )}
      </div>
      {!done && offer && (
        <section className="card goal" data-testid="goal-offer">
          <h2>
            {offer.kind === 'reached' && `目標の ${targetWeightKg.toFixed(1)} kg に届きました`}
            {offer.kind === 'already' && `いまの体重は、目標の ${targetWeightKg.toFixed(1)} kg より軽いです`}
            {offer.kind === 'thin' && '体重が、低体重の範囲（BMI 18.5 未満）に入っています'}
          </h2>
          <p>
            {offer.kind === 'reached' && lostKg >= 0.1 && `はじめの記録から ${lostKg.toFixed(1)} kg 減りました。`}
            いまの1日の目標は、体重を減らすための量です。
            {offer.kind === 'thin' ? '減らすのはここで止めて、体重を保つ目標にしましょう。' : 'ここからは、体重を保つ量に増やしましょう。'}
          </p>
          <p className="goal-kcal">
            <span className="goal-from">{fmt(offer.from)}</span>
            <span aria-hidden="true"> → </span>
            <span className="sr-only">から</span>
            {fmt(offer.to)} <small>kcal／日</small>
          </p>
          <button className="primary full" disabled={locked} onClick={() => change(0, pace)}>体重を保つ目標にする</button>
          <p className="hint">
            {offer.kind === 'thin'
              ? '体調が気になるときは、医師に相談してください。'
              : '食べる量を増やすと、はじめは水分などで体重が少し増えることがあります。'}
          </p>
          {offer.canGoOn && (
            <button className="link" onClick={onOpenSettings}>もっと減らすなら、目標体重を見直す</button>
          )}
        </section>
      )}
    </>
  )
}

import type { Review } from '../review'
import { streakBadge } from '../review'
import { formatMinutes } from '../storage'
import type { Expenditure } from '../expenditure'
import ExpenditureCard, { type TargetControl } from './ExpenditureCard'

function diff(now: number | null, prev: number | null, digits: number, unit: string, lowerIsGood = true) {
  if (now == null || prev == null) return null
  const d = now - prev
  if (Math.abs(d) < 0.5 * 10 ** -digits) return <span className="muted"> （先週と同じ）</span>
  const good = lowerIsGood ? d < 0 : d > 0
  return (
    <span className={good ? 'down' : 'up'}>
      {' '}（先週比 {d > 0 ? '+' : ''}{d.toFixed(digits)}{unit}）
    </span>
  )
}

export default function WeeklyReview({ review, expenditure, targetControl, children }: { review: Review; expenditure: Expenditure | null; targetControl: TargetControl; children?: React.ReactNode }) {
  const { streak, thisWeek: w, lastWeek: l } = review
  const badge = streakBadge(streak)

  return (
    <section className="card">
      <h2>この1週間の振り返り</h2>
      <div className="streak">
        <span className="streak-num">{streak}</span>
        <span>
          日連続で記録中
          {badge && <span className="badge streak-badge">{badge}</span>}
        </span>
      </div>
      {streak === 0 &&
        (w.recordedDays > 0 ? (
          // 途切れても、この1週間に記録した日があれば責めずに数える（D-021(b)）
          <p className="hint center welcome-week">
            👋 おかえりなさい。この1週間は {w.recordedDays}/7日 記録しています。今日の記録で、また連続がはじまります
          </p>
        ) : (
          <p className="hint center">今日の記録をつけて、連続記録をはじめましょう</p>
        ))}

      {review.prev && (
        <div className={`prev-step ${review.prev.done ? 'done' : ''}`} data-testid="prev-step">
          <p className="prev-step-title">
            {review.prev.done ? (
              <>
                <span aria-hidden="true">✅ </span>先週の一手、できました
              </>
            ) : (
              <>
                <span aria-hidden="true">↩︎ </span>先週の一手は、まだ数字に出ていません
              </>
            )}
          </p>
          <p className="hint">
            「{review.prev.step.title}」→ {review.prev.result}
          </p>
        </div>
      )}

      {review.next && (
        <div className="next-step">
          <p className="next-step-title">
            <span aria-hidden="true">👉 </span>次の一手：{review.next.title}
          </p>
          <p className="hint">{review.next.reason}</p>
        </div>
      )}

      <ul className="review-list">
        <li>
          <span className="label">記録した日</span>
          <span>{w.recordedDays} / 7 日</span>
        </li>
        <li>
          <span className="label">平均体重</span>
          <span>
            {w.avgWeight != null ? `${w.avgWeight.toFixed(1)} kg` : '—'}
            {diff(w.avgWeight, l.avgWeight, 1, 'kg')}
          </span>
        </li>
        <li>
          <span className="label">平均摂取カロリー</span>
          <span>
            {w.avgIntake != null ? `${w.avgIntake.toLocaleString()} kcal` : '—'}
            {diff(w.avgIntake, l.avgIntake, 0, 'kcal')}
          </span>
        </li>
        <li>
          <span className="label">目標内だった日</span>
          <span>{w.mealDays ? `${w.withinTargetDays} / ${w.mealDays} 日` : '—'}</span>
        </li>
        <li>
          <span className="label">運動・活動の消費</span>
          <span>
            {w.burned.toLocaleString()} kcal
            {diff(w.burned, l.burned, 0, 'kcal', false)}
          </span>
        </li>
        {w.avgSleepMin != null && (
          <li>
            <span className="label">平均睡眠</span>
            <span>
              {formatMinutes(w.avgSleepMin)}
              {l.avgSleepMin != null && (
                <span className="muted"> （先週 {formatMinutes(l.avgSleepMin)}）</span>
              )}
            </span>
          </li>
        )}
      </ul>
      {w.topFoods.length > 0 && (
        <p className="hint">
          よく食べたもの: {w.topFoods.map((f) => `${f.name}（${f.count}回）`).join('、')}
        </p>
      )}
      {expenditure && <ExpenditureCard data={expenditure} control={targetControl} />}
      {children}
    </section>
  )
}

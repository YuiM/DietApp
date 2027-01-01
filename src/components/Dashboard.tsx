import type { Review } from '../review'
import type { DailyActivity, ExerciseEntry, MealEntry, MealPreset, Profile, QuickPrefs, TargetAdjust, WeightEntry } from '../types'
import { bmi, bmiLabel, targetCalories } from '../calc'
import { addDays, today } from '../storage'
import WeightChart from './WeightChart'
import { forecast } from '../trend'
import { canRest, daysBetween, normalizeRestDays, streakBadge, streakStatus, weeklyReview, type StreakStatus } from '../review'
import WeeklyReview from './WeeklyReview'
import { estimateExpenditure } from '../expenditure'
import { goalOffer, isKeeping, keepText } from '../goal'
import GoalCard from './GoalCard'
import { continuity } from '../continuity'
import ContinuityCard from './ContinuityCard'
import { formatMinutes } from '../storage'
import ShareBox from './ShareBox'
import QuickLog from './QuickLog'
import { todayText, weekText } from '../share'

interface Props {
  profile: Profile
  weights: WeightEntry[]
  currentWeight: number | null
  meals: MealEntry[]
  exercises: ExerciseEntry[]
  activity: Record<string, DailyActivity>
  useActiveEnergy: boolean
  setMeals: (fn: (prev: MealEntry[]) => MealEntry[]) => void
  presets: MealPreset[]
  quickPrefs: QuickPrefs
  setQuickPrefs: (fn: (prev: QuickPrefs) => QuickPrefs) => void
  setExercises: (fn: (prev: ExerciseEntry[]) => ExerciseEntry[]) => void
  onNavigate: (tab: 'weight' | 'meal' | 'exercise' | 'settings', opts?: { date?: string }) => void
  onAdjustTarget: (a: TargetAdjust | undefined) => void
  onSetPace: (weeklyLossKg: number) => void
  restDays: string[]
  setRestDays: (fn: (prev: string[]) => string[]) => void
}

export default function Dashboard({ profile, weights, currentWeight, meals, exercises, activity, useActiveEnergy, setMeals, presets, setExercises, onNavigate, quickPrefs, setQuickPrefs, restDays, setRestDays, onAdjustTarget, onSetPace }: Props) {
  const d = today()
  const eaten = meals.filter((m) => m.date === d).reduce((s, m) => s + m.kcal, 0)
  const manualBurned = exercises.filter((e) => e.date === d).reduce((s, e) => s + e.kcal, 0)
  const todayActivity = activity[d]
  const fromHealth = useActiveEnergy && todayActivity?.activeKcal != null
  const burned = fromHealth ? todayActivity!.activeKcal! : manualBurned

  const streakNow = streakStatus({ weights, meals, exercises, restDays }, d)
  // 記録した日はお休みに数えない（お休みにしたあと記録した日は、7日に1回の枠を使わない）
  const recordedDates = new Set([...weights, ...meals, ...exercises].map((e) => e.date))
  const usedRest = (list: string[]) => list.filter((r) => !recordedDates.has(r))
  const rest = {
    days: usedRest(restDays),
    add: (day: string) =>
      setRestDays((prev) => (canRest(usedRest(prev), day) ? normalizeRestDays([...usedRest(prev), day]) : prev)),
    remove: (day: string) => setRestDays((prev) => prev.filter((r) => r !== day)),
  }
  const cont = continuity({ weights, meals, exercises, restDays }, d)
  const quickLog = (next: Review['next'] = null, budget: { remaining: number; target: number } | null = null) => (
    // key：開いたまま日付が変わったら作り直す（前日の「記録済み」や「取り消す」を翌日に残さない）
    <QuickLog key={d} date={d} meals={meals} setMeals={setMeals} presets={presets} exercises={exercises} setExercises={setExercises} prefs={quickPrefs} setPrefs={setQuickPrefs} nextStep={next} budget={budget} />
  )

  if (currentWeight === null) {
    // 体重がまだなくても、食事と運動はホームから記録できるようにする（D-009）。
    // 「次の一手」も目標の要らない規則だけで出す（D-014）
    const next = weeklyReview({ weights, meals, exercises, activity, useActiveEnergy, target: null, restDays }).next
    return (
      <>
        <div className="card empty">
          <p>まずは今日の体重を記録しましょう。</p>
          <button className="primary" onClick={() => onNavigate('weight')}>体重を記録</button>
        </div>
        <section className="card">
          <h2>今日の記録</h2>
          <p className="hint">摂取 {eaten.toLocaleString()} kcal・運動 +{burned.toLocaleString()} kcal（残りのカロリーは体重を記録すると出ます）</p>
          <StreakLine status={streakNow} date={d} rest={rest} onFillYesterday={(day) => onNavigate('meal', { date: day })} />
          {quickLog(next)}
        </section>
        {cont && <ContinuityCard data={cont} />}
      </>
    )
  }

  const target = targetCalories(profile, currentWeight)
  const budget = target + burned
  const remaining = budget - eaten
  const pct = Math.min(100, (eaten / budget) * 100)
  const b = bmi(currentWeight, profile.heightCm)
  const toGo = currentWeight - profile.targetWeightKg
  const start = weights[0].weightKg
  const lost = start - currentWeight
  const recent = weights.slice(-30)
  const latestFat = [...weights].reverse().find((w) => w.bodyFatPct != null)?.bodyFatPct ?? null
  const fc = forecast(weights, profile.targetWeightKg)
  const offer = goalOffer(profile, weights, d)
  const review = weeklyReview({ weights, meals, exercises, activity, useActiveEnergy, target, restDays, switchToKeep: offer !== null })
  const keepWeight = profile.weeklyLossKg === 0

  return (
    <>
      <GoalCard
        offer={offer}
        targetWeightKg={profile.targetWeightKg}
        lostKg={lost}
        pace={profile.weeklyLossKg}
        target={target}
        onSetPace={onSetPace}
        onOpenSettings={() => onNavigate('settings')}
      />
      <section className="card">
        <h2>今日のカロリー</h2>
        <div className="big-number">
          <span className={remaining < 0 ? 'over' : ''}>{remaining.toLocaleString()}</span>
          <small>kcal {remaining < 0 ? 'オーバー' : '残り'}</small>
        </div>
        <div className="progress">
          <div className={`bar ${remaining < 0 ? 'over' : ''}`} style={{ width: `${pct}%` }} />
        </div>
        <div className="stats">
          <div><span className="label">目標</span>{target.toLocaleString()}</div>
          <div><span className="label">摂取</span>{eaten.toLocaleString()}</div>
          <div><span className="label">{fromHealth ? '活動 ❤️' : '運動'}</span>+{burned.toLocaleString()}</div>
        </div>
        {(todayActivity?.steps != null || todayActivity?.sleepMin != null) && (
          <p className="hint center">
            {todayActivity?.steps != null && `👟 今日の歩数 ${todayActivity.steps.toLocaleString()} 歩`}
            {todayActivity?.steps != null && todayActivity?.sleepMin != null && '　'}
            {todayActivity?.sleepMin != null && `😴 睡眠 ${formatMinutes(todayActivity.sleepMin)}`}
          </p>
        )}
        <StreakLine status={streakNow} date={d} rest={rest} onFillYesterday={(day) => onNavigate('meal', { date: day })} />
        {quickLog(review.next, { remaining, target })}
        <div className="row-buttons">
          <button onClick={() => onNavigate('meal')}>🍚 食事を記録</button>
          <button onClick={() => onNavigate('exercise')}>🏃 運動を記録</button>
        </div>
        <ShareBox
          build={(includeWeight) =>
            todayText(
              {
                date: d,
                weightKg: currentWeight,
                toGoKg: toGo,
                keeping: isKeeping(profile, currentWeight),
                target,
                eaten,
                burned,
                sleepMin: todayActivity?.sleepMin,
                steps: todayActivity?.steps,
                streak: review.streak,
              },
              includeWeight,
            )
          }
        />
      </section>

      <section className="card">
        <h2>体重</h2>
        <div className="stats">
          <div><span className="label">現在</span>{currentWeight.toFixed(1)} kg</div>
          <div>
            <span className="label">{keepWeight ? '目標との差' : '目標まで'}</span>
            {keepWeight ? `${signed(toGo)} kg` : toGo > 0 ? `${toGo.toFixed(1)} kg` : '達成 🎉'}
          </div>
          <div>
            <span className="label">開始から</span>
            {signed(-lost)} kg
          </div>
        </div>
        <div className="stats">
          <div><span className="label">BMI</span>{b.toFixed(1)}</div>
          <div><span className="label">判定</span>{bmiLabel(b)}</div>
          {latestFat != null ? (
            <div><span className="label">体脂肪率</span>{latestFat.toFixed(1)}%</div>
          ) : (
            <div />
          )}
        </div>
        <WeightChart weights={recent} targetWeight={profile.targetWeightKg} height={160} />
        {fc && (
          <div className="forecast">
            <div>
              トレンド <strong>{fc.trend.toFixed(1)} kg</strong>
              <span className={keepWeight ? 'muted' : fc.weeklyChange < 0 ? 'down' : fc.weeklyChange > 0 ? 'up' : 'muted'}>
                {' '}（週 {fc.weeklyChange > 0 ? '+' : ''}{fc.weeklyChange.toFixed(2)} kg）
              </span>
            </div>
            {/* 体重を保つ目標をすすめている間は、「減っていません」や達成の予定日を出さない（D-041） */}
            {!(offer && (offer.kind === 'thin' || !fc.reached)) && (
              <div className="muted">
                {keepWeight
                  ? keepText(profile, fc.trend, currentWeight)
                  : fc.reached
                    ? '🎉 トレンドでも目標を達成しています'
                    : fc.goalDate
                      ? `📅 このペースなら ${fc.goalDate.replace(/-/g, '/')} ごろ目標達成`
                      : '最近のペースでは体重が減っていません。食事と運動を見直してみましょう'}
              </div>
            )}
          </div>
        )}
        <button className="full" onClick={() => onNavigate('weight')}>⚖️ 体重を記録</button>
      </section>

      <WeeklyReview
        review={review}
        expenditure={estimateExpenditure({ profile, weights, meals, exercises, activity, useActiveEnergy })}
        targetControl={{
          target,
          base: targetCalories({ ...profile, targetAdjust: undefined }, currentWeight),
          adjust: profile.targetAdjust,
          keepWeight,
          onAdjust: onAdjustTarget,
        }}
      >
        <ShareBox build={(includeWeight) => weekText(review, includeWeight)} />
      </WeeklyReview>
      {cont && <ContinuityCard data={cont} />}
    </>
  )
}

/** 「+0.4」「-1.2」「±0.0」の形に */
const signed = (n: number) => (Math.abs(n) < 0.05 ? '±0.0' : `${n > 0 ? '+' : '-'}${Math.abs(n).toFixed(1)}`)

/** 月/日（12/17）の形に */
const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`

type Rest = { days: string[]; add: (day: string) => void; remove: (day: string) => void }

/**
 * ホームの連続記録の1行（D-012）。今日まだ記録していない日は、途切れる前に気づけるようにする。
 * 途切れたとき（D-020）：昨日だけ抜けたなら「昨日の分を記録」で戻せることを、何日も空いたなら責めずに「おかえりなさい」を出す
 * お休みの日（D-021）：記録できない日を、前もって（明日）・あとから（昨日）「お休み」にして連続を切らずに越える。7日に1回まで
 */
function StreakLine({ status, date, rest, onFillYesterday }: { status: StreakStatus; date: string; rest: Rest; onFillYesterday: (day: string) => void }) {
  const { days, recordedToday, restToday, lastDate, repair } = status
  const tomorrow = addDays(date, 1)
  const yesterday = addDays(date, -1)
  const repairLine = repair && (
    <div className="streak-repair" role="note">
      <p>
        昨日（{md(repair.date)}）の記録が抜けています。昨日の分を記録すると<strong>{repair.days}日連続</strong>に戻ります
      </p>
      <button onClick={() => onFillYesterday(repair.date)}>📅 昨日の食事を記録</button>
      {canRest(rest.days, repair.date) ? (
        <button className="rest-button" onClick={() => rest.add(repair.date)}>
          🛌 昨日はお休みにする（7日に1回まで）
        </button>
      ) : (
        <p className="hint rest-hint">お休みの日は7日に1回までです（この7日のうちに使っています）</p>
      )}
    </div>
  )
  // 今日・明日のお休みの表示と取り消し
  const restNote = (day: string, label: string) => (
    <p className="rest-note" role="note">
      <span aria-hidden="true">🛌 </span>
      {label}（{md(day)}）はお休みの日です。記録しなくても連続記録は切れません
      <button className="link" onClick={() => rest.remove(day)}>取り消す</button>
    </p>
  )
  // あとからお休みにした昨日も取り消せるようにする（押し間違いで7日間の枠を使わないように。確認役の指摘）
  const yesterdayNote = rest.days.includes(yesterday) && restNote(yesterday, '昨日')
  if (restToday && !recordedToday) {
    return (
      <>
        <p className="streak-line rest">
          <span aria-hidden="true">🛌 </span>
          今日はお休みの日。{days > 0 ? `${days}日連続はそのまま続きます` : '連続記録は切れません'}（記録してもかまいません）
        </p>
        {restNote(date, '今日')}
      </>
    )
  }
  if (days === 0) {
    if (repairLine) return repairLine
    if (lastDate) {
      const gap = daysBetween(lastDate, date)
      return (
        <p className="streak-line welcome">
          <span aria-hidden="true">👋 </span>
          おかえりなさい。最後の記録は{gap}日前（{md(lastDate)}）です。今日1つ記録すると、また連続記録がはじまります
        </p>
      )
    }
    return <p className="streak-line">✏️ 今日1つ記録すると、連続記録がはじまります</p>
  }
  if (recordedToday) {
    const badge = streakBadge(days)
    // 前もってお休み（D-021）：今日の記録が済んでいて、2日以上続いているときだけ出す（はじめたばかりの人には出さない）
    const tomorrowRest = rest.days.includes(tomorrow)
    return (
      <>
        <p className="streak-line done">
          <span aria-hidden="true">🔥 </span>
          {days}日連続で記録中・今日は記録済み
          {badge && days >= 3 && <span className="badge streak-badge">{badge}</span>}
        </p>
        {repairLine}
        {yesterdayNote}
        {tomorrowRest
          ? restNote(tomorrow, '明日')
          : days >= 2 &&
            canRest(rest.days, tomorrow) && (
              <p className="rest-offer">
                <button className="link" onClick={() => rest.add(tomorrow)}>
                  🛌 明日は記録できない？ お休みの日にする
                </button>
              </p>
            )}
      </>
    )
  }
  return (
    <>
      <p className="streak-line todo">
        <span aria-hidden="true">🔥 </span>
        {days}日連続中・<strong>今日はまだ</strong>。1つ記録すると{days + 1}日に
      </p>
      {yesterdayNote}
    </>
  )
}

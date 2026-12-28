import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { canRest, daysBetween, normalizeRestDays, streakBadge, streakStatus, weeklyReview } from '../review'
import type { MealEntry, MealType, WeightEntry } from '../types'
import { addDays } from '../storage'

const base = { exercises: [], activity: {}, useActiveEnergy: true, target: 1500 }

describe('weeklyReview', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 6, 12))
  })
  afterEach(() => vi.useRealTimers())

  it('連続記録日数: 今日の記録がなくても昨日から数える', () => {
    const weights: WeightEntry[] = ['2026-12-05', '2026-12-04', '2026-12-02'].map((date, i) => ({ id: String(i), date, weightKg: 70 }))
    expect(weeklyReview({ ...base, weights, meals: [] }).streak).toBe(2)
  })

  it('記録がなければ0日', () => {
    expect(weeklyReview({ ...base, weights: [], meals: [] }).streak).toBe(0)
  })

  it('平均と目標内の日数、よく食べたもの', () => {
    const meals: MealEntry[] = [
      { id: '1', date: '2026-12-06', type: 'lunch', name: '鮭定食', kcal: 1000 },
      { id: '2', date: '2026-12-06', type: 'dinner', name: 'カレー', kcal: 800 },
      { id: '3', date: '2026-12-05', type: 'lunch', name: '鮭定食', kcal: 600 },
      { id: '4', date: '2026-11-25', type: 'lunch', name: '先週', kcal: 2000 },
    ]
    const r = weeklyReview({ ...base, weights: [], meals })
    expect(r.thisWeek.avgIntake).toBe(1200)
    expect(r.thisWeek.mealDays).toBe(2)
    expect(r.thisWeek.withinTargetDays).toBe(1)
    expect(r.thisWeek.topFoods[0]).toEqual({ name: '鮭定食', count: 2 })
    expect(r.lastWeek.avgIntake).toBe(2000)
  })

  it('ヘルスケアの活動量を優先して消費に数える', () => {
    const r = weeklyReview({
      ...base,
      weights: [],
      meals: [],
      exercises: [{ id: 'e', date: '2026-12-06', name: 'ウォーキング', minutes: 30, kcal: 132 }],
      activity: { '2026-12-06': { date: '2026-12-06', activeKcal: 400, sleepMin: 420 }, '2026-12-05': { date: '2026-12-05', sleepMin: 360 } },
    })
    expect(r.thisWeek.burned).toBe(400)
    expect(r.thisWeek.avgSleepMin).toBe(390)
  })

  it('バッジ', () => {
    expect(streakBadge(2)).toBeNull()
    expect(streakBadge(3)).toBe('🔥 3日連続')
    expect(streakBadge(100)).toBe('🏆 100日連続')
  })
})

describe('次の一手（D-011）', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 6, 12)) // 日曜。今週 11/30〜12/06、先週 11/23〜11/29
  })
  afterEach(() => vi.useRealTimers())

  let id = 0
  const meal = (date: string, type: MealType, name: string, kcal: number): MealEntry => ({ id: String(id++), date, type, name, kcal })
  const thisWeek = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']
  const lastWeek = ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29']
  const daily = (dates: string[], type: MealType, name: string, kcal: number) => dates.map((d) => meal(d, type, name, kcal))

  it('記録がなければ出さない', () => {
    expect(weeklyReview({ ...base, weights: [], meals: [] }).next).toBeNull()
  })

  it('食事の記録が3日未満なら、まず記録をすすめる', () => {
    const next = weeklyReview({ ...base, weights: [], meals: daily(thisWeek.slice(0, 2), 'lunch', '定食', 600) }).next
    expect(next?.kind).toBe('record')
    expect(next?.reason).toContain('2 / 7 日')
  })

  it('先週より増えた食事と、いちばん多かったものを出す', () => {
    const meals = [
      ...daily(lastWeek, 'dinner', '焼き魚', 600),
      ...daily(lastWeek, 'lunch', 'そば', 700),
      ...daily(thisWeek.slice(0, 4), 'dinner', 'カレー', 900),
      ...daily(thisWeek.slice(4), 'dinner', '焼き魚', 600),
      ...daily(thisWeek, 'lunch', 'そば', 700),
    ]
    const next = weeklyReview({ ...base, weights: [], meals }).next
    expect(next?.kind).toBe('meal-up')
    expect(next?.title).toContain('夕食を1日 171 kcal 軽めに')
    expect(next?.reason).toContain('夕食が先週より平均 +171 kcal')
    expect(next?.reason).toContain('カレー（4回・計 3,600 kcal）')
    expect(next?.mealType).toBe('dinner')
    expect(next?.todayHint).toBe('今週の夕食は先週より +171 kcal。今日の夕食は軽めにしてみましょう')
  })

  it('先週がなくても、目標を超えた日に多い食事を出す', () => {
    const meals = [
      ...daily(thisWeek, 'lunch', '定食', 700),
      ...daily(thisWeek.slice(0, 4), 'dinner', 'ラーメン', 1000),
      ...daily(thisWeek.slice(4), 'dinner', 'サラダ', 300),
    ]
    const next = weeklyReview({ ...base, weights: [], meals }).next
    expect(next?.kind).toBe('over-target')
    expect(next?.title).toContain('夕食')
    expect(next?.reason).toContain('目標を超えた日は 4 / 7 日')
    expect(next?.reason).toContain('平均 1,000 kcal（目標内の日は 300 kcal）')
    expect(next?.reason).toContain('ラーメン（4回）')
    expect(next?.mealType).toBe('dinner')
  })

  it('土日の間食が多ければ、それを出す', () => {
    const meals = [...daily(thisWeek, 'lunch', '定食', 700), ...daily(['2026-12-05', '2026-12-06'], 'snack', 'ケーキ', 400), meal('2026-12-02', 'snack', 'みかん', 50)]
    const next = weeklyReview({ ...base, weights: [], meals }).next
    expect(next?.kind).toBe('weekend-snack')
    expect(next?.reason).toBe('間食は土日が1日平均 400 kcal、平日は 10 kcal')
    expect(next?.mealType).toBe('snack')
  })

  it('運動が減ったら、先週よくしていた運動をすすめる', () => {
    const exercises = lastWeek.slice(0, 3).map((date, i) => ({ id: `e${i}`, date, name: 'ジョギング', minutes: 30, kcal: 250 }))
    const next = weeklyReview({ ...base, useActiveEnergy: false, exercises, weights: [], meals: daily(thisWeek, 'lunch', '定食', 700) }).next
    expect(next?.kind).toBe('exercise-down')
    expect(next?.title).toContain('ジョギング')
    expect(next?.reason).toContain('-750 kcal')
  })

  it('うまくいっていれば、続けることをすすめる', () => {
    const meals = [...daily(lastWeek, 'lunch', '定食', 1500), ...daily(thisWeek, 'lunch', '定食', 1300)]
    const next = weeklyReview({ ...base, weights: [], meals }).next
    expect(next?.kind).toBe('keep')
    expect(next?.title).toContain('この調子です')
    expect(next?.todayHint).toBeUndefined()
    expect(next?.reason).toBe('目標内だった日は 7 / 7 日。平均摂取は先週より -200 kcal')
  })

  it('食べた量が目標の8割より少ないときは「この調子」と言わない（今日と、1食だけの日は入れない）', () => {
    const past = thisWeek.slice(0, 6) // 最後の日が今日
    const days = (ds: string[], kcal: number) => [...daily(ds, 'lunch', '定食', kcal * 0.4), ...daily(ds, 'dinner', '焼き魚', kcal * 0.6)]
    const next = (meals: MealEntry[]) => weeklyReview({ ...base, weights: [], meals }).next
    expect(next(days(past, 1200))?.title).toContain('この調子です')
    expect(next(days(past, 1190))?.title).toContain('目標までは食べて大丈夫です')
    expect(next(days(past, 700))?.reason).toBe('2食以上を記録した日の平均は1日 700 kcal、目標は 1,500 kcal')
    // 昨日とおとといは目標どおり、今日は朝だけ：少なめとは言わない（確認役の指摘）
    const breakfast = daily(thisWeek.slice(6), 'breakfast', 'パン', 300)
    expect(next([...days(past.slice(4), 1500), ...breakfast])?.title).toContain('この調子です')
    // 1食だけの日は平均に入れない
    expect(next([...days(past.slice(3), 1500), ...daily(past.slice(0, 3), 'lunch', 'パン', 200)])?.title).toContain('この調子です')
    // 2食以上の日が3日に足りなければ、少なめとも、この調子とも言わない（1日1食で 700 kcal の人・2日だけ記録した人）
    for (const meals of [daily(thisWeek, 'dinner', 'スープ', 700), [...days(past.slice(4), 700), ...breakfast]]) {
      expect(next(meals)?.title).toBe('食べたものを1日2食以上記録すると、目標に合っているかが分かります')
    }
  })

  it('体重がなく目標が出せなくても、目標の要らない一手は出す（D-014）', () => {
    // 先週より増えた夕食：目標がなくても出す
    const up = [...daily(lastWeek, 'dinner', '焼き魚', 600), ...daily(thisWeek, 'dinner', 'カレー', 900)]
    const next = weeklyReview({ ...base, target: null, weights: [], meals: up }).next
    expect(next?.kind).toBe('meal-up')
    expect(next?.todayHint).toContain('今日の夕食は軽めに')
    // 目標を超えた日の規則は飛ばし、目標の数字も出さない
    const over = [...daily(thisWeek, 'lunch', '定食', 700), ...daily(thisWeek.slice(0, 4), 'dinner', 'ラーメン', 1000)]
    const keep = weeklyReview({ ...base, target: null, weights: [], meals: over }).next
    expect(keep?.kind).toBe('keep')
    expect(keep?.reason).toBe('食事を記録した日は 7 / 7 日')
  })

  const twoAgo = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22']

  it('先週の一手（夕食を軽めに）ができたら、結果の数字と一緒に出す（D-017）', () => {
    const meals = [
      ...daily(twoAgo, 'dinner', '焼き魚', 600),
      ...daily([...twoAgo, ...lastWeek, ...thisWeek], 'lunch', 'そば', 700),
      ...daily(lastWeek, 'dinner', 'カレー', 900),
      ...daily(thisWeek, 'dinner', '焼き魚', 650),
    ]
    const r = weeklyReview({ ...base, weights: [], meals })
    expect(r.prev?.step.kind).toBe('meal-up')
    expect(r.prev?.step.mealType).toBe('dinner')
    expect(r.prev?.done).toBe(true)
    expect(r.prev?.result).toBe('夕食 1日 900 → 650 kcal（-250 kcal）')
    expect(r.next?.kind).toBe('keep')
  })

  it('同じ一手が2週続いてできていなければ、置き換えの言い方にする（D-011）', () => {
    const meals = [
      ...daily(twoAgo, 'dinner', '焼き魚', 600),
      ...daily([...twoAgo, ...lastWeek, ...thisWeek], 'lunch', 'そば', 700),
      ...daily(lastWeek, 'dinner', 'カレー', 900),
      ...daily(thisWeek, 'dinner', 'カレー', 1100),
    ]
    const r = weeklyReview({ ...base, weights: [], meals })
    expect(r.prev?.done).toBe(false)
    expect(r.prev?.result).toBe('夕食 1日 900 → 1,100 kcal（+200 kcal）')
    expect(r.next?.kind).toBe('meal-up')
    expect(r.next?.title).toBe('量を減らすのが難しければ、夕食の カレー を週に1回だけ軽いものに置き換えてみましょう')
    expect(r.next?.todayHint).toBe('今日の夕食は、カレー の代わりに軽いものにしてみませんか')
    expect(r.next?.reason.startsWith('先週と同じ一手です。')).toBe(true)
  })

  it('先週の一手が「まず記録」なら記録した日数で、「続ける」なら結果は出さない', () => {
    const recorded = weeklyReview({ ...base, weights: [], meals: [...daily(lastWeek.slice(0, 1), 'lunch', '定食', 600), ...daily(thisWeek.slice(0, 4), 'lunch', '定食', 600)] })
    expect(recorded.prev?.step.kind).toBe('record')
    expect(recorded.prev?.done).toBe(true)
    expect(recorded.prev?.result).toBe('食事を記録した日 1 → 4 日')

    const keep = weeklyReview({ ...base, weights: [], meals: daily([...lastWeek, ...thisWeek], 'lunch', '定食', 1000) })
    expect(keep.prev).toBeNull()
    expect(weeklyReview({ ...base, weights: [], meals: [] }).prev).toBeNull()
  })

  it('先週の一手（運動）は消費が増えたらできた、とする', () => {
    const ex = (dates: string[], kcal: number) => dates.map((date, i) => ({ id: `x${date}${i}`, date, name: 'ジョギング', minutes: 30, kcal }))
    const meals = daily([...lastWeek, ...thisWeek], 'lunch', '定食', 1000)
    const r = weeklyReview({ ...base, useActiveEnergy: false, weights: [], meals, exercises: [...ex(twoAgo.slice(0, 3), 250), ...ex(thisWeek.slice(0, 2), 250)] })
    expect(r.prev?.step.kind).toBe('exercise-down')
    expect(r.prev?.done).toBe(true)
    expect(r.prev?.result).toBe('運動・活動の消費 0 → 500 kcal（+500 kcal）')
  })
})

describe('連続記録の状態（D-012）', () => {
  const w = (date: string): WeightEntry => ({ id: date, date, weightKg: 60 })
  const m = (date: string): MealEntry => ({ id: date, date, type: 'lunch', name: '定食', kcal: 600 })

  it('今日記録していれば、今日を含めて数える', () => {
    expect(streakStatus({ weights: [w('2026-12-13')], meals: [m('2026-12-14')], exercises: [] }, '2026-12-14')).toMatchObject({ days: 2, recordedToday: true })
  })

  it('今日まだなら昨日までの日数と「今日はまだ」を返す', () => {
    expect(streakStatus({ weights: [w('2026-12-12')], meals: [m('2026-12-13')], exercises: [] }, '2026-12-14')).toMatchObject({ days: 2, recordedToday: false })
  })

  it('一昨日で途切れていれば0日', () => {
    expect(streakStatus({ weights: [w('2026-12-12')], meals: [], exercises: [] }, '2026-12-14')).toMatchObject({ days: 0, recordedToday: false })
  })

  it('運動だけの日も記録した日に数える', () => {
    const exercises = [{ id: 'e', date: '2026-12-14', name: '散歩', minutes: 20, kcal: 60 }]
    expect(streakStatus({ weights: [], meals: [m('2026-12-13')], exercises }, '2026-12-14')).toMatchObject({ days: 2, recordedToday: true })
  })
})

describe('連続記録が途切れたとき（D-020）', () => {
  const m = (date: string): MealEntry => ({ id: date, date, type: 'lunch', name: '定食', kcal: 600 })
  const meals = (...dates: string[]) => dates.map(m)

  it('昨日だけ抜けて、おとといまで3日続いていたら「昨日を記録すると4日」', () => {
    const s = streakStatus({ weights: [], meals: meals('2026-12-14', '2026-12-15', '2026-12-16'), exercises: [] }, '2026-12-18')
    expect(s.days).toBe(0)
    expect(s.lastDate).toBe('2026-12-16')
    expect(s.repair).toEqual({ date: '2026-12-17', days: 4 })
  })

  it('今日はもう記録していて昨日だけ抜けたら、今日の分も足して戻る日数を出す', () => {
    const s = streakStatus({ weights: [], meals: meals('2026-12-15', '2026-12-16', '2026-12-18'), exercises: [] }, '2026-12-18')
    expect(s.days).toBe(1)
    expect(s.repair).toEqual({ date: '2026-12-17', days: 4 })
  })

  it('おとといまでが1日だけ、または2日以上空いたときは埋める案内を出さない', () => {
    expect(streakStatus({ weights: [], meals: meals('2026-12-16'), exercises: [] }, '2026-12-18').repair).toBeNull()
    const s = streakStatus({ weights: [], meals: meals('2026-12-10', '2026-12-11', '2026-12-12'), exercises: [] }, '2026-12-18')
    expect(s.repair).toBeNull()
    expect(s.lastDate).toBe('2026-12-12')
  })

  it('昨日も記録していれば埋める案内は出さない。記録がなければ lastDate は null', () => {
    expect(streakStatus({ weights: [], meals: meals('2026-12-15', '2026-12-16', '2026-12-17'), exercises: [] }, '2026-12-18').repair).toBeNull()
    expect(streakStatus({ weights: [], meals: [], exercises: [] }, '2026-12-18')).toEqual({ days: 0, recordedToday: false, restToday: false, lastDate: null, repair: null })
  })

  it('日数の差は月・年をまたいでも数える', () => {
    expect(daysBetween('2026-12-12', '2026-12-18')).toBe(6)
    expect(daysBetween('2026-12-30', '2027-01-02')).toBe(3)
    expect(daysBetween('2026-03-07', '2026-03-09')).toBe(2)
  })
})

describe('連続記録のお休みの日（D-021）', () => {
  const m = (date: string): MealEntry => ({ id: date, date, type: 'lunch', name: '定食', kcal: 600 })
  const meals = (...dates: string[]) => dates.map(m)
  const input = (restDays: string[], ...dates: string[]) => ({ weights: [], meals: meals(...dates), exercises: [], restDays })

  it('昨日をお休みにすると連続は切れない（お休みの日は日数に数えない）', () => {
    const s = streakStatus(input(['2026-12-17'], '2026-12-14', '2026-12-15', '2026-12-16'), '2026-12-18')
    expect(s).toMatchObject({ days: 3, recordedToday: false, restToday: false, repair: null })
    expect(streakStatus(input(['2026-12-17'], '2026-12-15', '2026-12-16', '2026-12-18'), '2026-12-18')).toMatchObject({ days: 3, recordedToday: true })
  })

  it('今日がお休みなら、今日まだでも昨日までの連続のまま。明日になっても続いている', () => {
    const s = streakStatus(input(['2026-12-18'], '2026-12-16', '2026-12-17'), '2026-12-18')
    expect(s).toMatchObject({ days: 2, restToday: true })
    expect(streakStatus(input(['2026-12-18'], '2026-12-16', '2026-12-17', '2026-12-19'), '2026-12-19').days).toBe(3)
  })

  it('お休みの前後が空いていれば越えない（お休みだけでは続かない）', () => {
    expect(streakStatus(input(['2026-12-17'], '2026-12-14', '2026-12-15'), '2026-12-18').days).toBe(0)
  })

  it('お休みにした日に記録したら、ふつうの記録の日として数える', () => {
    expect(streakStatus(input(['2026-12-18'], '2026-12-17', '2026-12-18'), '2026-12-18')).toMatchObject({ days: 2, recordedToday: true, restToday: false })
  })

  it('お休みは7日に1回まで（前後6日以内にほかのお休みがあればできない）', () => {
    expect(canRest([], '2026-12-18')).toBe(true)
    expect(canRest(['2026-12-12'], '2026-12-18')).toBe(false)
    expect(canRest(['2026-12-11'], '2026-12-18')).toBe(true)
    expect(canRest(['2026-12-24'], '2026-12-18')).toBe(false)
    expect(canRest(['2026-12-18'], '2026-12-18')).toBe(true)
  })

  it('保存する一覧は重複を除いて日付順にし、古いものから捨てる', () => {
    expect(normalizeRestDays(['2026-12-18', '2026-12-01', '2026-12-18'])).toEqual(['2026-12-01', '2026-12-18'])
    const weekly = Array.from({ length: 70 }, (_, i) => addDays('2026-01-01', i * 7))
    expect(normalizeRestDays(weekly)).toEqual(weekly.slice(-60))
  })

  it('7日に1回を満たさないお休みは古い順に間引く（細工したバックアップで連続を作れない）', () => {
    const daily = Array.from({ length: 60 }, (_, i) => addDays('2026-10-01', i))
    const kept = normalizeRestDays(daily)
    expect(kept).toHaveLength(9)
    expect(kept.slice(0, 2)).toEqual(['2026-10-01', '2026-10-08'])
    const at = (restDays: string[]) => streakStatus({ weights: [], meals: meals('2026-09-30'), exercises: [], restDays }, '2026-11-30').days
    expect(at(daily)).toBe(1) // 間引かないと2か月記録がなくても続いてしまう
    expect(at(kept)).toBe(0)
  })

  it('週の振り返りの連続日数もお休みを越えて数える', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 18, 12))
    try {
      const args = { ...base, weights: [], meals: meals('2026-12-14', '2026-12-15', '2026-12-16') }
      expect(weeklyReview(args).streak).toBe(0)
      expect(weeklyReview({ ...args, restDays: ['2026-12-17'] }).streak).toBe(3)
    } finally {
      vi.useRealTimers()
    }
  })
})

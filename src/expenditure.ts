import type { DailyActivity, ExerciseEntry, MealEntry, Profile, TargetAdjust, WeightEntry } from './types'
import { ADJUST_MAX, ADJUST_MIN, bmi, bmr, idealWeight, intakeFloor, targetCalories, tdee } from './calc'
import { goalOffer } from './goal'
import { burnedOn, daysBetween } from './review'
import { addDays, today } from './storage'

/**
 * 実際に使っているカロリーの見積もり（D-029 段階1）。
 * 「食べた量の平均 − 体重の変化ぶん」で出し、設定からの計算（calc.ts の tdee ＋ 運動・活動）と比べる。
 * 体に関わる数字なので、記録が足りない・つじつまが合わないときは数字を出さない。
 * ずれているときは目標の直し方を1つ提案する（段階2）。ここでは計算だけで、目標は本人が押したときだけ変わる
 */

const DAYS = 28
const KCAL_PER_KG = 7200
/** 2食以上を記録した日が、4週間でこの日数いる（前半・後半のそれぞれに MIN_HALF 日） */
export const MIN_MEAL_DAYS = 14
export const MIN_WEIGHTS = 8
const MIN_HALF = 5
const MIN_WEIGHT_HALF = 3
const MIN_WEIGHT_SPAN = 20
/** 幅（±）の下限と、これより広ければ出さない上限 (kcal) */
const MIN_MARGIN = 100
const MAX_MARGIN = 300

/** 1回に動かす量の上限と、これより小さければ提案しない量 (kcal)。減らすほうは小さくする */
const STEP_UP = 200
const STEP_DOWN = 100
const MIN_STEP = 50
/** 一度直したら、新しい目標で4週間たつまで次を提案しない */
export const ADJUST_WAIT_DAYS = 28
/** 食べ方を変えた始めの2週間は水分で体重が動くので、見積もりの4週間より前の2週間にも、この日数の記録がいる */
const LEAD_DAYS = 14
const MIN_LEAD = 5

/** 目標の直し方の提案（D-029 段階2） */
export interface TargetProposal {
  /** いまの目標と、直したあとの目標 (kcal) */
  from: number
  to: number
  adjust: TargetAdjust
}

export type Expenditure =
  /** 記録がもう少し必要。spread は、数は足りていて期間がかたよっているとき */
  | { kind: 'need'; mealDays: number; weights: number; spread: boolean }
  /** 体重の上下が大きく、まだ読み取れない */
  | { kind: 'noisy' }
  /** 食べた量と体重の動きが合わない（書き忘れが多そう） */
  | { kind: 'mismatch' }
  | {
      kind: 'ok'
      /** 見積もりの幅（50 kcal 単位） */
      low: number
      high: number
      /** 設定からの計算（活動量 ＋ 記録した運動・活動の1日平均） */
      formula: number
      /** 設定からの計算とくらべて。幅の中なら same */
      verdict: 'same' | 'more' | 'less'
      /** いまの目標（本人が直した分を含む）が、見積もりに対して多め・合っている・少なめ。直していなければ verdict の裏返し */
      fit: 'high' | 'ok' | 'low'
      /** 食べた量が目標よりはっきり少ない */
      underTarget: boolean
      /** 「目標までは食べて大丈夫」と伝えるか */
      eatMore: boolean
      /** 「このままで大丈夫」と言ってよいか。食べる量が少なすぎる・減り方が速い・目標体重が低体重のときは言わない */
      reassure: boolean
      mealDays: number
      avgIntake: number
      /** 4週間あたりの体重の変化 (kg)。減っていればマイナス */
      weightChange: number
      /** 目標の直し方。すすめないほうがよいときは null */
      proposal: TargetProposal | null
    }

interface Input {
  profile: Profile
  weights: WeightEntry[]
  meals: MealEntry[]
  exercises: ExerciseEntry[]
  activity: Record<string, DailyActivity>
  useActiveEnergy: boolean
}

const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length
const round50 = (n: number, f: (v: number) => number) => f(n / 50) * 50

/** 出せる見込みがない・出さないほうがよいとき（未成年など）は null */
export function estimateExpenditure(input: Input, date = today()): Expenditure | null {
  const { profile } = input
  // 成長期は体重が増えるのがふつうで、この計算も基礎代謝の式も当てはまらない
  if (profile.age < 18) return null

  // 今日はまだ食べ終わっていないので、昨日までの28日を見る
  const start = addDays(date, -DAYS)
  const at = (d: string) => daysBetween(start, d)

  // 1食しか記録していない日は、書き忘れの日とみて平均に入れない（入れると消費を少なく見積もる）
  const byDay = new Map<string, { kcal: number; types: Set<string> }>()
  for (const m of input.meals) {
    if (m.date < start || m.date >= date) continue
    const day = byDay.get(m.date) ?? { kcal: 0, types: new Set<string>() }
    day.kcal += m.kcal
    if (m.type !== 'snack') day.types.add(m.type)
    byDay.set(m.date, day)
  }
  const full = [...byDay].filter(([, d]) => d.types.size >= 2)
  const lateMeals = full.filter(([d]) => at(d) >= DAYS / 2).length

  // 今朝の体重は昨日までの結果なので入れる。同じ日に2件あれば平均する
  const kgByDay = new Map<string, number[]>()
  for (const w of input.weights) {
    if (w.date >= start && w.date <= date) kgByDay.set(w.date, [...(kgByDay.get(w.date) ?? []), w.weightKg])
  }
  const points = [...kgByDay].map(([d, kgs]) => ({ x: at(d), y: mean(kgs) }))
  // 標準体重より軽い人には「多く使っている」とき以外は何も出さない（減らす方向に読める結果や、記録をすすめたあとで消える案内を出さない）
  const light = points.length > 0 && mean(points.map((p) => p.y)) < idealWeight(profile.heightCm)
  const lateWeights = points.filter((p) => p.x >= DAYS / 2).length

  if (full.length < MIN_MEAL_DAYS || points.length < MIN_WEIGHTS) {
    if (light) return null
    // 始めたばかりの人には出さない。半分まで来たら、あとどれだけかを見せる
    if (full.length < MIN_MEAL_DAYS / 2 || points.length < MIN_WEIGHTS / 2) return null
    return { kind: 'need', mealDays: full.length, weights: points.length, spread: false }
  }
  const span = Math.max(...points.map((p) => p.x)) - Math.min(...points.map((p) => p.x))
  if (
    Math.min(lateMeals, full.length - lateMeals) < MIN_HALF ||
    Math.min(lateWeights, points.length - lateWeights) < MIN_WEIGHT_HALF ||
    span < MIN_WEIGHT_SPAN
  ) {
    return light ? null : { kind: 'need', mealDays: full.length, weights: points.length, spread: true }
  }

  // 体重の傾き (kg/日)。ならした値（trend.ts）は始めの数週間は遅れて動き、減り方を小さく見積もるので、元の値から出す
  const mx = mean(points.map((p) => p.x))
  const my = mean(points.map((p) => p.y))
  const sxx = points.reduce((s, p) => s + (p.x - mx) ** 2, 0)
  const slope = points.reduce((s, p) => s + (p.x - mx) * (p.y - my), 0) / sxx
  const df = points.length - 2
  const residual = points.reduce((s, p) => s + (p.y - my - slope * (p.x - mx)) ** 2, 0)
  const weightError = Math.sqrt(residual / df / sxx) * KCAL_PER_KG

  // 記録していない日があるぶんの不確かさ（全部の日を記録していれば 0）
  const intakes = full.map(([, d]) => d.kcal)
  const avgIntake = mean(intakes)
  const variance = intakes.reduce((s, k) => s + (k - avgIntake) ** 2, 0) / (intakes.length - 1)
  const intakeError = Math.sqrt((variance / intakes.length) * (1 - intakes.length / DAYS))

  // 約95%の幅（1.96 + 3/df は t 分布の近似）
  const margin = Math.max(MIN_MARGIN, (1.96 + 3 / df) * Math.hypot(weightError, intakeError))
  if (margin > MAX_MARGIN) return light ? null : { kind: 'noisy' }

  const actual = avgIntake - slope * KCAL_PER_KG
  const base = bmr(profile, my)
  // 寝ているだけで使う量より少ない・ふつうの生活ではありえないほど多い
  if (actual < base || actual > base * 2.6) return light ? null : { kind: 'mismatch' }

  const burned = mean(Array.from({ length: DAYS }, (_, i) => burnedOn(addDays(start, i), input)))
  const formula = Math.round(tdee(profile, my) + burned)
  const low = round50(actual - margin, Math.floor)
  const high = round50(actual + margin, Math.ceil)
  const verdict = formula < low ? 'more' : formula > high ? 'less' : 'same'
  if (light && verdict !== 'more') return null

  // ホームの目標と同じ体重（いちばん新しい記録）で計算する
  const latest = input.weights.reduce((a, b) => (b.date >= a.date ? b : a)).weightKg
  const target = targetCalories(profile, latest)
  const underTarget = avgIntake < target - 100
  // 週に体重の1%より速く減っている
  const tooFast = -slope * 7 > my * 0.01
  // 標準体重より軽くなると、減らした分は使われていない（targetCalories と同じ）
  const saved = profile.targetAdjust?.kcal ?? 0
  const now = saved < 0 && latest < idealWeight(profile.heightCm) ? 0 : saved
  const current = formula + now
  const fit = current > high ? 'high' : current < low ? 'low' : 'ok'
  // 目標のほうが多すぎるかもしれない人には、減り方が速いか、下限より少ないときだけ伝える。
  // 標準体重より軽い人には、目標を増やしていても伝える（食べる量が足りずに痩せているかもしれない）
  const thin = latest < idealWeight(profile.heightCm) && verdict !== 'less'
  const eatMore = underTarget && (fit !== 'high' || thin || tooFast || avgIntake < intakeFloor(profile))
  // 体重を保つ目標への切り替えをすすめている人（D-041）には、「いまの目標のまま」とも「減らす」とも言わない
  const offer = goalOffer(profile, input.weights, date)
  const reassure = !offer && !underTarget && !tooFast && bmi(profile.targetWeightKg, profile.heightCm) >= 18.5

  const lead = new Set(input.meals.filter((m) => m.date < start && m.date >= addDays(start, -LEAD_DAYS)).map((m) => m.date))

  /** 目標をどれだけ直すか。迷うときは提案しない */
  const propose = (): TargetProposal | null => {
    if (fit === 'ok') return null
    // 目標まで食べていない人には、目標を動かす前に「目標まで食べる」が先
    if (underTarget || lead.size < MIN_LEAD) return null
    const gap = (low + high) / 2 - current
    const since = profile.targetAdjust ? daysBetween(profile.targetAdjust.date, date) : ADJUST_WAIT_DAYS
    // 減らした目標を増やすほうへ直すときは待たない
    if (since >= 0 && since < ADJUST_WAIT_DAYS && !(saved < 0 && gap > 0)) return null
    if (gap < 0) {
      // 目標より多く食べているなら、減らす前にいまの目標に近づけるのが先
      if (avgIntake > target + burned + 100) return null
      if (offer || tooFast || latest <= profile.targetWeightKg || latest < idealWeight(profile.heightCm)) return null
      if (bmi(profile.targetWeightKg, profile.heightCm) < 18.5) return null
      // ヘルスケアの活動量は、活動レベルと二重に数えていて「少なめ」に出やすい（D-029 の残り）
      if (input.useActiveEnergy) return null
    }
    // いまの目標が下限で止まっている人は、計算上の値が下限に届くまでの分は目標が動かない。その分は1回の上限に数えない
    const hidden = Math.max(0, target - (tdee(profile, latest) - (profile.weeklyLossKg * KCAL_PER_KG) / 7 + now))
    const step = Math.trunc(Math.min(STEP_UP + hidden, Math.max(-STEP_DOWN, gap)) / 10) * 10
    const kcal = Math.min(ADJUST_MAX, Math.max(ADJUST_MIN, now + step))
    const adjust = { kcal, date, activeEnergy: input.useActiveEnergy }
    const to = targetCalories({ ...profile, targetAdjust: adjust }, latest)
    // 下限や基礎代謝で止まって、ほとんど変わらない・逆に動くとき
    if ((to - target) * Math.sign(gap) < MIN_STEP) return null
    return { from: target, to, adjust }
  }

  return {
    kind: 'ok',
    low,
    high,
    formula,
    verdict,
    fit,
    underTarget,
    eatMore,
    reassure,
    mealDays: full.length,
    avgIntake: Math.round(avgIntake),
    weightChange: slope * DAYS,
    proposal: propose(),
  }
}

type Ok = Extract<Expenditure, { kind: 'ok' }>

const verdictText: Record<Ok['verdict'], string> = {
  same: '設定からの計算と、ほぼ合っています。',
  more: '設定からの計算より多く使っています。',
  less: '設定からの計算より少なめです。',
}

/**
 * 見積もりの下に出す文。目標を直す提案と食い違わないよう、「大丈夫」はいまの目標（直した分を含む）で決め、提案があるときは言わない。
 * 減らす提案の前には、必ず見直すことを書く。食べる量を減らすほうには、すすめない
 */
export function estimateText(d: Ok): string {
  const lower = d.proposal != null && d.proposal.to < d.proposal.from
  let text = verdictText[d.verdict]
  if (d.proposal && d.fit === 'high' && d.verdict !== 'less') text += 'いまの目標は、この見積もりに対して多めです。'
  if (d.proposal && d.fit === 'low' && d.verdict !== 'more') text += 'いまの目標は、この見積もりに対して少なめです。'
  if (lower || (d.verdict === 'less' && !d.proposal)) text += '飲み物や間食の書き忘れと、設定の「活動レベル」を見直してみましょう。'
  if (d.proposal) return text
  if (d.eatMore) return text + '食べた量は、1日の目標より少なめです。目標までは食べて大丈夫です。'
  if (!d.reassure || d.verdict === 'less' || d.fit === 'high') return text
  return text + (d.fit === 'ok' ? 'いまの目標のまま続けて大丈夫です。' : '目標より減らさなくても大丈夫です。')
}

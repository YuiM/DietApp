import type { Profile, WeightEntry } from './types'
import { bmi, idealWeight, targetCalories } from './calc'
import { daysBetween } from './review'
import { today } from './storage'

/**
 * 目標体重に届いたあとの案内（D-041）。
 * 減量ペースの分を引いた目標のまま続けると、目標より軽くなっていくので、「体重を保つ目標」への切り替えをすすめる。
 * ここでは判定と文だけで、設定は本人が押したときだけ変わる
 */

/** 低体重の線（18歳以上） */
const THIN_BMI = 18.5
/** これより前の記録は、いまの体重とみなさない */
const FRESH_DAYS = 28
/** 日々の上下で早合点しないよう、いちばん新しい何日分かの平均で見る */
const RECENT = 3
/** 「保てている」とみなす幅。成人の体重維持の定義は 3% 未満の変化（Stevens 2006、https://www.nature.com/articles/0803175 ） */
const KEEP_RANGE = 0.03
/** 記録がまばらだと、平均に何週間も前の軽い日が入る。いちばん新しい体重も、線からこの割合の中にいるときだけ「届いた」とみなす */
const NOW_RANGE = 0.01

export interface GoalOffer {
  /**
   * reached＝減らしてきて目標体重に届いた／already＝はじめから目標体重より軽い（目標が古い・入れ違い）／
   * thin＝目標に関係なく低体重の範囲に入った
   */
  kind: 'reached' | 'already' | 'thin'
  /** いまの目標と、体重を保つ目標 (kcal) */
  from: number
  to: number
  /** 「もう少し減らしたいときは」と目標体重の見直しを案内してよいか（標準体重より軽い人・18歳未満には案内しない） */
  canGoOn: boolean
}

const isThin = (p: Profile, kg: number) => p.age >= 18 && bmi(kg, p.heightCm) < THIN_BMI

/** 減量ペースのままの人に、体重を保つ目標への切り替えをすすめるか。すすめないときは null */
export function goalOffer(p: Profile, weights: WeightEntry[], date = today()): GoalOffer | null {
  if (!(p.weeklyLossKg > 0)) return null
  const byDay = new Map<string, number[]>()
  for (const w of weights) if (w.date <= date) byDay.set(w.date, [...(byDay.get(w.date) ?? []), w.weightKg])
  const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length
  const days = [...byDay].sort(([a], [b]) => b.localeCompare(a)).map(([d, kgs]) => ({ d, kg: mean(kgs) }))
  const recent = days.filter(({ d }) => daysBetween(d, date) < FRESH_DAYS).slice(0, RECENT).map(({ kg }) => kg)
  if (recent.length === 0) return null
  // 計算の誤差で、ちょうど目標の人が外れないようにする
  const kg = Math.round(mean(recent) * 100) / 100
  const under = (v: number) => v <= p.targetWeightKg
  const latest = days[0].kg
  const near = latest <= p.targetWeightKg * (1 + NOW_RANGE)

  const kind = isThin(p, kg) && isThin(p, latest / (1 + NOW_RANGE))
    ? 'thin'
    : days.every((x) => under(x.kg))
      ? 'already'
      : recent.length >= RECENT ? (under(kg) && near ? 'reached' : null) : recent.length === 2 && recent.every(under) ? 'reached' : null
  if (!kind) return null

  const from = targetCalories(p, latest)
  const to = targetCalories({ ...p, weeklyLossKg: 0 }, latest)
  // 下限で止まっていて、切り替えても目標が変わらない
  if (to <= from) return null
  return { kind, from, to, canGoOn: kind === 'reached' && p.age >= 18 && kg > idealWeight(p.heightCm) }
}

/** 体重を保つ設定の人が、目標体重の近く（±3%）にいるか */
export const isKeeping = (p: Profile, kg: number) =>
  p.weeklyLossKg === 0 && Math.abs(kg - p.targetWeightKg) <= p.targetWeightKg * KEEP_RANGE

/** 体重を保つ設定の人の、体重カードの1行。kg＝ならした体重、latest＝いちばん新しい体重（ならした値は遅れて動くので、低体重かは両方で見る） */
export function keepText(p: Profile, kg: number, latest = kg): string {
  const diff = kg - p.targetWeightKg
  if (isThin(p, Math.min(kg, latest))) return '低体重の範囲（BMI 18.5 未満）です。1日の目標までしっかり食べましょう。体調が気になるときは、医師に相談してください'
  if (isKeeping(p, kg)) return `👍 目標体重の近く（±${(p.targetWeightKg * KEEP_RANGE).toFixed(1)} kg）を保てています`
  if (diff < 0) return `目標体重より ${(-diff).toFixed(1)} kg 軽くなっています。1日の目標までは食べて大丈夫です`
  const over = `体重を保つ設定です（目標体重より ${diff.toFixed(1)} kg 多め）。`
  if (p.age < 18) return over
  return over + (kg <= idealWeight(p.heightCm) ? '標準体重より軽いので、減らさなくても大丈夫です' : '減らしたいときは、設定の「減量ペース」で選べます')
}

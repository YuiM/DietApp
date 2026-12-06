import type { WeightEntry } from './types'

const DAY = 24 * 60 * 60 * 1000
const toTime = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).getTime()
}

export interface TrendPoint {
  date: string
  trend: number
}

/**
 * 指数移動平均による体重トレンド。日々の水分などによる上下をならす。
 * 記録の間隔が空いた場合は、その日数分だけ重みを強める。
 */
export function weightTrend(weights: WeightEntry[], alpha = 0.1): TrendPoint[] {
  const out: TrendPoint[] = []
  let trend: number | null = null
  let prevTime = 0
  for (const w of weights) {
    const t = toTime(w.date)
    if (trend === null) {
      trend = w.weightKg
    } else {
      const days = Math.max(1, Math.round((t - prevTime) / DAY))
      const a = 1 - Math.pow(1 - alpha, days)
      trend = trend + a * (w.weightKg - trend)
    }
    prevTime = t
    out.push({ date: w.date, trend: Math.round(trend * 100) / 100 })
  }
  return out
}

export interface Forecast {
  trend: number
  /** 1週間あたりの変化量 (kg)。減量中はマイナス */
  weeklyChange: number
  /** 目標到達予定日 (YYYY-MM-DD)。到達見込みがなければ null */
  goalDate: string | null
  reached: boolean
}

/** 直近28日間のトレンドの傾きから目標到達日を予測する */
export function forecast(weights: WeightEntry[], targetKg: number): Forecast | null {
  const points = weightTrend(weights)
  if (points.length < 4) return null
  const last = points[points.length - 1]
  const lastTime = toTime(last.date)
  const recent = points.filter((p) => lastTime - toTime(p.date) <= 28 * DAY)
  const span = (lastTime - toTime(recent[0].date)) / DAY
  if (recent.length < 4 || span < 7) return null

  // 最小二乗法で傾き (kg/日) を求める
  const xs = recent.map((p) => (toTime(p.date) - lastTime) / DAY)
  const ys = recent.map((p) => p.trend)
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length
  const my = ys.reduce((a, b) => a + b, 0) / ys.length
  let num = 0
  let den = 0
  for (let i = 0; i < xs.length; i++) {
    num += (xs[i] - mx) * (ys[i] - my)
    den += (xs[i] - mx) ** 2
  }
  const slope = den === 0 ? 0 : num / den

  const reached = last.trend <= targetKg
  let goalDate: string | null = null
  if (!reached && slope < -0.005) {
    const days = Math.ceil((last.trend - targetKg) / -slope)
    if (days <= 3 * 365) {
      const d = new Date(lastTime + days * DAY)
      goalDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    }
  }
  return { trend: last.trend, weeklyChange: slope * 7, goalDate, reached }
}

import type { WeightEntry } from '../types'
import { formatDate } from '../storage'
import { weightTrend } from '../trend'

interface Props {
  weights: WeightEntry[] // 日付昇順
  targetWeight?: number
  height?: number
}

export default function WeightChart({ weights, targetWeight, height = 200 }: Props) {
  if (weights.length === 0) {
    return <p className="muted center">体重を記録するとグラフが表示されます</p>
  }

  const W = 340
  const H = height
  const pad = { top: 16, right: 12, bottom: 24, left: 36 }
  const trend = weights.length >= 3 ? weightTrend(weights) : []
  const values = weights.map((w) => w.weightKg)
  if (targetWeight) values.push(targetWeight)
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  // 目盛りがきりのいい数字になるよう間隔を選ぶ
  const step = [0.5, 1, 2, 5, 10, 20].find((st) => (hi - lo + st) / st <= 5) ?? 50
  let min = Math.floor((lo - step * 0.25) / step) * step
  let max = Math.ceil((hi + step * 0.25) / step) * step
  if (max - min < step * 2) max = min + step * 2

  const t0 = new Date(weights[0].date).getTime()
  const t1 = new Date(weights[weights.length - 1].date).getTime()
  const span = Math.max(t1 - t0, 1)
  const x = (date: string) =>
    weights.length === 1
      ? (pad.left + W - pad.right) / 2
      : pad.left + ((new Date(date).getTime() - t0) / span) * (W - pad.left - pad.right)
  const y = (v: number) =>
    pad.top + ((max - v) / (max - min)) * (H - pad.top - pad.bottom)

  const path = weights
    .map((w, i) => `${i === 0 ? 'M' : 'L'}${x(w.date).toFixed(1)},${y(w.weightKg).toFixed(1)}`)
    .join(' ')

  const yTicks: number[] = []
  for (let v = min; v <= max + 1e-9; v += step) yTicks.push(Math.round(v * 10) / 10)
  const trendPath = trend
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.date).toFixed(1)},${y(p.trend).toFixed(1)}`)
    .join(' ')
  const xLabels =
    weights.length <= 1
      ? weights
      : [weights[0], weights[Math.floor((weights.length - 1) / 2)], weights[weights.length - 1]]

  return (
    <>
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="体重の推移">
      {yTicks.map((v) => (
        <g key={v}>
          <line x1={pad.left} x2={W - pad.right} y1={y(v)} y2={y(v)} className="grid" />
          <text x={pad.left - 6} y={y(v) + 4} textAnchor="end" className="axis">
            {step < 1 ? v.toFixed(1) : v.toFixed(0)}
          </text>
        </g>
      ))}
      {xLabels.map((w, i) => (
        <text
          key={w.id + i}
          x={x(w.date)}
          y={H - 6}
          textAnchor={weights.length === 1 ? 'middle' : i === 0 ? 'start' : i === xLabels.length - 1 ? 'end' : 'middle'}
          className="axis"
        >
          {formatDate(w.date)}
        </text>
      ))}
      {targetWeight && (
        <g>
          <line
            x1={pad.left}
            x2={W - pad.right}
            y1={y(targetWeight)}
            y2={y(targetWeight)}
            className="target"
          />
          <text x={W - pad.right} y={y(targetWeight) - 4} textAnchor="end" className="target-label">
            目標 {targetWeight}kg
          </text>
        </g>
      )}
      <path d={path} className={trend.length ? 'line raw' : 'line'} />
      {trendPath && <path d={trendPath} className="trend-line" />}
      {weights.map((w) => (
        <circle key={w.id} cx={x(w.date)} cy={y(w.weightKg)} r={3} className="dot">
          <title>{`${formatDate(w.date)}: ${w.weightKg}kg`}</title>
        </circle>
      ))}
    </svg>
    {trend.length > 0 && (
      <p className="legend">
        <span className="swatch raw" /> 実測 <span className="swatch trend" /> トレンド（日々の変動をならした値）
      </p>
    )}
    </>
  )
}

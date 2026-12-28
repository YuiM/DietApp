import type { Expenditure } from '../expenditure'
import { MIN_MEAL_DAYS, MIN_WEIGHTS } from '../expenditure'

const fmt = (n: number) => Math.round(n).toLocaleString('ja-JP')

type Ok = Extract<Expenditure, { kind: 'ok' }>

const verdictText: Record<Ok['verdict'], string> = {
  same: '設定からの計算と、ほぼ合っています。',
  more: '設定からの計算より多く使っています。',
  less: '設定からの計算より少なめです。飲み物や間食の書き忘れと、設定の「活動レベル」を見直してみましょう。',
}

/** 結果のあとに足す一言。食べる量を減らすほうには、決してすすめない */
function advice({ verdict, underTarget, reassure }: Ok): string {
  if (underTarget) return '食べた量は、1日の目標より少なめです。目標までは食べて大丈夫です。'
  if (!reassure || verdict === 'less') return ''
  return verdict === 'same' ? 'いまの目標のまま続けて大丈夫です。' : '目標より減らさなくても大丈夫です。'
}

/** あとどれだけ記録すると見積もれるか（足りているものは書かない） */
const left = ({ mealDays, weights }: { mealDays: number; weights: number }) =>
  [
    mealDays < MIN_MEAL_DAYS && `食事を2食以上記録した日が ${MIN_MEAL_DAYS - mealDays}日分`,
    weights < MIN_WEIGHTS && `体重の記録が ${MIN_WEIGHTS - weights}日分`,
  ]
    .filter(Boolean)
    .join('と、')

/** 振り返りカードの「1日に使っているカロリー」（D-029 段階1）。見せるだけで、目標は変えない */
export default function ExpenditureCard({ data }: { data: Expenditure }) {
  return (
    <div className="burn" data-testid="expenditure">
      <h3>1日に使っているカロリー</h3>
      {data.kind === 'need' && (
        <p className="hint">
          {data.spread
            ? '記録が一部の週にかたよっています。このまま続けると、食事と体重の記録から見積もれます。'
            : `あと ${left(data)} ほどで、食事と体重の記録から見積もれます。`}
        </p>
      )}
      {data.kind === 'noisy' && (
        <p className="hint">体重の上下が大きく、まだ見積もれません。体重の入力まちがいがないか確かめて、記録を続けてみましょう。</p>
      )}
      {data.kind === 'mismatch' && (
        <p className="hint">記録した食事の量と体重の動きが合わず、見積もれません。食事の書き忘れや、体重の入力まちがいがないか見てみましょう。</p>
      )}
      {data.kind === 'ok' && <Estimate data={data} />}
    </div>
  )
}

function Estimate({ data: d }: { data: Ok }) {
  // 見積もりの幅と設定からの計算の両方が入る目盛り
  const pad = 150
  const from = Math.min(d.low, d.formula) - pad
  const size = Math.max(d.high, d.formula) + pad - from
  const pos = (v: number) => `${((v - from) / size) * 100}%`
  const perDay = Math.abs(d.weightChange / 28) * 7200
  const flat = Math.abs(d.weightChange) < 0.05
  const lost = d.weightChange < 0
  return (
    <>
      <p className="burn-range">
        {fmt(d.low)}〜{fmt(d.high)} <small>kcal（記録からの見積もり）</small>
      </p>
      <div className="burn-scale" aria-hidden="true">
        <span className="burn-band" style={{ left: pos(d.low), width: `${((d.high - d.low) / size) * 100}%` }} />
        <span className="burn-mark" style={{ left: pos(d.formula) }} />
      </div>
      <p className="burn-legend">
        <span aria-hidden="true" className="burn-key" />
        設定からの計算 {fmt(d.formula)} kcal
      </p>
      <p className="burn-text">{verdictText[d.verdict]}{advice(d)}</p>
      <details>
        <summary>計算のしかた</summary>
        <p className="hint">
          この4週間に食べた量は、1日平均 {fmt(d.avgIntake)} kcal（2食以上を記録した {d.mealDays}日分）。
          {flat
            ? '体重はほぼ変わっていないので、使った量も同じくらいです。'
            : `体重は4週間で約 ${Math.abs(d.weightChange).toFixed(1)} kg ${lost ? '減った' : '増えた'}ので、1日 ${fmt(perDay)} kcal を${lost ? '足して' : '引いて'}います（1kg＝7,200 kcal）。`}
          体重は水分でも動くため、幅をつけています。書き忘れがあると、実際より少なく出ます。
        </p>
        <p className="hint">「設定からの計算」は、年齢・身長・体重・活動レベルに、記録した運動を足したものです。この見積もりで目標カロリーが変わることはありません。</p>
      </details>
    </>
  )
}

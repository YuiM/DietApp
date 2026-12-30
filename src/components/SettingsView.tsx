import { useState } from 'react'
import type { Activity, Profile, Sex } from '../types'
import { activityLabel, bmi, bmiLabel, bmr, idealWeight, targetCalories, tdee } from '../calc'
import { formatDate } from '../storage'

interface Props {
  profile: Profile | null
  currentWeight: number | null
  onSave: (p: Profile) => void
  /** 記録に合わせて直した目標を、設定からの計算に戻す（D-029 段階2） */
  onResetTarget: () => void
}

export default function SettingsView({ profile, currentWeight, onSave, onResetTarget }: Props) {
  const [sex, setSex] = useState<Sex>(profile?.sex ?? 'female')
  const [age, setAge] = useState(String(profile?.age ?? ''))
  const [height, setHeight] = useState(String(profile?.heightCm ?? ''))
  const [target, setTarget] = useState(String(profile?.targetWeightKg ?? ''))
  const [activity, setActivity] = useState<Activity>(profile?.activity ?? 'low')
  const [weekly, setWeekly] = useState(String(profile?.weeklyLossKg ?? 0.5))
  const [saved, setSaved] = useState(false)

  // 活動レベル・性別・身長を直したら、ずれの元が変わるので、記録に合わせて直した分は外す
  const targetAdjust =
    profile && profile.sex === sex && profile.heightCm === Number(height) && profile.activity === activity ? profile.targetAdjust : undefined

  const draft: Profile | null =
    Number(age) > 0 && Number(height) > 0 && Number(target) > 0
      ? {
          sex,
          age: Number(age),
          heightCm: Number(height),
          targetWeightKg: Number(target),
          activity,
          weeklyLossKg: Number(weekly),
          ...(targetAdjust && { targetAdjust }),
        }
      : null

  /** 記録に合わせて直した分で、いま実際に変わっている量 */
  const adjusted =
    draft && currentWeight !== null
      ? targetCalories(draft, currentWeight) - targetCalories({ ...draft, targetAdjust: undefined }, currentWeight)
      : 0

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!draft) return
    onSave(draft)
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  return (
    <>
      {!profile && (
        <div className="card welcome">
          <h2>ようこそ 👋</h2>
          <p>プロフィールを入力すると、BMIや1日の目標カロリーを計算します。データはこの端末内にのみ保存されます。</p>
        </div>
      )}

      <form className="card form" onSubmit={submit}>
        <h2>プロフィール</h2>
        <div className="segmented">
          <button type="button" className={sex === 'female' ? 'active' : ''} onClick={() => setSex('female')}>女性</button>
          <button type="button" className={sex === 'male' ? 'active' : ''} onClick={() => setSex('male')}>男性</button>
        </div>
        <div className="fields">
          <label>
            年齢
            <input type="number" inputMode="numeric" min="10" max="120" value={age} onChange={(e) => setAge(e.target.value)} required />
          </label>
          <label>
            身長 (cm)
            <input type="number" inputMode="decimal" step="0.1" min="100" max="250" value={height} onChange={(e) => setHeight(e.target.value)} required />
          </label>
        </div>
        <label>
          目標体重 (kg)
          <input type="number" inputMode="decimal" step="0.1" min="20" max="400" value={target} onChange={(e) => setTarget(e.target.value)} required />
        </label>
        {Number(height) > 0 && (
          <p className="hint">標準体重 (BMI 22): {idealWeight(Number(height)).toFixed(1)} kg</p>
        )}
        {draft && draft.age >= 18 && bmi(draft.targetWeightKg, draft.heightCm) < 18.5 && (
          <p className="hint" role="note">この目標体重は、低体重の範囲（BMI 18.5 未満）です。{(18.5 * (draft.heightCm / 100) ** 2 + 0.05).toFixed(1)} kg 以上をおすすめします。</p>
        )}
        <label>
          活動レベル
          <select value={activity} onChange={(e) => setActivity(e.target.value as Activity)}>
            {(Object.keys(activityLabel) as Activity[]).map((a) => (
              <option key={a} value={a}>{activityLabel[a]}</option>
            ))}
          </select>
        </label>
        <label>
          減量ペース
          <select value={weekly} onChange={(e) => setWeekly(e.target.value)}>
            <option value="0">維持する</option>
            <option value="0.25">ゆっくり (週 0.25kg)</option>
            <option value="0.5">標準 (週 0.5kg)</option>
            <option value="0.75">しっかり (週 0.75kg)</option>
            <option value="1">ハード (週 1kg)</option>
          </select>
        </label>
        <button className="primary full" type="submit" disabled={!draft}>
          {saved ? '保存しました ✓' : profile ? '保存する' : 'はじめる'}
        </button>
      </form>

      {draft && currentWeight !== null && (
        <section className="card">
          <h2>あなたの数値 <span className="muted">(現在 {currentWeight}kg)</span></h2>
          <ul className="list">
            <li><span className="grow">BMI</span>{bmi(currentWeight, draft.heightCm).toFixed(1)}（{bmiLabel(bmi(currentWeight, draft.heightCm))}）</li>
            <li><span className="grow">基礎代謝</span>{Math.round(bmr(draft, currentWeight)).toLocaleString()} kcal</li>
            <li><span className="grow">消費カロリー (推定)</span>{Math.round(tdee(draft, currentWeight)).toLocaleString()} kcal</li>
            <li><span className="grow">目標摂取カロリー</span><strong>{targetCalories(draft, currentWeight).toLocaleString()} kcal</strong></li>
          </ul>
          {!!targetAdjust?.kcal && (
            <div data-testid="settings-adjust">
              <p className="hint">
                目標は、記録に合わせて{adjusted ? `1日 ${adjusted > 0 ? '+' : '−'}${Math.abs(adjusted)} kcal 変えています` : '変えていますが、いまの体重では使っていません'}（{formatDate(targetAdjust.date)} に変更）。
              </p>
              <button className="link burn-reset" type="button" onClick={onResetTarget}>目標を設定からの計算に戻す</button>
            </div>
          )}
          {!!profile?.targetAdjust?.kcal && !targetAdjust && (
            <p className="hint">この内容で保存すると、記録に合わせて変えた目標は、設定からの計算に戻ります。</p>
          )}
          <p className="hint">基礎代謝はMifflin-St Jeor式で計算しています。目安としてご利用ください。</p>
        </section>
      )}

    </>
  )
}

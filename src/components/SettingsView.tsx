import { useState } from 'react'
import type { Activity, Profile, Sex } from '../types'
import { activityLabel, bmi, bmiLabel, bmr, idealWeight, targetCalories, tdee } from '../calc'

interface Props {
  profile: Profile | null
  currentWeight: number | null
  onSave: (p: Profile) => void
  onReset: () => void
}

export default function SettingsView({ profile, currentWeight, onSave, onReset }: Props) {
  const [sex, setSex] = useState<Sex>(profile?.sex ?? 'female')
  const [age, setAge] = useState(String(profile?.age ?? ''))
  const [height, setHeight] = useState(String(profile?.heightCm ?? ''))
  const [target, setTarget] = useState(String(profile?.targetWeightKg ?? ''))
  const [activity, setActivity] = useState<Activity>(profile?.activity ?? 'low')
  const [weekly, setWeekly] = useState(String(profile?.weeklyLossKg ?? 0.5))
  const [saved, setSaved] = useState(false)

  const draft: Profile | null =
    Number(age) > 0 && Number(height) > 0 && Number(target) > 0
      ? {
          sex,
          age: Number(age),
          heightCm: Number(height),
          targetWeightKg: Number(target),
          activity,
          weeklyLossKg: Number(weekly),
        }
      : null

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
          <p>プロフィールを入力すると、BMIや1日の目標カロリーを計算します。データはこのブラウザ内にのみ保存されます。</p>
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
          <p className="hint">基礎代謝はMifflin-St Jeor式で計算しています。目安としてご利用ください。</p>
        </section>
      )}

      {profile && (
        <section className="card">
          <h2>データ</h2>
          <button
            className="danger full"
            onClick={() => {
              if (confirm('すべての記録とプロフィールを削除します。元に戻せません。よろしいですか？')) onReset()
            }}
          >
            すべてのデータを削除
          </button>
        </section>
      )}
    </>
  )
}

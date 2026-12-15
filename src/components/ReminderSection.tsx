import { useState } from 'react'
import type { ReminderSettings } from '../types'
import { applyReminders, ensurePermission, remindersSupported } from '../reminders'
import type { RecordState } from '../reminderPlan'

interface Props {
  settings: ReminderSettings
  setSettings: (s: ReminderSettings) => void
  record: RecordState
}

const rows: { key: keyof ReminderSettings; label: string }[] = [
  { key: 'weight', label: '⚖️ 体重の記録' },
  { key: 'meal', label: '🍚 食事の記録' },
]

export default function ReminderSection({ settings, setSettings, record }: Props) {
  const [message, setMessage] = useState<string | null>(null)

  const update = async (next: ReminderSettings) => {
    setMessage(null)
    const anyOn = next.weight.enabled || next.meal.enabled
    if (anyOn && !(await ensurePermission())) {
      setMessage('通知が許可されていません。「設定」アプリ → 通知 → ダイエット記録 で許可してください。')
      return
    }
    try {
      await applyReminders(next, record)
      setSettings(next)
    } catch (e) {
      setMessage(`通知を設定できませんでした: ${(e as Error).message}`)
    }
  }

  return (
    <section className="card">
      <h2>リマインダー</h2>
      {!remindersSupported() ? (
        <p className="hint">iPhoneアプリ版で、決まった時間に記録のお知らせを受け取れます（その日もう記録していれば鳴りません）。</p>
      ) : (
        <>
          {rows.map(({ key, label }) => (
            <div key={key} className="time-row">
              <label className="toggle grow">
                <input
                  type="checkbox"
                  checked={settings[key].enabled}
                  onChange={(e) => update({ ...settings, [key]: { ...settings[key], enabled: e.target.checked } })}
                />
                <span>{label}</span>
              </label>
              <input
                type="time"
                value={settings[key].time}
                onChange={(e) => e.target.value && update({ ...settings, [key]: { ...settings[key], time: e.target.value } })}
              />
            </div>
          ))}
          <p className="hint">指定した時刻に通知します。その日もう記録していれば鳴りません（体重は体重、食事は食事の記録で判断）。2週間アプリを開かないと止まります。</p>
        </>
      )}
      {message && <p className="notice">{message}</p>}
    </section>
  )
}

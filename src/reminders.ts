import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import type { ReminderSettings } from './types'

export const remindersSupported = () => Capacitor.isNativePlatform()

const IDS = { weight: 1, meal: 2 }

const messages = {
  weight: { title: '体重を記録しましょう ⚖️', body: '朝のうちに体重を測っておくと、変化がわかりやすくなります。' },
  meal: { title: '今日の食事を記録しましょう 🍚', body: 'まだ記録していない食事があれば入力しておきましょう。' },
}

export async function ensurePermission(): Promise<boolean> {
  let { display } = await LocalNotifications.checkPermissions()
  if (display === 'prompt' || display === 'prompt-with-rationale') {
    display = (await LocalNotifications.requestPermissions()).display
  }
  return display === 'granted'
}

/** 設定に合わせて毎日の通知を登録し直す */
export async function applyReminders(settings: ReminderSettings): Promise<void> {
  if (!remindersSupported()) return
  await LocalNotifications.cancel({ notifications: [{ id: IDS.weight }, { id: IDS.meal }] })
  const notifications = (Object.keys(IDS) as (keyof typeof IDS)[])
    .filter((k) => settings[k].enabled)
    .map((k) => {
      const [hour, minute] = settings[k].time.split(':').map(Number)
      return {
        id: IDS[k],
        ...messages[k],
        schedule: { on: { hour, minute }, allowWhileIdle: true },
      }
    })
  if (notifications.length > 0) await LocalNotifications.schedule({ notifications })
}

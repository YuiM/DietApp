import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import type { ReminderSettings } from './types'
import { allReminderIds, planReminders, type RecordState } from './reminderPlan'

export const remindersSupported = () => Capacitor.isNativePlatform()

export async function ensurePermission(): Promise<boolean> {
  let { display } = await LocalNotifications.checkPermissions()
  if (display === 'prompt' || display === 'prompt-with-rationale') {
    display = (await LocalNotifications.requestPermissions()).display
  }
  return display === 'granted'
}

/**
 * 設定と今日の記録に合わせて通知を予約し直す（D-012 段階2）。
 * 今日もう記録した種類は今日の分を鳴らさない。明日以降は1日ずつ予約しておく
 */
export async function applyReminders(settings: ReminderSettings, state: RecordState, now = new Date()): Promise<void> {
  if (!remindersSupported()) return
  await LocalNotifications.cancel({ notifications: allReminderIds().map((id) => ({ id })) })
  const notifications = planReminders(settings, state, now).map((r) => ({
    id: r.id,
    title: r.title,
    body: r.body,
    schedule: { at: r.at, allowWhileIdle: true },
  }))
  if (notifications.length > 0) await LocalNotifications.schedule({ notifications })
}

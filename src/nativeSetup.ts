import { Capacitor } from '@capacitor/core'
import { Keyboard } from '@capacitor/keyboard'

/**
 * iPhone アプリ起動時の設定。
 * Keyboard プラグインは既定でキーボード上の「^ v 完了」バーを隠すため、
 * 改行キーのない数字キーボード（体重・kcal）でキーボードを閉じられなくなる。バーを表示に戻す。
 */
export async function setupNative(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return
  try {
    await Keyboard.setAccessoryBarVisible({ isVisible: true })
  } catch {
    // プラグインが無い環境でも起動は続ける
  }
}

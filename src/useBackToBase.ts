import { useEffect, useRef } from 'react'

const KEY = 'dietTab'
const savedTab = (state: unknown): unknown => (state as Record<string, unknown> | null)?.[KEY]

/**
 * 「戻る」（Android のボタン・ジェスチャー、ブラウザの戻る）で、ページを閉じずに基本のタブへ戻す（D-034）。
 * 基本のタブ（ホーム。プロフィールの登録前は設定）以外にいる間だけ、履歴を1つ足しておく。
 * タブを何度替えても足すのは1つなので、「戻る」1回で基本のタブ、もう1回で今までどおりページを離れる。
 */
export function useBackToBase<T extends string>(tab: T, base: T, isTab: (v: unknown) => v is T, setTab: (tab: T) => void) {
  const latest = useRef({ tab, base, isTab, setTab })
  latest.current = { tab, base, isTab, setTab }
  // 足した履歴を自分で取り除いている途中（history.back() は少し遅れて終わる）
  const removing = useRef(false)

  useEffect(() => {
    if (removing.current) return // 終わったときに popstate の側で合わせる
    const saved = savedTab(history.state)
    if (tab !== base) {
      if (saved === undefined) history.pushState({ [KEY]: tab }, '')
      else if (saved !== tab) history.replaceState({ [KEY]: tab }, '')
    } else if (saved !== undefined) {
      removing.current = true
      history.back()
    }
  }, [tab, base])

  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const { tab, base, isTab, setTab } = latest.current
      if (removing.current) {
        removing.current = false
        // 取り除いている間に別のタブへ移っていたら、足し直す
        if (tab !== base) history.pushState({ [KEY]: tab }, '')
        return
      }
      const saved = savedTab(e.state)
      setTab(isTab(saved) ? saved : base) // 「進む」のときは、いたタブを開き直す
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
}

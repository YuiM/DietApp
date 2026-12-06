import { useEffect, useState } from 'react'
import type { HealthSettings } from '../types'
import { healthAvailable, isHealthPlatform } from '../health'

interface Props {
  settings: HealthSettings
  setSettings: (fn: (prev: HealthSettings) => HealthSettings) => void
  syncing: boolean
  message: string | null
  onConnect: () => void
  onSync: () => void
  onEnableWrite: () => Promise<void>
}

export default function HealthSection({ settings, setSettings, syncing, message, onConnect, onSync, onEnableWrite }: Props) {
  const [available, setAvailable] = useState<boolean | null>(null)

  useEffect(() => {
    healthAvailable().then(setAvailable)
  }, [])

  return (
    <section className="card">
      <h2>ヘルスケア連携</h2>
      {!isHealthPlatform() ? (
        <p className="hint">iPhoneアプリ版で利用できます。体重・体脂肪率・歩数・アクティブエネルギー・睡眠を自動で取り込みます。</p>
      ) : available === false ? (
        <p className="hint">この端末ではヘルスケアを利用できません。</p>
      ) : !settings.enabled ? (
        <>
          <p className="hint">ヘルスケアの体重・体脂肪率・歩数・アクティブエネルギー・睡眠を読み込みます。ヘルスケアへの書き込みは、連携後に設定でオンにした場合だけ行います。</p>
          <button className="primary full" onClick={onConnect} disabled={syncing}>
            {syncing ? '接続中…' : 'ヘルスケアと連携する'}
          </button>
        </>
      ) : (
        <>
          <label className="toggle">
            <input
              type="checkbox"
              checked={settings.useActiveEnergy}
              onChange={(e) => setSettings((s) => ({ ...s, useActiveEnergy: e.target.checked }))}
            />
            <span>
              消費カロリーにヘルスケアのアクティブエネルギーを使う
              <small className="muted">（オンの日は手入力の運動より優先。二重計上を防ぎます）</small>
            </span>
          </label>
          <label className="toggle">
            <input
              type="checkbox"
              checked={!!settings.writeWeights}
              onChange={async (e) => {
                const on = e.target.checked
                if (on) await onEnableWrite()
                setSettings((s) => ({ ...s, writeWeights: on }))
              }}
            />
            <span>
              アプリで記録した体重をヘルスケアにも書き込む
              <small className="muted">（アプリで削除してもヘルスケア側には残ります）</small>
            </span>
          </label>
          <button className="full" onClick={onSync} disabled={syncing}>
            {syncing ? '同期中…' : '今すぐ同期'}
          </button>
          {settings.lastSync && (
            <p className="hint">最終同期: {new Date(settings.lastSync).toLocaleString('ja-JP')}</p>
          )}
          <p className="hint">
            データが取り込まれない場合は「設定」アプリ → ヘルスケア → データアクセスとデバイス → ダイエット記録 で読み出しを許可してください。
          </p>
          <button className="link" onClick={() => setSettings((s) => ({ ...s, enabled: false }))}>
            連携をオフにする
          </button>
        </>
      )}
      {message && <p className="notice">{message}</p>}
    </section>
  )
}

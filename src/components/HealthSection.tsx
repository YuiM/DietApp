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
}

export default function HealthSection({ settings, setSettings, syncing, message, onConnect, onSync }: Props) {
  const [available, setAvailable] = useState<boolean | null>(null)

  useEffect(() => {
    healthAvailable().then(setAvailable)
  }, [])

  return (
    <section className="card">
      <h2>ヘルスケア連携</h2>
      {!isHealthPlatform() ? (
        <p className="hint">iPhoneアプリ版で利用できます。体重・歩数・アクティブエネルギーを自動で取り込みます。</p>
      ) : available === false ? (
        <p className="hint">この端末ではヘルスケアを利用できません。</p>
      ) : !settings.enabled ? (
        <>
          <p className="hint">ヘルスケアの体重・歩数・アクティブエネルギーを読み込みます。アプリからヘルスケアへは書き込みません。</p>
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

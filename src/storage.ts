import { useEffect, useState } from 'react'

let warned = false

export function useLocalStorage<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key)
      return raw ? (JSON.parse(raw) as T) : initial
    } catch {
      return initial
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch (e) {
      // 容量不足などで保存できないときに画面ごと落ちないようにし、一度だけ知らせる
      console.error(`保存に失敗しました (${key})`, e)
      if (!warned) {
        warned = true
        alert('データを保存できませんでした。端末の空き容量を確認し、バックアップを取ってください。')
      }
    }
  }, [key, value])

  return [value, setValue] as const
}

export const newId = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 8)

/** ローカル時刻での YYYY-MM-DD */
export function today(): string {
  return toISODate(new Date())
}

export function toISODate(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

export function formatDate(iso: string): string {
  const [, m, d] = iso.split('-')
  return `${Number(m)}/${Number(d)}`
}

/** YYYY-MM-DD に日数を足す（ローカル日付） */
export function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  return toISODate(new Date(y, m - 1, d + n))
}

/** 分を「7時間12分」の形に */
export function formatMinutes(min: number): string {
  const total = Math.round(min)
  const h = Math.floor(total / 60)
  const m = total % 60
  return h > 0 ? `${h}時間${m > 0 ? `${m}分` : ''}` : `${m}分`
}

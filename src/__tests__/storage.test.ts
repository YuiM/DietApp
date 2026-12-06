import { describe, expect, it } from 'vitest'
import { addDays, formatDate, formatMinutes, toISODate } from '../storage'

describe('storage の日付ユーティリティ', () => {
  it('月・年・うるう年をまたいで日付を足す', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
    expect(addDays('2026-12-06', -7)).toBe('2026-11-29')
  })

  it('ローカル日付で YYYY-MM-DD にする', () => {
    expect(toISODate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
  })

  it('表示用の書式', () => {
    expect(formatDate('2026-01-05')).toBe('1/5')
    expect(formatMinutes(410)).toBe('6時間50分')
    expect(formatMinutes(360)).toBe('6時間')
    expect(formatMinutes(45)).toBe('45分')
    expect(formatMinutes(119.6)).toBe('2時間')
  })
})

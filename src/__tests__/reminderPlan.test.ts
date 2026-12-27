import { describe, expect, it } from 'vitest'
import { REMINDER_DAYS, allReminderIds, planReminders, recordState } from '../reminderPlan'
import type { MealEntry, ReminderSettings, WeightEntry } from '../types'

const on: ReminderSettings = { weight: { enabled: true, time: '07:30' }, meal: { enabled: true, time: '20:00' } }
const morning = new Date(2026, 11, 15, 6, 0)
const meal = (date: string): MealEntry => ({ id: date, date, type: 'dinner', name: 'カレー', kcal: 700 })
const weight = (date: string): WeightEntry => ({ id: date, date, weightKg: 70 })

describe('recordState', () => {
  it('今日の体重・食事の有無と連続日数', () => {
    const s = recordState({ weights: [weight('2026-12-15')], meals: [meal('2026-12-14')], exercises: [] }, '2026-12-15')
    expect(s).toEqual({ date: '2026-12-15', weightToday: true, mealToday: false, recordedToday: true, streak: 2, restDates: [] })
  })
})

describe('planReminders（記録した日は鳴らない）', () => {
  it('まだ何も記録していない朝：今日から14日分を種類ごとに予約する', () => {
    const plan = planReminders(on, recordState({ weights: [], meals: [], exercises: [] }, '2026-12-15'), morning)
    expect(plan).toHaveLength(REMINDER_DAYS * 2)
    expect(plan[0].at).toEqual(new Date(2026, 11, 15, 7, 30))
    expect(plan.at(-1)!.at).toEqual(new Date(2026, 11, 28, 20, 0))
    expect(new Set(plan.map((p) => p.id)).size).toBe(plan.length)
  })

  it('今日もう体重を記録したら、今日の体重の通知だけ鳴らさない（食事・明日の分は残る）', () => {
    const plan = planReminders(on, recordState({ weights: [weight('2026-12-15')], meals: [], exercises: [] }, '2026-12-15'), morning)
    const days = (title: string) => plan.filter((p) => p.title.startsWith(title)).map((p) => p.at.getDate())
    expect(days('体重')[0]).toBe(16)
    expect(days('今日の食事')[0]).toBe(15)
  })

  it('今日もう食事を記録したら、今日の食事の通知は鳴らさない', () => {
    const plan = planReminders(on, recordState({ weights: [], meals: [meal('2026-12-15')], exercises: [] }, '2026-12-15'), morning)
    expect(plan.filter((p) => p.title.includes('食事') && p.at.getDate() === 15)).toHaveLength(0)
  })

  it('時刻を過ぎた今日の分は予約しない', () => {
    const plan = planReminders(on, recordState({ weights: [], meals: [], exercises: [] }, '2026-12-15'), new Date(2026, 11, 15, 12, 0))
    expect(plan.filter((p) => p.at.getDate() === 15).map((p) => p.title)).toEqual(['今日の食事を記録しましょう 🍚'])
  })

  it('オフの種類は予約しない', () => {
    const plan = planReminders({ ...on, weight: { ...on.weight, enabled: false } }, recordState({ weights: [], meals: [], exercises: [] }, '2026-12-15'), morning)
    expect(plan.every((p) => p.title.includes('食事'))).toBe(true)
  })

  it('連続記録中なら今日の分だけ「n日連続・今日でn+1日」と出す', () => {
    const s = recordState({ weights: [], meals: [meal('2026-12-13'), meal('2026-12-14')], exercises: [] }, '2026-12-15')
    const plan = planReminders(on, s, morning)
    expect(plan.find((p) => p.at.getDate() === 15)!.body).toContain('2日連続で記録中。今日も1つ記録すると3日')
    expect(plan.find((p) => p.at.getDate() === 16)!.body).not.toContain('連続')
  })

  it('今日もう何か記録していたら、連続日数を1日多く言わない（D-031）', () => {
    const days = [meal('2026-12-14'), meal('2026-12-15')]
    const s = recordState({ weights: [], meals: days, exercises: [] }, '2026-12-15')
    const body = planReminders(on, s, morning).find((p) => p.title.startsWith('体重') && p.at.getDate() === 15)!.body
    expect(body).toBe('🔥 今日の記録で2日連続です。体重も記録しておきましょう。')
    // 運動だけを記録した日の食事の通知も同じ
    const run = { id: 'x', date: '2026-12-15', name: '散歩', minutes: 30, kcal: 90 }
    const plan = planReminders(on, recordState({ weights: [], meals: [], exercises: [run] }, '2026-12-15'), morning)
    expect(plan.find((p) => p.title.includes('食事') && p.at.getDate() === 15)!.body).toBe('🔥 今日の記録で1日連続です。食事も記録しておきましょう。')
  })

  it('月をまたいでも日付が正しい', () => {
    const plan = planReminders(on, recordState({ weights: [], meals: [], exercises: [] }, '2026-12-25'), new Date(2026, 11, 25, 6))
    expect(plan.at(-1)!.at).toEqual(new Date(2027, 0, 7, 20, 0))
  })

  it('取り消す id に以前の毎日くり返し（1・2）と日ごとの分がすべて入る', () => {
    const ids = allReminderIds()
    expect(ids).toContain(1)
    expect(ids).toContain(2)
    const plan = planReminders(on, recordState({ weights: [], meals: [], exercises: [] }, '2026-12-15'), morning)
    expect(plan.every((p) => ids.includes(p.id))).toBe(true)
  })
})

describe('お休みの日（D-021）', () => {
  it('お休みの日は体重・食事とも鳴らさない（ほかの日は残る）', () => {
    const state = recordState({ weights: [], meals: [], exercises: [], restDays: ['2026-12-10', '2026-12-16'] }, '2026-12-15')
    expect(state.restDates).toEqual(['2026-12-16'])
    const plan = planReminders(on, state, morning)
    expect(plan).toHaveLength((REMINDER_DAYS - 1) * 2)
    expect(plan.some((p) => p.at.getDate() === 16)).toBe(false)
    expect(plan.some((p) => p.at.getDate() === 15)).toBe(true)
  })
})

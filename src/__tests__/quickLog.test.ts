import { describe, expect, it } from 'vitest'
import { loggedNames, loggedTypes, mealTypeAt, quickExercises, quickSuggestions } from '../quickLog'
import type { ExerciseEntry, MealEntry, MealType } from '../types'

let n = 0
const m = (date: string, type: MealType, name: string, kcal: number): MealEntry => ({ id: String(n++), date, type, name, kcal })

describe('mealTypeAt', () => {
  it('時刻で朝・昼・夕・間食を選ぶ', () => {
    expect([6, 9, 10, 14, 15, 20, 21, 23].map(mealTypeAt)).toEqual([
      'breakfast', 'breakfast', 'lunch', 'lunch', 'dinner', 'dinner', 'snack', 'snack',
    ])
  })
})

describe('quickSuggestions', () => {
  const today = '2026-12-08'

  it('前回の同じ食事（今日より前でいちばん新しい日）の組み合わせを出す', () => {
    const meals = [
      m('2026-12-05', 'breakfast', 'ごはん', 250),
      m('2026-12-07', 'breakfast', 'トースト', 200),
      m('2026-12-07', 'breakfast', 'コーヒー', 10),
      m('2026-12-07', 'lunch', 'うどん', 400),
      m(today, 'breakfast', 'バナナ', 90),
    ]
    const s = quickSuggestions(meals, 'breakfast', today)
    expect(s.lastSet).toEqual({ date: '2026-12-07', items: [{ name: 'トースト', kcal: 200 }, { name: 'コーヒー', kcal: 10 }], kcal: 210 })
  })

  it('前回が1品だけなら組み合わせは出さない（単品の候補と重なるため）', () => {
    const s = quickSuggestions([m('2026-12-07', 'dinner', 'カレー', 700)], 'dinner', today)
    expect(s.lastSet).toBeNull()
    expect(s.frequent).toEqual([{ name: 'カレー', kcal: 700 }])
  })

  it('よく食べるものは回数順、同数なら新しい順。kcal は最後に記録した値', () => {
    const meals = [
      m('2026-12-01', 'lunch', 'そば', 350),
      m('2026-12-03', 'lunch', 'そば', 380),
      m('2026-12-04', 'lunch', 'おにぎり', 180),
      m('2026-12-06', 'lunch', 'サラダ', 100),
      m('2026-12-06', 'dinner', 'そば', 999),
    ]
    expect(quickSuggestions(meals, 'lunch', today).frequent).toEqual([
      { name: 'そば', kcal: 380 },
      { name: 'サラダ', kcal: 100 },
      { name: 'おにぎり', kcal: 180 },
    ])
  })

  it('30日より前の記録と、未来の日付は数えない。件数は limit まで', () => {
    const meals = [
      m('2026-11-01', 'snack', '古いおやつ', 300),
      m('2026-12-09', 'snack', '明日のおやつ', 100),
      ...['a', 'b', 'c', 'd', 'e'].map((x) => m('2026-12-07', 'snack', x, 50)),
    ]
    const f = quickSuggestions(meals, 'snack', today).frequent.map((i) => i.name)
    expect(f).toHaveLength(4)
    expect(f).not.toContain('古いおやつ')
    expect(f).not.toContain('明日のおやつ')
  })

  it('記録がなければ何も出さない', () => {
    expect(quickSuggestions([], 'breakfast', today)).toEqual({ lastSet: null, frequent: [] })
  })
})

describe('loggedTypes', () => {
  it('その日に記録した食事の区分', () => {
    const meals = [m('2026-12-08', 'breakfast', 'a', 1), m('2026-12-08', 'snack', 'b', 1), m('2026-12-07', 'lunch', 'c', 1)]
    expect([...loggedTypes(meals, '2026-12-08')].sort()).toEqual(['breakfast', 'snack'])
  })
})

describe('loggedNames', () => {
  it('その日・その区分で記録済みの名前だけ', () => {
    const meals = [m('2026-12-08', 'lunch', 'そば', 1), m('2026-12-08', 'dinner', 'カレー', 1), m('2026-12-07', 'lunch', 'うどん', 1)]
    expect([...loggedNames(meals, 'lunch', '2026-12-08')]).toEqual(['そば'])
  })
})

describe('quickExercises', () => {
  const today = '2026-12-08'
  const x = (date: string, name: string, minutes: number, kcal: number): ExerciseEntry => ({ id: String(n++), date, name, minutes, kcal })

  it('回数順・同数なら新しい順。時間と kcal は最後に記録した値', () => {
    const list = [
      x('2026-12-01', 'ウォーキング', 20, 80),
      x('2026-12-05', 'ウォーキング', 30, 120),
      x('2026-12-06', '筋トレ', 15, 60),
      x('2026-12-07', 'ヨガ', 40, 100),
    ]
    expect(quickExercises(list, today)).toEqual([
      { name: 'ウォーキング', minutes: 30, kcal: 120 },
      { name: 'ヨガ', minutes: 40, kcal: 100 },
    ])
  })

  it('30日より前・未来の記録は数えない。今日の分は数える', () => {
    const list = [x('2026-11-01', '古い', 10, 10), x('2026-12-09', '明日', 10, 10), x(today, 'ジョギング', 20, 200)]
    expect(quickExercises(list, today, 5).map((e) => e.name)).toEqual(['ジョギング'])
  })

  it('記録がなければ空', () => {
    expect(quickExercises([], today)).toEqual([])
  })
})

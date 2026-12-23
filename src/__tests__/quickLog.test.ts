import { describe, expect, it } from 'vitest'
import { ALLOWANCE_MIN_DAYS, mealAllowance, overAllowance, fitSuggestion, type MealAllowance, emptyPrefs, hideItem, loggedNames, PIN_LIMIT, togglePin, unhideAll, loggedTypes, mealTypeAt, quickExercises, quickSuggestions, rankPresets, suggestedMealType } from '../quickLog'
import type { ExerciseEntry, MealEntry, MealPreset, MealType } from '../types'

let n = 0
const m = (date: string, type: MealType, name: string, kcal: number): MealEntry => ({ id: String(n++), date, type, name, kcal })

describe('mealTypeAt', () => {
  it('時刻で朝・昼・夕・間食を選ぶ', () => {
    expect([6, 9, 10, 14, 15, 20, 21, 23].map(mealTypeAt)).toEqual([
      'breakfast', 'breakfast', 'lunch', 'lunch', 'dinner', 'dinner', 'snack', 'snack',
    ])
  })

  it('深夜（0〜3時）は朝食ではなく間食', () => {
    expect([0, 3, 4].map(mealTypeAt)).toEqual(['snack', 'snack', 'breakfast'])
  })
})

describe('suggestedMealType（少し遅れた食事の猶予）', () => {
  const none = new Set<MealType>()
  it('21時以降でも、夕食がまだなら夕食。記録済みなら間食', () => {
    expect(suggestedMealType(22, none)).toBe('dinner')
    expect(suggestedMealType(23, new Set<MealType>(['dinner']))).toBe('snack')
  })
  it('15時台は昼食がまだなら昼食、16時からは夕食', () => {
    expect(suggestedMealType(15, none)).toBe('lunch')
    expect(suggestedMealType(15, new Set<MealType>(['lunch']))).toBe('dinner')
    expect(suggestedMealType(16, none)).toBe('dinner')
  })
  it('朝食は抜く人が多いので猶予なし。深夜は間食のまま', () => {
    expect(suggestedMealType(10, none)).toBe('lunch')
    expect(suggestedMealType(1, none)).toBe('snack')
  })
})

describe('rankPresets（セットを区分ごとに出し分ける）', () => {
  const today = '2026-12-10'
  const morning = { id: 'a', items: [{ name: 'パン' }, { name: '牛乳' }] }
  const night = { id: 'b', items: [{ name: 'ビール' }, { name: '枝豆' }] }
  const fresh = { id: 'c', items: [{ name: '新しいもの' }] }
  const meals = [
    m('2026-12-09', 'breakfast', 'パン', 200),
    m('2026-12-08', 'breakfast', '牛乳', 130),
    m('2026-12-09', 'dinner', 'ビール', 140),
    m('2026-10-01', 'dinner', 'パン', 200), // 30日より前は数えない
  ]
  it('この区分でよく食べるセットが先。ほかの区分のセットは後ろ、未使用は登録順で間', () => {
    const ids = (t: MealType) => rankPresets([morning, night, fresh], meals, t, today).map((p) => p.id)
    expect(ids('breakfast')).toEqual(['a', 'c', 'b'])
    expect(ids('dinner')).toEqual(['b', 'c', 'a'])
    expect(ids('lunch')).toEqual(['c', 'b', 'a'])
  })
  it('記録がなければ登録順', () => {
    expect(rankPresets([morning, night, fresh], [], 'lunch', today).map((p) => p.id)).toEqual(['a', 'b', 'c'])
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

describe('ピン留めと候補から外す（D-007 第4段階）', () => {
  const day = '2026-12-12'
  const meals = [
    m('2026-12-10', 'dinner', 'カレー', 700),
    m('2026-12-11', 'dinner', 'カレー', 720),
    m('2026-12-11', 'dinner', 'ホテルのディナー', 1500),
    m('2026-12-09', 'dinner', 'サラダ', 100),
  ]

  it('ピン留めは回数が少なくても先頭に出て、30日を過ぎても残る。kcal は最後に記録した値', () => {
    let prefs = togglePin(emptyPrefs(), 'dinner', { name: 'サラダ', kcal: 100 })
    prefs = togglePin(prefs, 'dinner', { name: '湯豆腐', kcal: 150 }) // 記録が残っていない
    const { frequent } = quickSuggestions(meals, 'dinner', day, 4, prefs)
    expect(frequent.map((i) => [i.name, i.kcal, !!i.pinned])).toEqual([
      ['サラダ', 100, true],
      ['湯豆腐', 150, true],
      ['カレー', 720, false],
      ['ホテルのディナー', 1500, false],
    ])
    // 別の区分には影響しない
    expect(quickSuggestions(meals, 'lunch', day, 4, prefs).frequent).toEqual([])
  })

  it('もう一度押すとピン留めをやめる。上限を超えると古いピンから外れる', () => {
    const one = togglePin(emptyPrefs(), 'dinner', { name: 'サラダ', kcal: 100 })
    expect(togglePin(one, 'dinner', { name: 'サラダ', kcal: 100 }).pinned.dinner).toEqual([])
    let many = emptyPrefs()
    for (let i = 0; i <= PIN_LIMIT; i++) many = togglePin(many, 'dinner', { name: `品${i}`, kcal: i })
    expect(many.pinned.dinner?.map((p) => p.name)).toEqual(['品1', '品2', '品3', '品4'])
  })

  it('外した候補は出さず、記録は消えない。戻すと出る。ピン留めすると外した状態は解ける', () => {
    const hidden = hideItem(emptyPrefs(), 'dinner', 'ホテルのディナー')
    expect(quickSuggestions(meals, 'dinner', day, 4, hidden).frequent.map((i) => i.name)).toEqual(['カレー', 'サラダ'])
    expect(unhideAll(hidden, 'dinner').hidden.dinner).toEqual([])
    const pinned = togglePin(hidden, 'dinner', { name: 'ホテルのディナー', kcal: 1500 })
    expect(pinned.hidden.dinner).toEqual([])
    // ピン留めしたものを外すとピンも外れる
    expect(hideItem(pinned, 'dinner', 'ホテルのディナー').pinned.dinner).toEqual([])
  })

  it('保存された値が壊れていても落ちない', () => {
    const broken = {} as ReturnType<typeof emptyPrefs>
    expect(quickSuggestions(meals, 'dinner', day, 4, broken).frequent).toHaveLength(3)
  })
})

describe('mealAllowance（この食事の目安、D-018）', () => {
  const today = '2026-12-17'
  // 直近の5日：夕食 700・間食 200 を毎日、昼食は5日のうち3日だけ 600
  const history: MealEntry[] = []
  for (let d = 12; d <= 16; d++) {
    history.push(m(`2026-12-${d}`, 'dinner', '定食', 700), m(`2026-12-${d}`, 'snack', 'チョコ', 200))
    if (d % 2 === 0) history.push(m(`2026-12-${d}`, 'lunch', 'パスタ', 600))
  }

  it('今日の残りから、このあとの食事のふだんの量（抜く日も含めた平均）を取っておく', () => {
    const a = mealAllowance(history, 'lunch', today, 1500, 1800)
    expect(a.personal).toBe(true)
    expect(a.reserve).toEqual([
      { type: 'dinner', kcal: 700 },
      { type: 'snack', kcal: 200 },
    ])
    expect(a.kcal).toBe(600)
  })

  it('今日もう記録した後の区分は取っておかない。間食は最後なので何も引かない', () => {
    const meals = [...history, m(today, 'snack', 'チョコ', 200)]
    expect(mealAllowance(meals, 'dinner', today, 800, 1800).kcal).toBe(800)
    expect(mealAllowance(history, 'snack', today, 300, 1800)).toMatchObject({ kcal: 300, reserve: [] })
  })

  it('抜く日が多い区分は小さく見積もる（昼食は5日のうち3日 → 1日 360）', () => {
    expect(mealAllowance(history, 'breakfast', today, 2000, 1800).reserve[0]).toEqual({ type: 'lunch', kcal: 360 })
  })

  it(`記録した日が${ALLOWANCE_MIN_DAYS}日未満なら、目標の配分（夕30%・間食10%）で取っておく`, () => {
    const a = mealAllowance([m('2026-12-16', 'dinner', '定食', 700)], 'lunch', today, 1500, 1800)
    expect(a.personal).toBe(false)
    expect(a.reserve).toEqual([
      { type: 'dinner', kcal: 540 },
      { type: 'snack', kcal: 180 },
    ])
    expect(a.kcal).toBe(780)
  })

  it('15日より前の記録・今日の記録はふだんの量に数えない', () => {
    const old = [m('2026-12-01', 'snack', 'ケーキ', 900), m('2026-12-02', 'snack', 'ケーキ', 900), m('2026-12-02', 'dinner', 'x', 1)]
    expect(mealAllowance([...history, ...old], 'dinner', today, 800, 1800).reserve).toEqual([{ type: 'snack', kcal: 200 }])
  })

  it('候補が目安を超える分。わずかな超え・目安がほとんど残っていないときは比べない', () => {
    const a = mealAllowance(history, 'dinner', today, 800, 1800) // 目安 600
    expect(overAllowance(750, a)).toBe(150)
    expect(overAllowance(600, a)).toBe(0)
    expect(overAllowance(640, a)).toBe(0) // 50 kcal 未満の超えは見積もりの誤差として印を付けない
    expect(overAllowance(750, mealAllowance(history, 'dinner', today, 250, 1800))).toBe(0)
    expect(overAllowance(750, null)).toBe(0)
  })
})

describe('fitSuggestion（目安に収まる候補、D-022）', () => {
  const today = '2026-12-23'
  const allow = (kcal: number): MealAllowance => ({ kcal, remaining: kcal, reserve: [], personal: true })
  const pick = (meals: MealEntry[], kcal = 600, presets: MealPreset[] = [], prefs = emptyPrefs()) =>
    fitSuggestion(meals, presets, 'dinner', today, allow(kcal), prefs)
  const fish = (date: string) => [m(date, 'dinner', '焼き魚', 250), m(date, 'dinner', 'ごはん', 240)]
  const history = [
    m('2026-12-22', 'dinner', 'カツ丼', 900),
    ...fish('2026-12-18'),
    ...fish('2026-12-20'),
    m('2026-12-19', 'dinner', 'うどん', 580),
  ]

  it('一品ずつではなく、実際に食べた1食の組み合わせで選ぶ。食べた日数が多いものが先', () => {
    expect(pick(history)).toEqual({
      items: [{ name: '焼き魚', kcal: 250 }, { name: 'ごはん', kcal: 240 }],
      kcal: 490,
      count: 2,
    })
  })

  it('品の順番が違っても同じ組み合わせと数え、kcal は最後に食べた日の値', () => {
    const meals = [m('2026-12-20', 'dinner', 'ごはん', 200), m('2026-12-20', 'dinner', '焼き魚', 260), ...fish('2026-12-18')]
    expect(pick(meals)).toMatchObject({ kcal: 460, count: 2 })
  })

  it('日数が同じなら目安に近いもの。ちょうどは収まる、1 kcal でも超えたら出さない', () => {
    const meals = [m('2026-12-20', 'dinner', 'サラダ', 200), m('2026-12-19', 'dinner', 'うどん', 580)]
    expect(pick(meals, 580)?.items[0].name).toBe('うどん')
    expect(pick(meals, 579)?.items[0].name).toBe('サラダ')
  })

  it('目安がない・ほとんど残っていない・収まるものがない・軽すぎるものだけなら出さない', () => {
    expect(fitSuggestion(history, [], 'dinner', today, null)).toBeNull()
    expect(pick([m('2026-12-20', 'dinner', '豆腐', 80)], 99)).toBeNull()
    expect(pick([m('2026-12-22', 'dinner', 'カツ丼', 900)])).toBeNull()
    expect(pick([m('2026-12-22', 'dinner', 'コーヒー', 5)])).toBeNull()
  })

  it('ほかの区分・今日の記録・30日より前は数えない', () => {
    expect(
      pick([m('2026-12-22', 'lunch', 'そば', 400), m(today, 'dinner', '鍋', 400), m('2026-11-22', 'dinner', '丼', 400)]),
    ).toBeNull()
    expect(pick([m('2026-11-23', 'dinner', '丼', 400)])).not.toBeNull()
  })

  it('候補から外したものを含む組み合わせは出さない', () => {
    expect(pick(history, 600, [], hideItem(emptyPrefs(), 'dinner', 'ごはん'))?.items[0].name).toBe('うどん')
  })

  it('セットも候補に入る（同じ中身の記録はセットにまとめる）。朝にだけ食べているセットは夕食に出さない', () => {
    const set: MealPreset = { id: 'p', name: '魚定食', items: [{ name: '焼き魚', kcal: 250 }, { name: 'ごはん', kcal: 240 }] }
    expect(pick(history, 600, [set])).toMatchObject({ presetName: '魚定食', count: 2 })
    const morning: MealPreset = { id: 'q', name: '朝セット', items: [{ name: 'パン', kcal: 400 }] }
    expect(pick([m('2026-12-20', 'breakfast', 'パン', 400)], 600, [morning])).toBeNull()
    expect(pick([], 600, [morning])).toMatchObject({ presetName: '朝セット', count: 0 })
    expect(pick([], 600, [{ id: 'r', name: '空', items: [] }])).toBeNull()
  })
})

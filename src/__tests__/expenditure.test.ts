import { describe, expect, it } from 'vitest'
import { estimateExpenditure, estimateText } from '../expenditure'
import { bmr, idealWeight, intakeFloor, targetCalories, tdee } from '../calc'
import { addDays } from '../storage'
import type { MealEntry, Profile } from '../types'

const TODAY = '2026-12-28'
const profile: Profile = { sex: 'male', age: 45, heightCm: 172, targetWeightKg: 65, activity: 'low', weeklyLossKg: 0.5 }

interface Opt {
  /** 本当に使っているカロリー */
  burn: number
  /** 食べた量 */
  eat: number | ((i: number) => number)
  start?: number
  noise?: (i: number) => number
  /** 記録した日か（0＝28日前、27＝昨日） */
  ate?: (i: number) => boolean
  weighed?: (i: number) => boolean
}

/** 本当の消費を決めて、そのとおりに体重が動く人の記録を作る */
function person({ burn, eat, start = 75, noise = () => 0, ate = () => true, weighed = () => true }: Opt) {
  const meals: MealEntry[] = []
  const weights = []
  let kg = start
  for (let i = 0; i <= 28; i++) {
    const date = addDays(TODAY, i - 28)
    if (weighed(i)) weights.push({ id: `w${i}`, date, weightKg: Math.round((kg + noise(i)) * 10) / 10 })
    if (i === 28) break
    const kcal = typeof eat === 'number' ? eat : eat(i)
    if (ate(i)) {
      meals.push({ id: `l${i}`, date, type: 'lunch', name: '昼', kcal: kcal * 0.4 })
      meals.push({ id: `d${i}`, date, type: 'dinner', name: '夜', kcal: kcal * 0.6 })
    }
    kg += (kcal - burn) / 7200
  }
  return { profile, weights, meals, exercises: [], activity: {}, useActiveEnergy: false }
}
const formula = Math.round(tdee(profile, 75)) // 約 1,927
const ok = (r: ReturnType<typeof estimateExpenditure>) => {
  if (r?.kind !== 'ok') throw new Error(`見積もりが出ない: ${JSON.stringify(r)}`)
  return r
}

describe('実際に使っているカロリーの見積もり（D-029 段階1）', () => {
  it('減っている・横ばい・増えている人で、本当の値が幅に入る', () => {
    for (const [burn, eat] of [[2200, 1700], [2000, 2000], [1900, 2300]]) {
      const r = ok(estimateExpenditure(person({ burn, eat }), TODAY))
      expect(r.low).toBeLessThanOrEqual(burn)
      expect(r.high).toBeGreaterThanOrEqual(burn)
      expect(Math.sign(Math.round(r.weightChange * 10))).toBe(Math.sign(eat - burn))
    }
  })

  it('体重が日ごとに上下し、記録のない日があっても、ほとんどの場合で本当の値が幅に入る', () => {
    // 決まった種から作る乱数（毎回同じ結果になる）
    let seed = 7
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const normal = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd())
    let shown = 0
    let hit = 0
    for (let n = 0; n < 400; n++) {
      const burn = 2150
      const daily = Array.from({ length: 28 }, () => 1750 + normal() * 300)
      const r = estimateExpenditure(
        person({ burn, eat: (i) => daily[i], noise: () => normal() * 0.4, ate: () => rnd() < 0.8, weighed: () => rnd() < 0.8 }),
        TODAY,
      )
      if (r?.kind !== 'ok') continue
      shown++
      if (r.low <= burn && burn <= r.high) hit++
    }
    expect(shown).toBeGreaterThan(300)
    expect(hit / shown).toBeGreaterThan(0.93)
  })

  it('設定からの計算とくらべて、多い・同じ・少ないを出す', () => {
    const verdict = (burn: number) => ok(estimateExpenditure(person({ burn, eat: burn }), TODAY)).verdict
    expect(verdict(formula + 400)).toBe('more')
    expect(verdict(formula)).toBe('same')
    expect(verdict(formula - 250)).toBe('less')
  })

  it('記録した運動は、設定からの計算の側に足す', () => {
    const p = person({ burn: 2100, eat: 2100 })
    const exercises = Array.from({ length: 14 }, (_, i) => ({ id: `e${i}`, date: addDays(TODAY, -1 - i * 2), name: '早歩き', minutes: 60, kcal: 300 }))
    const before = ok(estimateExpenditure(p, TODAY))
    const after = ok(estimateExpenditure({ ...p, exercises }, TODAY))
    expect(after.formula - before.formula).toBe(150)
    expect([after.low, after.high]).toEqual([before.low, before.high])
  })

  it('今日の食べかけの分と、1食しか記録していない日は平均に入れない', () => {
    const p = person({ burn: 2000, eat: 2000, ate: (i) => i % 4 !== 0 })
    const extra: MealEntry[] = [
      { id: 't1', date: TODAY, type: 'breakfast', name: '朝', kcal: 100 },
      { id: 't2', date: TODAY, type: 'lunch', name: '昼', kcal: 100 },
      { id: 'o1', date: addDays(TODAY, -28), type: 'breakfast', name: '朝だけ', kcal: 100 },
      { id: 'o2', date: addDays(TODAY, -28), type: 'snack', name: '間食', kcal: 100 },
    ]
    const r = ok(estimateExpenditure({ ...p, meals: [...p.meals, ...extra] }, TODAY))
    expect(r.avgIntake).toBe(2000)
    expect(r.mealDays).toBe(21)
  })

  it('記録が足りないときは数字を出さず、半分まで来たら進み具合を出す', () => {
    const need = (days: number, weights = 29) =>
      estimateExpenditure(person({ burn: 2000, eat: 2000, ate: (i) => i >= 28 - days, weighed: (i) => i > 28 - weights }), TODAY)
    expect(need(0)).toBeNull()
    expect(need(6)).toBeNull()
    expect(need(7)).toEqual({ kind: 'need', mealDays: 7, weights: 29, spread: false })
    expect(need(28, 3)).toBeNull()
    expect(need(28, 7)).toEqual({ kind: 'need', mealDays: 28, weights: 7, spread: false })
    // 日数は足りても、後半の2週間だけでは出さない
    expect(need(14)).toMatchObject({ kind: 'need', spread: true })
    expect(need(28, 10)).toMatchObject({ kind: 'need', spread: true })
  })

  it('体重の入力まちがい・大きな書き忘れがあるときは、数字を出さない', () => {
    const typo = person({ burn: 2000, eat: 2000, noise: (i) => (i === 25 ? -48 : 0) })
    expect(estimateExpenditure(typo, TODAY)).toEqual({ kind: 'noisy' })
    // 1日 1,000 kcal しか記録していないのに体重が変わらない
    const missing = person({ burn: 1000, eat: 1000 })
    expect(estimateExpenditure(missing, TODAY)).toEqual({ kind: 'mismatch' })
  })

  it('食べる量が少なすぎる・減り方が速い・目標体重が低体重の人には「大丈夫」と言わない（確認役の指摘）', () => {
    const woman: Profile = { sex: 'female', age: 35, heightCm: 160, targetWeightKg: 52, activity: 'low', weeklyLossKg: 0.5 }
    const run = (eat: number, burn: number, p: Partial<Profile> = {}, start = 60) =>
      ok(estimateExpenditure({ ...person({ burn, eat, start }), profile: { ...woman, ...p } }, TODAY))
    expect(run(700, 1500)).toMatchObject({ verdict: 'same', underTarget: true, reassure: false })
    expect(run(600, 1450, { targetWeightKg: 42 })).toMatchObject({ verdict: 'same', underTarget: true, reassure: false })
    // 目標どおり食べていても、減り方が速い・目標体重が低体重なら言わない
    // 目標は 下限の 1,200。食べた量は目標より多いが、週に1%（0.6kg）より速く減っている
    expect(run(1300, 2000)).toMatchObject({ verdict: 'more', underTarget: false, eatMore: false, reassure: false })
    expect(run(1500, 2000)).toMatchObject({ verdict: 'more', underTarget: false, reassure: true })
    expect(run(1400, 1500, { targetWeightKg: 42 })).toMatchObject({ underTarget: false, reassure: false })
    expect(run(1400, 1500)).toMatchObject({ verdict: 'same', underTarget: false, reassure: true })
  })

  it('「少なめ」の人には、減り方が速いか下限より少ないときだけ「目標までは食べて大丈夫」と伝える（確認役の指摘）', () => {
    const run = (eat: number, burn: number, p: Partial<Profile> = {}) =>
      ok(estimateExpenditure({ ...person({ burn, eat }), profile: { ...profile, weeklyLossKg: 0, ...p } }, TODAY))
    // 目標 1,926 のほうが多すぎるかもしれない人
    expect(run(1650, 1650)).toMatchObject({ verdict: 'less', underTarget: true, eatMore: false, reassure: false })
    expect(run(1500, 1650)).toMatchObject({ verdict: 'less', eatMore: false })
    expect(run(1490, 1650)).toMatchObject({ verdict: 'less', eatMore: true })
    // 下限より多くても、週に1%（0.75kg）より速く減っている
    expect(run(1600, 2500, { activity: 'high' })).toMatchObject({ verdict: 'less', eatMore: true })
    // 「ほぼ同じ」なら、今までどおり伝える
    expect(run(1650, 1926)).toMatchObject({ verdict: 'same', eatMore: true })
  })

  it('標準体重より軽い人には「多く使っている」とき以外は出さない。18歳未満には出さない', () => {
    const light = (burn: number) => estimateExpenditure(person({ burn, eat: burn, start: 55 }), TODAY)
    const f = Math.round(tdee(profile, 55))
    expect(light(f)).toBeNull()
    expect(light(f - 200)).toBeNull()
    expect(light(f + 400)).toMatchObject({ kind: 'ok', verdict: 'more' })
    // 「あと◯日分」と案内したあとで消えないよう、軽い人には途中の案内も出さない
    const half = (start: number) => estimateExpenditure(person({ burn: 1700, eat: 1700, start, ate: (i) => i >= 18 }), TODAY)
    expect(half(55)).toBeNull()
    expect(half(75)).toMatchObject({ kind: 'need' })
    expect(estimateExpenditure({ ...person({ burn: 2000, eat: 2000 }), profile: { ...profile, age: 17 } }, TODAY)).toBeNull()
  })
})

describe('記録に合わせて目標を直す提案（D-029 段階2）', () => {
  /** person の記録に、見積もりの4週間より前の2週間の食事を足す（始めたばかりではない人） */
  const steady = (opt: Opt, p: Partial<Profile> = {}) => {
    const base = person(opt)
    const kcal = typeof opt.eat === 'number' ? opt.eat : opt.eat(0)
    const before: MealEntry[] = Array.from({ length: 14 }, (_, i) => ({ id: `b${i}`, date: addDays(TODAY, -29 - i), type: 'dinner', name: '夜', kcal }))
    return { ...base, meals: [...before, ...base.meals], profile: { ...profile, ...p } }
  }
  const proposal = (opt: Opt, p: Partial<Profile> = {}, extra = {}) => {
    const r = estimateExpenditure({ ...steady(opt, p), ...extra }, TODAY)
    return r?.kind === 'ok' ? r.proposal : null
  }
  // 活動レベル「普通」：設定からの計算 約2,489、基礎代謝 約1,606、目標 約1,975
  const mid: Partial<Profile> = { activity: 'moderate' }
  const target = targetCalories({ ...profile, ...mid }, 75)
  const adjust = (kcal: number, date = '2026-11-01') => ({ kcal, date, activeEnergy: false })

  it('設定より多く使っている人には、増やすほうを1回 200 kcal まで提案する', () => {
    const p = proposal({ burn: 2900, eat: 2900 }, mid)!
    expect(p.from).toBe(target)
    expect(p.to - p.from).toBe(200)
    expect(p.adjust).toEqual({ kcal: 200, date: TODAY, activeEnergy: false })
    // 幅の中なら提案しない
    expect(proposal({ burn: 2489, eat: 2489 }, mid)).toBeNull()
  })

  it('目標が下限で止まっている人にも、下限から 200 kcal までの増やすほうを出す', () => {
    // 女性 160cm・60kg・活動レベル低い：計算では 1,033、下限で 1,200
    const woman: Partial<Profile> = { sex: 'female', age: 30, heightCm: 160, targetWeightKg: 52 }
    const p = proposal({ burn: 2400, eat: 2400, start: 60 }, woman)!
    expect(p.from).toBe(1200)
    expect(p.to).toBeGreaterThan(1380)
    expect(p.to).toBeLessThanOrEqual(1400)
    // 実際の消費から減量ペースの分を引いた量を超えない
    const small = proposal({ burn: 1800, eat: 1800, start: 60 }, woman)!
    expect(small.to).toBeLessThanOrEqual(1800 - 514 + 10)
  })

  it('設定より少ない人には、目標どおり食べているときだけ、減らすほうを1回 100 kcal まで提案する', () => {
    const p = proposal({ burn: 2100, eat: target }, mid)!
    expect(p.to - p.from).toBe(-100)
    // 目標より多く食べている：減らす前に、いまの目標に近づけるのが先
    expect(proposal({ burn: 2150, eat: target + 200 }, mid)).toBeNull()
    // 目標より少なく食べている（書き忘れかもしれない）
    expect(proposal({ burn: 1900, eat: target - 200 }, mid)).toBeNull()
  })

  it('体に無理が出そうな人には、減らすほうを提案しない', () => {
    const less: Opt = { burn: 2100, eat: target }
    expect(proposal(less, mid)).not.toBeNull()
    expect(proposal(less, { ...mid, targetWeightKg: 54 })).toBeNull() // 目標体重が BMI 18.5 未満
    expect(proposal(less, { ...mid, targetWeightKg: 80 })).toBeNull() // もう目標体重より軽い
    expect(proposal(less, mid, { useActiveEnergy: true })).toBeNull() // ヘルスケアの二重計上
    expect(proposal(less, { ...mid, age: 17 })).toBeNull()
    // 活動レベル「低い」は、目標がもう下限（1,500）なので動かさない
    expect(proposal({ burn: 1650, eat: 1500 })).toBeNull()
  })

  it('始めて6週間たつまで・長く休んで再開した人には提案しない', () => {
    const p = { ...person({ burn: 2900, eat: 2900 }), profile: { ...profile, ...mid } }
    expect(ok(estimateExpenditure(p, TODAY)).proposal).toBeNull()
    const old: MealEntry[] = Array.from({ length: 30 }, (_, i) => ({ id: `o${i}`, date: addDays(TODAY, -100 - i), type: 'dinner', name: '夜', kcal: 2000 }))
    expect(ok(estimateExpenditure({ ...p, meals: [...old, ...p.meals] }, TODAY)).proposal).toBeNull()
  })

  it('一度直したら4週間は次を出さず、合計は +400 まで。減らした目標を増やすほうへ戻すときは待たない', () => {
    const more: Opt = { burn: 3300, eat: 3300 }
    expect(proposal(more, { ...mid, targetAdjust: adjust(200, addDays(TODAY, -27)) })).toBeNull()
    expect(proposal(more, { ...mid, targetAdjust: adjust(200, addDays(TODAY, -28)) })!.adjust.kcal).toBe(400)
    expect(proposal(more, { ...mid, targetAdjust: adjust(400) })).toBeNull()
    expect(proposal(more, { ...mid, targetAdjust: adjust(-100, addDays(TODAY, -3)) })!.adjust.kcal).toBe(100)
    const less: Opt = { burn: 1900, eat: target - 100 }
    expect(proposal(less, { ...mid, targetAdjust: adjust(-100, addDays(TODAY, -3)) })).toBeNull()
    expect(proposal(less, { ...mid, targetAdjust: adjust(-100) })!.adjust.kcal).toBe(-200)
    expect(proposal({ burn: 1850, eat: target - 200 }, { ...mid, targetAdjust: adjust(-200) })).toBeNull()
  })

  it('直した目標が見積もりとずれているとき、文と提案が食い違わない（確認役の指摘）', () => {
    const run = (off: number, kcal: number, date = '2026-11-01') => {
      const p = { ...mid, targetAdjust: adjust(kcal, date) }
      const r = ok(estimateExpenditure(steady({ burn: formula * (1.55 / 1.2) + off, eat: targetCalories({ ...profile, ...p }, 75) }, p), TODAY))
      return { ...r, text: estimateText(r) }
    }
    const review = '書き忘れと、設定の「活動レベル」を見直してみましょう'
    // 増やしたあと、消費は設定どおり・少しだけ多い人：減らす前に見直すことを書き、「大丈夫」とは言わない
    for (const [off, kcal, verdict] of [[0, 200, 'same'], [200, 400, 'more']] as const) {
      const r = run(off, kcal)
      expect(r).toMatchObject({ verdict, fit: 'high' })
      expect(r.proposal!.to).toBeLessThan(r.proposal!.from)
      expect(r.text).toContain(review)
      expect(r.text).toContain('多めです')
      expect(r.text).not.toContain('大丈夫')
      // 次の提案を待っている間も「このまま」とは言わない
      const waiting = run(off, kcal, addDays(TODAY, -3))
      expect(waiting.proposal).toBeNull()
      expect(waiting.text).not.toContain('大丈夫')
    }
    // 減らしたあと、消費は設定どおりの人：増やす提案だけを出す
    const up = run(0, -200)
    expect(up).toMatchObject({ verdict: 'same', fit: 'low' })
    expect(up.proposal!.to).toBeGreaterThan(up.proposal!.from)
    expect(up.text).toBe('設定からの計算と、ほぼ合っています。いまの目標は、この見積もりに対して少なめです。')
    // 直した目標が見積もりに合っていれば、提案なしで「このまま」
    expect(run(300, 300)).toMatchObject({ fit: 'ok', proposal: null, text: '設定からの計算より多く使っています。いまの目標のまま続けて大丈夫です。' })
  })

  it('直した分がある人の総当たりで、提案と「大丈夫」が同時に出ず、減らす提案には必ず見直しの文が付く', () => {
    const seen = new Set<string>()
    for (const start of [60, 66, 75, 90])
      for (const kcal of [-200, -100, 0, 100, 200, 400])
        for (const date of ['2026-11-01', addDays(TODAY, -3)])
          for (const off of [-400, -200, -100, 0, 100, 200, 400])
            for (const eatOff of [-300, 0, 300]) {
              const p: Profile = { ...profile, ...mid, targetAdjust: adjust(kcal, date) }
              const r = estimateExpenditure(steady({ burn: tdee(p, start) + off, eat: targetCalories(p, start) + eatOff, start }, p), TODAY)
              if (r?.kind !== 'ok') continue
              const text = estimateText(r)
              const why = JSON.stringify({ start, kcal, date, off, eatOff, text, proposal: r.proposal })
              const dir = !r.proposal ? 'none' : r.proposal.to < r.proposal.from ? 'down' : 'up'
              seen.add(`${dir}:${r.verdict}`)
              if (dir !== 'none') expect(text, why).not.toContain('大丈夫')
              if (dir === 'down') expect(text, why).toContain('見直してみましょう')
              if (dir === 'up') expect(text, why).not.toContain('見直してみましょう')
              if (r.fit === 'high') expect(text, why).not.toMatch(/このまま|目標のまま|減らさなくても/)
            }
    expect([...seen].sort()).toEqual(['down:less', 'down:more', 'down:same', 'none:less', 'none:more', 'none:same', 'up:more', 'up:same'])
  }, 20000)

  it('目標を増やした軽い人が、食べる量が足りずに痩せているときは「目標までは食べて大丈夫」を残す（確認役の再確認の指摘）', () => {
    for (const [weeklyLossKg, lostKg] of [[0.25, 1.8], [0, 1]]) {
      const p: Partial<Profile> = { sex: 'female', age: 30, heightCm: 160, targetWeightKg: 48, activity: 'moderate', weeklyLossKg, targetAdjust: adjust(400, '2026-11-20') }
      const eat = targetCalories({ ...profile, ...p }, 46) - 400
      const r = ok(estimateExpenditure(steady({ burn: eat + (lostKg * 7200) / 28, eat, start: 46 + lostKg }, p), TODAY))
      expect(r).toMatchObject({ verdict: 'more', fit: 'high', underTarget: true, eatMore: true, proposal: null })
      expect(estimateText(r)).toContain('目標までは食べて大丈夫です')
    }
  })

  it('標準体重より軽くなって減らした分が使われていない人にも、増やすほうを出す', () => {
    const p: Partial<Profile> = { ...mid, targetWeightKg: 60, targetAdjust: adjust(-200) }
    const f = tdee({ ...profile, ...p }, 62)
    const r = proposal({ burn: f + 400, eat: f + 400, start: 62 }, p)!
    expect(r.to - r.from).toBe(200)
  })

  it('いろいろな体格・量の総当たりで、下限・基礎代謝・1回の量を守り、軽い人には減らすほうを出さない', () => {
    let up = 0
    let down = 0
    for (const sex of ['male', 'female'] as const)
      for (const age of [18, 65])
        for (const heightCm of [152, 178])
          for (const bmiNow of [17, 20, 22.5, 26, 32])
            for (const activity of ['low', 'moderate', 'high'] as const)
              for (const weeklyLossKg of [0, 0.5, 1])
                for (const off of [-600, -350, -200, 0, 200, 350, 600])
                  for (const eatOff of [-300, 0, 300])
                    for (const useActiveEnergy of [false, true]) {
                      const kg = (bmiNow * heightCm * heightCm) / 10000
                      const p: Profile = { sex, age, heightCm, activity, weeklyLossKg, targetWeightKg: (21 * heightCm * heightCm) / 10000 }
                      const t = targetCalories(p, kg)
                      const input = { ...steady({ burn: tdee(p, kg) + off, eat: t + eatOff, start: kg }), profile: p, useActiveEnergy }
                      const r = estimateExpenditure(input, TODAY)
                      if (r?.kind !== 'ok' || !r.proposal) continue
                      const { from, to } = r.proposal
                      const last = input.weights.at(-1)!.weightKg
                      const why = JSON.stringify({ p, kg, off, eatOff, from, to })
                      expect(to, why).toBeGreaterThanOrEqual(intakeFloor(p))
                      expect(Math.sign(to - from), why).toBe(Math.sign(off))
                      if (to > from) {
                        up++
                        expect(to - from, why).toBeLessThanOrEqual(200)
                      } else {
                        down++
                        expect(from - to, why).toBeLessThanOrEqual(100)
                        expect(to, why).toBeGreaterThanOrEqual(bmr(p, last))
                        expect(last, why).toBeGreaterThanOrEqual(idealWeight(heightCm))
                      }
                    }
    expect(up).toBeGreaterThan(100)
    expect(down).toBeGreaterThan(50)
  }, 20000)
})

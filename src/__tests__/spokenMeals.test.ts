import { describe, expect, it } from 'vitest'
import type { MealEntry } from '../types'
import { foods } from '../foods'
import { SPOKEN_MAX, parseSpoken } from '../spokenLog'
import { parseSpokenDay } from '../spokenMeals'

const meal = (name: string, kcal: number): MealEntry => ({ id: name, date: '2026-12-20', type: 'lunch', name, kcal })
/** 「朝:パン150+コーヒー5 昼:…」の形。食事を言っていないものは「-」、分からないカロリーは「?」、区切れなかったら最後に「!」 */
const short = { breakfast: '朝', lunch: '昼', dinner: '夕', snack: '間' }
const read = (text: string, meals: MealEntry[] = []) => {
  const { sections, unread } = parseSpokenDay(text, meals)
  return sections.map((s) => `${s.meal ? short[s.meal] : '-'}:${s.items.map((i) => i.name + (i.choices[0]?.kcal ?? '?')).join('+')}`).join(' ') + (unread ? '!' : '')
}
const check = (cases: Record<string, string>, meals: MealEntry[] = []) => {
  for (const [text, want] of Object.entries(cases)) expect([text, read(text, meals)]).toEqual([text, want])
}

describe('1日分をまとめて話す（D-023 段階2）', () => {
  it('食事の言葉で分ける。読点がなくても、助詞がなくても', () => {
    const day = '朝:パン150+コーヒー5 昼:ラーメン480 夕:カレー750'
    check({
      '朝はパンとコーヒー、昼はラーメン、夜はカレー': day,
      '朝はパンとコーヒー昼はラーメン夜はカレー': day,
      '朝はパンとコーヒーで昼はラーメンで夜はカレーでした': day,
      '朝 パン コーヒー 昼 ラーメン 夜 カレー': day,
      '朝：パン、コーヒー\n昼：ラーメン\n夜：カレー': day,
      '朝パンとコーヒー、昼ラーメン、夜カレー': day,
      '今朝はパンとコーヒー、お昼はラーメン、今夜はカレー': day,
      '今日の朝ごはんはパンとコーヒー、そしてお昼ご飯はラーメン、あと晩ごはんにカレーを食べました': day,
      '朝にパンとコーヒーを食べて昼はラーメンを食べたので夜はカレー': day,
      '朝のパンとコーヒーと昼のラーメンと夜のカレー': day,
    })
  })

  it('間食・同じ食事を2回・言っていない分', () => {
    check({
      '3時のおやつにプリン、夜食にカップ麺': '間:プリン150+カップ麺350',
      '昼はおにぎり、朝はバナナ、あと昼にプリン': '昼:おにぎり180+プリン150 朝:バナナ90',
      'パン、昼はラーメン': '-:パン150 昼:ラーメン480',
      'おにぎり2個とみそ汁': '-:おにぎり 2個360+みそ汁40',
      'ランチはパスタ、ディナーはステーキ': '昼:パスタ600 夕:ステーキ600',
      '朝焼き芋、昼焼き芋': '朝:焼き芋? 昼:焼き芋?',
    })
  })

  it('食べていない食事は記録しない。ほかの言葉が混ざるときは捨てない', () => {
    check({
      '朝は食べてない、昼はラーメン': '昼:ラーメン480',
      '朝は抜いて昼はラーメン': '昼:ラーメン480',
      '朝抜き、昼はラーメン、夜は食べませんでした': '昼:ラーメン480',
      '朝は、昼はラーメン': '朝:朝食? 昼:ラーメン480',
      '夜はなし': '夕:なし?', // 果物の梨かもしれない
      '朝はパン、昼は': '朝:パン150', // 入力の途中
      '朝は500kcal、昼は1,200キロカロリー': '朝:朝食500 昼:昼食1200',
      '朝は、昼はラーメン、朝は': '朝:朝食? 昼:ラーメン480',
    })
  })

  it('料理の名前の中の言葉では切らない', () => {
    check({
      '朝食パンと牛乳': '朝:食パン150+牛乳130',
      '朝のり弁当、昼はのり弁当': '朝:のり弁当700 昼:のり弁当700',
      '昼にぎり寿司、夜はんばーぐ': '昼:にぎり寿司550 夕:はんばーぐ420',
      '夜にんじん': '夕:にんじん?',
      '朝ごはん大盛り、昼パスタ': '朝:ごはん 大盛り390 昼:パスタ600',
      '朝はちょこれーと昼はにくじゃが夜はとまと': '朝:ちょこれーと140 昼:にくじゃが300 夕:とまと40',
      '夜はカレー、朝鮮漬け': '夕:カレー750+朝鮮漬け?',
      '朝は昨日の残りのカレー、夜は昼の残りのカレー': '朝:昨日の残りのカレー750 夕:昼の残りのカレー750',
    })
  })

  it('食事の言葉を含む名前で記録したものは、その料理のまま', () => {
    const past = [meal('昼の定食A', 800), meal('朝食セット', 450), meal('昼食', 600), meal('朝カレー', 500), meal('くだもの', 88)]
    check({
      '昼の定食A': '-:昼の定食A800',
      '朝食セットとバナナ、昼は昼の定食A': '-:朝食セット450+バナナ90 昼:昼の定食A800',
      '朝カレー': '-:朝カレー500',
      '昼食はラーメン': '昼:ラーメン480',
      '朝はくだもので昼はパン': '朝:くだもの88 昼:パン150',
    }, past)
  })

  it('迷う言い方は分けず、知らせる', () => {
    check({
      'カレーを夜に食べた、ラーメンを昼に食べた': '-:カレーを夜に?+ラーメンを昼に?!',
      '昨日の夜はカレー、今日の朝はパン': '-:昨日の夜はカレー?+パン150!',
      '昨日は夜にカレー': '-:昨日は夜にカレー?!',
      '土曜の夜は寿司': '-:土曜の夜は寿司?!',
      '朝と昼はパン': '-:朝?+パン150!',
      '朝食と昼食はパン': '-:パン150!',
      'パン 朝 ラーメン 昼': '-:パン150+朝?+ラーメン480+昼?!',
      '毎朝は牛乳': '-:毎朝は牛乳?!',
    })
  })

  it('全食品：食事ごとに分けても、その料理だけを言ったときと同じに読む', () => {
    const names = [...new Set(foods.flatMap((f) => [f.name.replace(/（.*?）/g, ''), ...f.terms]))].filter((t) => !/[()]/.test(t))
    // 「朝 ご飯」は朝食のことなので、助詞のない形では除く
    const rice = /^(?:ご飯|御飯|ごはん|食ぱん)/
    const templates: ((a: string, b: string) => string)[] = [
      (a, b) => `朝は${a}、昼は${b}`,
      (a, b) => `朝は${a}昼は${b}`,
      (a, b) => `朝は${a}で昼に${b}`,
      (a, b) => `朝食は${a}と、夕食は${b}`,
      (a, b) => `朝に${a}を、昼に${b}を食べた`,
      (a, b) => `朝${a}、夜${b}`,
    ]
    const one = (t: string, past: MealEntry[]) => parseSpoken(t, past).map((i) => [i.name, i.choices, i.match])
    const bad: string[] = []
    // 記録のない人と、食品の3つに1つを自分のカロリーで記録した人
    for (const past of [[], foods.filter((_, i) => i % 3 === 0).map((f) => meal(f.name, f.kcal + 7))]) {
      templates.forEach((t, n) =>
        names.forEach((a, i) => {
          const b = names[(i * 7 + 13) % names.length]
          if (n === 5 && (rice.test(a) || rice.test(b))) return
          const got = parseSpokenDay(t(a, b), past).sections.map((s) => s.items.map((x) => [x.name, x.choices, x.match]))
          if (JSON.stringify(got) !== JSON.stringify([one(a, past), one(b, past)])) bad.push(t(a, b))
        }),
      )
    }
    expect(bad).toEqual([])
  })

  it('食事の言葉がなければ、今までと同じに読む', () => {
    for (const f of foods) {
      const text = `${f.name}2個とみそ汁`
      expect(parseSpokenDay(text, [])).toEqual({ sections: [{ meal: null, items: parseSpoken(text, []) }], unread: false })
    }
  })

  it('空・食事の名前だけ・長い文でも壊れない。行の目印は重ならない', () => {
    for (const t of ['', '、', '朝ごはん']) expect(parseSpokenDay(t, []).sections).toEqual([])
    const start = performance.now()
    for (const t of ['朝は', '朝と', '昼にパンで', '夜、', '今日の']) parseSpokenDay(t.repeat(SPOKEN_MAX), [meal('朝(*+?[', 1)])
    expect(performance.now() - start).toBeLessThan(1500)
    const keys = parseSpokenDay('パン、朝はパンとパン、昼はパン、朝にパン', []).sections.flatMap((s) => s.items.map((i) => i.key))
    expect(new Set(keys).size).toBe(5)
  })
})

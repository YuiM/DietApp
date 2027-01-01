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

  it('「朝ごはん」の後ろにご飯の量があるときは、ご飯を消さない（確認役の指摘）', () => {
    check({
      '朝ごはん一杯と納豆、昼はラーメン': '朝:ごはん 一杯234+納豆90 昼:ラーメン480',
      '朝ごはん 2杯、昼はパスタ': '朝:ごはん 2杯468 昼:パスタ600',
      '朝ごはん茶碗1杯、昼はパスタ': '朝:ごはん 1杯234 昼:パスタ600',
      '朝ごはん 大盛り、昼はパン': '朝:ごはん 大盛り390 昼:パン150',
      '朝ごはんとみそ汁、昼はパン': '朝:ごはん234+みそ汁40 昼:パン150',
      '朝ごはん 2個のおにぎり、昼はパン': '朝:おにぎり 2個360 昼:パン150',
      '朝ごはん 1杯のみそ汁、昼はパン': '朝:みそ汁 1杯40 昼:パン150',
      '朝ごはんと昼ごはんはパン': '-:パン150!',
    })
  })

  it('食べていない「ごはん」を足さない（確認役の指摘）', () => {
    check({
      '朝ごはんとしてパン、昼はラーメン': '-:してパン150+ラーメン480!',
      '朝ごはんとして食パン2枚、昼はラーメン': '-:して食パン 2枚300+ラーメン480!',
      '昼ごはんと同じカレー、朝はパン': '-:同じカレー750+パン150!',
      '朝ごはんとおやつにパン、夜はカレー': '-:朝ごはんとおやつにパン?+カレー750!',
      '昼ごはん 並盛牛丼、夜はカレー': '昼:並盛牛丼650 夕:カレー750',
      '昼ごはん 特盛牛丼、夜はカレー': '昼:特盛牛丼650 夕:カレー750',
      '昼ごはん 大盛りの牛丼、夜はカレー': '昼:牛丼 大盛り975 夕:カレー750',
      '夕食とんかつ、朝はパン': '夕:とんかつ450 朝:パン150',
      '朝ごはん500kcal、昼はパン': '朝:朝食500 昼:パン150',
    })
    // 「朝ごはんとみそ汁」の「ごはん」は朝食のことかもしれないので、確かめてもらう
    const [rice, soup] = parseSpokenDay('朝ごはんとみそ汁、昼はパン', []).sections[0].items
    expect([rice.name, rice.unsureAmount, rice.choices.every((c) => c.unsure)]).toEqual(['ごはん', true, true])
    expect(soup.unsureAmount).toBe(false)
  })

  it('全食品：「朝ごはん」と料理の間にどの言葉が入っても、注意なしで「ごはん」を足さない（確認役の指摘）', () => {
    const names = [...new Set(foods.flatMap((f) => [f.name.replace(/（.*?）/g, ''), ...f.terms]))].filter((t) => !/[()]|ごはん|ご飯|御飯|米|らいす$/.test(t))
    const joints = [
      'と', 'として', 'と同じ', 'と一緒に', 'とは別に', 'とおやつに', 'とランチに', 'とディナーは', 'と間食に', 'と夕食は', 'に', 'は', 'で', 'の', '、', ' ', '',
      '並盛', ' 特盛', '小盛りの', '大盛り', ' 大盛り', '大盛りの', '半分', ' 半分の', '2杯の', ' 2個の', '200gの',
    ]
    const bad: string[] = []
    for (const w of ['朝ごはん', 'お昼ご飯', '晩めし']) {
      for (const j of joints) {
        for (const t of names) {
          const text = `${w}${j}${t}、${w === 'お昼ご飯' ? '夜' : '昼'}はバナナ`
          const items = parseSpokenDay(text, []).sections.flatMap((s) => s.items)
          if (items.some((i) => /^(?:ごはん|ご飯|めし)/.test(i.name) && i.choices.length > 0 && !(j === 'と' && i.unsureAmount))) bad.push(text)
        }
      }
    }
    expect(bad).toEqual([])
  }, 60_000)

  it('言葉の途中で切らない。「昼に作った」は食べた時ではない（確認役の指摘）', () => {
    check({
      '昼ラーメン、夜中華そば': '昼:ラーメン480 夕:中華そば480',
      '昼ラーメン、夜中華丼': '昼:ラーメン480 夕:中華丼?',
      '夜中にラーメン': '間:ラーメン480',
      '昼はパン、夜中ラーメン': '昼:パン150 間:ラーメン480',
      '昼はパン、夜中カップ麺': '昼:パン150 間:カップ麺350',
      '昼はパン、夜中ポテチ': '昼:パン150 間:ポテチ330',
      '朝はパン、昼明太子パスタ、夜はカレー': '朝:パン150 昼:明太子パスタ600 夕:カレー750',
      '朝はパン、夜明太子パスタ': '朝:パン150 夕:明太子パスタ600',
      '朝はパン、昼更科そば': '朝:パン150 昼:更科そば300',
      '朝はパン、昼番茶': '朝:パン150 昼:番茶?',
      '夜勤明けにラーメン、昼はパン': '-:夜勤明けにラーメン? 昼:パン150',
      '夕べはカレー、朝はパン': '-:夕べはカレー?+パン150!',
      'ランチョンミートとパン、夜はカレー': '-:ランチョンミート?+パン150 夕:カレー750',
      '昼ラーメン、ランチパック': '昼:ラーメン480+ランチパック?',
      '夕べカレー、朝はパン': '-:夕べカレー750+パン150!',
      '昼はパン、朝採れレタス': '昼:パン150+朝採れレタス?',
      '夜は昼に作ったカレー、朝はパン': '夕:作ったカレー? 朝:パン150',
      '夜は昼に買った弁当と昼の残りのカレー': '夕:買った弁当?+昼の残りのカレー750',
      '昼に作ったカレー': '-:作ったカレー?!',
      '昼に茹で卵': '昼:茹で卵75',
      '朝は100kcalのおにぎり2個、昼はラーメン': '朝:おにぎり 2個200 昼:ラーメン480',
      '昼は500kcalです': '昼:昼食500',
      '朝は500kcalくらいでした、昼はラーメン': '朝:朝食500 昼:ラーメン480',
      '朝は約500kcal、昼はラーメン': '朝:朝食500 昼:ラーメン480',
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

it('食事の中で「カレー、サラダ、800kcal」と言ったら、合計かもしれないので値を変えず、両方に注意を出す（D-037、確認役の指摘）', () => {
  const plain = parseSpokenDay('夜はカレー、サラダ', []).sections[0].items.map((i) => i.choices[0].kcal)
  const said = parseSpokenDay('夜はカレー、サラダ、800kcal', []).sections[0].items
  expect(said.map((i) => i.choices[0].kcal)).toEqual(plain)
  expect(said.map((i) => i.unsureAmount)).toEqual([true, true])
})

it('最初の食事が1品だけで、すぐ後ろに合計を言い、別の食事が続くときだけ、その合計を使う（D-043）', () => {
  const read = (t: string) => parseSpokenDay(t, []).sections.map((s) => s.items.map((i) => [i.choices[0]?.kcal ?? null, i.unsureAmount]))
  const curry = [parseSpokenDay('夜はカレー', []).sections[0].items[0].choices[0].kcal, false]
  for (const t of ['昼はラーメン合計900kcal、夜はカレー', '昼はラーメンで合計約900キロカロリーくらいでした。夜はカレー', '昼はラーメン全部で900kcal、夜はカレー'])
    expect(read(t), t).toEqual([[[900, true]], [curry]])
  expect(read('昼はラーメン合計1,200kcal、夜はカレー')[0]).toEqual([[1200, true]])
  expect(read('朝はパン合計500kcal、昼はラーメン')).toEqual([[[500, true]], [[480, false]]])

  // ここから下は、どこまでの合計か分からない。値を変えずに注意だけ出す
  const ramen = [480, true]
  expect(read('朝はパン、昼はラーメン合計1200kcal')).toEqual([[[150, false]], [ramen]])
  expect(read('昼はラーメンと餃子で合計900kcal、夜はカレー')[0]).toEqual([ramen, [300, true]])
  // 1日の合計（確認役の指摘1）
  for (const day of ['今日は合計', '今日の合計', '今日のトータル', '今日は全部で', '今日全部で', '1日で合計', '一日の合計', '本日合計', '合計'])
    expect(read(`昼はラーメン、${day}1800kcal、夜はカレー`).flat().map((i) => i[0]), day).not.toContain(1800)
  expect(read('昼はラーメン、今日は合計1800kcal、夜はカレー')).toEqual([[ramen], [curry]])
  expect(read('朝はパン、今日は合計1800kcal、昼はラーメン、夜はカレー')).toEqual([[[150, true]], [[480, false]], [curry]])
  // 前の食事を含むかもしれない（確認役の指摘2）
  for (const t of ['朝はパン300kcal、昼はラーメン、合わせて900kcal、夜はカレー', '朝はパン300kcal、昼はラーメン合計900kcal、夜はカレー', '朝はパン合計300kcal、昼はラーメン合わせて900kcal、夜はカレー'])
    expect(read(t).slice(1), t).toEqual([[ramen], [curry]])
  // 同じ食事に値を言った料理がある（確認役の指摘3）
  expect(read('昼はラーメン500kcal、餃子、合計900kcal、夜はカレー')[0]).toEqual([[500, true], [300, true]])
  for (const n of ['3食', '三食', '3食で', '全食']) expect(read(`朝はパン${n}合計1800kcal、昼はラーメン、夜はカレー`).flat().map((i) => i[0]), n).not.toContain(1800)
  // 後ろの食事と合わせた合計
  expect(read('昼はラーメンで夜と合わせて1800kcal、夜はカレー')[0].map((i) => i[0])).not.toContain(1800)
})

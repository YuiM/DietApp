import { describe, expect, it } from 'vitest'
import type { MealEntry } from '../types'
import { foods } from '../foods'
import { SPOKEN_MAX, parseSpoken, servings, splitAmount } from '../spokenLog'

const meal = (name: string, kcal: number, date = '2026-12-20'): MealEntry => ({ id: `${date}-${name}`, date, type: 'lunch', name, kcal })
/** [記録する名前, 最初に選ばれるカロリー, 一致のしかた] */
const read = (text: string, meals: MealEntry[] = []) =>
  parseSpoken(text, meals).map((i) => [i.name, i.choices[0]?.kcal ?? null, i.match])

describe('ことばでまとめて記録（D-023）', () => {
  it('「と」・読点・空白で料理ごとに分け、量を掛ける', () => {
    const want = [['おにぎり 2個', 360, 'exact'], ['みそ汁', 40, 'exact']]
    expect(read('おにぎり2個とみそ汁')).toEqual(want)
    expect(read('おにぎり ２ 個 と みそ汁')).toEqual(want)
    expect(read('おにぎり2個、みそ汁。')).toEqual(want)
    expect(read('今日はおにぎりを2個とみそ汁を食べました')).toEqual(want)
  })

  it('言葉の中の「と」では切らない', () => {
    expect(read('とんかつとごはん').map((r) => r[0])).toEqual(['とんかつ', 'ごはん'])
    expect(read('なっとうとごはんととうふ').map((r) => r[0])).toEqual(['なっとう', 'ごはん', 'とうふ'])
    expect(read('ハムとチーズのサンドイッチ').map((r) => r[0])).toEqual(['ハムとチーズのサンドイッチ'])
    expect(read('ごはんと豆腐とわかめの味噌汁').map((r) => r[0])).toEqual(['ごはん', '豆腐とわかめの味噌汁'])
  })

  it('1人前が5個のものを「3個」と言ったら3倍にせず、個数で割る', () => {
    expect(read('唐揚げ3個')).toEqual([['唐揚げ 3個', 270, 'exact']])
    expect(read('ごはん200g')[0][1]).toBe(312)
    expect(read('りんご1個')[0][1]).toBe(140) // 1/2個で 70 kcal
    expect(read('りんご半分')[0][1]).toBe(70)
    expect(read('チョコ1枚')[0][1]).toBe(280) // 板チョコ1/2枚で 140 kcal
    expect(read('ご飯半分')[0][1]).toBe(117)
    expect(read('ごはん大盛り')[0][1]).toBe(390) // 表にある「大盛り」の値
  })

  it('換算できない量は1人前で計算し、確かめてもらう', () => {
    const [i] = parseSpoken('刺身3切れ', [])
    expect(i.choices[0].kcal).toBe(200)
    expect(i.unsureAmount).toBe(true)
  })

  it('漢数字・和語の数も読む。0 や大きすぎる数は量とみなさない', () => {
    expect(splitAmount('おにぎり二個').amount?.n).toBe(2)
    expect(splitAmount('餃子十二個').amount?.n).toBe(12)
    expect(splitAmount('みかんみっつ').amount?.n).toBe(3)
    expect(splitAmount('2杯半のビール')).toMatchObject({ base: 'ビール', amount: { n: 2.5 } })
    expect(splitAmount('おにぎり0個').amount).toBeNull()
    expect(splitAmount('コーラ500').amount).toBeNull()
    expect(splitAmount('五目ごはん').amount).toBeNull()
  })

  it('近いものは near、ないものは unknown で、黙って捨てない', () => {
    expect(read('肉うどん')).toEqual([['肉うどん', 320, 'near']])
    expect(read('謎料理と焼き鮭')).toEqual([['謎料理', null, 'unknown'], ['焼き鮭', 160, 'exact']])
  })

  it('言ったカロリーはそのまま使う', () => {
    expect(read('コンビニ弁当650キロカロリーとお茶')).toEqual([['コンビニ弁当', 650, 'exact'], ['お茶', 0, 'exact']])
    expect(read('焼肉定食 1,200kcal')).toEqual([['焼肉定食', 1200, 'exact']])
  })

  it('自分の記録を優先する：いつもの種類を先に、直したカロリーを次から使う', () => {
    const tuna = [meal('おにぎり（ツナマヨ）', 230), meal('おにぎり（ツナマヨ）', 230, '2026-12-21')]
    expect(parseSpoken('おにぎり', tuna)[0].choices[0].name).toBe('おにぎり（ツナマヨ）')
    expect(read('おにぎり2個', [meal('おにぎり 2個', 410)])[0][1]).toBe(410)
    expect(read('母の煮物', [meal('母の煮物', 300, '2026-12-22'), meal('母の煮物', 222)])).toEqual([['母の煮物', 300, 'exact']])
  })

  it('同じ料理を2回言っても別々の行になる', () => {
    const keys = parseSpoken('おにぎり、おにぎり', []).map((i) => i.key)
    expect(new Set(keys).size).toBe(2)
  })

  it('食事の名前だけ・空・区切りだけなら何も出さない', () => {
    for (const t of ['', '  ', '、。', 'と', '朝ごはん']) expect(parseSpoken(t, [])).toEqual([])
  })

  it('長い文でも固まらない', () => {
    const start = performance.now()
    parseSpoken('と謎 '.repeat(SPOKEN_MAX), [])
    parseSpoken('あ1個と'.repeat(SPOKEN_MAX), [])
    expect(performance.now() - start).toBeLessThan(1500)
  })

  it('servings：量の単位ごとの換算', () => {
    const a = (n: number, counter: string) => ({ n, counter })
    const sure = (scale: number) => ({ scale, sure: true })
    expect(servings(a(2, '枚'), '1枚')).toEqual(sure(2))
    expect(servings(a(500, 'ml'), 'コップ1杯 200ml')).toEqual(sure(2.5))
    expect(servings(a(8, '貫'), '10貫')).toEqual(sure(0.8))
    expect(servings(a(2, '人前'), '5個')).toEqual(sure(2))
    expect(servings(a(1, '丁'), '1/3丁 100g')).toEqual(sure(3))
    expect(servings(a(2, '缶'), '350ml缶')).toEqual(sure(2))
    expect(servings(a(100, 'g'), '1皿')).toEqual({ scale: 1, sure: false })
    expect(servings(a(2, 'つ'), '1人前').sure).toBe(false) // 天ぷら2つ は2切れかもしれない
  })

  it('食品の単位と数え方が違うときは、倍にせず注意を出す（確認役の指摘1・2）', () => {
    const cases: [string, number][] = [
      ['ポテチ5枚', 330], ['ポテトチップス10枚', 330], ['枝豆10個', 70], ['ミックスナッツ10個', 150], ['ピザ1枚', 180],
      ['寿司2皿', 220], ['寿司5皿', 550], // 1皿2貫
    ]
    for (const [text, kcal] of cases) {
      const [i] = parseSpoken(text, [])
      expect([text, i.choices[0].kcal, i.unsureAmount]).toEqual([text, kcal, true])
    }
  })

  it('全食品 × よくある単位：単位に同じ数え方がないのに、注意なしで倍にしない', () => {
    // 注意なしでよい言い換え。ここにない組み合わせが注意なしになったら落ちる
    const bowl = /杯|皿|人前|食/
    const allowed = (c: string, unit: string) =>
      new RegExp(`\\d${c}`).test(unit) ||
      (c === '缶' && unit.includes('缶')) ||
      (c === 'つ' && /個|杯/.test(unit)) ||
      ((c === '杯' || c === '皿') && bowl.test(unit)) ||
      (c === '人前' && (bowl.test(unit) || /^(?:[2-9]|10)\D/.test(unit)))
    const bad: string[] = []
    for (const f of foods) {
      for (const counter of ['個', '枚', '杯', '皿', '切れ', 'つ', '本', '袋', 'パック', '缶', '貫', '粒', '人前', 'g', 'ml']) {
        for (const n of [1, 2, 5, 10, 200]) {
          const { scale, sure } = servings({ n, counter }, f.unit)
          if (sure && (!allowed(counter, f.unit) || scale > 4)) bad.push(`${f.name} ${n}${counter} → ${scale}人前`)
        }
      }
    }
    expect(bad).toEqual([])
  })

  it('区切りの言葉がなくても、前の料理を黙って消さない（確認役の指摘3）', () => {
    const cases: [string, (string | number | null)[][]][] = [
      ['おにぎり2個みそ汁1杯', [['おにぎり 2個', 360], ['みそ汁 1杯', 40]]],
      ['食パン2枚牛乳1杯', [['食パン 2枚', 300], ['牛乳 1杯', 130]]],
      ['バナナもヨーグルトも食べた', [['バナナ', 90], ['ヨーグルト', 60]]],
      ['おにぎりを食べてみそ汁を飲んだ', [['おにぎり', 180], ['みそ汁', 40]]],
      ['ラーメンに餃子', [['ラーメン', 480], ['餃子', 300]]],
      ['パンや牛乳', [['パン', 150], ['牛乳', 130]]],
      ['みそ汁 2個のおにぎり', [['みそ汁', 40], ['おにぎり 2個', 360]]],
      ['みそ汁2個のおにぎり', [['みそ汁', 40], ['おにぎり 2個', 360]]],
      ['おにぎり2個くらいみそ汁', [['おにぎり 2個', 360], ['みそ汁', 40]]],
      ['謎と弁当650kcal', [['謎', null], ['弁当', 650]]],
      // 分けられないときは、カロリーを入れてもらう
      ['おにぎりみそ汁', [['おにぎりみそ汁', null]]],
      ['ご飯半分みそ汁', [['ご飯半分みそ汁', null]]],
      ['うどんにてんぷら', [['うどんにてんぷら', null]]],
      ['うどん天ぷらうどん', [['うどん天ぷらうどん', null]]],
      ['トマトにんにく炒め', [['トマトにんにく炒め', null]]],
    ]
    for (const [text, want] of cases) expect([text, read(text).map((r) => r.slice(0, 2))]).toEqual([text, want])
  })

  it('全食品：よく使う2品を続けて言っても、どちらかが黙って消えない', () => {
    const lost: string[] = []
    for (const f of foods) {
      const name = f.name.replace(/（.*?）/g, '')
      for (const text of [`${name}とみそ汁`, `${name}1個みそ汁1杯`, `${name}みそ汁`, `みそ汁と${name}`]) {
        const items = parseSpoken(text, [])
        // 2品に分かれるか、分からないとして止まるか
        if (items.length < 2 && items.every((i) => i.match !== 'unknown')) lost.push(text)
      }
    }
    expect(lost).toEqual([])
  })

  it('料理名の最後の「も」を削らない（確認役の指摘4）', () => {
    for (const t of ['さつまいも', 'じゃがいも', '焼きいも', 'とりきも', 'もも']) expect(read(t)[0][0]).toBe(t)
    expect(read('バナナも')[0]).toEqual(['バナナ', 90, 'exact'])
    expect(read('バナナ2本も')[0]).toEqual(['バナナ 2本', 180, 'exact'])
    expect(read('焼きいも', [meal('焼きいも', 210)])[0]).toEqual(['焼きいも', 210, 'exact'])
  })

  it('直したカロリーは、量を言ったときも使い、確かめてもらう（確認役の指摘5）', () => {
    const [i] = parseSpoken('おにぎり2個', [meal('おにぎり（鮭）', 250)])
    expect(i.choices[0]).toMatchObject({ kcal: 500, unsure: true })
    // 表のまま記録しただけなら、注意は出さない
    expect(parseSpoken('おにぎり2個', [meal('おにぎり（鮭）', 180)])[0].unsureAmount).toBe(false)
  })

  it('話し言葉の言い方を読む：「と、」「だけ」・器の名前・半袋・ゼロコーラ（D-028）', () => {
    const cases: [string, (string | number | null)[][]][] = [
      // 音声入力では「と」の後ろに「、」が入る
      ['餃子3個と、ビール350ml', [['餃子 3個', 150], ['ビール 350ml', 140]]],
      ['おにぎりと、みそ汁と、', [['おにぎり', 180], ['みそ汁', 40]]],
      ['弁当650kcalと、お茶', [['弁当', 650], ['お茶', 0]]],
      ['ポテトと、トマト', [['ポテト', 410], ['トマト', 40]]],
      ['サラダだけ', [['サラダ', 80]]],
      ['おにぎり1個だけ', [['おにぎり 1個', 180]]],
      ['おにぎり1個だけみそ汁1杯', [['おにぎり 1個', 180], ['みそ汁 1杯', 40]]],
      ['ご飯を半分だけ食べた', [['ご飯 半分', 117]]],
      ['えのきだけ', [['えのきだけ', null]]], // きのこの名前は削らない
      ['コップ1杯の牛乳', [['牛乳 1杯', 130]]],
      ['牛乳をコップ2杯', [['牛乳 2杯', 260]]],
      ['餃子とグラス1杯のワイン', [['餃子', 300], ['ワイン 1杯', 90]]],
      ['ご飯をお茶碗1杯とみそ汁', [['ご飯 1杯', 234], ['みそ汁', 40]]],
      ['ポテチ半袋', [['ポテチ 半袋', 165]]],
      ['豆腐を半丁', [['豆腐 半丁', 105]]],
      ['半袋のポテチ', [['ポテチ 半袋', 165]]],
      ['おにぎり1個半', [['おにぎり 1個半', 270]]],
      ['ゼロコーラ', [['ゼロコーラ', 0]]],
      ['カロリーゼロのコーラ', [['カロリーゼロのコーラ', 0]]],
      ['コーラ', [['コーラ', 225]]],
      ['アイスコーヒー', [['アイスコーヒー', 5]]],
      ['アイス', [['アイス', 200]]],
    ]
    for (const [text, want] of cases) expect([text, read(text).map((r) => r.slice(0, 2))]).toEqual([text, want])
  })

  it('全食品：「と、」「だけ」を付けても、名前だけのときと同じに読む（D-028）', () => {
    const bad: string[] = []
    for (const f of foods) {
      const name = f.name.replace(/（.*?）/g, '')
      const plain = JSON.stringify(read(name))
      if (JSON.stringify(read(`${name}だけ`)) !== plain) bad.push(`${name}だけ`)
      if (JSON.stringify(read(`${name}と、みそ汁`)[0]) !== JSON.stringify(read(name)[0])) bad.push(`${name}と、みそ汁`)
      if (read(`${name}と、みそ汁`).length !== 2) bad.push(`${name}と、みそ汁（品数）`)
    }
    expect(bad).toEqual([])
  })
})

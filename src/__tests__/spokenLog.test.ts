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

  it('「のり」はのり弁当ではなく焼きのり、「中華そば」はラーメン、「ナン」はチキン南蛮ではない（D-036）', () => {
    expect(read('ご飯とみそ汁とのり')).toEqual([['ご飯', 234, 'exact'], ['みそ汁', 40, 'exact'], ['のり', 10, 'exact']])
    expect(read('のり2枚')[0][1]).toBe(20)
    expect(read('のり弁当')[0][1]).toBe(700)
    expect(read('のり塩ポテチ')[0][1]).toBe(330)
    expect(read('中華そば')[0][1]).toBe(480)
    expect(read('ナン')[0][1]).toBe(260)
    expect(read('チキン南蛮')[0][1]).toBe(650)
    // 「のり」が付く料理は、その料理のまま（確認役の指摘3）
    for (const [t, kcal] of [['海苔弁当', 700], ['海苔弁', 700], ['のりしおポテトチップス', 330], ['のりトースト', 220], ['のりおにぎり', 180], ['のりせんべい', 100], ['青のり焼きそば', 530], ['韓国のり', 10]] as const)
      expect([t, read(t).map((x) => x[1])]).toEqual([t, [kcal]])
    // 前の料理を消して、のりだけにしない
    for (const t of ['鮭の塩焼きのり', '目玉焼きのり', '焼きのりみそ汁', 'ナンカレー']) expect([t, read(t)[0][1]]).toEqual([t, null])
  })

  it('「合計500kcal」を料理にしない。1品ならその値、2品以上なら値を変えずに確かめてもらう（D-039）', () => {
    const flags = (t: string, day = false) => parseSpoken(t, [], day).map((i) => [i.name, i.choices[0]?.kcal ?? null, i.unsureAmount])
    const both = [['パン', 150, true], ['牛乳', 130, true]]
    for (const t of ['パンと牛乳、合計500kcal', 'パンと牛乳で合計500kcal', 'パン、牛乳、合わせて約500キロカロリーでした', 'パンと牛乳を食べて、全部で500kcalくらい'])
      expect([t, flags(t)]).toEqual([t, both])
    expect(flags('おにぎり2個、全部で200kcal')).toEqual([['おにぎり 2個', 200, true]])
    // 1日分の文の「合計」は、その食事だけの合計とは限らない
    expect(flags('ラーメン、合計1200kcal', true)).toEqual([['ラーメン', 480, true]])
    // 先に合計だけを言ったときは、確かめるまで記録できない
    expect(flags('合計500kcal、パン')).toEqual([['合計500kcal', null, false], ['パン', 150, false]])
  })

  it('合計のあとに料理が続いても、助詞がどの形でも、「合計」を料理にせず、前の料理に注意を出す（確認役の指摘1・2）', () => {
    const flags = (t: string) => parseSpoken(t, []).map((i) => [i.name, i.choices[0]?.kcal ?? null, i.unsureAmount])
    expect(flags('ラーメン合計900kcalとビール')).toEqual([['ラーメン', 900, true], ['ビール', 140, false]])
    expect(flags('ラーメンと餃子で合計900kcalとビール')).toEqual([['ラーメン', 480, true], ['餃子', 300, true], ['ビール', 140, false]])
    expect(flags('くだもの合計500kcal')).toEqual([['くだもの', 500, true]])
    for (const n of ['さつまいも', 'じゃがいも', '焼きいも', 'もも', '鶏もも']) expect(flags(`${n}合計200kcal`)).toEqual([[n, 200, true]])
    expect(flags('さつまいもも合計200kcal')[0][0]).toBe('さつまいも')
    expect(flags('パン合計500kcalととんかつ')).toEqual([['パン', 500, true], ['とんかつ', 450, false]])
    expect(flags('合計たぶん500kcal')).toEqual([['合計たぶん', null, false]])
    expect(flags('全部のせラーメン900kcal')).toEqual([['全部のせラーメン', 900, false]])
    // 2品以上のときは、言う前と同じ値のまま（くだものは食品の表にない）
    for (const [two, kcal] of [[['ラーメン', '餃子'], [480, 300]], [['トマト', '肉じゃが'], [40, 300]], [['とまと', 'くだもの'], [40, null]]] as const)
      for (const word of ['合計', '全部', 'トータル', '合わせて', '総計'])
        for (const p of ['', 'で', 'は', 'の', 'が', 'を', 'も', 'と', '、', ' '])
          for (const m of ['', 'で', 'は', 'が'])
            for (const after of ['', 'とビール', '、ビール', ' ビール', 'もビール', 'ビール', 'くらいとビール']) {
              const t = `${two.join('と')}${p}${word}${m}900kcal${after}`
              const got = flags(t)
              expect([t, got.map((g) => g[0])]).toEqual([t, after ? [...two, 'ビール'] : two])
              expect([t, got.slice(0, 2).map((g) => [g[1], g[2]])]).toEqual([t, kcal.map((k) => [k, k !== null])])
            }
  }, 20000)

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

  it('0 kcal の食品の記録があっても、「コーラ」は 0 kcal にならない（D-028、確認役の指摘）', () => {
    for (const name of ['ゼロコーラ', 'コーラ（ゼロ）', 'コーラゼロ']) {
      const past = [meal(name, 0), meal(name, 0, '2026-12-21')]
      expect(read('コーラ', past)[0][1]).toBe(225)
      expect(read('コーラ500ml', past)[0][1]).toBe(225)
      expect(read('ハンバーガーとコーラ', past).map((r) => r[1])).toEqual([260, 225])
      expect(read(name, past)).toEqual([[name.normalize('NFKC'), 0, 'exact']])
    }
    // ほかの食品も：0 kcal の食品だけを記録した人に、カロリーのある食品の名前で 0 を出さない
    const zero = foods.filter((f) => f.kcal === 0).map((f) => meal(f.name, 0))
    const bad = foods.filter((f) => f.kcal > 0).flatMap((f) => f.terms).filter((t) => read(t, zero)[0]?.[1] === 0 && read(t)[0]?.[1] !== 0)
    expect(bad).toEqual([])
  })

  it('「コカ・コーラゼロ」を2品に分けない（確認役の指摘）', () => {
    for (const t of ['コカ・コーラゼロ', 'コカ・コーラ ゼロ', 'コカコーラゼロ', 'コーラ ゼロ', 'コカ・コーラゼロ500ml', 'コカ・コーラ ゼロ 500ml']) {
      expect([t, read(t).map((r) => r[1])]).toEqual([t, [0]])
    }
    expect(read('コカ・コーラ').map((r) => r[1])).toEqual([225])
    expect(read('コカ・コーラとゼロコーラ').map((r) => r[1])).toEqual([225, 0])
  })

  it('全食品のよみ：量を前に置いても後ろに置いても同じに読む。名前の最後の「と」「も」「だけ」を削らない（確認役の指摘）', () => {
    const bad: string[] = []
    for (const t of new Set(foods.flatMap((f) => f.terms))) {
      for (const n of ['1個', '2個', '1皿', '3本', '半袋', 'ふたつ']) {
        // （）の付いた名前は、話し言葉では出ないので除く
        if (/[()]/.test(t)) continue
        const [head, tail] = [read(`${n}の${t}`), read(`${t}${n}`)]
        if (JSON.stringify(head) !== JSON.stringify(tail)) bad.push(`${n}の${t}: ${JSON.stringify(head)} / ${JSON.stringify(tail)}`)
      }
      for (const tail of ['だけ', 'と、', 'だけと、']) {
        if (read(`${t}${tail}`)[0]?.[1] !== read(t)[0]?.[1]) bad.push(`${t}${tail}`)
      }
    }
    expect(bad).toEqual([])
    // 表にない名前も削らない
    expect(read('1袋のえのきだけ')).toEqual([['えのきだけ 1袋', null, 'unknown']])
    expect(read('3本のさつまいも')).toEqual([['さつまいも 3本', null, 'unknown']])
    expect(read('2個のバナナも')).toEqual([['バナナ 2個', 90, 'exact']])
    expect(read('おにぎり2個だけと、みそ汁').map((r) => r[1])).toEqual([360, 40])
  })

  it('区切りのない「半パック」でも、前の料理を黙って消さない（確認役の指摘）', () => {
    for (const c of ['半パック', '半袋', '1パック', '2ピース', '100グラム', '50ミリリットル', '2コ', '3ケ']) {
      const items = read(`もずく${c}ご飯`)
      expect([c, items.length > 1 || items[0][2] === 'unknown']).toEqual([c, true])
    }
  })

  it('「もの」で終わる名前・「2個の〜も」・「コーラ・ゼロ」・「650kcalの〜」を読む（2026-12-27）', () => {
    const fruit = [meal('くだもの', 88)]
    expect(read('くだもの1皿', fruit)).toEqual([['くだもの 1皿', 88, 'exact']])
    expect(read('くだもの', fruit)[0][1]).toBe(88)
    expect(read('くだもの1皿')[0][0]).toBe('くだもの 1皿')
    expect(read('ぺぺろんちーのの2皿')[0][0]).toBe('ぺぺろんちーの 2皿')
    expect(read('2個のミニトマトも')[0][0]).toBe('ミニトマト 2個')
    expect(read('カレーと2個のミニトマトも').map((r) => r[0])).toEqual(['カレー', 'ミニトマト 2個'])
    for (const t of ['コーラ・ゼロ', 'コカ・コーラ・ゼロ', 'コーラ・ゼロ 500ml']) expect([t, read(t).map((r) => r[1])]).toEqual([t, [0]])
    expect(read('コーラ・ポテト').map((r) => r[1])).toEqual([225, 410])
    // 前に置いたカロリーを捨てない
    expect(read('650kcalの弁当とお茶')).toEqual([['弁当', 650, 'exact'], ['お茶', 0, 'exact']])
  })

  it('量とカロリーの両方を言ったとき：個数を無視せず、迷うものは確かめてもらう（確認役の指摘）', () => {
    // [文, 記録する名前, カロリー, 確かめてもらうか]
    const cases: [string, string, number | null, boolean][] = [
      ['100kcalのおにぎり2個', 'おにぎり 2個', 200, true],
      ['100kcalのおにぎりを2個食べた', 'おにぎり 2個', 200, true],
      ['100kcalのおにぎりふたつも', 'おにぎり ふたつ', 200, true],
      ['140kcalのビール2本', 'ビール 2本', 280, true],
      ['650kcalの弁当2個', '弁当 2個', 1300, true],
      ['100kcalのプリン1個', 'プリン 1個', 100, false],
      ['約650kcalの弁当', '弁当', 650, false],
      ['500kcalのごはん大盛り', 'ごはん 大盛り', 500, true],
      ['312kcalのごはん200g', 'ごはん 200g', 312, true],
      ['120kcalのおーとみーる', 'おーとみーる', 120, false],
      ['おにぎり2個200kcal', 'おにぎり 2個', 200, true],
      ['おにぎり2個で約200kcal', 'おにぎり 2個', 200, true],
      ['おにぎり1個200kcal', 'おにぎり 1個', 200, false],
      ['ごはん200g312kcal', 'ごはん 200g', 312, false],
      // 使い方が分からない・大きすぎるカロリーは、入れてもらう
      ['2個の100kcalのおにぎり', '100kcalのおにぎり 2個', null, false],
      ['6000kcalの弁当2個', '弁当 2個', null, false],
      ['弁当99999kcal', '弁当', null, false],
    ]
    for (const [text, name, kcal, unsure] of cases) {
      const [i, ...more] = parseSpoken(text, [])
      expect([text, i.name, i.choices[0]?.kcal ?? null, i.unsureAmount, more.length]).toEqual([text, name, kcal, unsure, 0])
      // 後ろに料理が続いても同じ
      if (!/食べた|も$/.test(text)) expect([text, read(`${text}とみそ汁`)]).toEqual([text, [[name, kcal, i.match], ['みそ汁', 40, 'exact']]])
    }
  })

  it('カロリーを含む名前で記録したものは、その記録を使う（確認役の指摘）', () => {
    expect(read('100kcalゼリー', [meal('100kcalゼリー', 100)])).toEqual([['100kcalゼリー', 100, 'exact']])
    expect(read('プロテインバー200kcal 2本', [meal('プロテインバー200kcal 2本', 400)])[0][1]).toBe(400)
    expect(read('80kcalアイス', [meal('80kcalアイス', 80)])[0][1]).toBe(80)
    expect(parseSpoken('80kcalアイス2個', [meal('80kcalアイス', 80)])[0].choices[0]).toMatchObject({ kcal: 160, unsure: true })
    for (const t of ['100kcalのゼリー', '100kcalのゼリーも', '100kcalのゼリーだけ']) expect([t, read(t, [meal('100kcalのゼリー', 90)])[0][1]]).toEqual([t, 90])
    expect(read('100kcalのゼリーを2個', [meal('100kcalのゼリー 2個', 170)])[0][1]).toBe(170)
  })

  it('全食品：言ったカロリーを、注意なしで別の値にしない（確認役の指摘）', () => {
    const bad: string[] = []
    const names = [...new Set(foods.flatMap((f) => [f.name.replace(/（.*?）/g, ''), ...f.terms]))].filter((t) => !/[()]|大盛/.test(t))
    for (const t of names) {
      for (const [amount, n] of [['', 1], ['1個', 1], ['2個', 2], ['3本', 3], ['ふたつ', 2], ['半分', 1], ['200g', 1]] as const) {
        for (const [text, want] of [[`120kcalの${t}${amount}`, 120 * n], [`${t}${amount}120kcal`, 120]] as const) {
          const items = parseSpoken(text, [])
          if (items.length !== 1 || items[0].choices[0]?.kcal !== want) bad.push(text)
          else if (n > 1 && !items[0].unsureAmount) bad.push(`${text}（注意なし）`)
        }
      }
    }
    expect(bad).toEqual([])
  })

  it('器の名前を含めて記録したものは、そのカロリーを使う（確認役の指摘）', () => {
    const past = [meal('牛乳コップ 1杯', 200)]
    expect(read('牛乳コップ1杯', past)[0][1]).toBe(200)
    expect(read('牛乳 コップ 1杯', past)[0][1]).toBe(200)
    expect(read('パンと牛乳コップ1杯', past).map((r) => r[1])).toEqual([150, 200])
    expect(read('牛乳コップ1杯とコップ1杯の豆乳', past).map((r) => r[1])).toEqual([200, 110])
    expect(read('ミルクコップ1杯', [meal('みるくコップ1杯', 180)])[0][1]).toBe(180)
    expect(read('牛乳コップ1杯', [meal('謎(*+?[コップ', 1)])[0][1]).toBe(130) // 記号を含む名前で壊れない
    expect(read('牛乳コップ1杯')[0][1]).toBe(130)
  })
})

describe('料理のあとに、区切ってカロリーだけを言う（D-037）', () => {
  const full = (text: string) => parseSpoken(text, []).map((i) => [i.name, i.choices[0]?.kcal ?? null, i.unsureAmount])

  it('すぐ前の1品の値にして、確かめてもらう', () => {
    for (const t of ['おにぎり2個、200kcal', 'おにぎり2個食べて200kcal', 'おにぎり2個。約200キロカロリー', 'おにぎり2個、200kcalです', 'おにぎり2個、200kcalくらいでした', 'おにぎり2個食べて200kcalだった']) {
      expect(full(t)).toEqual([['おにぎり 2個', 200, true]])
    }
    expect(full('おにぎり2個、200kcal、みそ汁')).toEqual([['おにぎり 2個', 200, true], ['みそ汁', 40, false]])
    // 見つからない料理も、言ったカロリーで記録できる
    expect(full('なぞ料理、300kcal')).toEqual([['なぞ料理', 300, true]])
  })

  it('どの分か分からないときは値を変えず、どれも確かめてもらう', () => {
    const plain = parseSpoken('食パンと牛乳', []).map((i) => i.choices[0].kcal)
    expect(full('食パンと牛乳、300kcal')).toEqual([['食パン', plain[0], true], ['牛乳', plain[1], true]])
    expect(full('おにぎり2個+200kcal')).toEqual([['おにぎり 2個', 360, true]])
    // 合計かもしれない（確認役の指摘）。並べ方によらず、前の料理すべてに注意を出す
    for (const t of ['食パン、牛乳、500kcal', '食パン食べて、牛乳飲んで、500kcal', '食パン+牛乳、500kcal']) {
      expect(full(t)).toEqual([['食パン', plain[0], true], ['牛乳', plain[1], true]])
    }
    expect(full('おにぎり、食パンと牛乳、900kcal').map((i) => i[2])).toEqual([true, true, true])
    // 1品ずつ値を言う形は、それぞれの値
    expect(full('食パン、200kcal、牛乳、100kcal')).toEqual([['食パン', 200, true], ['牛乳', 100, true]])
    expect(full('おにぎり2個200kcal、300kcal')).toEqual([['おにぎり 2個', 200, true]])
  })
})

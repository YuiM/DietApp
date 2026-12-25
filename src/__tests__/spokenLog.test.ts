import { describe, expect, it } from 'vitest'
import type { MealEntry } from '../types'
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
    expect(read('カレーうどん')).toEqual([['カレーうどん', 320, 'near']])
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
    const a = (n: number, counter: string) => ({ text: '', n, counter })
    expect(servings(a(2, '枚'), '1枚')).toBe(2)
    expect(servings(a(500, 'ml'), 'コップ1杯 200ml')).toBe(2.5)
    expect(servings(a(8, '貫'), '10貫')).toBe(0.8)
    expect(servings(a(2, '人前'), '5個')).toBe(2)
    expect(servings(a(100, 'g'), '1皿')).toBeNull()
  })
})

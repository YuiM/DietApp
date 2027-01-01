import type { MealEntry } from './types'
import { foods, normalize, type Food } from './foods'

/**
 * ことばでまとめて記録（D-023 段階1）。「おにぎり2個とみそ汁」のような文を、料理・量・カロリーに分ける。
 * 文は端末のキーボード（音声入力を含む）から入る。すべて端末内で計算し、通信も AI も使わない。
 */

/** 1回に読み取る文字数の上限 */
export const SPOKEN_MAX = 200

export interface SpokenChoice {
  /** もとにした食品（または前に記録した料理）の名前 */
  name: string
  kcal: number
  /** 言った量を確かに換算できていない（注意を出して、利用者に確かめてもらう） */
  unsure?: boolean
}

export interface SpokenItem {
  /** 編集した値を結び付けるための目印（言った言葉＋何回目か） */
  key: string
  /** 記録する名前（言った量を含む。例：おにぎり 2個） */
  name: string
  /** 候補。先頭が最初に選ばれる。空なら見つからなかった（カロリーは手で入れる） */
  choices: SpokenChoice[]
  /** exact＝言葉が食品と一致、near＝近いもので代用、unknown＝見つからない */
  match: 'exact' | 'near' | 'unknown'
  /** 最初に選ばれる候補の量が確かではない（choices[0].unsure と同じ） */
  unsureAmount: boolean
}

const CHOICE_LIMIT = 5

// ---- 量 ----

const KANJI = '一二三四五六七八九'
const WAGO: Record<string, number> = {
  ひとつ: 1, ふたつ: 2, みっつ: 3, よっつ: 4, いつつ: 5, むっつ: 6, ななつ: 7, やっつ: 8, ここのつ: 9,
}
const NUM = `(?:\\d+(?:\\.\\d+)?|[${KANJI}]?十[${KANJI}]?|[${KANJI}])`
const COUNTER = '(?:個|コ|ケ|こ|つ|本|枚|杯|膳|皿|切れ|貫|粒|人前|人分|食|パック|袋|缶|束|玉|ピース|合|丁|房|品|グラム|ミリリットル|ミリ|ml|cc|g)'

function toNumber(s: string): number {
  if (/^\d/.test(s)) return Number(s)
  const i = s.indexOf('十')
  if (i < 0) return KANJI.indexOf(s) + 1
  return (i > 0 ? KANJI.indexOf(s[0]) + 1 : 1) * 10 + (i < s.length - 1 ? KANJI.indexOf(s[i + 1]) + 1 : 0)
}

interface Amount {
  /** 言ったとおりの書き方（記録する名前に付ける） */
  text: string
  n: number
  /** 単位。null は「2」だけ、half は「半分」、big は「大盛り」 */
  counter: string | null
}

const RE_TAIL = new RegExp(`^(.+?)(${NUM})(${COUNTER})(半)?(?:くらい|ぐらい|ほど)?$`, 'i')
const RE_HEAD = new RegExp(`^(${NUM})(${COUNTER})(半)?の(.+)$`, 'i')
/** 「ポテチ半袋」「豆腐半丁」 */
const HALF_COUNTER = '半(個|本|枚|杯|膳|皿|切れ|人前|パック|袋|缶|玉|丁)'
const RE_HALF_TAIL = new RegExp(`^(.*[^\\d${KANJI}十])${HALF_COUNTER}$`)
const RE_HALF_HEAD = new RegExp(`^${HALF_COUNTER}の(.+)$`)
const RE_WAGO_TAIL = new RegExp(`^(.+?)(${Object.keys(WAGO).join('|')})$`)
const RE_WAGO_HEAD = new RegExp(`^(${Object.keys(WAGO).join('|')})の(.+)$`)

const allTerms = new Set(foods.flatMap((f) => f.terms))
/** 「おにぎりを」の「を」など。「肉じゃが」「くだもの」や前に記録した名前のように、名前の最後のときは残す */
const dropParticle = (base: string, history?: ReadonlyMap<string, unknown>) =>
  /.[をがはの]$/.test(base) && !/もの$/.test(base) && !allTerms.has(normalize(base)) && !history?.has(normalize(base)) ? base.slice(0, -1) : base

/** 「おにぎり2個」を「おにぎり」と量に分ける。量がなければ amount は null */
export function splitAmount(s: string, history?: ReadonlyMap<string, unknown>): { base: string; amount: Amount | null } {
  let m = RE_TAIL.exec(s)
  if (m) return amountOf(dropParticle(m[1], history), m[2], m[3], !!m[4], s)
  m = RE_HEAD.exec(s)
  if (m) return amountOf(m[4], m[1], m[2], !!m[3], s)
  m = RE_HALF_TAIL.exec(s)
  if (m) return { base: dropParticle(m[1], history), amount: { text: `半${m[2]}`, n: 0.5, counter: m[2] } }
  m = RE_HALF_HEAD.exec(s)
  if (m) return { base: m[2], amount: { text: `半${m[1]}`, n: 0.5, counter: m[1] } }
  m = RE_WAGO_TAIL.exec(s)
  if (m) return { base: dropParticle(m[1], history), amount: { text: m[2], n: WAGO[m[2]], counter: 'つ' } }
  m = RE_WAGO_HEAD.exec(s)
  if (m) return { base: m[2], amount: { text: m[1], n: WAGO[m[1]], counter: 'つ' } }
  m = /^(.+?)(半分|大盛り?|大盛)$/.exec(s) ?? null
  if (m) return { base: dropParticle(m[1], history), amount: portion(m[2]) }
  m = /^(半分|大盛り?)の?\s*(.+)$/.exec(s)
  if (m) return { base: m[2], amount: portion(m[1]) }
  // 「おにぎり2」。商品名の数字（コーラ500 など）を量と間違えないよう、小さい数だけ
  m = /^(.*[^\d.])(\d{1,2})$/.exec(s)
  if (m && Number(m[2]) >= 1 && Number(m[2]) <= 20) {
    return { base: m[1], amount: { text: `×${Number(m[2])}`, n: Number(m[2]), counter: null } }
  }
  return { base: s, amount: null }
}

const portion = (text: string): Amount =>
  text === '半分' ? { text, n: 0.5, counter: 'half' } : { text: '大盛り', n: 1.5, counter: 'big' }

const WEIGHT: Record<string, string> = { グラム: 'g', ミリリットル: 'ml', ミリ: 'ml', cc: 'ml' }
function amountOf(base: string, num: string, rawCounter: string, half: boolean, whole: string): { base: string; amount: Amount | null } {
  const c = rawCounter.toLowerCase()
  const counter = WEIGHT[c] ?? (/^[コケこ]$/i.test(rawCounter) ? '個' : c)
  const n = toNumber(num) + (half ? 0.5 : 0)
  const max = counter === 'g' || counter === 'ml' ? 5000 : 99
  if (!(n > 0) || n > max) return { base: whole, amount: null }
  return { base, amount: { text: `${num}${rawCounter}${half ? '半' : ''}`, n, counter } }
}

/** 食品の単位（「コップ1杯 200ml」「板チョコ1/2枚」）から、数え方ごとの数を取り出す */
function unitCounts(unit: string): Map<string, number> {
  const out = new Map<string, number>()
  for (const m of unit.matchAll(/(\d+)(?:\/(\d+))?(個|本|枚|杯|皿|切れ|貫|粒|人前|食|パック|袋|束|ピース|合|丁|房|品|ml|g)/g)) {
    out.set(m[3], Number(m[1]) / Number(m[2] ?? 1))
  }
  if (/缶/.test(unit)) out.set('缶', 1)
  return out
}

/** 1人分ずつ器に盛るもの。どれで数えても1つが1人前 */
const BOWL = ['杯', '皿', '人前', '食']

/**
 * 言った量が、食品の1人前（unit）の何倍か。
 * - 単位に同じ数え方があれば割り算する（「唐揚げ3個」は1人前5個なので 0.6 倍）
 * - 言い換えとして確かなもの（「ラーメン2つ」＝2杯）だけ、そのまま人前の数にする
 * - それ以外は sure: false。大きくずれた数字を黙って出さないため、scale は控えめに（たいてい1人前）する
 */
export function servings({ n, counter }: Pick<Amount, 'n' | 'counter'>, unit: string): { scale: number; sure: boolean } {
  const has = unitCounts(unit)
  // 4人前を超えるのは、数え方の食い違い（板チョコと小さいチョコの「5枚」など）のことが多いので、確かめてもらう
  const sure = (scale: number) => ({ scale, sure: scale <= 4 })
  const guess = (scale: number) => ({ scale, sure: false })
  const isBowl = BOWL.some((c) => has.has(c))

  if (counter === 'big') return guess(n)
  if (counter === 'half') {
    // 1/2個が1人前のりんごの「半分」は、1人前
    const part = [...has.values()].find((v) => v < 1)
    return part ? sure(n / part) : sure(n)
  }
  const c = counter === '膳' ? '杯' : counter === '人分' ? '人前' : counter
  if (c !== null && has.has(c)) return sure(n / has.get(c)!)

  switch (c) {
    case null: // 「おにぎり2」
    case 'つ':
      if (has.has('個')) return sure(n / has.get('個')!)
      if (has.has('杯') && n <= 4) return sure(n) // ラーメン2つ
      if (isBowl && n <= 4) return guess(n) // 「カレー2つ」は2皿だが、「天ぷら2つ」は2切れかもしれない
      if ((has.get('本') ?? has.get('枚')) === 1 && n <= 4) return guess(n)
      return guess(1)
    case '人前':
    case '食':
      // 1本・1個ずつの食品（焼き鳥など）は、何本で1人前か分からない
      return isBowl || [...has.values()].some((v) => v >= 2 && v < 20) ? sure(n) : guess(n)
    case '杯':
    case '皿':
      if (isBowl) return sure(n)
      if (c === '皿' && has.has('貫')) return guess((n * 2) / has.get('貫')!) // 回転寿司は1皿2貫が多い
      return n <= 4 ? guess(n) : guess(1)
    case '本':
    case '缶':
      return (has.has('ml') || has.has('缶')) && n <= 6 ? guess(n) : guess(1) // 缶・ペットボトルの大きさは分からない
    case '玉':
      return n <= 4 ? guess(n) : guess(1)
    default:
      return guess(1)
  }
}

// ---- 食品との照合 ----

interface Hit {
  match: 'exact' | 'near'
  foods: Food[]
}

/** お味噌汁・ご飯 などの「お」「ご」を除いた形も試す */
const variants = (key: string) => (/^[おご御]./.test(key) && key.length >= 3 ? [key, key.slice(1)] : [key])

const baseName = (f: Food) => normalize(f.name.replace(/（.*?）/g, ''))

/** 語が丸ごと一致する食品。名前そのもの → 名前に含む → よみだけ の順 */
function exactFoods(key: string): Food[] {
  // よみだけが一致するときは、その食品の主なよみ（先に書いたもの）を先に。「てんぷら」は天ぷらうどんより天ぷら
  const rank = (f: Food) =>
    baseName(f) === key || normalize(f.name) === key ? 0 : normalize(f.name).includes(key) ? 1 : 2 + f.terms.indexOf(key)
  return foods.filter((f) => f.terms.includes(key)).sort((a, b) => rank(a) - rank(b))
}

const foodTerms = [...new Set(foods.flatMap((f) => f.terms))].filter((t) => t.length >= 2)
// 正規化した文（カタカナはひらがな）に当てるので、単位も同じ形にする（「半パック」→「半ぱっく」）
const RE_COUNT = new RegExp(`${NUM}${normalize(COUNTER)}|(?:${Object.keys(WAGO).join('|')})|半分|大盛|${normalize(HALF_COUNTER)}`, 'i')

/** 「のりトースト」「青のり焼きそば」の「のり」は、上にのせるもの。ほぼ 0 kcal なので、消えても前の料理が消えたとはみなさない */
const NORI = ['のり', '海苔']
const frontTerms = foodTerms.filter((t) => !NORI.some((n) => t.endsWith(n)))

/** 後ろの語だけで決めると、前の料理が消えてしまうか（別の食品・量・つなぎの言葉が残っている） */
function losesFront(rest: string): boolean {
  if (RE_COUNT.test(rest) || (!NORI.includes(rest) && foods.some((f) => f.terms.includes(rest)))) return true
  if (rest.endsWith('の')) return false // 「チーズの」サンドイッチ は、サンドイッチの説明
  return /[にやもをがはで]$/.test(rest) || frontTerms.some((t) => rest.includes(t))
}

/** 「ミニトマト」のように、後ろが食品の名前で終わるか */
const endsWithFood = (s: string) => {
  const key = normalize(s)
  return foodTerms.some((t) => t.length >= 3 && key.endsWith(t))
}

function findFoods(key: string): Hit | null {
  for (const k of variants(key)) {
    const hit = exactFoods(k)
    if (hit.length) return { match: 'exact', foods: hit }
  }
  // 「わかめの味噌汁」「カレーうどん」：料理名は後ろの語が本体なので、後ろがいちばん長く一致するもの
  for (let i = 1; i <= key.length - 2; i++) {
    const hit = exactFoods(key.slice(i))
    if (hit.length === 0) continue
    const front = key.slice(0, i)
    // 「鮭の塩焼きのり」を焼きのり 10 kcal だけにしない。のりは、種類と分かるときだけ
    if (NORI.some((n) => key.endsWith(n)) && !/^(?:韓国|味|味付け?|味つけ|青|生|刻み|きざみ)の?$/.test(front)) return null
    const rest = front.replace(/の$/, '')
    // 「ツナマヨおにぎり」：前の部分も名前やよみにあれば、その種類（「うどん天ぷらうどん」のような並べ書きは除く）
    const kinds = key.slice(i).includes(rest) ? [] : hit.filter((f) => baseName(f) !== rest && (f.terms.includes(rest) || normalize(f.name).includes(rest)))
    if (kinds.length) return { match: 'exact', foods: kinds }
    return losesFront(front) ? null : { match: 'near', foods: hit }
  }
  // 途中まで：食品の名前・よみに含まれる
  if (key.length >= 2) {
    const part = foods.filter((f) => f.terms.some((t) => t.includes(key)))
    if (part.length) return { match: 'near', foods: part.sort((a, b) => a.name.length - b.name.length) }
  }
  return null
}

// ---- 文を料理ごとに分ける ----

const MEAL = '(?:朝|昼|夕|晩|夜)(?:ご飯|御飯|ごはん|食)'
const RE_LEAD = new RegExp(`^(?:えっ?と|えー+と?|あとは?|それと|と(?=[^ぁ-んー])|今日[はの]?|きょうは|${MEAL}(?:には|に|は|の(?=.))|お?昼(?:には|に|は)|(?:朝|夕方|晩|夜)(?:には|に|は)|\\s)+`)
const RE_MEAL_ONLY = new RegExp(`^(?:${MEAL}|[とやか])$`)

/** 前後の言い回し（「今日は」「〜を食べました」）を落とす。食事の名前だけ（「朝ごはん」）は料理ではないので空にする */
function trimFiller(s: string): string {
  const t = s
    .replace(RE_LEAD, '')
    .replace(/(?:食べました|食べた|たべました|たべた|飲みました|飲んだ|のみました|のんだ|いただきました|でした|だった|です)$/, '')
    .replace(/を$/, '')
    .trim()
  return RE_MEAL_ONLY.test(t) ? '' : t
}

interface Parsed {
  /** 記録する名前 */
  name: string
  choices: SpokenChoice[]
  match: SpokenItem['match']
  unsureAmount: boolean
  /** カロリーを言葉で言った */
  saidKcal?: boolean
  /** saidKcal のとき、名前が食品の表か記録にある（「120kcalのおーとみーる」を「と」で切らない） */
  knownName?: boolean
}

interface Past {
  name: string
  kcal: number
  count: number
}

type History = Map<string, Past>

/** 前に記録した料理（名前ごとに、最後に記録したカロリーと回数） */
function historyOf(meals: MealEntry[]): History {
  const out: History = new Map()
  const last = new Map<string, string>()
  for (const m of meals) {
    const key = normalize(m.name)
    if (!key) continue
    const prev = out.get(key)
    const newer = !prev || m.date >= last.get(key)!
    out.set(key, { name: newer ? m.name : prev.name, kcal: newer ? m.kcal : prev.kcal, count: (prev?.count ?? 0) + 1 })
    if (newer) last.set(key, m.date)
  }
  return out
}

const KCAL = '\\s*(?:kcal|キロカロリー|カロリー)'
const RE_KCAL = new RegExp(`(?:約|およそ|だいたい)?(\\d+(?:\\.\\d+)?)${KCAL}$`, 'i')
/** 「650kcalの弁当」 */
const RE_KCAL_HEAD = new RegExp(`^(?:約|およそ|だいたい)?(\\d+(?:\\.\\d+)?)${KCAL}の(.+)$`, 'i')
const RE_HAS_KCAL = new RegExp(`\\d${KCAL}`, 'i')

/**
 * カロリーを言った料理。量も言ったときは、
 * - 「100kcalのおにぎり2個」：1個の値とみて個数を掛ける。全部での値かもしれないので、確かめてもらう
 * - 「おにぎり2個200kcal」：全部での値とみて、そのまま。1個の値かもしれないので、2個以上なら確かめてもらう
 * - 「500kcalのごはん大盛り」「200gのごはん312kcal」：重さや盛りには掛けない（前に置いたときは確かめてもらう）
 */
function withSaidKcal(text: string, said: number, isHead: boolean, history: History): Parsed {
  const { base, amount } = splitAmount(text, history)
  const name = amount ? `${base} ${amount.text}` : text
  const counted = amount !== null && !['g', 'ml', 'half', 'big'].includes(amount.counter ?? '')
  const kcal = Math.round(isHead && counted ? said * amount.n : said)
  const unsure = amount !== null && (isHead ? !(counted && amount.n === 1) : counted && amount.n !== 1)
  // 大きすぎる値は、言い間違い・聞き間違いとみて入れてもらう。「合計」は料理ではない（その名前で記録したものは除く）
  const isTotal = RE_TOTAL_NAME.test(base) && !history.has(normalize(base))
  if (kcal > 10000 || isTotal) return { name, choices: [], match: 'unknown', unsureAmount: false }
  return { name, choices: [{ name, kcal, unsure }], match: 'exact', unsureAmount: unsure, saidKcal: true, knownName: exactFoods(normalize(base)).length > 0 || history.has(normalize(base)) }
}

/** カロリーだけの言葉（「200kcal」「約200キロカロリーくらいでした」） */
const RE_KCAL_ONLY = new RegExp(`^(?:約|およそ|だいたい)?(\\d+(?:\\.\\d+)?)${KCAL}(?:くらい|ぐらい|ほど)?(?:です|でした|だった)?$`, 'i')

/**
 * 「合計500kcal」「全部で500kcalくらいでした」（D-039）。後ろが「の」のとき（「合計500kcalの弁当」）は、料理の説明なので除く。
 * 末尾の否定は、「くらい」などを読み残して「の」を見落とさないためのもの
 */
const TOTAL_WORD = '(?:合計|総計|トータル|全部|ぜんぶ|合わせて|あわせて)'
const TOTAL_END = 'くらい|ぐらい|ほど|程度|です|でした|だった|だと思(?:う|います)'
export const RE_TOTAL = new RegExp(
  `[(]?(?:${TOTAL_WORD}(?:カロリー)?(?:で|は|が)?[\\s、,:]*)+(?:約|およそ|だいたい)?(\\d+(?:\\.\\d+)?)${KCAL}(?:くらい|ぐらい|ほど|程度)?(?:です|でした|だった|だと思(?:う|います))?[)]?(?!の|${TOTAL_END})`,
  'gi',
)
/** 上で読めなかった形（「合計たぶん500kcal」）でも、「合計」を料理の名前にしない */
const RE_TOTAL_NAME = /合計|総計|(?:トータル|全部|ぜんぶ|合わせて|あわせて)[ではがの]*$/
/** 合計の印（入力には出てこない文字で囲む） */
const RE_TOTAL_MARK = /^\u0001([\d.]+)\u0001$/

/** 合計の言葉を、前後の料理から切り離して印にする。すぐ前後のつなぎの言葉（「の合計」「合計900kcalと」）は、食品の名前の一部でなければ除く */
function markTotals(text: string, history: History): string {
  const names = [...allTerms, ...history.keys()]
  const parts = text.replace(/\u0001/g, '').split(RE_TOTAL) // [文, 数, 文, 数, …, 文]
  return parts
    .map((p, i) => {
      if (i % 2) return `、\u0001${p}\u0001、`
      let t = p
      if (i < parts.length - 1) {
        t = t.trimEnd()
        const key = normalize(t)
        if (/[でのがはをもと]$/.test(t) && !/(?:もの|いも|(?:^|[^い])もも)$/.test(t) && !names.some((n) => /[でのがはをもと]$/.test(n) && key.endsWith(n))) t = t.slice(0, -1)
      }
      if (i > 0) {
        t = t.trimStart()
        const key = normalize(t)
        if (/^[とやにもで]/.test(t) && !names.some((n) => /^[とやにもで]/.test(n) && key.startsWith(n))) t = t.slice(1)
      }
      return t
    })
    .join('')
}

/**
 * 料理（done。区切りごと）のあとに、区切りをはさんでカロリーだけを言ったとき（D-037）。
 * 値を言っていない料理が、すぐ前の1品だけなら、その値にする。「パン、牛乳、500kcal」のように2品以上あれば合計かもしれず、
 * 足し算（+）や、もう値を言った料理のあとも、どの分か分からないので値は変えない。どの場合も、前の料理すべてに注意を出す
 */
function withLaterKcal(done: { raw: string; parsed: Parsed }[][], said: number, plus: boolean) {
  const last = done[done.length - 1]
  const open = done.flat().filter((p) => !p.parsed.saidKcal)
  const target = open.length === 1 && last.length === 1 && last[0] === open[0] && !plus && said <= 10000 ? open[0] : null
  return done.map((parts) =>
    parts.map((p) => {
      if (p === target) {
        const choice: SpokenChoice = { name: p.parsed.name, kcal: Math.round(said), unsure: true }
        return { ...p, parsed: { ...p.parsed, choices: [choice], match: 'exact' as const, unsureAmount: true, saidKcal: true } }
      }
      return { ...p, parsed: { ...p.parsed, choices: p.parsed.choices.map((c) => ({ ...c, unsure: true })), unsureAmount: p.parsed.choices.length > 0 } }
    }),
  )
}

function resolve(raw: string, history: History): Parsed | null {
  let text = trimFiller(raw.trim())
  if (!text) return null
  // 「650kcalの弁当2個も」は、後ろの「弁当2個も」をふつうに読む
  // 「100kcalのゼリー」のように、カロリーを含む名前で記録したものは、その記録を使う
  const own = [text, text.replace(/(?:だけ)?[もと]$|だけ$/, '')].some((t) => {
    const { base, amount } = splitAmount(t, history)
    return [t, base, base + (amount?.text ?? '')].some((n) => history.has(normalize(n)))
  })
  const head = own ? null : RE_KCAL_HEAD.exec(text)
  if (head) text = head[2]
  // 「バナナも」「餃子3個と、」「サラダだけ」の後ろの言葉。「さつまいも」「2個のとまと」「1袋のえのきだけ」を削らないよう、
  // 残りが食品・記録と分かるか、量・カロリーで終わるときだけ
  const known = (t: string) => exactFoods(normalize(t)).length > 0 || history.has(normalize(t))
  if (!known(text) && !known(splitAmount(text, history).base)) {
    for (const tail of [/だけ[もと]$/, /[もと]$/, /だけ$/]) {
      const cut = text.replace(tail, '')
      if (!cut || cut === text) continue
      const { base, amount } = splitAmount(cut, history)
      const endsWithAmount = amount !== null && cut.startsWith(base)
      // 「2個のミニトマトも」：残りの後ろが食品の名前で終わる
      if (endsWithAmount || known(base) || RE_KCAL.test(cut) || (text === `${cut}も` && (amount !== null || !/[\dの]/.test(base)) && endsWithFood(base))) {
        text = cut
        break
      }
    }
  }
  // 「弁当650キロカロリー」：言ったカロリーをそのまま使う
  const said = head ?? RE_KCAL.exec(text)
  if (said) {
    if (!head) text = text.slice(0, said.index).replace(/[\sはがで]+$/, '')
    if (!text) return null
    if (!RE_HAS_KCAL.test(text)) return withSaidKcal(text, Number(said[1]), head !== null, history)
  }
  // 前に同じ言葉で記録したものがあれば、そのカロリー（直した値も次から効く）
  const spaced = splitAmount(text, history)
  const recordName = spaced.amount ? `${spaced.base} ${spaced.amount.text}` : text
  const same = history.get(normalize(recordName))
  // 「大盛りごはん」のように、量まで含めて食品の表にあるもの
  const whole = spaced.amount ? exactFoods(normalize(text)) : []
  if (same) {
    return withFoods(recordName, same, whole.length ? whole : (findFoods(normalize(spaced.base))?.foods ?? []), whole.length ? null : spaced.amount, history, 'exact', true)
  }
  if (whole.length) return withFoods(recordName, null, whole, null, history, 'exact')

  const key = normalize(spaced.base)
  if (!key) return null
  const past = history.get(key)
  // 「2個の100kcalのおにぎり」など、言ったカロリーの使い方が分からない。捨てずに確かめてもらう
  if (RE_HAS_KCAL.test(text) && !past) return { name: recordName, choices: [], match: 'unknown', unsureAmount: false }
  const hit = findFoods(key)
  if (past && hit?.match !== 'exact') {
    // 食品の表にない、自分で入れた料理。量を言ったら、その回数分
    const weight = spaced.amount && ['g', 'ml'].includes(spaced.amount.counter ?? '')
    const times = spaced.amount && !weight ? spaced.amount.n : 1
    return {
      name: recordName,
      choices: [{ name: past.name, kcal: Math.round(past.kcal * times), unsure: spaced.amount !== null }],
      match: 'exact',
      unsureAmount: spaced.amount !== null,
    }
  }
  if (!hit) return { name: recordName, choices: [], match: 'unknown', unsureAmount: false }
  return withFoods(recordName, past ?? null, hit.foods, spaced.amount, history, hit.match)
}

function withFoods(name: string, past: Past | null, list: Food[], amount: Amount | null, history: History, match: Parsed['match'], pastHasAmount = false): Parsed {
  // よく食べる種類を先に（「おにぎり」でいつもツナマヨの人にはツナマヨ）
  const times = (f: Food) => history.get(normalize(f.name))?.count ?? 0
  const sorted = [...list].sort((a, b) => times(b) - times(a))
  const scaleOf = (f: Food) => (amount ? servings(amount, f.unit) : { scale: 1, sure: true })
  const choices: SpokenChoice[] = []
  // 前に同じ言葉で記録したもの。量を言ったら掛けるが、前の1回分がどれだけだったかは分からないので注意を出す
  if (past) {
    // （「おにぎり 2個」のように量まで同じなら、前回の値そのまま）
    const times = amount && !pastHasAmount
    const scale = times && sorted[0] ? scaleOf(sorted[0]).scale : 1
    choices.push({ name: past.name, kcal: Math.round(past.kcal * scale), unsure: !!times })
  }
  for (const f of sorted.slice(0, CHOICE_LIMIT)) {
    if (choices.some((c) => c.name === f.name)) continue
    const { scale, sure } = scaleOf(f)
    // 自分が直して記録したカロリーを優先する
    const own = history.get(normalize(f.name))?.kcal
    const kcal = Math.round((own ?? f.kcal) * scale)
    choices.push({ name: f.name, kcal, unsure: !sure || (amount !== null && own !== undefined && own !== f.kcal) })
  }
  return { name, choices, match, unsureAmount: choices[0]?.unsure ?? false }
}

const isHiragana = (c: string | undefined) => c !== undefined && /[ぁ-ん]/.test(c)

/** 量のすぐ後ろ。「の」や「入り・切り」などが続くときは、まだ料理の途中 */
const RE_AFTER_AMOUNT = new RegExp(`${NUM}${COUNTER}半?(?:くらい|ぐらい|ほど)?(?:だけ)?(?=[^\\s・とのをがはも半)くぐほ])(?!だけ|切り|入り|盛り|分|目|定食|で?(?:約|およそ|だいたい)?\\d+(?:\\.\\d+)?${KCAL})`, 'gi')
/** 前に料理があって始まる「2個のおにぎり」 */
const RE_BEFORE_AMOUNT = new RegExp(`${NUM}${COUNTER}半?の(?=.)`, 'gi')

/** 1つの文節を「と」・空白・「・」・量の前後などで分ける。いちばん多くの料理が分かる分け方を選ぶ（「とんかつ」「ハムとチーズのサンドイッチ」は切らない） */
function segment(chunk: string, history: History): { raw: string; parsed: Parsed }[] {
  // at＝位置、len＝区切りの文字数、weight＝切らないときの減点、penalty＝切るときの減点
  const cuts: { at: number; len: number; weight: number; penalty?: number }[] = []
  for (let i = 1; i < chunk.length - 1; i++) {
    const c = chunk[i]
    if (c === ' ' || c === '・') cuts.push({ at: i, len: 1, weight: 1.5 })
    else if (c === 'と' && chunk[i - 1] !== 'っ') {
      // 前後がひらがなだと言葉の一部かもしれないので、切らなくても減点しない
      cuts.push({ at: i, len: 1, weight: isHiragana(chunk[i - 1]) && isHiragana(chunk[i + 1]) ? 0 : 1.5 })
    } else if (/[やにも]/.test(c) && !(isHiragana(chunk[i - 1]) && isHiragana(chunk[i + 1]))) {
      // 「ラーメンに餃子」「パンや牛乳」。料理名の一部（トマトにんにく炒め）のことも多いので、分けるほうに少し減点
      cuts.push({ at: i, len: 1, weight: 0, penalty: 0.3 })
    }
  }
  for (const m of chunk.matchAll(RE_AFTER_AMOUNT)) cuts.push({ at: m.index + m[0].length, len: 0, weight: 1.5 })
  for (const m of chunk.matchAll(RE_BEFORE_AMOUNT)) if (m.index > 0) cuts.push({ at: m.index, len: 0, weight: 1.5 })
  cuts.sort((a, b) => a.at - b.at || a.len - b.len)
  const starts = [0, ...cuts.map((c) => c.at + c.len)]
  const ends = [...cuts.map((c) => c.at), chunk.length]
  type Best = { cost: number; parts: { raw: string; parsed: Parsed }[] }
  // best[e]：chunk の先頭から ends[e] まで
  const best: (Best | null)[] = ends.map(() => null)
  for (let e = 0; e < ends.length; e++) {
    for (let s = 0; s <= e; s++) {
      const before = s === 0 ? { cost: 0, parts: [] } : best[s - 1]
      if (!before) continue
      const raw = chunk.slice(starts[s], ends[e])
      if (raw.length > 60) continue
      let parsed = resolve(raw, history)
      const inner = cuts.slice(s, e)
      let cost = s > 0 ? (cuts[s - 1].penalty ?? 0) : 0
      if (parsed) {
        const joined = inner.reduce((sum, c) => sum + c.weight, 0)
        // 「ハムとチーズのサンドイッチ」は1品
        const compound = inner.length > 0 && inner.every((c) => chunk[c.at] === 'と' && c.len === 1) && /と[^と]+の/.test(raw)
        if (parsed.match === 'exact' && !(parsed.saidKcal && joined > 0 && !parsed.knownName)) cost += parsed.saidKcal && !parsed.knownName ? 0.5 : -0.01
        else if (inner.length === 0) cost += parsed.match === 'near' ? 0.5 : parsed.match === 'exact' ? -0.01 : 1
        else if (compound && parsed.match !== 'unknown') cost += 0.9
        else {
          cost += 1 + joined
          // 途中に区切りが残っているのに近いもので決めると、前の料理が消える。利用者に確かめてもらう
          if (parsed.match === 'near') parsed = { ...parsed, choices: [], match: 'unknown', unsureAmount: false }
        }
      }
      const total = before.cost + cost
      if (!best[e] || total < best[e]!.cost - 1e-9) {
        best[e] = { cost: total, parts: parsed ? [...before.parts, { raw, parsed }] : before.parts }
      }
    }
  }
  return best[ends.length - 1]?.parts ?? []
}

const CUP = 'コップ|グラス|お?茶碗|お椀'
const RE_CUP_NAME = new RegExp(normalize(CUP))

/** 前に記録した名前（正規化したもの）を、かな・カナ・空白の違いを気にせず文から探す正規表現の中身。何もなければ、どこにも当たらない */
export function looseNames(keys: string[]): string {
  const chars = (key: string) =>
    [...key].map((c) => (/[ぁ-ゖ]/.test(c) ? `[${c}${String.fromCharCode(c.charCodeAt(0) + 0x60)}]` : c.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&'))).join('[ \\t]*')
  return keys.filter((k) => k.length <= 60).sort((a, b) => b.length - a.length).map(chars).join('|') || '(?!)'
}

/**
 * 「牛乳をコップ2杯」「コップ1杯の牛乳」の器の名前を除く（量の一部。どんぶり・ジョッキは大きさが違うので除かない）。
 * 器の名前を含めて前に記録したもの（「牛乳コップ 1杯」200 kcal）は、その記録と結び付くよう、そのまま残す
 */
function dropCups(text: string, history: History): string {
  const own = looseNames([...history.keys()].filter((k) => RE_CUP_NAME.test(k)))
  const re = new RegExp(`(${own})|(?:${CUP})(?:に|で)?[ \\t]*(?=${NUM}杯)`, 'gi')
  return text.replace(re, (_, keep?: string) => keep ?? '')
}

/** 食品の表か記録にある名前か（量・カロリーが付いていてもよい）を調べる関数 */
export function foodChecker(meals: MealEntry[]): (text: string) => boolean {
  const history = historyOf(meals)
  return (text) => {
    const t = text.trim().replace(RE_KCAL, '')
    return [t, splitAmount(t, history).base].some((n) => normalize(n) !== '' && (exactFoods(normalize(n)).length > 0 || history.has(normalize(n))))
  }
}

/** 文を料理ごとに分けて、カロリーの候補を付ける。partOfDay＝1日分の文の、食事1つ分（「合計」がどこまでの合計か分からない） */
export function parseSpoken(text: string, meals: MealEntry[], partOfDay = false): SpokenItem[] {
  const clean = text
    .slice(0, SPOKEN_MAX)
    .normalize('NFKC')
    .replace(/(\d),(?=\d{3}(?!\d))/g, '$1') // 1,200 の桁区切り
    // 数・単位のまわりの空白（音声入力で入ることがある）は、区切りにしない
    .replace(new RegExp(`[ \\t]+(?=${NUM}\\s*(?:${COUNTER}|kcal|キロカロリー|カロリー)(?!\\s*の))`, 'gi'), '')
    .replace(new RegExp(`(\\d)[ \\t]+(?=${COUNTER}|kcal|キロカロリー|カロリー)`, 'gi'), '$1')
    .replace(/[ \t]+(?=半分|大盛)/g, '')
    .replace(/[ \t]+と[ \t]+/g, 'と')
  const history = historyOf(meals)
  const chunks = markTotals(dropCups(clean, history), history).split(/[、。,!?;:+&\n]|\.(?!\d)|それから|そのあと|それに|および|(?:を|も|は)?(?:食べて|たべて|飲んで|のんで|食べました|たべました|飲みました|のみました|食べた|たべた|飲んだ|のんだ)(?:から|あとに?|後に?|、)?/)
  const seen = new Map<string, number>()
  return chunks
    .map((c) => c.trim().replace(/\s+/g, ' '))
    .filter(Boolean)
    .reduce<{ raw: string; parsed: Parsed }[][]>((done, c) => {
      // 「おにぎり2個、200kcal」（D-037）：カロリーだけの言葉を黙って捨てない
      const said = RE_KCAL_ONLY.exec(c)
      if (said && done.length) return withLaterKcal(done, Number(said[1]), clean.includes('+'))
      // 「パンと牛乳、合計500kcal」（D-039）：「合計」という料理にしない。料理が1品だけならその値、2品以上なら値は変えず全部に注意を出す
      const sum = RE_TOTAL_MARK.exec(c)
      if (sum) {
        if (done.length) return withLaterKcal(done, Number(sum[1]), partOfDay || clean.includes('+'))
        const name = `合計${sum[1]}kcal`
        return [[{ raw: name, parsed: { name, choices: [], match: 'unknown' as const, unsureAmount: false } }]]
      }
      const parts = segment(c, history)
      return parts.length ? [...done, parts] : done
    }, [])
    .flat()
    .map(({ raw, parsed: { saidKcal: _, knownName: __, ...parsed } }) => {
      const id = raw.trim()
      const nth = (seen.get(id) ?? 0) + 1
      seen.set(id, nth)
      return { key: `${id}#${nth}`, ...parsed }
    })
}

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
  /** 選択肢に出す量の目安 */
  unit?: string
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
  /** 言った量をカロリーに換算できず、1人前で計算した */
  unsureAmount: boolean
}

const CHOICE_LIMIT = 5

// ---- 量 ----

const KANJI = '一二三四五六七八九'
const WAGO: Record<string, number> = {
  ひとつ: 1, ふたつ: 2, みっつ: 3, よっつ: 4, いつつ: 5, むっつ: 6, ななつ: 7, やっつ: 8, ここのつ: 9,
}
const NUM = `(?:\\d+(?:\\.\\d+)?|[${KANJI}]?十[${KANJI}]?|[${KANJI}])`
const COUNTER = '(?:個|コ|ケ|こ|つ|本|枚|杯|膳|皿|切れ|貫|粒|人前|人分|食|パック|袋|缶|束|玉|ピース|合|品|グラム|ミリリットル|ミリ|ml|cc|g)'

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

const RE_TAIL = new RegExp(`^(.+?)(?:を|が|は)?(${NUM})(${COUNTER})(半)?(?:くらい|ぐらい|ほど)?$`, 'i')
const RE_HEAD = new RegExp(`^(${NUM})(${COUNTER})(半)?の(.+)$`, 'i')
const RE_WAGO_TAIL = new RegExp(`^(.+?)(?:を|が|は)?(${Object.keys(WAGO).join('|')})$`)
const RE_WAGO_HEAD = new RegExp(`^(${Object.keys(WAGO).join('|')})の(.+)$`)

/** 「おにぎり2個」を「おにぎり」と量に分ける。量がなければ amount は null */
export function splitAmount(s: string): { base: string; amount: Amount | null } {
  let m = RE_TAIL.exec(s)
  if (m) return amountOf(m[1], m[2], m[3], !!m[4], s)
  m = RE_HEAD.exec(s)
  if (m) return amountOf(m[4], m[1], m[2], !!m[3], s)
  m = RE_WAGO_TAIL.exec(s)
  if (m) return { base: m[1], amount: { text: m[2], n: WAGO[m[2]], counter: 'つ' } }
  m = RE_WAGO_HEAD.exec(s)
  if (m) return { base: m[2], amount: { text: m[1], n: WAGO[m[1]], counter: 'つ' } }
  m = /^(.+?)(?:を|の)?(半分|大盛り?|大盛)$/.exec(s) ?? null
  if (m) return { base: m[1], amount: portion(m[2]) }
  m = /^(半分|大盛り?)の?(.+)$/.exec(s)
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
const PIECE = ['個', '本', '枚', 'つ']

function amountOf(base: string, num: string, rawCounter: string, half: boolean, whole: string): { base: string; amount: Amount | null } {
  const c = rawCounter.toLowerCase()
  const counter = WEIGHT[c] ?? (/^[コケこ]$/i.test(rawCounter) ? '個' : c)
  const n = toNumber(num) + (half ? 0.5 : 0)
  const max = counter === 'g' || counter === 'ml' ? 5000 : 99
  if (!(n > 0) || n > max) return { base: whole, amount: null }
  return { base, amount: { text: `${num}${rawCounter}${half ? '半' : ''}`, n, counter } }
}

/**
 * 言った量が、食品の1人前（unit）の何倍か。換算できないとき（「刺身3切れ」と「1人前」など）は null。
 * 「唐揚げ3個」は1人前5個なので 0.6 倍（3倍にしない）
 */
export function servings(amount: Amount, unit: string): number | null {
  const { n, counter } = amount
  if (counter === 'big') return n
  const frac = /^1\/(\d+)/.exec(unit)
  if (counter === 'half') return frac ? 1 : n // りんご（1/2個が1人前）の半分は1人前
  if (counter === null) return frac || /^[^\d]*1(?!\d)/.test(unit) ? n / (frac ? 1 / Number(frac[1]) : 1) : servings({ ...amount, counter: '個' }, unit)
  if (counter === 'g' || counter === 'ml') {
    const w = new RegExp(`(\\d+)\\s*${counter}`, 'i').exec(unit)
    return w ? n / Number(w[1]) : null
  }
  if (['人前', '人分', '皿', '食', '杯', '膳', 'パック', '袋', '缶'].includes(counter)) return n
  if (counter === '束' || counter === '切れ' || counter === '貫' || counter === '粒' || counter === 'ピース' || counter === '合' || counter === '品' || counter === '玉') {
    const same = new RegExp(`(\\d+)${counter}`).exec(unit)
    return same ? n / Number(same[1]) : counter === '玉' ? n : null
  }
  // 個・本・枚・つ：互いに言い換えられることが多い
  if (frac) return n * Number(frac[1])
  const piece = new RegExp(`(\\d+)(?:${PIECE.join('|')}|切れ|貫|粒|ピース|品)`).exec(unit)
  if (piece) return n / Number(piece[1])
  // 1杯・1皿・1人前のもの。「カレー2つ」は2人前だが、「刺身2枚」は2人前ではない
  return counter === 'つ' || !/人前/.test(unit) ? n : null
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
  const rank = (f: Food) => (baseName(f) === key || normalize(f.name) === key ? 0 : normalize(f.name).includes(key) ? 1 : 2)
  return foods.filter((f) => f.terms.includes(key)).sort((a, b) => rank(a) - rank(b))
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
    const rest = key.slice(0, i).replace(/の$/, '')
    // 「ツナマヨおにぎり」：前の部分も名前やよみにあれば、その種類
    const kinds = hit.filter((f) => f.terms.includes(rest) || normalize(f.name).includes(rest))
    return kinds.length ? { match: 'exact', foods: kinds } : { match: 'near', foods: hit }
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
const RE_LEAD = new RegExp(`^(?:えっ?と|えー+と?|あとは?|それと|と(?=[^ぁ-ん])|今日[はの]?|きょうは|${MEAL}(?:には|に|は|の(?=.))|お?昼(?:には|に|は)|夜(?:には|に|は)|\\s)+`)
const RE_MEAL_ONLY = new RegExp(`^(?:${MEAL}|[とや])$`)

/** 前後の言い回し（「今日は」「〜を食べました」）を落とす。食事の名前だけ（「朝ごはん」）は料理ではないので空にする */
function trimFiller(s: string): string {
  const t = s
    .replace(RE_LEAD, '')
    .replace(/(?:食べました|食べた|たべました|たべた|飲みました|飲んだ|のみました|のんだ|いただきました|でした|だった|です)$/, '')
    .replace(/を$/, '')
    .replace(/([^も])も$/, '$1') // 「バナナも」。「もも」は残す
    .trim()
  return RE_MEAL_ONLY.test(t) ? '' : t
}

interface Parsed {
  /** 記録する名前 */
  name: string
  choices: SpokenChoice[]
  match: SpokenItem['match']
  unsureAmount: boolean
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

const RE_KCAL = /(\d+(?:\.\d+)?)\s*(?:kcal|キロカロリー|カロリー)$/i

function resolve(raw: string, history: History): Parsed | null {
  let text = trimFiller(raw.trim())
  if (!text) return null
  // 「弁当650キロカロリー」：言ったカロリーをそのまま使う
  const said = RE_KCAL.exec(text)
  const saidKcal = said ? Math.round(Number(said[1])) : null
  if (said) text = text.slice(0, said.index).replace(/[\sはがで]+$/, '')
  if (!text) return null
  if (saidKcal !== null && saidKcal <= 10000) {
    return { name: text, choices: [{ name: text, kcal: saidKcal }], match: 'exact', unsureAmount: false }
  }

  // 前に同じ言葉で記録したものがあれば、そのカロリー（直した値も次から効く）
  const spaced = splitAmount(text)
  const recordName = spaced.amount ? `${spaced.base} ${spaced.amount.text}` : text
  const same = history.get(normalize(recordName))
  // 「大盛りごはん」のように、量まで含めて食品の表にあるもの
  const whole = spaced.amount ? exactFoods(normalize(text)) : []
  if (same) {
    return withFoods(recordName, same, whole.length ? whole : (findFoods(normalize(spaced.base))?.foods ?? []), whole.length ? null : spaced.amount, history, 'exact')
  }
  if (whole.length) return withFoods(recordName, null, whole, null, history, 'exact')

  const key = normalize(spaced.base)
  if (!key) return null
  const past = history.get(key)
  const hit = findFoods(key)
  if (past && hit?.match !== 'exact') {
    // 食品の表にない、自分で入れた料理。量を言ったら、その回数分
    const half = spaced.amount && ['g', 'ml'].includes(spaced.amount.counter ?? '')
    const times = spaced.amount && !half ? spaced.amount.n : 1
    return {
      name: recordName,
      choices: [{ name: past.name, kcal: Math.round(past.kcal * times) }],
      match: 'exact',
      unsureAmount: spaced.amount !== null,
    }
  }
  if (!hit) return { name: recordName, choices: [], match: 'unknown', unsureAmount: false }
  return withFoods(recordName, spaced.amount ? null : (past ?? null), hit.foods, spaced.amount, history, hit.match)
}

function withFoods(name: string, past: Past | null, list: Food[], amount: Amount | null, history: History, match: Parsed['match']): Parsed {
  // よく食べる種類を先に（「おにぎり」でいつもツナマヨの人にはツナマヨ）
  const times = (f: Food) => history.get(normalize(f.name))?.count ?? 0
  const sorted = [...list].sort((a, b) => times(b) - times(a))
  let unsure = false
  const choices: SpokenChoice[] = past ? [{ name: past.name, kcal: past.kcal, unit: '前回の記録' }] : []
  sorted.slice(0, CHOICE_LIMIT).forEach((f, i) => {
    const scale = amount ? servings(amount, f.unit) : 1
    if (i === 0 && !past && (scale === null || amount?.counter === 'big')) unsure = true
    // 量を言っていなければ、自分が直して記録したカロリーを優先
    const own = amount ? undefined : history.get(normalize(f.name))?.kcal
    const kcal = own ?? Math.round(f.kcal * (scale ?? 1))
    if (!choices.some((c) => c.name === f.name && c.kcal === kcal)) choices.push({ name: f.name, kcal, unit: f.unit })
  })
  return { name, choices, match, unsureAmount: unsure }
}

const isHiragana = (c: string | undefined) => c !== undefined && /[ぁ-ん]/.test(c)

/** 1つの文節を「と」・空白・「・」で分ける。いちばん多くの料理が分かる分け方を選ぶ（「とんかつ」「ハムとチーズのサンドイッチ」は切らない） */
function segment(chunk: string, history: History): { raw: string; parsed: Parsed }[] {
  // [位置, 長さ, 切らないときの重み]
  const cuts: { at: number; len: number; weight: number }[] = []
  for (let i = 1; i < chunk.length - 1; i++) {
    const c = chunk[i]
    if (c === ' ' || c === '・') cuts.push({ at: i, len: 1, weight: 1.5 })
    else if (c === 'と' && chunk[i - 1] !== 'っ') {
      // 前後がひらがなだと言葉の一部かもしれないので、切らなくても減点しない
      cuts.push({ at: i, len: 1, weight: isHiragana(chunk[i - 1]) && isHiragana(chunk[i + 1]) ? 0 : 1.5 })
    }
  }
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
      const parsed = resolve(raw, history)
      const inner = cuts.slice(s, e)
      let cost = 0
      if (parsed) {
        if (parsed.match === 'exact') cost = -0.01
        else {
          cost = parsed.match === 'near' ? 0.5 : 1
          if (inner.length) {
            const compound = parsed.match === 'near' && inner.every((c) => chunk[c.at] === 'と') && /と[^と]+の/.test(raw)
            // 「ハムとチーズのサンドイッチ」は1品。それ以外で近いものに寄せると、前の料理が消えてしまう
            cost = compound ? 0.9 : 1 + inner.reduce((sum, c) => sum + c.weight, 0)
          }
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

/** 文を料理ごとに分けて、カロリーの候補を付ける */
export function parseSpoken(text: string, meals: MealEntry[]): SpokenItem[] {
  const clean = text
    .slice(0, SPOKEN_MAX)
    .normalize('NFKC')
    .replace(/(\d),(?=\d{3}(?!\d))/g, '$1') // 1,200 の桁区切り
    // 数・単位のまわりの空白（音声入力で入ることがある）は、区切りにしない
    .replace(new RegExp(`[ \\t]+(?=${NUM}\\s*(?:${COUNTER}|kcal|キロカロリー|カロリー))`, 'gi'), '')
    .replace(new RegExp(`(\\d)[ \\t]+(?=${COUNTER}|kcal|キロカロリー|カロリー)`, 'gi'), '$1')
    .replace(/[ \t]+(?=半分|大盛)/g, '')
    .replace(/[ \t]+と[ \t]+/g, 'と')
  const chunks = clean.split(/[、。,!?;:+&\n]|\.(?!\d)|それから|そのあと|それに|および/)
  const history = historyOf(meals)
  const seen = new Map<string, number>()
  return chunks
    .map((c) => c.trim().replace(/\s+/g, ' '))
    .filter(Boolean)
    .flatMap((c) => segment(c, history))
    .map(({ raw, parsed }) => {
      const id = raw.trim()
      const nth = (seen.get(id) ?? 0) + 1
      seen.set(id, nth)
      return { key: `${id}#${nth}`, ...parsed }
    })
}

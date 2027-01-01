import type { MealEntry, MealType } from './types'
import { RE_TOTAL, SPOKEN_MAX, foodChecker, looseNames, parseSpoken, type SpokenItem } from './spokenLog'
import { foods, normalize } from './foods'

/**
 * 1日分をまとめて話して記録（D-023 段階2）。「朝はパンとコーヒー、昼はラーメン」を食事ごとに分ける。
 * 料理・量・カロリーの読み取りは spokenLog.ts。ここでは「朝は」などの言葉で文を区切るだけ。
 * 迷う言い方（「カレーを夜に食べた」「昨日の夜は」など）は分けず、分けなかったこと（unread）を画面に出す。
 */

export interface SpokenSection {
  /** 言った食事。null は言っていない（画面で選んでいる食事に入れる） */
  meal: MealType | null
  items: SpokenItem[]
}

export interface SpokenDay {
  sections: SpokenSection[]
  /** 食事や日付の言葉があるのに、区切りに使えなかった */
  unread: boolean
}

const RICE = '(?:ご飯|御飯|ごはん|飯|めし)'
const RE_RICE = new RegExp(`^${RICE}$`)
/** 「飯」「めし」は食品の表にないので、食事の名前としてだけ読む */
const RE_ENDS_RICE = /(?:ご飯|御飯|ごはん)$/
/** 「朝ごはん 2杯」「朝ごはん大盛りと…」のご飯の量。後ろに料理が続くとき（「並盛牛丼」「2杯のみそ汁」）は、ご飯の量ではない */
const RE_RICE_AMOUNT =
  /^\s*を?\s*(?:(?:お?茶碗(?:に)?\s*)?(?:\d+(?:\.\d+)?|[一二三四五六七八九十]+)\s*(?:杯|膳|g|グラム)半?|(?:大盛|小盛)り?|半分|半膳)(?=\s*(?:$|[、。,!?;:・\n]|[とや]|だけ))/
/** 「朝食べた」「朝食パン」の「朝食」は、「朝」＋「食べた」「食パン」 */
const SHOKU = '食(?!べ|パン|ぱん|堂|事)'
/** 長い言葉から順に */
const WORDS: [MealType, string][] = [
  ['snack', `夜${SHOKU}|夜中(?!華)|深夜|おやつ|間${SHOKU}`],
  ['breakfast', `早?朝(?:${RICE}|${SHOKU})?`],
  ['lunch', `お?昼(?:${RICE}|${SHOKU})?|ランチ(?!ョン|パック)`],
  ['dinner', `夕方|晩酌|お?(?:夕|晩|夜)(?:${RICE}|${SHOKU})?|ディナー`],
]
const RE_WORD = new RegExp(WORDS.map(([, w]) => `(${w})`).join('|'), 'g')
const ANY_WORD = WORDS.map(([, w]) => w).join('|')
const RE_ONLY_WORD = new RegExp(`^(?:${normalize(ANY_WORD)})$`)
/** 食事の言葉を含むか（正規化した名前にも当てる）。「朝鮮漬け」「夕張メロン」は食事の言葉ではない */
const RE_HAS_WORD = new RegExp(`(?!朝鮮|夕張)(?:${ANY_WORD}|${normalize('ランチ|ディナー')})`)

/** ほかの日の話。「昨日の残りのカレー」のように料理の説明のときは除く */
const RE_OTHER_DAY = new RegExp(
  `(?:昨夜|昨晩|昨夕|ゆうべ|夕べ|翌朝|翌日|前日)|(?:昨日|きのう|一昨日|おととい|明日|あした|明後日|あさって|[月火水木金土日]曜日?)(?!の(?!${ANY_WORD}))`,
)

/** 「朝と昼はパン」「朝食・昼食は」：どちらの分か、1つに決められない */
const RE_TWO_MEALS = new RegExp(`(?:${ANY_WORD})[とやも・、]?(?:${ANY_WORD})`)

const DELIM = '\\s、。,!?;:・/&+'
/** 食事の言葉の前に付く言い回し。前の食事の料理に混ぜない */
const RE_BEFORE = new RegExp(`(?:今日の?は?|きょうの?は?|本日の?は?|今|そして|それから|それと|あとは?|次に|その後|そのあと|えー?っ?と|\\d{1,2}時の|[一二三四五六七八九十]{1,2}時の|[${DELIM}])+$`)
/** 前の食事の最後に残る「〜で、」「〜だったけど」 */
const RE_TRAIL = /(?:(?:だった|でした)(?:けれど|けど|ので|が)|けれど|けど|で|と|を|が)$/
/** 「コーヒーを飲んで」の「で」は、料理ごとに分けるときに使う */
const RE_DRANK = /[飲の]んで$/
const RE_EATEN = /^(?:には?|は)?(?:食べ(?:た|て(?!い?な|い?ま)|まし)|たべ(?:た|て(?!い?な|い?ま)|まし)|飲ん|のん|飲みまし|のみまし|いただ|頂)/
const SKIP = '(?:何も|なにも|まだ)?(?:[食た]べて(?:い)?(?:ない|ません)|食べて(?:い)?(?:ない|ません)|食べなかった|食べませんでした|食べず|たべなかった|抜き|抜いた|抜いて|抜きました|ぬき|ぬいた|ぬいて)'
const RE_SKIP = new RegExp(`^${SKIP}(?:です|でした|に)?$`)
const RE_SKIP_HEAD = new RegExp(`^${SKIP}`)

const RE_KCAL_ONLY = /^(?:約|およそ|だいたい)?[\d.,]+\s*(?:kcal|キロカロリー|カロリー)(?:くらい|ぐらい|ほど)?(?:です|でした|だった)?$/i

const spokenTerms = [...new Set(foods.flatMap((f) => f.terms))]
/** 「昼にぎり寿司」「夜はんばーぐ」：「に」「は」が料理の名前の始まり */
const niHaFoods = spokenTerms.filter((t) => /^[には]/.test(t) && t.length >= 3)
const RE_NI_HA = /^(?:にんじん|にんにく|にぎり|にしん|にゅう|にもの|はちみつ|はるさめ|はるまき|はんばー)/
/** 「くだもの」「ぺぺろんちーの」のように、「の」で終わる料理の名前で終わるか */
const endsWithNo = (s: string) => /もの$/.test(s) || spokenTerms.some((t) => t.length >= 3 && t.endsWith('の') && normalize(s).endsWith(t))
const startsFood = (s: string) => RE_NI_HA.test(s) || niHaFoods.some((t) => s.startsWith(t))

/** 「昼に作ったカレー」「朝買ったパン」：いつ食べたかではなく、料理の説明 */
const RE_MADE =
  /^に?(?:作(?:った|って|り置)|つく(?:った|って)|買(?:った|って|い置)|残(?:った|した|して)|余(?:った|した)|(?:もら|貰)(?:った|って)|(?:炊|焼)い[たて]|(?:煮|茹で|ゆで|揚げ)た(?!まご)|(?:仕込|頼)ん[だで]|(?:注文|解凍|冷凍)し[たて]|届いた)/
/** 食事の言葉のすぐ後ろにあっても、食事の区切りではないもの（「朝から」「朝鮮漬け」「昼寝」「夜店の…」）。「明太子」「番茶」を巻き込まないよう、長めに書く */
const RE_NOT_MEAL = /^(?:[のがを]|から|も|まで|鮮(?!魚)|張|寝|顔|間|休み|市場|市の|勤|店の|景色|明け|日ビール|番組|型|更かし|練(?!り)|刊|採れ|採り|摘み|獲れ|どれ|とれ)/

interface Mark {
  meal: MealType
  /** 食事の言葉の始まりと、料理の始まり */
  from: number
  to: number
  /** 「朝、」のように、助詞がなく区切りだけ */
  loose: boolean
  /** 後ろが知らない料理（「昼さつまいも」）。ほかにも食事の言葉があるときだけ使う */
  weak?: boolean
  /** 「朝ごはんと納豆」の「ごはん」。朝食のことかもしれないので、確かめてもらう */
  maybeRice?: boolean
}

/** 「として」「と同じ」「と一緒に」 */
const RE_NOT_AND = /^(?:して|同|おなじ|一緒|いっしょ)/

/** 次の区切りまで、または「と」の前までが、食品か記録にある料理か（「夕食とんかつ」の「とんかつ」） */
function startsKnown(text: string, known: (text: string) => boolean): boolean {
  const piece = text.split(new RegExp(`[${DELIM}]`))[0]
  return [piece, ...[...piece.matchAll(/と/g)].map((c) => piece.slice(0, c.index))].some(known)
}

/** 「朝ごはんとみそ汁」の「と」の後ろが、食品か記録にある料理か。食事の言葉（「おやつ」「昼は」）が先に来るときは違う */
function foodAfterTo(after: string, known: (text: string) => boolean): boolean {
  return !RE_NOT_AND.test(after) && !new RegExp(`^(?:${ANY_WORD})`).test(after) && startsKnown(after, known)
}

/** 「朝ごはん」の後ろが、ご飯の量か。「大盛りとまと」「半分とうふ」のように、料理の名前にかかるときは違う */
function isRiceAmount(rest: string, known: (text: string) => boolean): boolean {
  const m = RE_RICE_AMOUNT.exec(rest)
  if (!m) return false
  const after = rest.slice(m[0].length).trimStart()
  return !/^[とや]/.test(after) || (!startsKnown(after, known) && foodAfterTo(after.slice(1), known))
}

/** 文の中の「朝は」「昼に」などの位置。確かに分けられないときは null */
function findMarks(text: string, meals: MealEntry[]): Mark[] | null {
  const known = foodChecker(meals)
  // 「朝食セット」のように食事の言葉を含む名前で記録したものは、その料理のこと
  const names = [...new Set(meals.map((m) => normalize(m.name)))].filter((k) => RE_HAS_WORD.test(k) && !RE_ONLY_WORD.test(k))
  const own = [...text.matchAll(new RegExp(looseNames(names), 'gi'))].map((m) => [m.index, m.index + m[0].length])
  const found: Mark[] = []
  for (const m of text.matchAll(RE_WORD)) {
    const from = m.index
    let end = from + m[0].length
    const meal = WORDS[m.slice(1).findIndex((g) => g !== undefined)][0]
    const front = text.slice(0, from)
    const before = front.replace(RE_BEFORE, '')
    // 言葉の途中や、ほかのものの説明（「毎朝」「一晩」「いつもの朝食」）
    if (before === front && /[の毎昨翌前白一二三五両]$/.test(front) && !endsWithNo(front)) continue
    let rest = text.slice(end)
    if (own.some(([a, b]) => a <= from && from < b) && !/^(?:には|に|は)/.test(rest)) continue
    // 「朝ごはん」の「ごはん」が、食べたご飯のこともある。量か、後ろに食品が続くときだけご飯とみる
    const isRice = RE_ENDS_RICE.test(m[0])
    const maybeRice = isRice && rest.startsWith('と') && foodAfterTo(rest.slice(1), known)
    if (maybeRice || (isRice && isRiceAmount(rest, known))) {
      end -= RE_ENDS_RICE.exec(m[0])![0].length
      rest = text.slice(end)
    } else if (rest.startsWith('と') && !startsKnown(rest, known) && (/(?:飯|はん|めし|食)$/.test(m[0]) || RE_NOT_AND.test(rest.slice(1)))) {
      return null // 「朝ごはんとして」「昼ごはんと同じ」「朝食とコーヒー」：読み違えると、食べていないものが足される
    }
    if (RE_EATEN.test(rest)) return null // 「パンを朝に食べた」は、料理が前にある
    if (RE_MADE.test(rest) && !startsFood(rest)) {
      if (found.at(-1)?.to === from) continue // 「夜は昼に作ったカレー」
      return null
    }
    const atStart = before === '' || before !== front
    if (/[ァ-ヶ]/.test(m[0]) && !atStart) continue // 「お子様ランチに」

    const particle = /^(?:には|に|は)(?![んゃゅょっー])/.exec(rest)?.[0] ?? ''
    const foodFirst = startsFood(rest)
    if (particle || foodFirst) {
      const len = foodFirst ? 0 : particle === 'には' && startsFood(rest.slice(1)) ? 1 : particle.length
      found.push({ meal, from, to: end + len, loose: false })
      continue
    }
    // 料理が食品か記録と分かるか（「朝パン」「昼ラーメンと夜のカレー」）
    const no = /^の(?!残|のこ|あま|余|おかず|り(?:弁|べ|巻|まき|たま|塩|しお|[ともを\s、。,!?;:・/&+\d]|$))./.test(rest) ? 1 : 0 // 「朝のり弁当」は のり弁当
    const piece = rest.slice(no).split(new RegExp(`[${DELIM}]`))[0]
    const isFood = () => [piece, ...[...piece.matchAll(/[とやにで]/g)].map((c) => piece.slice(0, c.index))].some(known)
    if (atStart && no) {
      found.push({ meal, from, to: end + no, loose: false })
    } else if (atStart && (rest === '' || new RegExp(`^[${DELIM}]`).test(rest))) {
      found.push({ meal, from, to: end, loose: true })
    } else if (RE_SKIP_HEAD.test(rest)) {
      found.push({ meal, from, to: end, loose: false })
    } else if (atStart || front.endsWith('と')) {
      const food = isFood()
      // 「ランチョンマット」のように、片仮名の言葉が続くだけのもの
      if (food || !(RE_NOT_MEAL.test(piece) || (/^[ァ-ヶ]/.test(m[0]) && /^[ァ-ヶー]/.test(piece)))) found.push({ meal, from, to: end + no, loose: false, weak: !food, maybeRice })
    }
  }
  const strong = found.filter((m) => !m.weak)
  const marks = strong.length > 0 || new Set(found.map((m) => m.meal)).size > 1 ? found : strong
  // 「パン 朝 ラーメン 昼」のように料理の後ろに書いた
  const last = marks.at(-1)
  if (last?.loose && text.slice(last.to).replace(new RegExp(`[${DELIM}]`, 'g'), '') === '') return null
  return marks
}

/** 次の食事の言葉の直前までの文から、つなぎの言葉を落とす */
function trimEnd(body: string): string {
  let t = body
  for (let prev = ''; prev !== t; ) {
    prev = t
    t = t.replace(RE_BEFORE, '').replace(/([べん][ただ])ので$/, '$1')
    const cut = RE_DRANK.test(t) ? t : t.replace(RE_TRAIL, '')
    // 「ちょこれーと」「肉じゃが」の最後の字は削らない
    if (!spokenTerms.some((s) => s.length > t.length - cut.length && normalize(t).endsWith(s))) t = cut
  }
  return t
}

const LABEL: Record<MealType, string> = { breakfast: '朝食', lunch: '昼食', dinner: '夕食', snack: '間食' }

/** 文を食事ごと・料理ごとに分ける */
export function parseSpokenDay(input: string, meals: MealEntry[]): SpokenDay {
  const text = input.slice(0, SPOKEN_MAX).normalize('NFKC')
  const marks = RE_OTHER_DAY.test(text) || RE_TWO_MEALS.test(text) ? null : findMarks(text, meals)
  if (!marks?.length) {
    const items = parseSpoken(input, meals)
    return { sections: items.length ? [{ meal: null, items }] : [], unread: marks === null || leftWord(text, meals) }
  }

  const bodies = new Map<MealType | null, string[]>()
  const put = (meal: MealType | null, body: string) => bodies.set(meal, [...(bodies.get(meal) ?? []), body])
  const first = trimEnd(text.slice(0, marks[0].from))
  if (first) put(null, first)
  marks.forEach((m, i) => {
    const next = marks[i + 1]
    const raw = text.slice(m.to, next?.from)
    const body = (next ? trimEnd(raw) : raw).replace(new RegExp(`^[${DELIM}]+|[${DELIM}]+$`, 'g'), '')
    if (RE_SKIP.test(body)) return // 「朝は食べてない」
    // 「朝、昼はパン」：朝の分が分からない。黙って捨てず、確かめてもらう（文の最後は、まだ入力の途中）
    // 「朝は500kcal」：料理名がなければ、食事の名前で記録する
    if (body || next) put(m.meal, RE_KCAL_ONLY.test(body) ? LABEL[m.meal] + body.replace(/(?:くらい|ぐらい|ほど)?(?:です|でした|だった)?$/, '') : body || LABEL[m.meal])
  })

  // 「昼はラーメン合計900kcal、夜は…」：その合計を昼の分とみてよいか（D-043）。1日や2食分の合計を1品に入れないよう、
  // 後ろに別の食事が続く最初の食事で、「食品1品＋すぐ後ろの合計」だけのときに限る。
  // 「ラーメン、今日は合計…」「ラーメンで夜と合わせて…」「餃子500kcal、ラーメン、合計…」などは分からないので、値を変えない
  const order = [...bodies]
  const known = foodChecker(meals)
  const isOwnTotal = (body: string) => {
    const [dish, , after, ...more] = body.replace(/(\d),(?=\d{3}(?!\d))/g, '$1').split(RE_TOTAL)
    if (after === undefined || after.trim() !== '' || more.length > 0 || /(?:kcal|カロリー)/i.test(dish)) return false
    const name = dish.trim()
    if (/[\d一二三四五六七八九十全]食[でのがはを]?$/.test(name)) return false // 「パン3食合計…」は1日分のこと
    return known(name) || known(name.replace(/[でのがはを]$/, ''))
  }
  const ownTotal = (i: number) => i === 0 && order.length > 1 && order[0][0] !== null && order[0][1].length === 1 && isOwnTotal(order[0][1][0])

  const askRice = new Set(marks.filter((m) => m.maybeRice).map((m) => m.meal))
  const sections = order.map(([meal, list], i) => {
    const body = list.join('、')
    const items = meal && list.every((b) => b === LABEL[meal]) ? [] : parseSpoken(body, meals, bodies.size > 1 && !ownTotal(i))
    const rice = meal && askRice.has(meal) ? items.find((i) => RE_RICE.test(i.name)) : undefined
    if (rice) {
      rice.choices = rice.choices.map((c) => ({ ...c, unsure: true }))
      rice.unsureAmount = true
    }
    // 何も読み取れなかった食事も、黙って捨てずに見せる
    return { meal, items: items.length ? items : [unknown(list[0])] }
  })
  return {
    sections: sections.map(({ meal, items }) => ({ meal, items: meal ? items.map((i) => ({ ...i, key: `${meal}|${i.key}` })) : items })),
    unread: false,
  }
}

const unknown = (name: string): SpokenItem => ({ key: `${name}#0`, name, choices: [], match: 'unknown', unsureAmount: false })

/** 食事の言葉が、記録した料理の名前の一部ではなく残っているか */
function leftWord(text: string, meals: MealEntry[]): boolean {
  const names = [...new Set(meals.map((m) => normalize(m.name)))].filter((k) => RE_HAS_WORD.test(k))
  return RE_HAS_WORD.test(text.replace(new RegExp(looseNames(names), 'gi'), ''))
}

import {
  BarcodeFormat,
  BinaryBitmap,
  DecodeHintType,
  GlobalHistogramBinarizer,
  HTMLCanvasElementLuminanceSource,
  HybridBinarizer,
  MultiFormatReader,
} from '@zxing/library'

/** バーコードの照合結果（自分の商品DB または Open Food Facts から） */
export interface ProductInfo {
  code: string
  name: string
  /** 1食分のカロリー */
  servingKcal?: number
  /** 1食分の量の表示（例: 30 g） */
  servingLabel?: string
  /** 100gあたりのカロリー */
  kcal100g?: number
  /** 内容量 (g) */
  packageG?: number
}

/** JAN/EAN/UPC のチェックディジットを検証する */
export function isValidBarcode(code: string): boolean {
  if (!/^(\d{8}|\d{12}|\d{13})$/.test(code)) return false
  const digits = code.padStart(14, '0').split('').map(Number)
  const check = digits.pop()!
  const sum = digits.reduce((s, d, i) => s + d * (i % 2 === 0 ? 3 : 1), 0)
  return (10 - (sum % 10)) % 10 === check
}

/** UPC-E（8桁）を UPC-A（12桁）に展開する。チェックディジットは展開後の番号で計算されている */
export function upcEToA(code: string): string | null {
  if (!/^[01]\d{7}$/.test(code)) return null
  const [n, a, b, c, d, e, f, check] = code
  let body: string
  if (f <= '2') body = `${a}${b}${f}0000${c}${d}${e}`
  else if (f === '3') body = `${a}${b}${c}00000${d}${e}`
  else if (f === '4') body = `${a}${b}${c}${d}00000${e}`
  else body = `${a}${b}${c}${d}${e}0000${f}`
  return `${n}${body}${check}`
}

const reader = new MultiFormatReader()
reader.setHints(
  new Map<DecodeHintType, unknown>([
    [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E]],
    [DecodeHintType.TRY_HARDER, true],
  ]),
)

async function loadImage(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return img
  } catch {
    throw new Error('画像を読み込めませんでした')
  } finally {
    URL.revokeObjectURL(url)
  }
}

function toCanvas(img: HTMLImageElement, maxSide: number): HTMLCanvasElement {
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(img.naturalWidth * scale)
  canvas.height = Math.round(img.naturalHeight * scale)
  canvas.getContext('2d', { willReadFrequently: true })!.drawImage(img, 0, 0, canvas.width, canvas.height)
  return canvas
}

/** 写真からバーコード（JAN/EAN/UPC）を読み取る。見つからなければ null */
export async function decodeBarcode(file: File): Promise<string | null> {
  const img = await loadImage(file)
  // 大きさと二値化の方法を変えて何度か試す（遠い・小さいバーコードにも対応）
  for (const side of [1400, 900, 2200]) {
    const source = new HTMLCanvasElementLuminanceSource(toCanvas(img, side))
    for (const Binarizer of [HybridBinarizer, GlobalHistogramBinarizer]) {
      try {
        const result = reader.decode(new BinaryBitmap(new Binarizer(source)))
        let text: string | null = result.getText()
        // UPC-E は UPC-A に展開し、UPC-A は先頭に0を付けた EAN-13 として扱う
        if (result.getBarcodeFormat() === BarcodeFormat.UPC_E) text = upcEToA(text)
        const code = text?.length === 12 ? `0${text}` : text
        if (code && isValidBarcode(code)) return code
      } catch {
        // 次の条件で再試行
      }
    }
  }
  return null
}

const grams = (s: unknown): number | undefined => {
  if (typeof s !== 'string') return undefined
  // 「1,000 g」の桁区切りは取り除き、「1,5 kg」の小数点のカンマは . にする
  const m = s.replace(/(\d),(\d{3})(?!\d)/g, '$1$2').replace(/,/g, '.').match(/([\d.]+)\s*(kg|g|ml|l)\b/i)
  if (!m) return undefined
  const v = parseFloat(m[1]) * (/^k|^l$/i.test(m[2]) ? 1000 : 1)
  return v > 0 ? v : undefined
}

const num = (v: unknown): number | undefined => {
  const n = typeof v === 'string' ? parseFloat(v) : typeof v === 'number' ? v : NaN
  return Number.isFinite(n) && n >= 0 ? n : undefined
}

/** Open Food Facts で商品を検索する（バーコード番号のみを送信）。見つからなければ null */
export async function lookupOpenFoodFacts(code: string): Promise<ProductInfo | null> {
  if (!/^\d{8,14}$/.test(code)) throw new Error('バーコード番号が正しくありません')
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 10000)
  let data: { status?: number; product?: Record<string, unknown> }
  try {
    const res = await fetch(
      `https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=product_name,product_name_ja,brands,quantity,serving_size,nutriments`,
      { signal: ctrl.signal },
    )
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`検索に失敗しました (${res.status})`)
    data = await res.json()
  } catch (e) {
    if ((e as Error).name === 'AbortError' || e instanceof TypeError) {
      throw new Error('商品データベースに接続できませんでした。ネットワークを確認してください。')
    }
    throw e
  } finally {
    clearTimeout(timer)
  }
  const p = data.product
  if (data.status !== 1 || !p) return null

  const n = (p.nutriments ?? {}) as Record<string, unknown>
  const kcal100g = num(n['energy-kcal_100g']) ?? (num(n['energy_100g']) !== undefined ? num(n['energy_100g'])! / 4.184 : undefined)
  const servingKcal = num(n['energy-kcal_serving'])
  const name = String(p.product_name_ja || p.product_name || '').trim()
  const brand = String(p.brands ?? '').split(',')[0].trim()

  return {
    code,
    name: name ? (brand && !name.includes(brand) ? `${name}（${brand}）` : name) : brand,
    servingKcal: servingKcal !== undefined ? Math.round(servingKcal) : undefined,
    servingLabel: typeof p.serving_size === 'string' && p.serving_size ? p.serving_size : undefined,
    kcal100g: kcal100g !== undefined ? Math.round(kcal100g * 10) / 10 : undefined,
    packageG: grams(p.quantity),
  }
}

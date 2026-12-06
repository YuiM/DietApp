import { afterEach, describe, expect, it, vi } from 'vitest'
import { isValidBarcode, lookupOpenFoodFacts, upcEToA } from '../barcode'

describe('isValidBarcode', () => {
  it('JAN(EAN-13)・EAN-8・UPC-A のチェックディジット', () => {
    expect(isValidBarcode('4901085141434')).toBe(true)
    expect(isValidBarcode('4901085141435')).toBe(false)
    expect(isValidBarcode('49123456')).toBe(true)
    expect(isValidBarcode('49123457')).toBe(false)
    expect(isValidBarcode('036000291452')).toBe(true)
  })

  it('桁数や文字が違うものは弾く', () => {
    for (const c of ['', '123', '490108514143', '49010851414344', '49010851414a4', ' 4901085141434']) {
      expect(isValidBarcode(c)).toBe(false)
    }
  })
})

describe('upcEToA', () => {
  it('UPC-E を UPC-A に展開する', () => {
    expect(upcEToA('04252614')).toBe('042100005264')
    expect(upcEToA('01234565')).toBe('012345000065')
    expect(upcEToA('01234133')).toBe('012300000413')
    expect(upcEToA('01234543')).toBe('012340000053')
    expect(isValidBarcode(`0${upcEToA('04252614')}`)).toBe(true)
    expect(upcEToA('012345')).toBeNull()
  })
})

const respond = (body: unknown, status = 200) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), { status }))

describe('lookupOpenFoodFacts', () => {
  afterEach(() => vi.restoreAllMocks())

  it('商品名・ブランド・カロリー・内容量を取り出す', async () => {
    const f = respond({
      status: 1,
      product: {
        product_name_ja: 'ポテトチップス うすしお',
        brands: 'カルビー, Calbee',
        quantity: '60 g',
        serving_size: '1袋 (60 g)',
        nutriments: { 'energy-kcal_100g': 560, 'energy-kcal_serving': 336.4 },
      },
    })
    const p = await lookupOpenFoodFacts('4901330502881')
    expect(p).toEqual({
      code: '4901330502881',
      name: 'ポテトチップス うすしお（カルビー）',
      servingKcal: 336,
      servingLabel: '1袋 (60 g)',
      kcal100g: 560,
      packageG: 60,
    })
    expect(String(f.mock.calls[0][0])).toMatch(/^https:\/\/world\.openfoodfacts\.org\/api\/v2\/product\/4901330502881\.json\?/)
  })

  it.each([
    ['1,000 g', 1000],
    ['1.5 kg', 1500],
    ['1,5 kg', 1500],
    ['500ml', 500],
    ['2 L', 2000],
    ['6 x 200 ml', 200],
    ['なし', undefined],
  ])('内容量 "%s" → %s', async (quantity, expected) => {
    respond({ status: 1, product: { product_name: 'x', quantity, nutriments: {} } })
    expect((await lookupOpenFoodFacts('49123456'))?.packageG).toBe(expected)
  })

  it('kJ しかなければ kcal に換算する', async () => {
    respond({ status: 1, product: { product_name: 'x', nutriments: { energy_100g: 1000 } } })
    expect((await lookupOpenFoodFacts('49123456'))?.kcal100g).toBe(239)
  })

  it('見つからなければ null', async () => {
    respond({ status: 0 }, 404)
    expect(await lookupOpenFoodFacts('49123456')).toBeNull()
    respond({ status: 0, status_verbose: 'product not found' })
    expect(await lookupOpenFoodFacts('49123456')).toBeNull()
  })

  it('番号以外は送らない', async () => {
    const f = respond({ status: 0 })
    await expect(lookupOpenFoodFacts('../../x')).rejects.toThrow()
    expect(f).not.toHaveBeenCalled()
  })

  it('通信エラーは分かりやすいメッセージにする', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(lookupOpenFoodFacts('49123456')).rejects.toThrow('ネットワーク')
  })
})

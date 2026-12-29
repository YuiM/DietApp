import { describe, expect, it } from 'vitest'
import { csvCell, readBackup } from '../backup'

const file = (data: unknown) => new File([typeof data === 'string' ? data : JSON.stringify(data)], 'b.json')
const valid = {
  app: 'diet-app',
  version: 1,
  exportedAt: '2026-12-06T00:00:00Z',
  profile: { sex: 'male', age: 35, heightCm: 172, targetWeightKg: 65, activity: 'low', weeklyLossKg: 0.5 },
  weights: [{ id: 'w1', date: '2026-12-01', weightKg: 72, bodyFatPct: 22 }],
  meals: [{ id: 'm1', date: '2026-12-01', type: 'lunch', name: '鮭定食', kcal: 650 }],
  exercises: [{ id: 'e1', date: '2026-12-01', name: 'ウォーキング', minutes: 30, kcal: 132 }],
  activity: { '2026-12-01': { date: '2026-12-01', steps: 8000 } },
  presets: [{ id: 'p1', name: '朝', items: [{ name: 'パン', kcal: 200 }] }],
  products: { '4901085141434': { code: '4901085141434', name: 'お茶', kcal: 0, updatedAt: '2026-12-01T00:00:00Z' } },
}

describe('readBackup', () => {
  it('お休みの日（D-021）も読み、日付でないものは取り除く', async () => {
    const b = await readBackup(file({ ...valid, restDays: ['2026-12-17', '<script>', 3, '2026-12-17', '2026-12-01', '2026-12-03'] }))
    expect(b.restDays).toEqual(['2026-12-01', '2026-12-17'])
    expect((await readBackup(file(valid))).restDays).toBeUndefined()
  })

  it('ワンタップ記録のピン留め・外した候補も読み、不正な値は取り除く（D-007 第4段階）', async () => {
    const quickPrefs = {
      pinned: { breakfast: [{ name: 'ヨーグルト', kcal: 90 }, { name: 'x', kcal: 'many' }], other: [{ name: 'y', kcal: 1 }] },
      hidden: { dinner: ['ホテルのディナー', 3, null], snack: 'x' },
    }
    const b = await readBackup(file({ ...valid, quickPrefs }))
    expect(b.quickPrefs).toEqual({ pinned: { breakfast: [{ name: 'ヨーグルト', kcal: 90 }] }, hidden: { dinner: ['ホテルのディナー'] } })
    expect((await readBackup(file(valid))).quickPrefs).toBeUndefined()
  })

  it('記録に合わせて直した目標（D-029 段階2）も読み、範囲の外・壊れたものはその項目だけ捨てる', async () => {
    const adjust = { kcal: -100, date: '2026-12-01', activeEnergy: false }
    const read = async (targetAdjust: unknown) => (await readBackup(file({ ...valid, profile: { ...valid.profile, targetAdjust } }))).profile
    expect(await read(adjust)).toEqual({ ...valid.profile, targetAdjust: adjust })
    // 提案で設定からの計算に戻した印（次の提案を待つ日付）も残す
    expect((await read({ ...adjust, kcal: 0 }))?.targetAdjust).toEqual({ ...adjust, kcal: 0 })
    for (const bad of [{ ...adjust, kcal: -900 }, { ...adjust, kcal: '100' }, { ...adjust, date: 'x' }, { ...adjust, activeEnergy: 1 }, 'x', null]) {
      expect(await read(bad)).toEqual(valid.profile)
    }
  })

  it('正しいバックアップはそのまま読める', async () => {
    const b = await readBackup(file(valid))
    expect(b.weights).toEqual(valid.weights)
    expect(b.meals).toEqual(valid.meals)
    expect(b.exercises).toEqual(valid.exercises)
    expect(b.profile).toEqual(valid.profile)
    expect(b.activity).toEqual(valid.activity)
    expect(b.presets).toEqual(valid.presets)
    expect(b.products).toEqual(valid.products)
  })

  it('別のファイルや壊れた JSON は拒否する', async () => {
    await expect(readBackup(file({ ...valid, app: 'other' }))).rejects.toThrow('バックアップファイルではありません')
    await expect(readBackup(file({ ...valid, meals: 'x' }))).rejects.toThrow('バックアップファイルではありません')
    await expect(readBackup(file('{not json'))).rejects.toThrow('バックアップファイルではありません')
  })

  it('不正な記録は取り除き、余計な項目は持ち込まない', async () => {
    const b = await readBackup(
      file({
        ...valid,
        weights: [...valid.weights, { id: 'w2', date: 'yesterday', weightKg: 70 }, { id: 'w3', date: '2026-12-02', weightKg: 'heavy' }, null],
        meals: [
          { ...valid.meals[0], extra: '<img src=x onerror=alert(1)>' },
          { id: 'm2', date: '2026-12-01', type: 'brunch', name: 'x', kcal: 100 },
          { id: 'm3', date: '2026-12-01', type: 'lunch', name: 'x', kcal: -5 },
          { id: 'm4', date: '2026-12-01', type: 'lunch', name: 'x', kcal: Infinity },
        ],
        exercises: [{ id: 'e2', date: '2026-12-01', name: 'x', minutes: 1e9, kcal: 10 }],
        __proto__: { polluted: true },
      }),
    )
    expect(b.weights.map((w) => w.id)).toEqual(['w1'])
    expect(b.meals).toEqual(valid.meals)
    expect(b.exercises).toEqual([])
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  it('不正なプロフィールは null、長すぎる文字列は切り詰める', async () => {
    const b = await readBackup(
      file({ ...valid, profile: { sex: 'x', age: 35 }, meals: [{ ...valid.meals[0], name: 'あ'.repeat(5000) }] }),
    )
    expect(b.profile).toBeNull()
    expect(b.meals[0].name.length).toBeLessThanOrEqual(200)
  })

  it('大きすぎるファイルは読まない', async () => {
    const big = new File(['x'.repeat(21 * 1024 * 1024)], 'b.json')
    await expect(readBackup(big)).rejects.toThrow('大きすぎ')
  })
})

describe('csvCell', () => {
  it('カンマ・引用符・改行をエスケープ', () => {
    expect(csvCell('a,b')).toBe('"a,b"')
    expect(csvCell('say "hi"')).toBe('"say ""hi"""')
    expect(csvCell(72.5)).toBe('72.5')
  })

  it('表計算ソフトの数式として実行されないようにする', () => {
    expect(csvCell('=HYPERLINK("http://evil")')).toBe(`"'=HYPERLINK(""http://evil"")"`)
    expect(csvCell('+1')).toBe("'+1")
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)")
    expect(csvCell(-3)).toBe('-3')
  })
})

import { expect, test, type Page } from '@playwright/test'

/** 外部への通信はすべて止め、呼ばれた URL を記録する */
async function blockExternal(page: Page) {
  const external: string[] = []
  await page.route(/^https?:\/\/(?!localhost)/, (route) => {
    external.push(route.request().url())
    return route.abort()
  })
  return external
}

async function register(page: Page) {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'ようこそ 👋' })).toBeVisible()
  await page.getByRole('button', { name: '男性' }).click()
  await page.getByLabel('年齢').fill('35')
  await page.getByLabel('身長 (cm)').fill('172')
  await page.getByLabel('目標体重 (kg)').fill('65')
  await page.getByRole('button', { name: 'はじめる' }).click()
}

const tab = (page: Page, name: string) => page.locator('.tabbar').getByRole('button', { name })

test.describe('はじめて使う人の流れ', () => {
  test('プロフィール → 体重 → 食事 → 運動 → ホームの集計', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    const external = await blockExternal(page)

    await register(page)

    // 体重を記録
    await expect(page.getByRole('heading', { name: '体重を記録' })).toBeVisible()
    await page.getByPlaceholder('例: 65.4').fill('72')
    await page.getByRole('button', { name: '記録する', exact: true }).click()
    await expect(page.locator('.list')).toContainText('72')

    // 食事: カタカナ検索で候補を選ぶ
    await tab(page, '食事').click()
    await page.getByPlaceholder('料理名を入力して検索').fill('さけ')
    const suggest = page.getByRole('list', { name: '食品の候補' })
    await expect(suggest).toBeVisible()
    await suggest.getByRole('button').first().click()
    await expect(page.getByPlaceholder('例: 650')).not.toHaveValue('')
    await page.getByRole('button', { name: '追加する' }).click()

    // 手入力の食事
    await page.getByPlaceholder('料理名を入力して検索').fill('テスト弁当')
    await page.getByPlaceholder('例: 650').fill('500')
    await page.getByRole('button', { name: '追加する' }).click()
    await expect(page.locator('.list').getByText('テスト弁当')).toBeVisible()

    // 運動
    await tab(page, '運動').click()
    await page.getByRole('button', { name: '追加する' }).click()

    // ホーム
    await tab(page, 'ホーム').click()
    await expect(page.getByText('今日のカロリー')).toBeVisible()
    await expect(page.locator('.big-number')).toBeVisible()

    // 再読み込みしても残る
    await page.reload()
    await tab(page, '食事').click()
    await expect(page.locator('.list').getByText('テスト弁当')).toBeVisible()

    expect(errors).toEqual([])
    expect(external).toEqual([])
  })
})

test.describe('ホームのワンタップ記録', () => {
  test('前回の食事・よく食べるものをホームから1タップで記録し、取り消せる', async ({ page }) => {
    // 区分は時刻で変わるので、昼の12時に固定する（夜に流すと夕食の猶予が効くため）
    await page.clock.setFixedTime(new Date('2026-12-10T12:00:00+09:00'))
    await blockExternal(page)
    await register(page)
    await page.getByPlaceholder('例: 65.4').fill('70')
    await page.getByRole('button', { name: '記録する', exact: true }).click()

    // 昨日の「いまの時間帯の食事」を2品入れておく
    await page.evaluate(() => {
      const h = new Date().getHours()
      const type = h < 10 ? 'breakfast' : h < 15 ? 'lunch' : h < 21 ? 'dinner' : 'snack'
      const d = new Date()
      d.setDate(d.getDate() - 1)
      const y = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      const meals = [
        { id: 'y1', date: y, type, name: 'テスト定食', kcal: 600 },
        { id: 'y2', date: y, type, name: 'テストみそ汁', kcal: 40 },
      ]
      localStorage.setItem('diet.meals', JSON.stringify(meals))
    })
    await page.reload()
    await tab(page, 'ホーム').click()

    const card = page.locator('.quick-log')
    await card.getByRole('button', { name: /前回の.+と同じ/ }).click()
    await expect(card.getByRole('status')).toContainText('640 kcal')
    await expect(page.locator('.stats').first()).toContainText('640')
    await expect(card.getByRole('button', { pressed: true })).toContainText('✓')

    await card.getByRole('button', { name: '取り消す' }).click()
    await expect(card.getByRole('status')).toHaveCount(0)
    await expect(page.locator('.stats').first()).not.toContainText('640')

    // 単品も1タップ
    await card.getByRole('button', { name: /テストみそ汁（40 kcal）を記録/ }).click()
    await tab(page, '食事').click()
    await expect(page.locator('.list').getByText('テストみそ汁')).toBeVisible()
  })

  test('続けて押した分は「取り消す」でまとめて戻り、記録済みの候補には ✓ が付く（D-008）', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-10T12:00:00+09:00')) // 区分を時刻に左右されないように
    await blockExternal(page)
    await register(page)
    await page.getByPlaceholder('例: 65.4').fill('70')
    await page.getByRole('button', { name: '記録する', exact: true }).click()
    await page.evaluate(() => {
      const h = new Date().getHours()
      const type = h < 10 ? 'breakfast' : h < 15 ? 'lunch' : h < 21 ? 'dinner' : 'snack'
      const d = new Date()
      d.setDate(d.getDate() - 1)
      const y = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      localStorage.setItem('diet.meals', JSON.stringify([{ id: 'y1', date: y, type, name: 'テストヨーグルト', kcal: 77 }]))
    })
    await page.reload()
    await tab(page, 'ホーム').click()

    const card = page.locator('.quick-log')
    await card.getByRole('button', { name: /テストヨーグルト（77 kcal）を記録$/ }).click()
    await card.getByRole('button', { name: /テストヨーグルト（77 kcal）を記録（今日は記録済み）/ }).click()
    await expect(card.getByRole('status')).toContainText('続けて2件')
    await expect(page.locator('.stats').first()).toContainText('154')
    await card.getByRole('button', { name: '2件とも取り消す' }).click()
    await expect(card.getByRole('status')).toHaveCount(0)
    await expect(page.locator('.stats').first()).not.toContainText('77')
    await expect(card.getByRole('button', { name: /テストヨーグルト（77 kcal）を記録$/ })).toBeVisible()
  })

  test('夜遅い夕食は「夕食」を選び、セットはその区分でよく食べる順に出る（D-007 第3段階）', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-10T22:30:00+09:00'))
    await blockExternal(page)
    await register(page)
    await page.evaluate(() => {
      localStorage.setItem(
        'diet.presets',
        JSON.stringify([
          { id: 'p1', name: 'いつもの朝', items: [{ name: 'パン', kcal: 200 }] },
          { id: 'p2', name: 'いつもの夜', items: [{ name: 'テスト鍋', kcal: 500 }] },
        ]),
      )
      localStorage.setItem('diet.meals', JSON.stringify([{ id: 'y1', date: '2026-12-09', type: 'dinner', name: 'テスト鍋', kcal: 500 }]))
    })
    await page.reload()
    await tab(page, 'ホーム').click()

    const card = page.locator('.quick-log')
    await expect(card.getByRole('button', { pressed: true })).toHaveText('夕食')
    await expect(card).toContainText('今日の夕食がまだなので、夕食を選んでいます。')
    // 夕食でよく使うセットが先
    await expect(card.locator('.quick-set').first()).toContainText('いつもの夜')
    await card.getByRole('button', { name: /セット「いつもの夜」/ }).click()
    await expect(card.getByRole('status')).toContainText('夕食に「いつもの夜」を記録しました')
    await expect(card).not.toContainText('がまだなので')
    await expect(card.getByRole('button', { name: /セット「いつもの夜」.*（今日は記録済み）/ })).toBeVisible()

    // 食事タブも夕食を選んでいない（記録済みなので、時刻どおり間食）
    await tab(page, '食事').click()
    await expect(page.locator('.segmented button.active').first()).toHaveText('間食')
  })

  test('体重がまだなくても、セットと運動をホームから1タップで記録できる（D-009・D-007）', async ({ page }) => {
    await blockExternal(page)
    await register(page)
    await page.evaluate(() => {
      const d = new Date()
      d.setDate(d.getDate() - 1)
      const y = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      localStorage.setItem('diet.presets', JSON.stringify([{ id: 'p1', name: 'いつもの朝', items: [{ name: 'パン', kcal: 200 }, { name: '牛乳', kcal: 130 }] }]))
      localStorage.setItem('diet.exercises', JSON.stringify([{ id: 'e1', date: y, name: 'テスト散歩', minutes: 25, kcal: 90 }]))
    })
    await page.reload()
    await tab(page, 'ホーム').click()
    await expect(page.getByText('まずは今日の体重を記録しましょう。')).toBeVisible()

    const card = page.locator('.quick-log')
    await card.getByRole('button', { name: /セット「いつもの朝」（330 kcal）を記録/ }).click()
    await expect(card.getByRole('status')).toContainText('330 kcal')
    await card.getByRole('button', { name: /運動にテスト散歩（25分・90 kcal）を記録/ }).click()
    await expect(card.getByRole('status')).toContainText('テスト散歩 25分')
    await expect(page.getByText('摂取 330 kcal・運動 +90 kcal')).toBeVisible()

    await tab(page, '運動').click()
    await expect(page.locator('.list').getByText('テスト散歩')).toHaveCount(1) // 今日の分（昨日の分は前の日）
    await tab(page, 'ホーム').click()
    await expect(card.getByRole('button', { name: /テスト散歩.*（今日は記録済み）/ })).toBeVisible()
  })

  test('候補をピン留めすると先頭に出て、一度きりの外食は外せる。再読み込みしても残る（D-007 第4段階）', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-12T19:00:00+09:00'))
    await blockExternal(page)
    await register(page)
    await page.evaluate(() => {
      localStorage.setItem(
        'diet.meals',
        JSON.stringify([
          { id: 'a1', date: '2026-12-10', type: 'dinner', name: 'テストカレー', kcal: 700 },
          { id: 'a2', date: '2026-12-11', type: 'dinner', name: 'テストカレー', kcal: 720 },
          { id: 'a3', date: '2026-12-11', type: 'dinner', name: 'テスト宴会コース', kcal: 1500 },
          { id: 'a4', date: '2026-12-09', type: 'dinner', name: 'テストサラダ', kcal: 100 },
        ]),
      )
    })
    await page.reload()
    await tab(page, 'ホーム').click()

    const card = page.locator('.quick-log')
    await expect(card.getByRole('button', { pressed: true })).toHaveText('夕食')
    await card.getByRole('button', { name: '候補を編集' }).click()
    await card.getByRole('button', { name: 'テストサラダをピン留め' }).click()
    await card.getByRole('button', { name: 'テスト宴会コースを候補から外す' }).click()
    await card.getByRole('button', { name: '完了' }).click()

    const items = card.locator('.quick-items').first().getByRole('button')
    await expect(items).toHaveCount(2)
    await expect(items.first()).toHaveAccessibleName(/ピン留めしたテストサラダ（100 kcal）を記録/)
    await expect(card.locator('.quick-items').first()).not.toContainText('テスト宴会コース')

    await page.reload()
    await tab(page, 'ホーム').click()
    await expect(card.locator('.quick-items').first().getByRole('button').first()).toContainText('📌 テストサラダ')
    await card.getByRole('button', { name: /ピン留めしたテストサラダ/ }).click()
    await expect(card.getByRole('status')).toContainText('夕食に「テストサラダ」を記録しました')

    // 外した候補は戻せる。食事の記録そのものは残っている
    await card.getByRole('button', { name: '候補を編集' }).click()
    await card.getByRole('button', { name: '外した1件を戻す' }).click()
    await card.getByRole('button', { name: '完了' }).click()
    await expect(card.locator('.quick-items').first()).toContainText('テスト宴会コース')
  })

  test('記録がまだない食事は、やり方の案内を出す', async ({ page }) => {
    await blockExternal(page)
    await register(page)
    await page.getByPlaceholder('例: 65.4').fill('70')
    await page.getByRole('button', { name: '記録する', exact: true }).click()
    await tab(page, 'ホーム').click()
    await expect(page.locator('.quick-log')).toContainText('一度記録すると、次からここでワンタップで記録できます')
  })
})

test.describe('LINE 共有', () => {
  test('体重は選んだときだけ文面に入り、LINE の共有 URL を開く', async ({ page }) => {
    await blockExternal(page)
    await register(page)
    await page.getByPlaceholder('例: 65.4').fill('72.3')
    await page.getByRole('button', { name: '記録する', exact: true }).click()
    await tab(page, 'ホーム').click()

    await page.getByRole('button', { name: '💬 LINEで共有' }).first().click()
    const preview = page.locator('.share-preview').first()
    await expect(preview).not.toContainText('72.3')
    await page.getByLabel('体重を含める').first().check()
    await expect(preview).toContainText('72.3')

    const popup = page.waitForEvent('popup')
    await page.getByRole('button', { name: 'LINEで送る' }).first().click()
    const url = new URL((await popup).url())
    expect(url.origin + url.pathname).toBe('https://line.me/R/share')
    expect(url.searchParams.get('text')).toContain('72.3')
  })
})

test.describe('バーコード', () => {
  test('番号を手入力すると Open Food Facts に番号だけ送って候補を出す', async ({ page }) => {
    const sent: string[] = []
    await page.route('https://world.openfoodfacts.org/**', (route) => {
      sent.push(route.request().url())
      return route.fulfill({
        json: { status: 1, product: { product_name: 'テストお茶', quantity: '1,000 ml', nutriments: { 'energy-kcal_100g': 0 } } },
        headers: { 'access-control-allow-origin': '*' },
      })
    })
    await register(page)
    await tab(page, '食事').click()
    page.on('filechooser', () => {})
    await page.getByRole('button', { name: '▥ バーコード' }).click()
    await page.getByLabel('バーコード番号').fill('abc4901085141434')
    await expect(page.getByLabel('バーコード番号')).toHaveValue('4901085141434')
    await page.getByRole('button', { name: '検索' }).click()
    await expect(page.getByPlaceholder('例: 鮭おにぎり')).toHaveValue('テストお茶')
    expect(sent).toHaveLength(1)
    expect(new URL(sent[0]).pathname).toBe('/api/v2/product/4901085141434.json')
  })

  test('通信できないときは「見つからない」と言わず、手入力で記録できると伝える（D-013）', async ({ page }) => {
    await blockExternal(page)
    await register(page)
    await tab(page, '食事').click()
    page.on('filechooser', () => {})
    await page.getByRole('button', { name: '▥ バーコード' }).click()
    await page.getByLabel('バーコード番号').fill('4901085141434')
    await page.getByRole('button', { name: '検索' }).click()
    const card = page.locator('.barcode-card')
    await expect(card).toContainText('接続できませんでした')
    await expect(card).toContainText('このまま記録できます')
    await expect(card).not.toContainText('見つかりませんでした')
    await expect(page.getByPlaceholder('例: 鮭おにぎり')).toBeVisible()
  })

  test('チェックディジットが違う番号は送信しない', async ({ page }) => {
    const external = await blockExternal(page)
    await register(page)
    await tab(page, '食事').click()
    await page.getByRole('button', { name: '▥ バーコード' }).click()
    await page.getByLabel('バーコード番号').fill('4901085141435')
    await page.getByRole('button', { name: '検索' }).click()
    await expect(page.locator('.barcode-card')).toContainText(/正しくありません|読み取れ|確認/)
    expect(external).toEqual([])
  })
})

test.describe('バックアップ', () => {
  test('細工されたバックアップでも不正な記録は取り込まず、スクリプトも動かない', async ({ page }) => {
    await blockExternal(page)
    await register(page)
    await tab(page, '設定').click()
    let alerted = false
    page.on('dialog', (d) => {
      if (d.type() === 'alert') alerted = true
      return d.accept()
    })
    const backup = {
      app: 'diet-app',
      version: 1,
      profile: { sex: 'female', age: 30, heightCm: 160, targetWeightKg: 50, activity: 'low', weeklyLossKg: 0.5 },
      weights: [{ id: 'w', date: '2026-12-01', weightKg: 55 }, { id: 'bad', date: 'x', weightKg: 1 }],
      meals: [{ id: 'm', date: '2026-12-01', type: 'lunch', name: '<img src=x onerror=alert(1)>', kcal: 300 }],
      exercises: [{ id: 'e', date: '2026-12-01', name: 'x', minutes: 'NaN', kcal: 1 }],
    }
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: '📂 復元' }).click()
    await (await chooser).setFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) })
    await expect(page.locator('.notice')).toContainText('体重 1件・食事 1件・運動 0件')

    await tab(page, '食事').click()
    await page.locator('.date-nav input').fill('2026-12-01')
    await expect(page.locator('.list').getByText('<img src=x onerror=alert(1)>')).toBeVisible()
    expect(alerted).toBe(false)
  })
})

test('本番ビルドに CSP が入っている', async ({ page }) => {
  await page.goto('/')
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')
  expect(csp).toContain("default-src 'self'")
  expect(csp).toContain("object-src 'none'")
  expect(csp).toContain('https://world.openfoodfacts.org')
  expect(csp).toContain('https://api.anthropic.com')
})

test('記録の削除は確認してから行う（キャンセルなら残る）', async ({ page }) => {
  await register(page)
  await page.getByPlaceholder('例: 65.4').fill('72')
  await page.getByRole('button', { name: '記録する', exact: true }).click()
  const row = page.locator('.list li', { hasText: '72' })
  await expect(row).toHaveCount(1)

  page.once('dialog', (d) => d.dismiss())
  await row.getByRole('button', { name: '削除' }).click()
  await expect(row).toHaveCount(1)

  page.once('dialog', (d) => d.accept())
  await row.getByRole('button', { name: '削除' }).click()
  await expect(row).toHaveCount(0)
})

test('セット登録でワンタップ記録し、週の振り返りに反映される（継続中の人の流れ）', async ({ page }) => {
  await register(page)
  await page.getByPlaceholder('例: 65.4').fill('72')
  await page.getByRole('button', { name: '記録する', exact: true }).click()

  await tab(page, '食事').click()
  await page.getByPlaceholder('料理名を入力して検索').fill('いつもの定食')
  await page.getByPlaceholder('例: 650').fill('500')
  await page.getByRole('button', { name: '追加する' }).click()

  page.once('dialog', (d) => d.accept('いつもの朝食'))
  await page.getByRole('button', { name: '⭐ セット登録' }).click()
  const chip = page.getByRole('button', { name: /^⭐ いつもの朝食/ })
  await expect(chip).toBeVisible()
  await chip.click()
  await expect(page.getByText(/合計\s*1,?000\s*kcal/)).toBeVisible()

  await tab(page, 'ホーム').click()
  const review = page.locator('section', { has: page.getByRole('heading', { name: 'この1週間の振り返り' }) })
  await expect(review).toBeVisible()
  await expect(review.locator('.streak-num')).toHaveText('1')
})

test('週の振り返りに「次の一手」が出る（先週より増えた食事と、いちばん多かったもの）', async ({ page }) => {
  // 日曜の昼に固定（今週 12/07〜12/13、先週 11/30〜12/06）
  await page.clock.setFixedTime(new Date('2026-12-13T12:00:00+09:00'))
  await blockExternal(page)
  await register(page)
  await page.getByPlaceholder('例: 65.4').fill('72')
  await page.getByRole('button', { name: '記録する', exact: true }).click()

  await page.evaluate(() => {
    const meals: { id: string; date: string; type: string; name: string; kcal: number }[] = []
    const day = (n: number) => `2026-12-${String(n).padStart(2, '0')}`
    const last = ['2026-11-30', ...[1, 2, 3, 4, 5, 6].map(day)]
    const now = [7, 8, 9, 10, 11, 12, 13].map(day)
    last.forEach((date, i) => {
      meals.push({ id: `l${i}`, date, type: 'lunch', name: 'テスト定食', kcal: 900 })
      meals.push({ id: `d${i}`, date, type: 'dinner', name: 'テスト焼き魚', kcal: 600 })
    })
    now.forEach((date, i) => {
      meals.push({ id: `nl${i}`, date, type: 'lunch', name: 'テスト定食', kcal: 900 })
      meals.push({ id: `nd${i}`, date, type: 'dinner', name: i < 4 ? 'テストラーメン' : 'テスト焼き魚', kcal: i < 4 ? 1500 : 600 })
    })
    localStorage.setItem('diet.meals', JSON.stringify(meals))
  })
  await page.reload()
  await tab(page, 'ホーム').click()

  const next = page.locator('.next-step')
  await expect(next).toContainText('次の一手：来週は夕食を1日 514 kcal 軽めに')
  await expect(next).toContainText('夕食が先週より平均 +514 kcal')
  await expect(next).toContainText('テストラーメン（4回・計 6,000 kcal）')
})

test('週の振り返りに「先週の一手」の結果が出る（できたら ✅ と数字。D-017）', async ({ page }) => {
  // 日曜の昼に固定（今週 12/07〜12/13、先週 11/30〜12/06、先々週 11/23〜11/29）
  await page.clock.setFixedTime(new Date('2026-12-13T12:00:00+09:00'))
  await blockExternal(page)
  await register(page)
  await page.getByPlaceholder('例: 65.4').fill('72')
  await page.getByRole('button', { name: '記録する', exact: true }).click()

  await page.evaluate(() => {
    const meals: { id: string; date: string; type: string; name: string; kcal: number }[] = []
    const add = (start: string, prefix: string, name: string, kcal: number) => {
      for (let i = 0; i < 7; i++) {
        const d = new Date(`${start}T00:00:00Z`)
        d.setUTCDate(d.getUTCDate() + i)
        const date = d.toISOString().slice(0, 10)
        meals.push({ id: `${prefix}l${i}`, date, type: 'lunch', name: 'テスト定食', kcal: 900 })
        meals.push({ id: `${prefix}d${i}`, date, type: 'dinner', name, kcal })
      }
    }
    add('2026-11-23', 'a', 'テスト焼き魚', 600)
    add('2026-11-30', 'b', 'テストカレー', 1100)
    add('2026-12-07', 'c', 'テスト焼き魚', 700)
    localStorage.setItem('diet.meals', JSON.stringify(meals))
  })
  await page.reload()
  await tab(page, 'ホーム').click()

  const prev = page.getByTestId('prev-step')
  await expect(prev).toContainText('先週の一手、できました')
  await expect(prev).toContainText('夕食を1日 500 kcal 軽めに')
  await expect(prev).toContainText('夕食 1日 1,100 → 700 kcal（-400 kcal）')
})

test('ホームに連続記録と「今日はまだ」、いまの食事の次の一手が出て、記録すると記録済みに変わる（D-012・D-011 段階2）', async ({ page }) => {
  // 月曜の夕食どき（今週 12/08〜12/14、先週 12/01〜12/07）。今日はまだ何も記録していない
  await page.clock.setFixedTime(new Date('2026-12-14T19:00:00+09:00'))
  await blockExternal(page)
  await register(page)
  await page.evaluate(() => {
    const day = (n: number) => `2026-12-${String(n).padStart(2, '0')}`
    const meals: { id: string; date: string; type: string; name: string; kcal: number }[] = []
    for (let n = 1; n <= 13; n++) {
      const ramen = n >= 8 && n <= 11
      meals.push({ id: `l${n}`, date: day(n), type: 'lunch', name: 'テスト定食', kcal: 900 })
      meals.push({ id: `d${n}`, date: day(n), type: 'dinner', name: ramen ? 'テストラーメン' : 'テスト焼き魚', kcal: ramen ? 1500 : 600 })
    }
    localStorage.setItem('diet.meals', JSON.stringify(meals))
    localStorage.setItem('diet.weights', JSON.stringify([{ id: 'w1', date: day(13), weightKg: 72 }]))
  })
  await page.reload()
  await tab(page, 'ホーム').click()

  const line = page.locator('.streak-line')
  await expect(line).toHaveText('🔥 13日連続中・今日はまだ。1つ記録すると14日に')
  const hint = page.locator('.quick-next')
  await expect(hint).toHaveText('👉 今週の夕食は先週より +600 kcal。今日の夕食は軽めにしてみましょう')

  await page.locator('.quick-log').getByRole('button', { name: /テスト焼き魚/ }).first().click()
  await expect(line).toContainText('14日連続で記録中・今日は記録済み')
  await expect(line).toContainText('🥈 2週間連続')
  await expect(hint).toHaveCount(0)
})

test('連続記録が昨日だけ途切れたら、ホームから昨日の食事を記録して戻せる（D-020）', async ({ page }) => {
  // 12/18（金）の朝。12/14〜12/16 は記録あり、12/17 だけ抜けている
  await page.clock.setFixedTime(new Date('2026-12-18T08:00:00+09:00'))
  await blockExternal(page)
  await register(page)
  await page.evaluate(() => {
    const meals = [14, 15, 16].map((n) => ({ id: `l${n}`, date: `2026-12-${n}`, type: 'lunch', name: 'テスト定食', kcal: 700 }))
    localStorage.setItem('diet.meals', JSON.stringify(meals))
  })
  await page.reload()
  await tab(page, 'ホーム').click()

  const repair = page.locator('.streak-repair')
  await expect(repair).toContainText('昨日（12/17）の記録が抜けています。昨日の分を記録すると4日連続に戻ります')
  await repair.getByRole('button', { name: '📅 昨日の食事を記録' }).click()

  // 食事タブが昨日の日付・まだ記録していない最初の食事（朝食）で開く
  await expect(page.locator('.date-nav input[type="date"]')).toHaveValue('2026-12-17')
  await expect(page.locator('.past-day')).toContainText('12/17 の記録をつけています')
  await page.getByPlaceholder('料理名を入力して検索').fill('テストトースト')
  await page.getByPlaceholder('例: 650').fill('300')
  await page.getByRole('button', { name: '追加する' }).click()

  await tab(page, 'ホーム').click()
  await expect(page.locator('.streak-line')).toHaveText('🔥 4日連続中・今日はまだ。1つ記録すると5日に')
  await expect(repair).toHaveCount(0)
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('diet.meals') ?? '[]'))
  expect(stored.find((m: { name: string }) => m.name === 'テストトースト')).toMatchObject({ date: '2026-12-17', type: 'breakfast' })

  // タブバーから食事タブを開き直すと今日に戻る
  await tab(page, '食事').click()
  await expect(page.locator('.date-nav input[type="date"]')).toHaveValue('2026-12-18')
  await expect(page.locator('.past-day')).toHaveCount(0)

  // 2日以上前に戻したときは › では今日に戻らないので、「今日に戻る」ボタンを出す（確認役の指摘）
  await expect(page.locator('.past-day')).toHaveCount(0)
  await page.getByRole('button', { name: '前の日' }).click()
  await expect(page.locator('.past-day')).toContainText('（今日に戻るときは ›）')
  await page.getByRole('button', { name: '前の日' }).click()
  await expect(page.locator('.past-day')).not.toContainText('›')
  await page.locator('.past-day').getByRole('button', { name: '今日に戻る' }).click()
  await expect(page.locator('.date-nav input[type="date"]')).toHaveValue('2026-12-18')
})

test('昨日をあとから「お休みの日」にすると連続が切れず、7日に1回まで（D-021）', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-18T12:30:00+09:00'))
  await blockExternal(page)
  await register(page)
  await page.evaluate(() => {
    const meals = [14, 15, 16].map((n) => ({ id: `l${n}`, date: `2026-12-${n}`, type: 'lunch', name: 'テスト定食', kcal: 700 }))
    localStorage.setItem('diet.meals', JSON.stringify(meals))
  })
  await page.reload()
  await tab(page, 'ホーム').click()

  const repair = page.locator('.streak-repair')
  await repair.getByRole('button', { name: '🛌 昨日はお休みにする（7日に1回まで）' }).click()
  await expect(repair).toHaveCount(0)
  await expect(page.locator('.streak-line')).toHaveText('🔥 3日連続中・今日はまだ。1つ記録すると4日に')
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('diet.restDays') ?? '[]'))).toEqual(['2026-12-17'])

  // 押し間違えたら取り消せる（確認役の指摘）→ もう一度お休みにする
  const note = page.locator('.rest-note')
  await expect(note).toContainText('昨日（12/17）はお休みの日です')
  await note.getByRole('button', { name: '取り消す' }).click()
  await expect(repair).toContainText('昨日の分を記録すると4日連続に戻ります')
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('diet.restDays') ?? '[]'))).toEqual([])
  await repair.getByRole('button', { name: '🛌 昨日はお休みにする（7日に1回まで）' }).click()
  await expect(page.locator('.streak-line')).toHaveText('🔥 3日連続中・今日はまだ。1つ記録すると4日に')

  // 今日記録しても、7日以内にお休みを使ったので「明日をお休みに」は出さない
  await page.locator('.quick-log button').filter({ hasText: 'テスト定食' }).first().click()
  await expect(page.locator('.streak-line')).toContainText('4日連続で記録中・今日は記録済み')
  await expect(page.locator('.rest-offer')).toHaveCount(0)

  // 再読み込みしても残る
  await page.reload()
  await tab(page, 'ホーム').click()
  await expect(page.locator('.streak-line')).toContainText('4日連続で記録中')
})

test('前もって明日を「お休みの日」にでき、取り消せる。お休みの日は記録しなくても連続のまま（D-021）', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-18T20:00:00+09:00'))
  await blockExternal(page)
  await register(page)
  await page.evaluate(() => {
    const meals = [16, 17, 18].map((n) => ({ id: `l${n}`, date: `2026-12-${n}`, type: 'lunch', name: 'テスト定食', kcal: 700 }))
    localStorage.setItem('diet.meals', JSON.stringify(meals))
  })
  await page.reload()
  await tab(page, 'ホーム').click()

  await page.getByRole('button', { name: '🛌 明日は記録できない？ お休みの日にする' }).click()
  const note = page.locator('.rest-note')
  await expect(note).toContainText('明日（12/19）はお休みの日です。記録しなくても連続記録は切れません')
  await note.getByRole('button', { name: '取り消す' }).click()
  await expect(note).toHaveCount(0)
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('diet.restDays') ?? '[]'))).toEqual([])
  await page.getByRole('button', { name: '🛌 明日は記録できない？ お休みの日にする' }).click()

  // 翌日（お休みの日）：記録していなくても連続はそのまま
  await page.clock.setFixedTime(new Date('2026-12-19T20:00:00+09:00'))
  await page.reload()
  await tab(page, 'ホーム').click()
  await expect(page.locator('.streak-line')).toHaveText('🛌 今日はお休みの日。3日連続はそのまま続きます（記録してもかまいません）')
  await expect(page.locator('.rest-note')).toContainText('今日（12/19）はお休みの日です')
})

test('連続が途切れても、週の振り返りは責めずにこの1週間の記録日数を出す（D-021(b)）', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-18T08:00:00+09:00'))
  await blockExternal(page)
  await register(page)
  await page.evaluate(() => {
    localStorage.setItem('diet.weights', JSON.stringify([{ id: 'w', date: '2026-12-13', weightKg: 70 }]))
    const meals = [13, 14, 15].map((n) => ({ id: `l${n}`, date: `2026-12-${n}`, type: 'lunch', name: 'テスト定食', kcal: 700 }))
    localStorage.setItem('diet.meals', JSON.stringify(meals))
  })
  await page.reload()
  await tab(page, 'ホーム').click()
  await expect(page.locator('.welcome-week')).toHaveText('👋 おかえりなさい。この1週間は 3/7日 記録しています。今日の記録で、また連続がはじまります')
})

test('何日も空いたあとは「おかえりなさい」と最後の記録日を出す（D-020）', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-18T08:00:00+09:00'))
  await blockExternal(page)
  await register(page)
  await page.evaluate(() => {
    localStorage.setItem('diet.meals', JSON.stringify([{ id: 'a', date: '2026-12-12', type: 'lunch', name: 'テスト定食', kcal: 700 }]))
  })
  await page.reload()
  await tab(page, 'ホーム').click()
  await expect(page.locator('.streak-line')).toHaveText('👋 おかえりなさい。最後の記録は6日前（12/12）です。今日1つ記録すると、また連続記録がはじまります')
  await expect(page.locator('.streak-repair')).toHaveCount(0)
})

test('体重がまだなくても、ホームで連続記録の状態が分かる（D-014 の一部）', async ({ page }) => {
  await blockExternal(page)
  await register(page)
  await tab(page, 'ホーム').click()
  await expect(page.locator('.streak-line')).toHaveText('✏️ 今日1つ記録すると、連続記録がはじまります')
})

test('体重がまだなくても、ホームのワンタップ記録に「次の一手」が出る（D-014）', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-14T19:00:00+09:00'))
  await blockExternal(page)
  await register(page)
  await page.evaluate(() => {
    const day = (n: number) => `2026-12-${String(n).padStart(2, '0')}`
    const meals: { id: string; date: string; type: string; name: string; kcal: number }[] = []
    for (let n = 1; n <= 13; n++) {
      const ramen = n >= 8
      meals.push({ id: `d${n}`, date: day(n), type: 'dinner', name: ramen ? 'テストラーメン' : 'テスト焼き魚', kcal: ramen ? 1200 : 600 })
    }
    localStorage.setItem('diet.meals', JSON.stringify(meals))
  })
  await page.reload()
  await tab(page, 'ホーム').click()
  await expect(page.getByText('まずは今日の体重を記録しましょう。')).toBeVisible()
  await expect(page.locator('.quick-next')).toHaveText('👉 今週の夕食は先週より +600 kcal。今日の夕食は軽めにしてみましょう')
})

test('ダークモードでは背景も入力欄も暗くなる', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await blockExternal(page)
  await page.goto('/')
  const styles = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement)
    const input = getComputedStyle(document.querySelector('input')!)
    return { bg: root.backgroundColor, scheme: root.colorScheme, inputBg: input.backgroundColor }
  })
  expect(styles.scheme).toContain('dark')
  expect(styles.bg).toBe('rgb(15, 20, 18)')
  expect(styles.inputBg).not.toBe('rgb(255, 255, 255)')
})

test('ホームのワンタップ記録に「この食事の目安」が出て、目安を超える候補に印が付く（D-018）', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-17T19:00:00+09:00'))
  await blockExternal(page)
  await register(page)
  await page.getByPlaceholder('例: 65.4').fill('70')
  await page.getByRole('button', { name: '記録する', exact: true }).click()
  await page.evaluate(() => {
    const meals: { id: string; date: string; type: string; name: string; kcal: number }[] = []
    for (let n = 12; n <= 16; n++) {
      const date = `2026-12-${n}`
      meals.push({ id: `d${n}`, date, type: 'dinner', name: n === 12 ? 'テスト特盛ラーメン' : 'テスト定食', kcal: n === 12 ? 2900 : 700 })
      meals.push({ id: `s${n}`, date, type: 'snack', name: 'テストチョコ', kcal: 200 })
    }
    localStorage.setItem('diet.meals', JSON.stringify(meals))
  })
  await page.reload()
  await tab(page, 'ホーム').click()

  const card = page.locator('.quick-log')
  const line = card.locator('.quick-allowance')
  await expect(line).toContainText(/夕食の目安：あと [\d,]+ kcal まで/)
  await expect(line).toContainText(/今日の残り [\d,]+ − このあとの間食 200 kcal（ふだんの量）/)
  const before = Number((await line.locator('strong').innerText()).replace(/[^\d]/g, ''))

  // 目安を超える候補には文字の印と読み上げ、収まる候補には付かない
  await expect(card.getByRole('button', { name: /テスト特盛ラーメン（2900 kcal）を記録（目安を[\d,]+ kcal超えます）/ })).toContainText('目安 +')
  const teishoku = card.getByRole('button', { name: /^夕食にテスト定食（700 kcal）を記録$/ })
  await expect(teishoku).not.toContainText('目安 +')

  // 記録すると目安が減る
  await teishoku.click()
  await expect(line.locator('strong')).toHaveText(`${(before - 700).toLocaleString()} kcal`)

  // 間食を選ぶと、このあとに取っておく分はない
  await card.getByRole('button', { name: '間食' }).click()
  await expect(line).toContainText('今日の残りの分')
})

test('いつもの夕食が目安を超える日は、目安内の候補を先に1つ出して1タップで記録し、取り消せる（D-022）', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-23T19:00:00+09:00'))
  await blockExternal(page)
  await register(page)
  await page.getByPlaceholder('例: 65.4').fill('70')
  await page.getByRole('button', { name: '記録する', exact: true }).click()
  await page.evaluate(() => {
    const meals: { id: string; date: string; type: string; name: string; kcal: number }[] = []
    const add = (day: number, type: string, name: string, kcal: number) =>
      meals.push({ id: `${day}-${type}-${name}`, date: `2026-12-${day}`, type, name, kcal })
    for (const day of [18, 20]) {
      add(day, 'dinner', 'テスト焼き魚', 250)
      add(day, 'dinner', 'テストごはん', 240)
    }
    add(22, 'dinner', 'テスト特盛ラーメン', 2900)
    add(22, 'dinner', 'テスト餃子', 400)
    add(22, 'lunch', 'テスト弁当', 600)
    localStorage.setItem('diet.meals', JSON.stringify(meals))
  })
  await page.reload()
  await tab(page, 'ホーム').click()

  const card = page.locator('.quick-log')
  const fit = card.locator('.quick-fit')
  await expect(fit).toContainText('目安内なら テスト焼き魚・テストごはん 30日で2回')
  await expect(fit).toHaveAccessibleName('目安に収まる夕食：テスト焼き魚・テストごはん（490 kcal）を記録')
  // 「前回と同じ」（目安を超える）より上に出る
  const lastSet = card.getByRole('button', { name: /前回の夕食と同じ/ })
  await expect(lastSet).toContainText('目安 +')
  expect((await fit.boundingBox())!.y).toBeLessThan((await lastSet.boundingBox())!.y)
  expect((await fit.boundingBox())!.height).toBeGreaterThanOrEqual(44)

  // 二度押ししても1回しか記録されず、行は残る（下の候補が指の下にずれてこない）
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('diet.meals')!).filter((m: { date: string }) => m.date === '2026-12-23').length)
  await fit.dblclick()
  await expect(fit).toContainText('✓ 記録済み')
  await expect(fit).toHaveAttribute('aria-disabled', 'true')
  expect(await stored()).toBe(2)
  await expect(card.getByRole('status')).toContainText('夕食に「テスト焼き魚・テストごはん」を記録しました（490 kcal）')

  await card.getByRole('button', { name: '取り消す' }).click()
  await expect(fit).toContainText('目安内なら')
  expect(await stored()).toBe(0)

  // いちばん上の候補が目安に収まる昼食では、余計な行を足さない
  await card.getByRole('button', { name: '昼食' }).click()
  await expect(card.getByRole('button', { name: /昼食にテスト弁当/ })).toBeVisible()
  await expect(fit).toHaveCount(0)
})

test.describe('文字を大きくしている人（D-026）', () => {
  test.use({ viewport: { width: 375, height: 812 } })

  test('文字を200%にしても、どの画面も横にはみ出さない', async ({ page }) => {
    // 止まったときに、どの操作かがログに残るようにする
    page.setDefaultTimeout(5000)
    await blockExternal(page)
    await register(page)
    await page.getByPlaceholder('例: 65.4').fill('70')
    await page.getByRole('button', { name: '記録する', exact: true }).click()
    await page.evaluate(() => {
      // 字幅の広いフォントの端末（Android・CI の Linux）でもはみ出さないよう、字間も広げて確かめる
      const css = new CSSStyleSheet()
      css.replaceSync('html { font-size: 200% !important } * { letter-spacing: 0.25em !important }')
      document.adoptedStyleSheets = [css]
    })
    for (const name of ['ホーム', '体重', '食事', '運動', '設定']) {
      await tab(page, name).click()
      // スマホのエミュレーションでは、はみ出すと innerWidth も一緒に広がって差が 0 のままになる。画面の幅 375 と比べる
      const wide = await page.evaluate(() =>
        [...document.querySelectorAll('body *')]
          .filter((e) => e.getBoundingClientRect().right > 376)
          .map((e) => `${e.tagName} ${(e.textContent ?? '').trim().slice(0, 12)}`),
      )
      expect(wide, `${name}ではみ出す部品`).toEqual([])
    }
  })
})

test('すべてのデータを削除すると、記録もお休みの日も端末に残らない（D-021）', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-23T12:00:00+09:00'))
  await blockExternal(page)
  await register(page)
  await page.evaluate(() => {
    localStorage.setItem('diet.meals', JSON.stringify([{ id: 'a', date: '2026-12-22', type: 'lunch', name: 'テスト弁当', kcal: 500 }]))
    localStorage.setItem('diet.restDays', JSON.stringify(['2026-12-21']))
    localStorage.setItem('diet.quickPrefs', JSON.stringify({ pinned: { lunch: [{ name: 'テスト弁当', kcal: 500 }] }, hidden: {} }))
  })
  await page.reload()
  await tab(page, '設定').click()
  page.once('dialog', (d) => d.accept())
  await page.getByRole('button', { name: 'すべてのデータを削除' }).click()
  await expect(page.getByRole('heading', { name: 'ようこそ 👋' })).toBeVisible()
  const left = await page.evaluate(() => ({ rest: localStorage.getItem('diet.restDays'), all: JSON.stringify({ ...localStorage }) }))
  expect(JSON.parse(left.rest ?? '[]')).toEqual([])
  expect(left.all).not.toContain('テスト弁当')
  expect(left.all).not.toContain('2026-12-21')
})

test.describe('目安内の候補の行が、下の候補の押し間違いを起こさない（D-022、確認役の指摘）', () => {
  test.use({ viewport: { width: 375, height: 812 } })

  /** いつもの夕食（焼き魚・ごはん 490 kcal × 2日）と、前回の夕食（topKcal の2品）を入れてホームを開く */
  async function openHome(page: Page, topKcal = 3000) {
    await page.evaluate((top) => {
      const meals: { id: string; date: string; type: string; name: string; kcal: number }[] = []
      const add = (day: number, name: string, kcal: number) => meals.push({ id: `${day}-${name}`, date: `2026-12-${day}`, type: 'dinner', name, kcal })
      for (const day of [18, 20]) {
        add(day, 'テスト焼き魚', 250)
        add(day, 'テストごはん', 240)
      }
      add(22, 'テスト特盛ラーメン', top - 400)
      add(22, 'テスト餃子', 400)
      localStorage.setItem('diet.meals', JSON.stringify(meals))
      localStorage.setItem('diet.exercises', JSON.stringify([{ id: 'x', date: '2026-12-22', name: 'テスト散歩', minutes: 60, kcal: 400 }]))
    }, topKcal)
    await page.reload()
    await tab(page, 'ホーム').click()
  }
  async function start(page: Page, time: string) {
    page.setDefaultTimeout(5000)
    await page.clock.setFixedTime(new Date(time))
    await blockExternal(page)
    await register(page)
    await page.getByPlaceholder('例: 65.4').fill('70')
    await page.getByRole('button', { name: '記録する', exact: true }).click()
  }
  const stored = (page: Page, date: string) =>
    page.evaluate((d) => JSON.parse(localStorage.getItem('diet.meals')!).filter((m: { date: string }) => m.date === d).length, date)

  test('開いたまま日付が変わったら「記録済み」も「取り消す」も残さず、前日の記録を消さない', async ({ page }) => {
    await start(page, '2026-12-23T19:00:00+09:00')
    await openHome(page)
    const card = page.locator('.quick-log')
    await card.locator('.quick-fit').click()
    await expect(card.locator('.quick-fit')).toContainText('✓ 記録済み')

    // 翌日の夕方にアプリへ戻ってきた
    await page.clock.setFixedTime(new Date('2026-12-24T19:00:00+09:00'))
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await expect(card.getByRole('button', { name: '取り消す' })).toHaveCount(0)
    await expect(card.getByText('記録済み')).toHaveCount(0)
    expect(await stored(page, '2026-12-23')).toBe(2)
    await expect(card.getByRole('button', { name: /前回の夕食と同じ テスト焼き魚・テストごはん（490 kcal）を記録$/ })).toBeVisible()
  })

  test('21時以降の夕食で行の下の端を二度押ししても、下の「前回と同じ」は記録されない', async ({ page }) => {
    await start(page, '2026-12-23T21:30:00+09:00')
    await openHome(page)
    const card = page.locator('.quick-log')
    await expect(card.locator('.quick-late')).toBeVisible()
    const fit = card.locator('.quick-fit')
    const box = (await fit.boundingBox())!
    await fit.dblclick({ position: { x: box.width / 2, y: box.height - 3 } })
    await expect(fit).toContainText('✓ 記録済み')
    expect(await stored(page, '2026-12-23')).toBe(2)
    await expect(card.locator('.quick-late')).toBeVisible()
  })

  test('運動を記録して残りが増えても、行は消えずに押せるまま', async ({ page }) => {
    await start(page, '2026-12-23T19:00:00+09:00')
    await openHome(page)
    const card = page.locator('.quick-log')
    const allowance = Number((await card.locator('.quick-allowance strong').innerText()).replace(/[^\d]/g, ''))
    // 前回の夕食が目安を 100 kcal だけ超える → 運動 400 kcal で目安内に入る
    await openHome(page, allowance + 100)
    const fit = card.locator('.quick-fit')
    await expect(fit).toContainText('目安内なら')
    await card.getByRole('button', { name: /運動にテスト散歩/ }).click()
    await expect(card.getByRole('button', { name: /前回の夕食と同じ/ })).not.toContainText('目安 +')
    await expect(fit).toHaveAccessibleName('目安に収まる夕食：テスト焼き魚・テストごはん（490 kcal）を記録')
    await fit.click()
    await expect(fit).toContainText('✓ 記録済み')
    expect(await stored(page, '2026-12-23')).toBe(2)
  })

  test('行が出ていて文字が200%でも、ホームは横にはみ出さない（D-026）', async ({ page }) => {
    await start(page, '2026-12-23T19:00:00+09:00')
    await openHome(page)
    await expect(page.locator('.quick-fit')).toBeVisible()
    await page.evaluate(() => {
      const css = new CSSStyleSheet()
      css.replaceSync('html { font-size: 200% !important } * { letter-spacing: 0.2em !important }')
      document.adoptedStyleSheets = [css]
    })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375)
  })
})

test.describe('ことばでまとめて記録（D-023）', () => {
  test.use({ viewport: { width: 375, height: 812 } })

  const stored = (page: Page) =>
    page.evaluate(() => JSON.parse(localStorage.getItem('diet.meals') ?? '[]').map((m: { type: string; name: string; kcal: number }) => [m.type, m.name, m.kcal]))

  async function start(page: Page) {
    page.setDefaultTimeout(5000)
    await page.clock.setFixedTime(new Date('2026-12-25T12:00:00+09:00'))
    const external = await blockExternal(page)
    await register(page)
    await page.getByPlaceholder('例: 65.4').fill('70')
    await page.getByRole('button', { name: '記録する', exact: true }).click()
    await tab(page, 'ホーム').click()
    return external
  }

  test('一文から2品を1タップで記録し、取り消せる。外へは送らない', async ({ page }) => {
    const external = await start(page)
    const card = page.locator('.quick-log')
    const field = card.getByLabel('ことばでまとめて記録')
    await field.fill('おにぎり2個とみそ汁')
    const list = card.getByRole('list', { name: '読み取った料理' })
    await expect(list.getByRole('listitem')).toHaveCount(2)
    // 確定キーでは記録しない
    await field.press('Enter')
    expect(await stored(page)).toEqual([])
    // 種類を選び直すとカロリーも変わる
    await list.getByLabel('おにぎり 2個の種類').selectOption('おにぎり（ツナマヨ）')
    await expect(list.getByLabel('おにぎり 2個のカロリー')).toHaveValue('460')

    // 二度押ししても1回だけ記録し、下のボタンも押されない
    await card.getByRole('button', { name: '昼食に2品（500 kcal）を記録' }).dblclick()
    await expect(card.getByRole('button', { name: '✓ 記録しました' })).toBeVisible()
    expect(await stored(page)).toEqual([['lunch', 'おにぎり 2個', 460], ['lunch', 'みそ汁', 40]])
    await expect(field).toHaveValue('')

    await card.getByRole('button', { name: '取り消す' }).click()
    expect(await stored(page)).toEqual([])
    await expect(card.getByText('✓ 記録しました')).toHaveCount(0)
    expect(external).toEqual([])
  })

  test('見つからない料理はカロリーを入れるまで記録できず、除くこともできる', async ({ page }) => {
    await start(page)
    const card = page.locator('.quick-log')
    const field = card.getByLabel('ことばでまとめて記録')
    await field.fill('謎料理と焼き鮭')
    const button = card.locator('.spoken-add')
    await expect(button).toHaveText('カロリーを入れると記録できます')
    await expect(button).toHaveAttribute('aria-disabled', 'true')

    await card.getByRole('button', { name: '謎料理を除く' }).click()
    await expect(button).toHaveText('昼食に1品を記録（160 kcal）')
    await card.getByRole('button', { name: '謎料理を戻す' }).click()
    await card.getByLabel('謎料理のカロリー').fill('99999')
    await expect(button).toHaveAttribute('aria-disabled', 'true')
    await card.getByLabel('謎料理のカロリー').fill('300')
    // 書き足しても、入れたカロリーは残る
    await field.fill('謎料理と焼き鮭とごはん')
    await expect(button).toHaveText('昼食に3品を記録（694 kcal）')
    await button.click()

    // 次からは、入れたカロリーで読み取る
    await field.fill('謎料理')
    await expect(card.getByLabel('謎料理のカロリー')).toHaveValue('300')
  })

  test('量を確かに換算できないときは注意を出し、選び直すと候補ごとに変わる', async ({ page }) => {
    await start(page)
    const card = page.locator('.quick-log')
    const field = card.getByLabel('ことばでまとめて記録')
    await field.fill('ポテチ5枚')
    await expect(card.getByLabel('ポテチ 5枚のカロリー')).toHaveValue('330')
    await expect(card.locator('.spoken-list')).toContainText('量は目安です')
    await field.fill('おにぎり2個みそ汁1杯')
    await expect(card.locator('.spoken-list li')).toHaveCount(2)
    await expect(card.locator('.spoken-list')).not.toContainText('量は目安です')
    // 1個 90 kcal の加糖は確か、100g の無糖は「1個」では分からない
    await field.fill('ヨーグルト1個')
    await expect(card.locator('.spoken-list')).toContainText('量は目安です')
    await card.getByLabel('ヨーグルト 1個の種類').selectOption('ヨーグルト（加糖）')
    await expect(card.locator('.spoken-list')).not.toContainText('量は目安です')
  })

  test('1日分をまとめて言うと食事ごとに分け、1タップで記録し、取り消せる（段階2）', async ({ page }) => {
    await start(page)
    const card = page.locator('.quick-log')
    const field = card.getByLabel('ことばでまとめて記録')
    await field.fill('朝はパンとコーヒー、昼はラーメン、おやつに謎料理')
    const button = card.locator('.spoken-add')
    await expect(button).toHaveText('「謎料理」のカロリーを入れると記録できます')
    await expect(card.getByRole('list', { name: '朝食の読み取った料理' }).getByRole('listitem')).toHaveCount(2)
    await card.getByLabel('謎料理のカロリー').fill('100')
    await expect(button).toHaveText('朝食2品・昼食1品・間食1品を記録（735 kcal）')
    // 食事を選び直せる
    await card.getByLabel('謎料理を記録する食事').selectOption('昼食')
    await expect(button).toHaveText('朝食2品・昼食2品を記録（735 kcal）')
    await button.dblclick()
    await expect(button).toHaveText('✓ 記録しました')
    expect(await stored(page)).toEqual([
      ['breakfast', 'パン', 150], ['breakfast', 'コーヒー', 5], ['lunch', 'ラーメン', 480], ['lunch', '謎料理', 100],
    ])
    await expect(card.getByRole('status')).toContainText('朝食に「パン・コーヒー」、昼食に「ラーメン・謎料理」を記録しました（735 kcal）')
    // 選び直しは次の文に残らない
    await field.fill('おやつにプリン')
    await expect(button).toHaveText('間食に1品を記録（150 kcal）')
    await field.fill('')
    await card.getByRole('button', { name: '取り消す' }).click()
    expect(await stored(page)).toEqual([])
  })

  test('いつの食事か分からない文は、分けずに知らせる（段階2）', async ({ page }) => {
    await start(page)
    const card = page.locator('.quick-log')
    await card.getByLabel('ことばでまとめて記録').fill('朝食と昼食はパン')
    await expect(card.locator('.spoken')).toContainText('全部、今日の昼食に入ります')
    await expect(card.locator('.spoken-add')).toHaveText('昼食に1品を記録（150 kcal）')
    await card.getByLabel('ことばでまとめて記録').fill('パン')
    await expect(card.locator('.spoken')).not.toContainText('全部、今日の')
  })

  test('開いたまま日付が変わったら「✓ 記録しました」を残さない', async ({ page }) => {
    await start(page)
    const card = page.locator('.quick-log')
    await card.getByLabel('ことばでまとめて記録').fill('バナナ')
    await card.locator('.spoken-add').click()
    await expect(card.getByText('✓ 記録しました')).toBeVisible()
    await page.clock.setFixedTime(new Date('2026-12-26T12:00:00+09:00'))
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await expect(card.getByText('✓ 記録しました')).toHaveCount(0)
    expect(await stored(page)).toEqual([['lunch', 'バナナ', 90]])
  })

  for (const text of ['おにぎり2個とカレーうどんと謎料理と刺身3切れ', '朝はおにぎり2個、昼はカレーうどん、夜は刺身3切れ、おやつにプリン']) {
    test(`読み取った行が出ていて文字が200%でも、横にはみ出さない（${text.slice(0, 2)}）`, async ({ page }) => {
      await start(page)
      await page.getByLabel('ことばでまとめて記録').fill(text)
      await expect(page.locator('.spoken-list li')).toHaveCount(4)
      await page.evaluate(() => {
        const css = new CSSStyleSheet()
        css.replaceSync('html { font-size: 200% !important } * { letter-spacing: 0.25em !important }')
        document.adoptedStyleSheets = [css]
      })
      const wide = await page.evaluate(() =>
        [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > 376).map((e) => `${e.tagName}.${e.className}`),
      )
      expect(wide).toEqual([])
    })
  }
})

test.describe('「戻る」でホームのタブに戻る（D-034）', () => {
  const heading = (page: Page, name: string) => page.locator('.header').getByRole('heading', { name })
  // 履歴の変化は少し遅れて届くので、足した履歴の有無がそろうまで待つ
  const added = (page: Page) => page.evaluate(() => history.state?.dietTab ?? null)

  /** 前のページ（空のページ）→ アプリ、の順に開いて登録する */
  async function start(page: Page) {
    await blockExternal(page)
    await page.goto('about:blank')
    await register(page)
    await expect(heading(page, '体重')).toBeVisible()
  }

  test('どのタブからも1回でホームに戻り、記録は残る。ホームでもう1回押すとページを離れる', async ({ page }) => {
    await start(page)
    await tab(page, '食事').click()
    await page.getByPlaceholder('料理名を入力して検索').fill('テスト弁当')
    await page.getByPlaceholder('例: 650').fill('500')
    await page.getByRole('button', { name: '追加する' }).click()
    await expect(page.locator('.list').getByText('テスト弁当')).toBeVisible()
    for (const name of ['運動', '設定', '体重', '食事']) await tab(page, name).click()

    await page.goBack()
    await expect(heading(page, 'ダイエット記録')).toBeVisible()
    await expect(tab(page, 'ホーム')).toHaveClass('active')
    expect(await page.evaluate(() => scrollY)).toBe(0)

    // 「進む」で、いたタブに戻れる
    await page.goForward()
    await expect(heading(page, '食事')).toBeVisible()
    await expect(page.locator('.list').getByText('テスト弁当')).toBeVisible()

    await page.goBack()
    await expect(heading(page, 'ダイエット記録')).toBeVisible()
    await page.goBack()
    expect(page.url()).toBe('about:blank')
  })

  test('タブバーでホームに戻ったあとは、「戻る」1回でページを離れる（空振りしない）', async ({ page }) => {
    await start(page)
    for (const name of ['食事', 'ホーム', '運動', 'ホーム']) {
      await tab(page, name).click()
      await expect.poll(() => added(page)).toBe(name === 'ホーム' ? null : name === '食事' ? 'meal' : 'exercise')
    }
    await page.goBack()
    expect(page.url()).toBe('about:blank')
  })

  test('ホーム → 別のタブと続けて素早く押しても、そのタブが開いたままで、「戻る」でホームに戻る', async ({ page }) => {
    await start(page)
    await page.evaluate(() => {
      const b = document.querySelectorAll<HTMLButtonElement>('.tabbar button')
      for (const i of [0, 2, 0, 3]) b[i].click()
    })
    await expect.poll(() => added(page)).toBe('exercise')
    await expect(heading(page, '運動')).toBeVisible()
    await page.goBack()
    await expect(heading(page, 'ダイエット記録')).toBeVisible()
    await page.goBack()
    expect(page.url()).toBe('about:blank')
  })

  test('別のタブで再読み込みしても、「戻る」が空振りしない', async ({ page }) => {
    await start(page)
    await tab(page, '食事').click()
    await page.reload()
    await expect(heading(page, 'ダイエット記録')).toBeVisible()
    await expect.poll(() => added(page)).toBe(null)
    await page.goBack()
    expect(page.url()).toBe('about:blank')
  })

  test('登録の前は、最初の設定の画面から「戻る」1回でページを離れる', async ({ page }) => {
    await blockExternal(page)
    await page.goto('about:blank')
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'ようこそ 👋' })).toBeVisible()
    await tab(page, '体重').click()
    await page.goBack()
    await expect(page.getByRole('heading', { name: 'ようこそ 👋' })).toBeVisible()
    await page.goBack()
    expect(page.url()).toBe('about:blank')
  })
})

test.describe('1日に使っているカロリーの見積もり（D-029）', () => {
  test.use({ viewport: { width: 375, height: 812 } })

  /** 4週間、毎日 2,000 kcal 食べて体重が変わらない人（35歳・172cm・72kg・活動レベル低い）の記録を入れる */
  async function fill(page: Page, days: number, kcal = 2000, lossPerDay = 0) {
    await page.clock.setFixedTime(new Date('2026-12-28T12:00:00+09:00'))
    await blockExternal(page)
    await register(page)
    await page.evaluate(
      ([days, kcal, loss]) => {
        const day = (n: number) => new Date(Date.UTC(2026, 11, 28 - n)).toISOString().slice(0, 10)
        const range = Array.from({ length: days }, (_, i) => i + 1)
        localStorage.setItem('diet.weights', JSON.stringify(range.map((n) => ({ id: `w${n}`, date: day(n), weightKg: (n % 2 ? 72 : 72.4) + n * loss }))))
        localStorage.setItem(
          'diet.meals',
          JSON.stringify(
            range.flatMap((n) => [
              { id: `l${n}`, date: day(n), type: 'lunch', name: 'テスト定食', kcal: kcal * 0.4 },
              { id: `d${n}`, date: day(n), type: 'dinner', name: 'テスト夕食', kcal: kcal * 0.6 },
            ]),
          ),
        )
      },
      [days, kcal, lossPerDay],
    )
    await page.reload()
    return page.getByTestId('expenditure')
  }

  test('4週間の記録から幅で出し、設定からの計算とくらべる。目標は変えない', async ({ page }) => {
    const card = await fill(page, 28)
    await expect(card.locator('.burn-range')).toHaveText('1,900〜2,150 kcal（記録からの見積もり）')
    await expect(card).toContainText('設定からの計算 1,952 kcal')
    await expect(card).toContainText('いまの目標のまま続けて大丈夫です')
    await expect(card.getByText('この4週間に食べた量は')).toBeHidden()
    await card.getByText('計算のしかた').click()
    await expect(card).toContainText('1日平均 2,000 kcal（2食以上を記録した 28日分）。体重はほぼ変わっていない')
    // 目標は今までどおり、設定の式から（1,950 − 週0.5kg分 514 は男性の下限 1,500 を下回るので 1,500）
    await expect(page.locator('.stats').first()).toContainText('目標1,500')
  })

  test('半分まで記録した人には、あとどれだけかを出す', async ({ page }) => {
    const card = await fill(page, 9)
    await expect(card).toContainText('あと 食事を2食以上記録した日が 5日分 ほどで')
    await expect(card.locator('.burn-range')).toHaveCount(0)
  })

  test('始めたばかりの人には出さない', async ({ page }) => {
    const card = await fill(page, 5)
    await expect(page.getByRole('heading', { name: 'この1週間の振り返り' })).toBeVisible()
    await expect(card).toHaveCount(0)
  })

  test('食べる量が少なすぎる人には「このまま続けて大丈夫」と言わず、目標までは食べてよいと伝える', async ({ page }) => {
    // 1日 900 kcal で、体重が4週間に約 3.9kg 減っている
    const card = await fill(page, 28, 900, 0.139)
    await expect(card.locator('.burn-range')).toBeVisible()
    await expect(card).toContainText('食べた量は、1日の目標より少なめです。目標までは食べて大丈夫です')
    await expect(card).not.toContainText('続けて大丈夫')
  })

  test('食べた量と体重の動きが合わないときは、数字を出さずに見直す所を伝える', async ({ page }) => {
    const card = await fill(page, 28, 900)
    await expect(card).toContainText('食事の書き忘れや、体重の入力まちがいがないか')
    await expect(card.locator('.burn-range')).toHaveCount(0)
  })

  /** 6週間記録した人の設定を変えて、見積もりのカードを出し直す */
  async function withProfile(page: Page, over: Record<string, unknown>, kcal: number) {
    const card = await fill(page, 42, kcal)
    await page.evaluate((o) => {
      localStorage.setItem('diet.profile', JSON.stringify({ ...JSON.parse(localStorage.getItem('diet.profile')!), ...o }))
    }, over)
    await page.reload()
    return card
  }
  const targetStat = (page: Page) => page.locator('.stats').first()

  test('設定より多く使っている人は、1タップで目標を増やせて、元に戻せる（段階2）', async ({ page }) => {
    const card = await withProfile(page, { weeklyLossKg: 0.25 }, 2400)
    await expect(targetStat(page)).toContainText('目標1,693')
    await card.getByRole('button', { name: '目標を 1,693 → 1,893 kcal にする' }).click()
    await expect(targetStat(page)).toContainText('目標1,893')
    await expect(card).toContainText('記録に合わせて 1,893 kcal にしています（設定からの計算は 1,693 kcal。12/28 に変更）')
    await expect(card.getByRole('button', { name: /→/ })).toHaveCount(0)
    await page.reload()
    await expect(targetStat(page)).toContainText('目標1,893')

    // 設定にも出る。活動レベルを変えようとすると、外れることを先に知らせる
    await tab(page, '設定').click()
    const adjust = page.getByTestId('settings-adjust')
    await expect(adjust).toContainText('1日 +200 kcal 変えています（12/28 に変更）')
    await page.getByLabel('活動レベル').selectOption('moderate')
    await expect(page.getByText('この内容で保存すると、記録に合わせて変えた目標は、設定からの計算に戻ります')).toBeVisible()
    await page.getByLabel('活動レベル').selectOption('low')
    // ほかの項目だけの保存では外れない
    await page.getByRole('button', { name: '保存する' }).click()
    await tab(page, 'ホーム').click()
    await expect(targetStat(page)).toContainText('目標1,893')

    await card.getByRole('button', { name: '目標を設定からの計算に戻す' }).click()
    await expect(targetStat(page)).toContainText('目標1,693')
    await expect(card.getByTestId('target-adjusted')).toHaveCount(0)
  })

  test('減らす提案は、書き忘れと活動レベルを確かめてから出す。二度押しでは変わらない（段階2）', async ({ page }) => {
    const card = await withProfile(page, { activity: 'moderate' }, 2000)
    await expect(targetStat(page)).toContainText('目標2,004')
    await expect(card.getByRole('button', { name: /→/ })).toHaveCount(0)
    await card.getByRole('button', { name: 'どちらも見直しました' }).dblclick()
    await expect(targetStat(page)).toContainText('目標2,004')
    await expect(card).toContainText('食べる量を減らすのがつらいときは、目標はそのままで')
    await card.getByRole('button', { name: '目標を 2,004 → 1,904 kcal にする' }).click()
    await expect(targetStat(page)).toContainText('目標1,904')
  })

  test('増やした目標が多すぎたとき、見直すことを書いてから減らす提案を出す（確認役の指摘）', async ({ page }) => {
    const card = await withProfile(page, { activity: 'moderate', targetAdjust: { kcal: 200, date: '2026-11-01', activeEnergy: false } }, 2200)
    await expect(targetStat(page)).toContainText('目標2,204')
    await expect(card).toContainText('設定の「活動レベル」を見直してみましょう')
    await expect(card).not.toContainText('大丈夫')
    await expect(card.getByRole('button', { name: 'どちらも見直しました' })).toBeVisible()
  })

  test('減らした目標を提案で元の計算に戻したら、戻ったことを書き、「戻す」ボタンは残さない（確認役の指摘）', async ({ page }) => {
    const card = await withProfile(page, { weeklyLossKg: 0, targetAdjust: { kcal: -200, date: '2026-12-20', activeEnergy: false } }, 2100)
    await expect(targetStat(page)).toContainText('目標1,750')
    await card.getByRole('button', { name: '目標を 1,750 → 1,950 kcal にする' }).click()
    await expect(targetStat(page)).toContainText('目標1,950')
    await expect(card.getByTestId('target-adjusted')).toHaveText('目標は、設定からの計算の 1,950 kcal に戻っています（12/28 に変更）。')
    await expect(card.getByRole('button', { name: '目標を設定からの計算に戻す' })).toHaveCount(0)
    await tab(page, '設定').click()
    await expect(page.getByRole('heading', { name: /あなたの数値/ })).toBeVisible()
    await expect(page.getByTestId('settings-adjust')).toHaveCount(0)
  })

  test('消費カロリーの数え方（ヘルスケアの値）が変わったら、記録に合わせた変更は外れる（段階2）', async ({ page }) => {
    await withProfile(page, { weeklyLossKg: 0.25, targetAdjust: { kcal: 200, date: '2026-12-01', activeEnergy: false } }, 2000)
    await expect(targetStat(page)).toContainText('目標1,893')
    await page.evaluate(() => localStorage.setItem('diet.health', JSON.stringify({ enabled: true, useActiveEnergy: true })))
    await page.reload()
    await expect(targetStat(page)).toContainText('目標1,693')
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('diet.profile')!).targetAdjust)).toBeUndefined()
  })

  test('活動レベルを直して保存すると、記録に合わせた変更は外れる（段階2）', async ({ page }) => {
    await withProfile(page, { weeklyLossKg: 0.25, targetAdjust: { kcal: 200, date: '2026-12-01', activeEnergy: false } }, 2000)
    await expect(targetStat(page)).toContainText('目標1,893')
    await tab(page, '設定').click()
    await page.getByLabel('活動レベル').selectOption('moderate')
    await page.getByRole('button', { name: '保存する' }).click()
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('diet.profile')!))
    expect(saved).toMatchObject({ activity: 'moderate' })
    expect(saved.targetAdjust).toBeUndefined()
  })

  test('文字が200%でも横にはみ出さない', async ({ page }) => {
    const card = await withProfile(page, { weeklyLossKg: 0.25 }, 2400)
    await card.getByText('計算のしかた').click()
    await expect(card.getByTestId('target-proposal')).toBeVisible()
    await page.evaluate(() => {
      const css = new CSSStyleSheet()
      css.replaceSync('html { font-size: 200% !important } * { letter-spacing: 0.25em !important }')
      document.adoptedStyleSheets = [css]
    })
    const wide = await card.evaluate((el) => [el, ...el.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > 376).map((e) => e.className))
    expect(wide).toEqual([])
  })
})

test.describe('目標体重に届いたあと（D-041）', () => {
  test.use({ viewport: { width: 375, height: 812 } })

  /** 172cm・目標 68.0 kg の人が、5週間で 71 → 67.9 kg に減った記録を入れる */
  async function reach(page: Page, over: Record<string, unknown> = {}, shift = 0) {
    await page.clock.setFixedTime(new Date('2026-12-30T12:00:00+09:00'))
    await blockExternal(page)
    await register(page)
    await page.evaluate(
      ([over, shift]) => {
        const day = (n: number) => new Date(Date.UTC(2026, 11, 30 - n)).toISOString().slice(0, 10)
        const range = Array.from({ length: 36 }, (_, i) => i)
        const profile = { sex: 'male', age: 45, heightCm: 172, targetWeightKg: 68, activity: 'moderate', weeklyLossKg: 0.5 }
        localStorage.setItem('diet.profile', JSON.stringify({ ...profile, ...(over as object) }))
        localStorage.setItem('diet.weights', JSON.stringify(range.map((n) => ({ id: `w${n}`, date: day(n), weightKg: Math.round((67.9 + n * 0.09 + (shift as number)) * 10) / 10 }))))
        localStorage.setItem(
          'diet.meals',
          JSON.stringify(range.slice(1).flatMap((n) => [
            { id: `l${n}`, date: day(n), type: 'lunch', name: 'テスト定食', kcal: 800 },
            { id: `d${n}`, date: day(n), type: 'dinner', name: 'テスト夕食', kcal: 1000 },
          ])),
        )
      },
      [over, shift] as const,
    )
    await page.reload()
    return page.getByTestId('goal-offer')
  }
  const targetStat = (page: Page) => page.locator('.stats').first()
  const pace = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('diet.profile')!).weeklyLossKg)

  test('届いたら、1タップで体重を保つ目標にできて、元に戻せる。二度押しでは戻らない', async ({ page }) => {
    const offer = await reach(page)
    await expect(offer.getByRole('heading')).toHaveText('目標の 68.0 kg に届きました')
    await expect(offer).toContainText('はじめの記録から 3.2 kg 減りました')
    await expect(targetStat(page)).toContainText('目標1,863')
    await expect(offer.locator('.goal-kcal')).toContainText('2,378')
    // 押すまでは変わらない。同じ画面のほかの案内と食い違わない
    expect(await pace(page)).toBe(0.5)
    await expect(page.locator('.next-step')).toContainText('体重を保つ目標に切り替えましょう')
    await expect(page.locator('main')).not.toContainText('続けて大丈夫')

    await offer.getByRole('button', { name: '体重を保つ目標にする' }).dblclick()
    await expect(offer).toHaveCount(0)
    const done = page.getByTestId('goal-done')
    await expect(done).toContainText('1日の目標は 2,378 kcal です')
    await expect(targetStat(page)).toContainText('目標2,378')
    expect(await pace(page)).toBe(0)
    const weight = page.locator('section', { has: page.getByRole('heading', { name: '体重', exact: true }) })
    await expect(weight).toContainText('目標との差-0.1 kg')
    await expect(weight).toContainText('目標体重の近く（±2.0 kg）を保てています')

    // 時計を止めているので、「元に戻す」が押せるようになるまで進める
    await page.clock.runFor(1000)
    await done.getByRole('button', { name: '元に戻す' }).click()
    await expect(targetStat(page)).toContainText('目標1,863')
    await expect(offer).toBeVisible()
    expect(await pace(page)).toBe(0.5)
  })

  test('切り替えたあとは、開き直しても保つ目標のまま。設定にも「維持する」と出る', async ({ page }) => {
    const offer = await reach(page)
    await offer.getByRole('button', { name: '体重を保つ目標にする' }).click()
    await page.reload()
    await expect(targetStat(page)).toContainText('目標2,378')
    await expect(offer).toHaveCount(0)
    await tab(page, '設定').click()
    await expect(page.getByLabel('減量ペース')).toHaveValue('0')
  })

  test('まだ届いていない人には出さない', async ({ page }) => {
    const offer = await reach(page, {}, 1)
    await expect(page.getByRole('heading', { name: 'この1週間の振り返り' })).toBeVisible()
    await expect(offer).toHaveCount(0)
  })

  test('低体重の範囲に入った人には、目標に届いていなくても減らすのを止めるようすすめる', async ({ page }) => {
    const offer = await reach(page, { targetWeightKg: 50 }, -13.5)
    await expect(offer.getByRole('heading')).toContainText('低体重の範囲')
    await expect(offer).toContainText('医師に相談')
    await expect(offer.getByRole('button', { name: /もっと減らす/ })).toHaveCount(0)
    await expect(page.locator('main')).not.toContainText('ごろ目標達成')
    await tab(page, '設定').click()
    await expect(page.getByRole('note')).toContainText('54.8 kg 以上をおすすめします')
  })

  test('文字が200%でも横にはみ出さない', async ({ page }) => {
    const offer = await reach(page)
    await expect(offer).toBeVisible()
    await page.evaluate(() => {
      const css = new CSSStyleSheet()
      css.replaceSync('html { font-size: 200% !important } * { letter-spacing: 0.25em !important }')
      document.adoptedStyleSheets = [css]
    })
    const wide = await offer.evaluate((el) => [el, ...el.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > 376).map((e) => e.className))
    expect(wide).toEqual([])
  })
})

test.describe('続き具合（D-024）', () => {
  test.use({ viewport: { width: 360, height: 780 } })

  /** 元日の昼。12/31 まで続けていて、12/28 はお休み、土曜（12/12・19・26）が抜けている人 */
  async function open(page: Page) {
    await page.clock.setFixedTime(new Date('2027-01-01T12:30:00+09:00'))
    const external = await blockExternal(page)
    await register(page)
    await page.evaluate(() => {
      const meals = []
      for (let i = 1; i <= 40; i++) {
        const d = new Date(Date.UTC(2027, 0, 1 - i)).toISOString().slice(0, 10)
        if (!['2026-12-28', '2026-12-26', '2026-12-19', '2026-12-12'].includes(d)) meals.push({ id: `c${i}`, date: d, type: 'lunch', name: 'テスト定食', kcal: 700 })
      }
      localStorage.setItem('diet.meals', JSON.stringify(meals))
      localStorage.setItem('diet.restDays', JSON.stringify(['2026-12-28']))
    })
    await page.reload()
    await tab(page, 'ホーム').click()
    return external
  }

  test('年をまたいで帯がつながり、今日記録すると数字も帯も伸びる。外へは送らない', async ({ page }) => {
    const external = await open(page)
    const card = page.getByTestId('continuity')
    await expect(card.locator('.continuity-lead')).toContainText('この30日のうち 26日 記録しました')
    await expect(card.getByRole('cell')).toHaveCount(35)
    await expect(card.getByRole('cell', { name: '12月 1 日 記録あり' })).toBeVisible()
    await expect(card.getByRole('cell', { name: '28 日 お休みの日' })).toBeVisible()
    await expect(card.getByRole('cell', { name: '1月 1 日 今日 記録なし' })).toBeVisible()
    await expect(card).toContainText('この4週間で、土曜日は3回抜けています')
    await expect(card).toContainText('お休みの日でつながった1回')

    await page.locator('.quick-log button').filter({ hasText: 'テスト定食' }).first().click()
    await expect(card.getByRole('cell', { name: '1月 1 日 今日 記録あり' })).toBeVisible()
    await expect(page.locator('.streak-line')).toContainText('5日連続で記録中・今日は記録済み')
    expect(external).toEqual([])
  })

  test('始めたばかりの人には出さない', async ({ page }) => {
    await blockExternal(page)
    await register(page)
    await page.getByPlaceholder('例: 65.4').fill('70')
    await page.getByRole('button', { name: '記録する', exact: true }).click()
    await tab(page, 'ホーム').click()
    await expect(page.getByRole('heading', { name: 'この1週間の振り返り' })).toBeVisible()
    await expect(page.getByTestId('continuity')).toHaveCount(0)
  })

  test('幅360px・文字200%でも、横にはみ出さず、日付がマスに収まる', async ({ page }) => {
    await open(page)
    await page.evaluate(() => {
      // 数字の幅が広い書体で測る（CI の Linux で、手元では収まる日付がマスからはみ出した）
      const css = new CSSStyleSheet()
      css.replaceSync('html { font-size: 200% !important } * { letter-spacing: 0.25em !important; font-family: Verdana, sans-serif !important }')
      document.adoptedStyleSheets = [css]
    })
    const bad = await page.getByTestId('continuity').evaluate((el) => [
      ...[...el.querySelectorAll('*:not(.sr-only)')].filter((e) => e.getBoundingClientRect().right > 361).map((e) => `画面の外 ${e.className}`),
      ...[...el.querySelectorAll('.ribbon-day > span:not(.sr-only)')]
        .filter((e) => e.getBoundingClientRect().width > e.closest('td')!.getBoundingClientRect().width + 1)
        .map((e) => `マスの外 ${e.textContent}`),
    ])
    expect(bad).toEqual([])
  })
})

test('体重の履歴は、年が変わる所に年を出す（去年と今年の同じ日を取り違えない）', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-01-01T12:30:00+09:00'))
  await blockExternal(page)
  await register(page)
  await page.evaluate(() =>
    localStorage.setItem('diet.weights', JSON.stringify(['2026-12-30', '2026-12-31', '2027-01-01'].map((date, i) => ({ id: `y${i}`, date, weightKg: 70 + i })))),
  )
  await page.reload()
  await tab(page, '体重').click()
  await expect(page.locator('.list .date')).toHaveText(['1/1', '2026年12/31', '12/30'])
})

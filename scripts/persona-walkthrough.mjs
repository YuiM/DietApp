// ペルソナ5人（docs/personas.md）の通しシナリオを Web 版で流し、タップ数と ○/× を出す。
// 無人の回（シミュレーターを操作できないとき）や週の振り返りで使う。外部への通信はすべて止める。
// 使い方：npm run dev -- --port 5173 --strictPort を起動してから node scripts/persona-walkthrough.mjs
// 失敗した場面のスクリーンショットは SHOT_DIR（既定は OS の一時フォルダ）に保存する
import { chromium } from '@playwright/test'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const BASE = process.env.BASE_URL ?? 'http://localhost:5173/'
const SHOT_DIR = process.env.SHOT_DIR ?? tmpdir()
const out = []
let failed = 0
// playwright.config.ts と同じく、手元ではインストール済みの Chrome を使う（Playwright の更新のたびにブラウザが見つからず止まっていた。2026-12-23）
const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' })

async function ctx(opts = {}) {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', ...opts })
  const page = await c.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  // 手元のサーバー（localhost・127.0.0.1）以外は止める。127.0.0.1 で開くと全員 × になっていた（2026-12-17）
  await page.route(/^https?:\/\/(?!(localhost|127\.0\.0\.1)[:/])/, (r) => r.abort())
  let taps = 0
  const tap = async (loc) => { taps++; await loc.click() }
  return { c, page, errors, tap, taps: () => taps, reset: () => { taps = 0 } }
}
const tab = (page, name) => page.locator('.tabbar').getByRole('button', { name })
async function register(t) {
  const { page, tap } = t
  await page.goto(BASE)
  await tap(page.getByRole('button', { name: '女性' }))
  await page.getByLabel('年齢').fill('30')
  await page.getByLabel('身長 (cm)').fill('160')
  await page.getByLabel('目標体重 (kg)').fill('52')
  await tap(page.getByRole('button', { name: 'はじめる' }))
}
async function run(name, fn) {
  const t = await ctx()
  try {
    const note = await fn(t)
    out.push(`○ ${name}: ${note}${t.errors.length ? ` / console error ${t.errors.length}件: ${t.errors[0].slice(0, 80)}` : ''}`)
  } catch (e) {
    await t.page.screenshot({ path: join(SHOT_DIR, `persona-${name.slice(0, 2)}.png`), scale: 'css' })
    failed++
    out.push(`× ${name}: ${String(e.message).split('\n')[0].slice(0, 160)}`)
  }
  await t.c.close()
}

await run('P1 初心者', async (t) => {
  const { page, tap } = t
  await register(t)
  const regTaps = t.taps(); t.reset()
  await page.getByPlaceholder('例: 65.4').fill('58')
  await tap(page.getByRole('button', { name: '記録する', exact: true }))
  const wTaps = t.taps(); t.reset()
  await tap(tab(page, '食事'))
  await page.getByPlaceholder('料理名を入力して検索').fill('おにぎり')
  const s = page.getByRole('list', { name: '食品の候補' })
  await s.waitFor({ timeout: 3000 })
  await tap(s.getByRole('button').first())
  await tap(page.getByRole('button', { name: '追加する' }))
  const mTaps = t.taps(); t.reset()
  await tap(tab(page, 'ホーム'))
  const txt = await page.locator('section', { has: page.getByRole('heading', { name: '今日のカロリー' }) }).innerText()
  if (!/残り|あと/.test(txt)) throw new Error('今日の残りカロリーが見つからない: ' + txt.slice(0, 80))
  // 21時以降に夕食を記録すると、ワンタップ欄は間食に切り替わる（仕様）
  const ql = await page.locator('.quick-log').innerText().catch(() => '')
  // ことばでまとめて記録（D-023）：2品を1回で記録し、合計が増える
  t.reset()
  await page.getByLabel('ことばでまとめて記録').fill('食パン2枚と牛乳')
  await tap(page.getByRole('button', { name: /に2品（430 kcal）を記録/ }))
  await page.getByRole('button', { name: '✓ 記録しました' }).waitFor({ timeout: 3000 })
  const spokenTaps = t.taps()
  const eaten = await page.evaluate(() => JSON.parse(localStorage.getItem('diet.meals')).filter((m) => ['食パン 2枚', '牛乳'].includes(m.name)).reduce((s, m) => s + m.kcal, 0))
  if (eaten !== 430) throw new Error('ことばで記録した2品の合計が 430 kcal にならない: ' + eaten)
  // 1日分をまとめて（段階2）：言った食事に分けて記録される
  t.reset()
  await page.getByLabel('ことばでまとめて記録').fill('朝はヨーグルト、昼は牛丼とサラダ、夜は寿司8貫')
  await tap(page.getByRole('button', { name: /朝食1品・昼食2品・夕食1品（.*kcal）を記録/ }))
  await page.getByRole('button', { name: '✓ 記録しました' }).waitFor({ timeout: 3000 })
  const dayTaps = t.taps()
  const day = await page.evaluate(() => JSON.parse(localStorage.getItem('diet.meals')).slice(-4).map((m) => `${m.type}:${m.name}`).join(' '))
  if (day !== 'breakfast:ヨーグルト lunch:牛丼 lunch:サラダ dinner:寿司 8貫') throw new Error('1日分が食事ごとに分かれない: ' + day)
  return `ことばで2品 ${spokenTaps}タップ・1日分（3食4品） ${dayTaps}タップ（入力あり）・登録${regTaps}タップ・体重${wTaps}・初回の食事${mTaps}タップ（検索入力あり）。残りカロリー表示あり。ワンタップ欄に「おにぎり」${/おにぎり/.test(ql) ? 'あり' : 'なし（21時以降に夕食を記録すると間食に切り替わる）'}`
})

await run('P2 中級者', async (t) => {
  const { page, tap } = t
  await register(t)
  // 昨日まで6日続けた記録と、20日分の体重の推移を入れておく（連続記録・予測の確認）
  await page.evaluate(() => {
    const ymd = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
    const w = [], m = [], ex = []
    for (let i = 1; i <= 20; i++) w.push({ id: 'w' + i, date: ymd(i + 7), weightKg: 59 + i * 0.05 })
    for (let i = 1; i <= 6; i++) w.push({ id: 'v' + i, date: ymd(i), weightKg: 59 - i * 0.01 })
    for (let i = 1; i <= 6; i++) {
      m.push({ id: 'm' + i, date: ymd(i), type: 'dinner', name: 'サラダ', kcal: 120 })
      ex.push({ id: 'e' + i, date: ymd(i), name: 'ウォーキング', minutes: 30, kcal: 100 })
    }
    localStorage.setItem('diet.weights', JSON.stringify(w))
    localStorage.setItem('diet.meals', JSON.stringify(m))
    localStorage.setItem('diet.exercises', JSON.stringify(ex))
  })
  await page.reload()
  t.reset()
  const card = page.locator('.quick-log')
  // 今週足した見せ方（D-012 今日はまだ・D-018 この食事の目安）もホームで確かめる（2026-12-19 週の振り返り）
  // 再読み込み直後は描画前のことがあるので、連続記録の行を待ってから読む
  const streakLine = page.locator('.streak-line.todo')
  await streakLine.waitFor({ timeout: 3000 })
  if (!/6日連続中・今日はまだ/.test(await streakLine.innerText())) throw new Error('ホームに「6日連続中・今日はまだ」が出ない')
  // 目安の行は言い方が3通り（あと n kcal まで／ほとんど残っていません／超えています）なので、行そのものがあるかで見る
  const allowanceLine = card.locator('.quick-allowance')
  if (!(await allowanceLine.count())) throw new Error('ホームに「この食事の目安」の行が出ない')
  const allowance = (await allowanceLine.first().innerText()).trim().slice(0, 30)
  // いつもの夕食が目安を超える日は、目安内の候補が先に出る（D-022。通しを流す時刻によらず夕食を選んで見る）
  await page.evaluate(() => {
    const meals = JSON.parse(localStorage.getItem('diet.meals'))
    const latest = meals.reduce((d, m) => (m.date > d ? m.date : d), '')
    // 前回（昨日）は2品で目安超え＝いちばん上の「前回と同じ」が超える。その前の5日は焼き魚定食
    const next = meals.map((m) => (m.date === latest ? { ...m, name: '特盛ラーメン', kcal: 3000 } : { ...m, name: '焼き魚定食', kcal: 600 }))
    localStorage.setItem('diet.meals', JSON.stringify([...next, { id: 'm-side', date: latest, type: 'dinner', name: '餃子', kcal: 400 }]))
  })
  await page.reload()
  // 20時台は「前回の夕食」などの候補も並ぶので、食事を選ぶ欄の中だけを見る（2027-01-01 に落ちた）
  await card.getByRole('group', { name: '記録する食事' }).getByRole('button', { name: '夕食' }).click()
  const fit = (await card.locator('.quick-fit').innerText({ timeout: 3000 })).replace(/\s+/g, ' ')
  if (!/目安内なら 焼き魚定食/.test(fit)) throw new Error('目安内の候補が焼き魚定食にならない: ' + fit)
  await tap(card.getByRole('button', { name: /運動に.*ウォーキング/ }).first())
  const exTaps = t.taps()
  await page.getByText(/7日連続で記録中/).first().waitFor({ timeout: 3000 })
  const review = page.locator('section', { has: page.getByRole('heading', { name: 'この1週間の振り返り' }) })
  const streak = await review.locator('.streak-num').innerText()
  const weight = await page.locator('section', { has: page.getByRole('heading', { name: '体重' }) }).innerText()
  if (streak !== '7') throw new Error('連続記録が7にならない: ' + streak)
  // 続き具合（D-024）：記録は今日までの7日と、1日空けて（7日前）その前の20日
  const recorded = await page.evaluate(() => new Set(['weights', 'meals', 'exercises'].flatMap((k) => JSON.parse(localStorage.getItem('diet.' + k)).map((e) => e.date))).size)
  const cont = (await page.getByTestId('continuity').innerText({ timeout: 3000 })).replace(/\s+/g, ' ')
  if (!cont.includes(`のうち ${recorded}日 記録しました`) || !/いちばん長い連続 20日/.test(cont) || !/また始めた 1回/.test(cont)) throw new Error(`続き具合が記録（${recorded}日）と合わない: ` + cont)
  // 4週間の記録から、1日に使っているカロリーを見積もる（D-029 段階1）。値は、食べた量（体重が横ばい）を幅が含むかで見る
  await page.evaluate(() => {
    const ymd = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
    const days = Array.from({ length: 28 }, (_, i) => i + 1)
    localStorage.setItem('diet.weights', JSON.stringify(days.map((n) => ({ id: 'bw' + n, date: ymd(n), weightKg: 60 }))))
    localStorage.setItem('diet.meals', JSON.stringify(days.flatMap((n) => [{ id: 'bl' + n, date: ymd(n), type: 'lunch', name: '定食', kcal: 700 }, { id: 'bd' + n, date: ymd(n), type: 'dinner', name: '焼き魚定食', kcal: 900 }])))
  })
  await page.reload()
  const burn = (await page.locator('.burn-range').innerText({ timeout: 3000 })).trim()
  const [low, high] = (burn.match(/[\d,]+/g) ?? []).map((n) => Number(n.replace(/,/g, '')))
  if (!(low <= 1600 && 1600 <= high)) throw new Error('使っているカロリーの見積もりが 1,600 kcal を含まない: ' + burn)
  // 設定より多く使っている人が、1タップで目標を直せるか（D-029 段階2）
  await page.evaluate(() => {
    const ymd = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
    const days = Array.from({ length: 42 }, (_, i) => i + 1)
    localStorage.setItem('diet.meals', JSON.stringify(days.flatMap((n) => [{ id: 'cl' + n, date: ymd(n), type: 'lunch', name: '定食', kcal: 1000 }, { id: 'cd' + n, date: ymd(n), type: 'dinner', name: '焼き魚定食', kcal: 1400 }])))
  })
  await page.reload()
  const fix = page.getByTestId('target-proposal').getByRole('button')
  const fixText = (await fix.innerText({ timeout: 3000 })).trim()
  const to = fixText.match(/→ ([\d,]+)/)?.[1]
  t.reset()
  await tap(fix)
  const goal = (await page.locator('.stats').first().innerText()).replace(/\s+/g, '')
  if (!to || !goal.includes(`目標${to}`)) throw new Error(`目標が直らない: ${fixText} / ${goal}`)
  const fixTaps = t.taps()
  // 目標体重に届いたら、1タップで体重を保つ目標にできるか（D-041）
  await page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem('diet.profile'))
    localStorage.setItem('diet.profile', JSON.stringify({ ...p, targetWeightKg: 60, weeklyLossKg: 0.5 }))
    const w = JSON.parse(localStorage.getItem('diet.weights'))
    localStorage.setItem('diet.weights', JSON.stringify(w.map((x, i) => ({ ...x, weightKg: 60 + i * 0.1 - 0.2 }))))
  })
  await page.reload()
  const offer = page.getByTestId('goal-offer')
  const [, keepTo] = (await offer.locator('.goal-kcal').innerText({ timeout: 3000 })).match(/→\D*([\d,]+)/) ?? []
  t.reset()
  await tap(offer.getByRole('button', { name: '体重を保つ目標にする' }))
  await page.getByTestId('goal-done').waitFor({ timeout: 3000 })
  const kept = (await page.locator('.stats').first().innerText()).replace(/\s+/g, '')
  if (!keepTo || !kept.includes(`目標${keepTo}`)) throw new Error(`体重を保つ目標にならない: ${keepTo} / ${kept}`)
  const keepTaps = t.taps()
  return `目標体重に届いた人が ${keepTaps}タップで ${keepTo} kcal に、「${fixText}」${fixTaps}タップ、使っているカロリー「${burn}」、ホームから運動 ${exTaps}タップ、連続記録 ${streak}日（今日はまだ → 記録中 ○）・続き具合 ${recorded}日 ○、食事の目安「${allowance}」、目安内の候補「${fit}」、体重カードに予測${/予測|達成/.test(weight) ? 'あり' : 'なし'}・トレンド${/トレンド/.test(weight) ? 'あり' : 'なし'}`
})

await run('P3 ヘルスケア', async (t) => {
  const { page, tap } = t
  await register(t)
  await tap(tab(page, '設定'))
  const body = await page.locator('main, body').first().innerText()
  if (!/ヘルスケア/.test(body)) throw new Error('設定にヘルスケア連携がない')
  return `Web 版の案内${/iPhoneアプリ版で利用できます|利用できません/.test(body) ? 'あり' : 'なし'}。リマインダー欄${/リマインダー/.test(body) ? 'あり' : 'なし'}（実データ・権限ダイアログは未検証）`
})

await run('P4 食事記録', async (t) => {
  const { page, tap } = t
  await register(t)
  await page.getByPlaceholder('例: 65.4').fill('70')
  await tap(page.getByRole('button', { name: '記録する', exact: true }))
  await tap(tab(page, '食事'))
  t.reset()
  await tap(page.getByRole('button', { name: /バーコード/ }))
  await page.getByPlaceholder('番号を入力（例: 4901234567894）').fill('4901234567894')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(800)
  const bc = await page.locator('section', { has: page.getByRole('heading', { name: 'バーコードで記録' }) }).innerText()
  t.reset()
  await page.getByPlaceholder('料理名を入力して検索').fill('コンビニサラダチキン')
  await page.getByPlaceholder('例: 650').fill('120')
  await tap(page.getByRole('button', { name: '追加する' }))
  await tap(tab(page, 'ホーム'))
  const share = page.getByRole('button', { name: /LINEで共有/ })
  const hasShare = await share.count()
  return `バーコード（通信遮断時）の表示：「${bc.replace(/\s+/g, ' ').slice(0, 70)}」／手入力の記録 ${t.taps()}タップ／ホームに LINE 共有 ${hasShare ? 'あり' : 'なし'}`
})

await run('P5 文字大きめ', async (t) => {
  const { page, tap } = t
  await register(t)
  await page.addStyleTag({ content: 'html{font-size:200% !important}' })
  await page.getByPlaceholder('例: 65.4').fill('62')
  await tap(page.getByRole('button', { name: '記録する', exact: true }))
  // 体重の画面だけを測っていて、ホームのはみ出し（D-026）を見落としていた。5つの画面すべてで測る（2026-12-23）
  const overflow = {}
  for (const name of ['ホーム', '食事', '運動', '設定', '体重']) {
    await tap(tab(page, name))
    overflow[name] = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  }
  const wide = Object.entries(overflow).filter(([, px]) => px > 0)
  if (wide.length) throw new Error('文字200%で横にはみ出す: ' + wide.map(([n, px]) => `${n} ${px}px`).join('・'))
  const row = page.locator('.list li', { hasText: '62' })
  page.once('dialog', (d) => d.dismiss())
  await tap(row.getByRole('button', { name: '削除' }))
  if ((await row.count()) !== 1) throw new Error('キャンセルしたのに消えた')
  await tap(tab(page, '設定'))
  const dl = page.waitForEvent('download', { timeout: 3000 }).catch(() => null)
  await tap(page.getByRole('button', { name: /バックアップ/ }))
  const f = await dl
  // 小さいタップ領域を数える（44px 未満）
  await tap(tab(page, 'ホーム'))
  const small = await page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height < 44 }).map((b) => b.textContent.trim().slice(0, 10)))
  return `文字200%で横はみ出し 0px（5画面）、削除の確認 ○、バックアップ ${f ? f.suggestedFilename() : '×（ダウンロードなし）'}、ホームの 44px 未満のボタン ${small.length}個 ${small.slice(0, 5).join('/')}`
})

await browser.close()
console.log(out.join('\n'))
process.exitCode = failed ? 1 : 0

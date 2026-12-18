import { useRef, useState } from 'react'
import type { MealEntry, MealPreset, MealType, SavedProduct } from '../types'
import { addDays, newId, today } from '../storage'
import DateNav from './DateNav'
import type { FoodItem } from '../foodPhoto'
import { searchFoods } from '../foods'
import BarcodeCard from './BarcodeCard'
import { imagePreviewUrl } from '../imagePreview'
import { loggedTypes, mealTypes, suggestedMealType } from '../quickLog'

interface Props {
  meals: MealEntry[]
  setMeals: (fn: (prev: MealEntry[]) => MealEntry[]) => void
  presets: MealPreset[]
  setPresets: (fn: (prev: MealPreset[]) => MealPreset[]) => void
  apiKey: string
  onNeedKey: () => void
  products: Record<string, SavedProduct>
  setProducts: (fn: (prev: Record<string, SavedProduct>) => Record<string, SavedProduct>) => void
  /** 最初に開く日（D-020。省略時は今日） */
  initialDate?: string
}

function firstUnlogged(meals: MealEntry[], date: string): MealType {
  const logged = loggedTypes(meals, date)
  return mealTypes.find((t) => !logged.has(t.id))?.id ?? 'breakfast'
}

const presetKcal = (p: MealPreset) => p.items.reduce((s, i) => s + i.kcal, 0)

export default function MealView({ meals, setMeals, presets, setPresets, apiKey, onNeedKey, products, setProducts, initialDate }: Props) {
  // ホームの「昨日の食事を記録」から来たときは、その日を開く（D-020）
  const [date, setDate] = useState(() => (initialDate && initialDate < today() ? initialDate : today()))
  // 過去の日は時間帯に関係なく、まだ記録していない最初の食事（ふつうは朝食）から
  const [type, setType] = useState<MealType>(() =>
    date === today() ? suggestedMealType(new Date().getHours(), loggedTypes(meals, date)) : firstUnlogged(meals, date),
  )
  const [name, setName] = useState('')
  const [kcal, setKcal] = useState('')
  const [picked, setPicked] = useState<string | null>(null)
  const photoRef = useRef<HTMLInputElement>(null)
  const [photoUrl, setPhotoUrl] = useState<string | null>(null)
  const [analyzing, setAnalyzing] = useState(false)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const [review, setReview] = useState<{ items: (FoodItem & { use: boolean })[]; note: string } | null>(null)
  const barcodeRef = useRef<HTMLInputElement>(null)
  const [barcodeOpen, setBarcodeOpen] = useState(false)
  const [barcodeFile, setBarcodeFile] = useState<File | null>(null)

  const startBarcode = () => {
    setBarcodeOpen(true)
    barcodeRef.current?.click()
  }

  const closeBarcode = () => {
    setBarcodeOpen(false)
    setBarcodeFile(null)
  }

  const closePhoto = () => {
    if (photoUrl) URL.revokeObjectURL(photoUrl)
    setPhotoUrl(null)
    setReview(null)
    setPhotoError(null)
  }

  const startPhoto = () => {
    if (!apiKey) {
      if (confirm('写真分析には Anthropic API キーの設定が必要です。設定画面を開きますか？')) onNeedKey()
      return
    }
    photoRef.current?.click()
  }

  const handlePhoto = async (file: File | undefined) => {
    if (photoRef.current) photoRef.current.value = ''
    if (!file) return
    closePhoto()
    const url = imagePreviewUrl(file)
    if (!url) {
      alert('画像ファイルを選んでください')
      return
    }
    setPhotoUrl(url)
    setAnalyzing(true)
    try {
      const { analyzeFoodPhoto } = await import('../foodPhoto')
      const r = await analyzeFoodPhoto(file, apiKey)
      setReview({ items: r.items.map((i) => ({ ...i, use: true })), note: r.note })
    } catch (e) {
      setPhotoError((e as Error).message)
    } finally {
      setAnalyzing(false)
    }
  }

  const updateItem = (idx: number, patch: Partial<FoodItem & { use: boolean }>) =>
    setReview((r) => r && { ...r, items: r.items.map((it, i) => (i === idx ? { ...it, ...patch } : it)) })

  const reviewTotal = review?.items.filter((i) => i.use).reduce((s, i) => s + (i.kcal || 0), 0) ?? 0

  const addReviewed = () => {
    if (!review) return
    const picked = review.items.filter((i) => i.use && i.name.trim())
    setMeals((prev) => [
      ...prev,
      ...picked.map((i) => ({ id: newId(), date, type, name: i.name.trim(), kcal: Math.max(0, Math.round(i.kcal || 0)) })),
    ])
    closePhoto()
  }

  const suggestions = name.trim() && name !== picked ? searchFoods(name) : []

  const dayMeals = meals.filter((m) => m.date === date)
  const total = dayMeals.reduce((s, m) => s + m.kcal, 0)

  // よく使う食事を候補として表示
  const recentNames = Array.from(
    new Map([...meals].reverse().map((m) => [m.name, m.kcal])).entries(),
  ).slice(0, 8)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const k = parseInt(kcal, 10)
    if (!name.trim() || !(k >= 0)) return
    setMeals((prev) => [...prev, { id: newId(), date, type, name: name.trim(), kcal: k }])
    setName('')
    setKcal('')
    setPicked(null)
  }

  const remove = (id: string) => confirm('この記録を削除しますか？') && setMeals((prev) => prev.filter((m) => m.id !== id))

  const addPreset = (p: MealPreset) =>
    setMeals((prev) => [...prev, ...p.items.map((i) => ({ id: newId(), date, type, ...i }))])

  const saveAsPreset = (t: MealType, items: MealEntry[]) => {
    const label = mealTypes.find((m) => m.id === t)!.label
    const name = prompt('セットの名前を入力してください', `いつもの${label}`)?.trim()
    if (!name) return
    setPresets((prev) => [
      ...prev.filter((p) => p.name !== name),
      { id: newId(), name, items: items.map(({ name, kcal }) => ({ name, kcal })) },
    ])
  }

  const deletePreset = (p: MealPreset) => {
    if (confirm(`セット「${p.name}」を削除しますか？`)) setPresets((prev) => prev.filter((x) => x.id !== p.id))
  }

  return (
    <>
      <DateNav date={date} onChange={setDate} />
      {date !== today() && (
        <p className="hint center past-day">
          📅 {Number(date.slice(5, 7))}/{Number(date.slice(8, 10))} の記録をつけています
          {date === addDays(today(), -1) ? '（今日に戻るときは ›）' : ''}
          {date < addDays(today(), -1) && (
            <button type="button" className="link" onClick={() => setDate(today())}>今日に戻る</button>
          )}
        </p>
      )}

      {barcodeOpen && (
        <BarcodeCard
          file={barcodeFile}
          products={products}
          setProducts={setProducts}
          mealLabel={mealTypes.find((t) => t.id === type)!.label}
          onAdd={(n, k) => {
            setMeals((prev) => [...prev, { id: newId(), date, type, name: n, kcal: k }])
            closeBarcode()
          }}
          onRetake={() => barcodeRef.current?.click()}
          onClose={closeBarcode}
        />
      )}

      {photoUrl && (
        <section className="card photo-review">
          <div className="group-head">
            <h2>写真から分析</h2>
            <button className="icon-btn" onClick={closePhoto} aria-label="閉じる">✕</button>
          </div>
          <img src={photoUrl} alt="撮影した食事" />
          {analyzing && <p className="muted center">🔍 カロリーを分析中…</p>}
          {photoError && <p className="notice error">{photoError}</p>}
          {review && (
            <>
              <p className="hint">内容を確認・修正してから追加してください（AIの推定値です）。</p>
              <ul className="list">
                {review.items.map((it, i) => (
                  <li key={i} className={it.use ? '' : 'off'}>
                    <input
                      type="checkbox"
                      checked={it.use}
                      onChange={(e) => updateItem(i, { use: e.target.checked })}
                      aria-label={`${it.name}を追加する`}
                    />
                    <span className="grow">
                      <input value={it.name} onChange={(e) => updateItem(i, { name: e.target.value })} aria-label="メニュー" />
                      <span className="muted small">{it.amount}</span>
                    </span>
                    <input
                      className="kcal-input"
                      type="number"
                      inputMode="numeric"
                      min="0"
                      value={Number.isFinite(it.kcal) ? it.kcal : ''}
                      onChange={(e) => updateItem(i, { kcal: parseInt(e.target.value, 10) })}
                      aria-label="カロリー"
                    />
                    <span className="muted small">kcal</span>
                  </li>
                ))}
              </ul>
              {review.note && <p className="hint">💡 {review.note}</p>}
              <button className="primary full" onClick={addReviewed} disabled={reviewTotal === 0 && !review.items.some((i) => i.use)}>
                {mealTypes.find((t) => t.id === type)!.label}に追加（{reviewTotal.toLocaleString()} kcal）
              </button>
            </>
          )}
        </section>
      )}

      <form className="card form" onSubmit={submit}>
        <div className="group-head">
          <h2>食事を追加</h2>
          <span className="head-btns">
            <button type="button" className="small-btn" onClick={startBarcode}>
              ▥ バーコード
            </button>
            <button type="button" className="small-btn" onClick={startPhoto} disabled={analyzing}>
              📷 写真で記録
            </button>
          </span>
        </div>
        <input
          ref={barcodeRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) {
              setBarcodeFile(f)
              setBarcodeOpen(true)
            }
          }}
        />
        <input
          ref={photoRef}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(e) => handlePhoto(e.target.files?.[0])}
        />
        <div className="segmented">
          {mealTypes.map((t) => (
            <button
              type="button"
              key={t.id}
              className={type === t.id ? 'active' : ''}
              onClick={() => setType(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        {presets.length > 0 && (
          <div className="chips">
            {presets.map((p) => (
              <span key={p.id} className="preset-chip">
                <button type="button" onClick={() => addPreset(p)}>
                  ⭐ {p.name} <span className="muted">{presetKcal(p)}</span>
                </button>
                <button type="button" className="remove" onClick={() => deletePreset(p)} aria-label={`${p.name}を削除`}>
                  ✕
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="fields">
          <label className="grow2">
            メニュー
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="料理名を入力して検索"
              autoComplete="off"
              required
            />
          </label>
          <label>
            カロリー (kcal)
            <input
              type="number"
              inputMode="numeric"
              min="0"
              max="10000"
              value={kcal}
              onChange={(e) => setKcal(e.target.value)}
              placeholder="例: 650"
              required
            />
          </label>
        </div>
        {suggestions.length > 0 && (
          <ul className="food-suggest" aria-label="食品の候補">
            {suggestions.map((f) => (
              <li key={f.name}>
                <button
                  type="button"
                  onClick={() => {
                    setName(f.name)
                    setKcal(String(f.kcal))
                    setPicked(f.name)
                  }}
                >
                  <span className="grow">
                    {f.name} <span className="muted small">{f.unit}</span>
                  </span>
                  <span>{f.kcal} kcal</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {suggestions.length === 0 && recentNames.length > 0 && (
          <div className="chips">
            {recentNames.map(([n, k]) => (
              <button
                type="button"
                key={n}
                className="chip"
                onClick={() => {
                  setName(n)
                  setKcal(String(k))
                  setPicked(n)
                }}
              >
                {n} <span className="muted">{k}</span>
              </button>
            ))}
          </div>
        )}
        <button className="primary full" type="submit">追加する</button>
      </form>

      <section className="card">
        <h2>
          合計 <span className="accent">{total.toLocaleString()} kcal</span>
        </h2>
        {dayMeals.length === 0 && <p className="muted center">この日の記録はありません</p>}
        {mealTypes.map((t) => {
          const items = dayMeals.filter((m) => m.type === t.id)
          if (items.length === 0) return null
          const sub = items.reduce((s, m) => s + m.kcal, 0)
          return (
            <div key={t.id} className="group">
              <div className="group-head">
                <h3>
                  {t.label} <span className="muted">{sub.toLocaleString()} kcal</span>
                </h3>
                <button className="small-btn" onClick={() => saveAsPreset(t.id, items)}>⭐ セット登録</button>
              </div>
              <ul className="list">
                {items.map((m) => (
                  <li key={m.id}>
                    <span className="grow">{m.name}</span>
                    <span>{m.kcal.toLocaleString()} kcal</span>
                    <button className="icon-btn" onClick={() => remove(m.id)} aria-label="削除">✕</button>
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </section>
    </>
  )
}

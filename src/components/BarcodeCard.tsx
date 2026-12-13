import { useEffect, useState } from 'react'
import type { SavedProduct } from '../types'
import type { ProductInfo } from '../barcode'

interface Props {
  /** 撮影・選択された写真（読み取り対象） */
  file: File | null
  products: Record<string, SavedProduct>
  setProducts: (fn: (prev: Record<string, SavedProduct>) => Record<string, SavedProduct>) => void
  mealLabel: string
  onAdd: (name: string, kcal: number) => void
  onRetake: () => void
  onClose: () => void
}

type Source = 'mine' | 'off' | 'none' | 'offline'
type Mode = 'serving' | 'grams' | 'manual'

interface Found {
  code: string
  source: Source
  info: ProductInfo
  /** source が offline のときの理由（通信できない・検索に失敗した） */
  reason?: string
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1))

export default function BarcodeCard({ file, products, setProducts, mealLabel, onAdd, onRetake, onClose }: Props) {
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [manualCode, setManualCode] = useState('')
  const [found, setFound] = useState<Found | null>(null)
  const [name, setName] = useState('')
  const [kcal, setKcal] = useState('')
  const [mode, setMode] = useState<Mode>('manual')
  const [count, setCount] = useState('1')
  const [gramsInput, setGramsInput] = useState('100')

  const lookup = async (code: string) => {
    setError(null)
    setFound(null)
    const { isValidBarcode, lookupOpenFoodFacts } = await import('../barcode')
    if (!isValidBarcode(code)) {
      setError('バーコード番号が正しくありません（8桁または13桁の数字）')
      return
    }
    const saved = products[code]
    if (saved) {
      show({ code, source: 'mine', info: saved }, saved.kcal)
      return
    }
    setStatus('🔍 商品を検索中…')
    try {
      const info = await lookupOpenFoodFacts(code)
      show(info ? { code, source: 'off', info } : { code, source: 'none', info: { code, name: '' } })
    } catch (e) {
      // 通信できなくても手入力で登録できるようにする（「見つからない」とは言わない。D-013）
      show({ code, source: 'offline', reason: (e as Error).message, info: { code, name: '' } })
    } finally {
      setStatus(null)
    }
  }

  const show = (f: Found, savedKcal?: number) => {
    const { info } = f
    setFound(f)
    setName(info.name)
    setCount('1')
    const g = info.packageG && info.packageG <= 2000 ? info.packageG : 100
    setGramsInput(fmt(g))
    if (savedKcal !== undefined) {
      setMode('manual')
      setKcal(String(savedKcal))
    } else if (info.servingKcal !== undefined) {
      setMode('serving')
      setKcal(String(info.servingKcal))
    } else if (info.kcal100g !== undefined) {
      setMode('grams')
      setKcal(String(Math.round((info.kcal100g * g) / 100)))
    } else {
      setMode('manual')
      setKcal('')
    }
  }

  // 写真が渡されたらバーコードを読み取る
  useEffect(() => {
    if (!file) return
    let cancelled = false
    setError(null)
    setFound(null)
    setStatus('🔍 バーコードを読み取り中…')
    import('../barcode')
      .then(({ decodeBarcode }) => decodeBarcode(file))
      .then((code) => {
        if (cancelled) return
        setStatus(null)
        if (code) {
          setManualCode(code)
          lookup(code)
        } else {
          setError('バーコードが見つかりませんでした。バーコードが大きく、まっすぐ写るように撮り直すか、下に番号を入力してください。')
        }
      })
      .catch((e) => {
        if (cancelled) return
        setStatus(null)
        setError((e as Error).message)
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file])

  const recalc = (m: Mode, c: string, g: string) => {
    if (!found) return
    const { servingKcal, kcal100g } = found.info
    if (m === 'serving' && servingKcal !== undefined) {
      const n = parseFloat(c)
      if (n > 0) setKcal(String(Math.round(servingKcal * n)))
    } else if (m === 'grams' && kcal100g !== undefined) {
      const n = parseFloat(g)
      if (n > 0) setKcal(String(Math.round((kcal100g * n) / 100)))
    }
  }

  const add = () => {
    if (!found) return
    const k = parseInt(kcal, 10)
    if (!name.trim() || !(k >= 0)) return
    const { info } = found
    setProducts((prev) => ({
      ...prev,
      [found.code]: {
        code: found.code,
        name: name.trim(),
        kcal: k,
        servingKcal: info.servingKcal,
        servingLabel: info.servingLabel,
        kcal100g: info.kcal100g,
        packageG: info.packageG,
        updatedAt: new Date().toISOString(),
      },
    }))
    onAdd(name.trim(), k)
  }

  const forget = () => {
    if (!found || !confirm(`「${products[found.code]?.name}」を登録商品から削除しますか？`)) return
    setProducts((prev) => {
      const next = { ...prev }
      delete next[found.code]
      return next
    })
    setFound(null)
  }

  const info = found?.info
  const busy = status !== null

  return (
    <section className="card barcode-card">
      <div className="group-head">
        <h2>バーコードで記録</h2>
        <button className="icon-btn" onClick={onClose} aria-label="閉じる">✕</button>
      </div>

      {status && <p className="muted center">{status}</p>}
      {error && <p className="notice error">{error}</p>}

      {found && (
        <div className="form">
          <p className="hint">
            {found.source === 'mine' && '✓ 登録済みの商品です'}
            {found.source === 'off' && '✓ Open Food Facts で見つかりました。内容を確認してください。'}
            {found.source === 'none' && 'データベースに見つかりませんでした。商品名とカロリーを入力すると、次回からすぐ記録できます。'}
            {found.source === 'offline' && `${found.reason} 商品名とカロリーを入力すれば、このまま記録できます（次回からはこの番号ですぐ記録できます）。`}
            <span className="muted"> （{found.code}）</span>
          </p>
          <label>
            商品名
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="例: 鮭おにぎり" />
          </label>

          {(info?.servingKcal !== undefined || info?.kcal100g !== undefined) && (
            <div className="segmented">
              {info.servingKcal !== undefined && (
                <button
                  type="button"
                  className={mode === 'serving' ? 'active' : ''}
                  onClick={() => {
                    setMode('serving')
                    recalc('serving', count, gramsInput)
                  }}
                >
                  1食分{info.servingLabel ? `（${info.servingLabel}）` : ''}
                </button>
              )}
              {info.kcal100g !== undefined && (
                <button
                  type="button"
                  className={mode === 'grams' ? 'active' : ''}
                  onClick={() => {
                    setMode('grams')
                    recalc('grams', count, gramsInput)
                  }}
                >
                  グラムで指定
                </button>
              )}
            </div>
          )}

          <div className="fields">
            {mode === 'serving' && (
              <label>
                数量（{info?.servingKcal} kcal × ）
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.5"
                  value={count}
                  onChange={(e) => {
                    setCount(e.target.value)
                    recalc('serving', e.target.value, gramsInput)
                  }}
                />
              </label>
            )}
            {mode === 'grams' && (
              <label>
                量 (g)（100gあたり {info?.kcal100g} kcal）
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  value={gramsInput}
                  onChange={(e) => {
                    setGramsInput(e.target.value)
                    recalc('grams', count, e.target.value)
                  }}
                />
              </label>
            )}
            <label>
              カロリー (kcal)
              <input
                type="number"
                inputMode="numeric"
                min="0"
                max="10000"
                value={kcal}
                onChange={(e) => setKcal(e.target.value)}
                placeholder="パッケージの表示を入力"
              />
            </label>
          </div>
          {info?.packageG !== undefined && mode === 'grams' && <p className="hint">内容量 {fmt(info.packageG)} g</p>}

          <button className="primary full" onClick={add} disabled={!name.trim() || !(parseInt(kcal, 10) >= 0)}>
            {mealLabel}に追加{kcal ? `（${parseInt(kcal, 10).toLocaleString()} kcal）` : ''}
          </button>
          {found.source === 'mine' && (
            <button type="button" className="link" onClick={forget}>
              この商品を登録から削除
            </button>
          )}
        </div>
      )}

      <div className="barcode-actions">
        <button type="button" onClick={onRetake} disabled={busy}>
          📷 {file ? '撮り直す' : 'バーコードを撮影'}
        </button>
        <form
          className="code-form"
          onSubmit={(e) => {
            e.preventDefault()
            lookup(manualCode.trim())
          }}
        >
          <input
            value={manualCode}
            // 「JAN: 4901…」のような貼り付けにも対応するため、数字だけ取り出してから13桁に切る
            onChange={(e) => setManualCode(e.target.value.replace(/\D/g, '').slice(0, 13))}
            inputMode="numeric"
            placeholder="番号を入力（例: 4901234567894）"
            aria-label="バーコード番号"
          />
          <button type="submit" disabled={busy || manualCode.length < 8}>
            検索
          </button>
        </form>
      </div>
      <p className="hint">
        登録済みの商品はこの端末内で照合します。見つからない場合はバーコード番号だけを Open Food Facts（無料の食品データベース）に送信して検索します。
      </p>
    </section>
  )
}

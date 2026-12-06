import Anthropic from '@anthropic-ai/sdk'

export interface FoodItem {
  name: string
  amount: string
  kcal: number
}

export interface FoodAnalysis {
  items: FoodItem[]
  note: string
}

const MODEL = 'claude-opus-5-5'

const SCHEMA = {
  type: 'object',
  properties: {
    is_food: { type: 'boolean', description: '写真に食べ物・飲み物が写っているか' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: '料理・食品名（日本語）' },
          amount: { type: 'string', description: '推定量（例: 茶碗1杯 150g）' },
          kcal: { type: 'integer', description: '推定カロリー (kcal)' },
        },
        required: ['name', 'amount', 'kcal'],
        additionalProperties: false,
      },
    },
    note: { type: 'string', description: '推定の前提や注意点を1〜2文で' },
  },
  required: ['is_food', 'items', 'note'],
  additionalProperties: false,
}

const PROMPT = `この食事の写真から、写っている料理・食品ごとにカロリーを推定してください。
- 料理名は日本語で、一般的な名前にしてください（例: 白ごはん、豚の生姜焼き、味噌汁）。
- 量は器の大きさや見た目から推定し、「茶碗1杯 150g」のように書いてください。
- カロリーは日本の一般的な食品成分表に基づく妥当な値を整数で。迷う場合は中間的な値にしてください。
- 定食やセットは、ごはん・主菜・汁物など分けられるものは分けてください。
- 食べ物が写っていない場合は is_food を false にし、items は空にしてください。`

/** 長辺を maxSide px 以下に縮小して JPEG の base64 にする */
async function toJpegBase64(file: File, maxSide = 1092): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(img.naturalWidth * scale)
    canvas.height = Math.round(img.naturalHeight * scale)
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.85).split(',')[1]
  } catch {
    throw new Error('画像を読み込めませんでした')
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function analyzeFoodPhoto(file: File, apiKey: string): Promise<FoodAnalysis> {
  const data = await toJpegBase64(file)
  // 個人利用のため端末に保存したユーザー自身のAPIキーでブラウザから直接呼び出す
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true })

  let response
  try {
    response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      // 安全分類器による誤った拒否時は、サーバー側で推奨モデルに自動で切り替える
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } },
            { type: 'text', text: PROMPT },
          ],
        },
      ],
    })
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new Error('APIキーが正しくありません。設定を確認してください。')
    if (e instanceof Anthropic.PermissionDeniedError) throw new Error('このAPIキーでは利用できません（権限エラー）。')
    if (e instanceof Anthropic.RateLimitError) throw new Error('利用上限に達しました。しばらく待ってから再度お試しください。')
    if (e instanceof Anthropic.APIConnectionError) throw new Error('通信できませんでした。ネットワークを確認してください。')
    if (e instanceof Anthropic.APIError) throw new Error(`分析に失敗しました (${e.status ?? 'エラー'}): ${e.message}`)
    throw e
  }

  if (response.stop_reason === 'refusal') throw new Error('この写真は分析できませんでした。別の写真でお試しください。')
  if (response.stop_reason === 'max_tokens') throw new Error('分析結果が途中で切れました。もう一度お試しください。')

  const text = response.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('')
  let parsed: { is_food: boolean; items: FoodItem[]; note: string }
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('分析結果を読み取れませんでした。もう一度お試しください。')
  }
  if (!parsed.is_food || parsed.items.length === 0) throw new Error('食べ物が見つかりませんでした。料理が写るように撮影してください。')

  return {
    items: parsed.items.map((i) => ({ name: i.name, amount: i.amount, kcal: Math.max(0, Math.round(i.kcal)) })),
    note: parsed.note,
  }
}

export type Sex = 'male' | 'female'
export type Activity = 'low' | 'moderate' | 'high'

export interface Profile {
  sex: Sex
  age: number
  heightCm: number
  targetWeightKg: number
  activity: Activity
  /** 1週間あたりの減量目標 (kg) */
  weeklyLossKg: number
  /** 記録に合わせて、本人が目標カロリーを直した分（D-029 段階2）。なければ設定からの計算のまま */
  targetAdjust?: TargetAdjust
}

export interface TargetAdjust {
  /** 設定からの計算に足す分 (kcal/日)。減らすときはマイナス。0 は、直した分を提案で戻したとき（次の提案まで待つ日付だけ残す） */
  kcal: number
  /** 直した日 (YYYY-MM-DD) */
  date: string
  /** 直したときに、消費カロリーにヘルスケアの値を使っていたか（切り替えたら前提が変わるので外す） */
  activeEnergy: boolean
}

export interface WeightEntry {
  id: string
  date: string // YYYY-MM-DD
  weightKg: number
  /** 未指定は手入力 */
  source?: 'manual' | 'health'
  /** 体脂肪率 (%) */
  bodyFatPct?: number
  /** ウエスト (cm) */
  waistCm?: number
}

export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack'

export interface MealEntry {
  id: string
  date: string
  type: MealType
  name: string
  kcal: number
}

export interface ExerciseEntry {
  id: string
  date: string
  name: string
  minutes: number
  kcal: number
}

/** ヘルスケアから取り込んだ1日の活動量 */
export interface DailyActivity {
  date: string
  steps?: number
  activeKcal?: number
  /** その日の朝に目覚めた睡眠の合計 (分) */
  sleepMin?: number
}

export interface HealthSettings {
  enabled: boolean
  /** その日の消費カロリーにヘルスケアのアクティブエネルギーを使う */
  useActiveEnergy: boolean
  /** アプリで記録した体重をヘルスケアにも書き込む */
  writeWeights?: boolean
  /** 許可を求めたデータ種類の版。種類を増やしたら上げて再度許可を求める */
  authVersion?: number
  lastSync?: string // ISO日時
}

/** ワンタップで記録できる食事セット (お気に入り) */
export interface MealPreset {
  id: string
  name: string
  items: { name: string; kcal: number }[]
}

/**
 * ホームのワンタップ記録の候補の好み（D-007 第4段階）。区分ごとに
 * - pinned：いつも先頭に出すもの（30日を過ぎても消えない。kcal はピン留めしたときの値）
 * - hidden：候補から外したもの（一度きりの外食など）
 */
export interface QuickPrefs {
  pinned: Partial<Record<MealType, { name: string; kcal: number }[]>>
  hidden: Partial<Record<MealType, string[]>>
}

export interface ReminderItem {
  enabled: boolean
  time: string // HH:MM
}

export interface ReminderSettings {
  weight: ReminderItem
  meal: ReminderItem
}

/** バーコードで登録した商品（自分専用の商品DB。キーはJANコード） */
export interface SavedProduct {
  code: string
  name: string
  /** 前回記録したカロリー（次回の初期値） */
  kcal: number
  servingKcal?: number
  servingLabel?: string
  kcal100g?: number
  packageG?: number
  updatedAt: string
}

# ダイエット記録

**Web版:** https://yuim.github.io/DietApp/ （main にプッシュすると GitHub Actions で自動公開）

体重・食事・運動を記録するダイエットアプリ。React + Vite のWebアプリとして動き、Capacitor で iPhone アプリにもなります。

## 機能
- 体重記録とグラフ、BMI・目標摂取カロリーの計算
- 食事・運動の記録（運動はMETsから消費カロリーを自動計算）
- iPhoneアプリ版: ヘルスケアから体重・歩数・アクティブエネルギーを自動取り込み
- 食事のセット登録（お気に入り）でワンタップ記録
- 食品検索: よく食べる料理・食品 約140品のカロリー目安を内蔵（ひらがな・カタカナどちらでも検索）
- 週の振り返り（平均体重・平均摂取カロリーの先週比、目標内の日数、よく食べたもの）と連続記録バッジ
- 体重のトレンド線（指数移動平均）と目標達成日の予測
- iPhoneアプリ版: 体重・食事の記録リマインダー（毎日の通知）
- 写真でカロリー分析: 食事を撮影すると Claude が料理ごとのカロリーを推定（確認・修正してから記録）
- バックアップ（JSON）/ 復元、CSV書き出し

データは端末内（localStorage）にのみ保存されます。

## 開発

```bash
npm install
npm run dev          # ブラウザで http://localhost:5173
```

### iPhoneアプリ

```bash
npm run build && npx cap sync ios
npx cap open ios     # Xcodeで開いて実行
```

- ヘルスケア連携はネイティブの `ios/App/App/HealthKitPlugin.swift` で実装しています。
- シミュレーターではそのまま動きます。実機でヘルスケアを使うには、有料の Apple Developer Program のチームで署名する必要があります（無料の Personal Team は HealthKit に非対応）。

### 写真でカロリー分析
- 設定画面で自分の Anthropic API キーを入力すると使えます（キーは端末の localStorage にのみ保存し、バックアップには含めません）。利用料はキーの持ち主に請求されます。
- 撮影した写真は長辺 1092px の JPEG に縮小し、`claude-opus-5-5` に直接送信します（`src/foodPhoto.ts`）。結果は JSON スキーマで構造化して受け取ります。
- 安全分類器の誤判定に備えて、サーバー側フォールバック（`fallbacks: "default"`）を有効にしています。
- 個人利用向けの構成です。他の人に配布する場合は、キーをアプリに埋め込まず中継サーバーを用意してください。

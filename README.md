# ダイエット記録

**Web版:** https://yuim.github.io/DietApp/ （main にプッシュすると GitHub Actions で自動公開）

体重・食事・運動を記録するダイエットアプリ。React + Vite のWebアプリとして動き、Capacitor で iPhone アプリにもなります。

## 機能
- 体重記録とグラフ、BMI・目標摂取カロリーの計算（体脂肪率・ウエストも任意で記録可）
- 食事・運動の記録（運動はMETsから消費カロリーを自動計算）
- iPhoneアプリ版: ヘルスケアから体重・体脂肪率・歩数・アクティブエネルギー・睡眠時間を自動取り込み
- iPhoneアプリ版: アプリで記録した体重をヘルスケアへ書き込み（設定でオン）
- 食事のセット登録（お気に入り）でワンタップ記録
- ホームからワンタップで記録：時間帯に合わせて、よく食べる食事・セット・運動を候補に出す（21時を過ぎても、夕食がまだなら夕食の候補）。候補はピン留め・外せる
- ホームのワンタップ記録に「この食事の目安」（今日の残りから、このあとの食事のふだんの量を取っておいた分）。目安を超える候補には印
- ことばでまとめて記録：「おにぎり2個とみそ汁」と打つか、スマホのキーボードの音声入力で話すと、料理ごとのカロリーに分けて1タップで記録（端末内で計算し、外へは送らない）
- ホームで連続記録の「今日はまだ」と、次にやること（記録していないもの）が分かる
- 食品検索: よく食べる料理・食品 約145品のカロリー目安を内蔵（ひらがな・カタカナどちらでも検索）
- 連続記録が昨日だけ途切れたら、ホームから昨日の食事を記録して戻せる。何日も空いたときは「おかえりなさい」と最後の記録日
- 続き具合（この5週間の記録が帯でつながる表示、直近30日の記録日数、いちばん長い連続、抜けやすい曜日）
- 週の振り返り（平均体重・平均摂取カロリーの先週比、目標内の日数、平均睡眠、よく食べたもの）と連続記録バッジ
- 振り返りから「次の一手」を1つ提案（根拠の数字つき）。翌週は、先週の一手ができたかを数字で振り返る
- 体重のトレンド線（指数移動平均）と目標達成日の予測
- 目標体重に届いたら、体重を保つ目標カロリーへの切り替えを案内（押したときだけ変わる）
- iPhoneアプリ版: 体重・食事の記録リマインダー（その日もう記録していれば鳴らない）
- バーコード読み取り: 商品のバーコード（JAN）を撮影すると、自分の登録商品 → Open Food Facts の順で照合（見つからない商品は手入力で登録し、次回からすぐ記録）
- 写真でカロリー分析: 食事を撮影すると Claude が料理ごとのカロリーを推定（確認・修正してから記録）
- 今日の記録・週の振り返りを LINE で共有（体重を含めるかは選べる。文面はコピーも可）
- バックアップ（JSON）/ 復元、CSV書き出し

データは端末内（localStorage）にのみ保存されます。

## 開発

```bash
npm install
npm run dev          # ブラウザで http://localhost:5173
npm test             # 単体テスト (Vitest)
npm run test:e2e     # E2E テスト (Playwright、本番ビルドで実行)
npm run typecheck
```

- CI は UTC で動きます。手元でも `TZ=UTC npm run test:e2e` で確かめてください（時刻で変わる画面は、テストで時刻を `+09:00` 付きで固定します）。
- ペルソナ5人（[docs/personas.md](docs/personas.md)）の通しシナリオは、`npm run dev -- --port 5173 --strictPort` を起動してから `node scripts/persona-walkthrough.mjs` で流せます（外部への通信は止め、タップ数と ○/× を出します）。
- 改善のバックログは [docs/backlog.md](docs/backlog.md)、毎日の改善の記録は [docs/improvement-log.md](docs/improvement-log.md) にあります。

## テストとセキュリティ

| 仕組み | 内容 |
| --- | --- |
| CI（`.github/workflows/ci.yml`） | 型チェック・単体テスト・`npm audit`（high 以上で失敗）・`npm audit signatures`・E2E。すべて通ったときだけ GitHub Pages に公開 |
| SAST | CodeQL（`security-extended`、TypeScript と GitHub Actions ワークフロー）を push / PR / 毎週実行 |
| DAST | OWASP ZAP baseline を CI（本番ビルド）と、公開サイトに毎週実行。除外ルールと理由は `.zap/rules.tsv` |
| 依存関係 | Dependabot（npm / GitHub Actions を毎週。公開7日未満の版は待つ）、PR では dependency-review でも確認 |
| サプライチェーン | Actions はコミット SHA で固定、ワークフローの権限は最小限、checkout は認証情報を残さない |
| アプリ | 本番ビルドに CSP（通信先は Claude API と Open Food Facts のみ）と `no-referrer` を付与。バックアップ復元時は型と範囲を検証し、CSV は数式インジェクション対策済み |

脆弱性の報告方法は [SECURITY.md](SECURITY.md) を参照してください。

### iPhoneアプリ

```bash
npm run build && npx cap sync ios
npx cap open ios     # Xcodeで開いて実行
```

- ヘルスケア連携はネイティブの `ios/App/App/HealthKitPlugin.swift` で実装しています。
- シミュレーターではそのまま動きます。実機でヘルスケアを使うには、有料の Apple Developer Program のチームで署名する必要があります（無料の Personal Team は HealthKit に非対応）。

### バーコード読み取り
- 写真からの読み取りは端末内で行います（`@zxing/library`、`src/barcode.ts`）。番号の手入力でも検索できます。
- 登録済みの商品は端末内（localStorage、バックアップに含む）で照合し、見つからない場合だけバーコード番号を [Open Food Facts](https://world.openfoodfacts.org/) の API に送信します。

### 写真でカロリー分析
- 設定画面で自分の Anthropic API キーを入力すると使えます（キーは端末の localStorage にのみ保存し、バックアップには含めません）。利用料はキーの持ち主に請求されます。
- 撮影した写真は長辺 1092px の JPEG に縮小し、`claude-opus-5-5` に直接送信します（`src/foodPhoto.ts`）。結果は JSON スキーマで構造化して受け取ります。
- 安全分類器の誤判定に備えて、サーバー側フォールバック（`fallbacks: "default"`）を有効にしています。
- 個人利用向けの構成です。他の人に配布する場合は、キーをアプリに埋め込まず中継サーバーを用意してください。

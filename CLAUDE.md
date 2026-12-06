# DietApp

React 19 + Vite + TypeScript のダイエット記録アプリ。Capacitor で iOS アプリにもなる。データは端末内（localStorage）のみ。機能一覧・セキュリティの仕組みは README.md を参照（必要なときだけ読む）。

## コマンド
- `npm run dev` … http://localhost:5173（Browser プレビューは `.claude/launch.json` の `dev`）
- `npm test`（Vitest）/ `npm run typecheck` / `npm run test:e2e`（Playwright、本番ビルド）
- iOS: `npm run build && npx cap sync ios` → シミュレーターで確認

## 構成
- `src/*.ts` … ロジック（calc, storage, health, barcode, foodPhoto, review, share など）。テストは `src/__tests__/`
- `src/components/` … 画面。`src/App.tsx` が入口
- `ios/App/App/HealthKitPlugin.swift` … ヘルスケア連携（ネイティブ）
- `.github/workflows/` … CI（型・単体・audit・E2E → Pages 公開）、CodeQL、ZAP

## ルール
- リポジトリは公開（YuiM/DietApp）。push は公開と同じ。秘密情報・個人情報をコミットしない
- main はブランチ保護済み（PR 必須・CI/CodeQL/DAST 合格必須）。作業前にブランチを切り、PR で反映。push・PR 作成は確認なしで行い、マージはユーザーが「マージ」と言ったときだけ
- 作業フォルダーは他のセッションと共有することがある。`git add` はファイル名を指定する
- 実機の HealthKit は有料 Apple Developer チームでの署名が必要
- 返答は日本語で

## 進め方（トークン節約）
- 変更前に `npm run typecheck && npm test` が通ることを前提に、終わったら同じコマンドで確認
- 広い調査は Explore サブエージェントに任せ、結論だけ受け取る
- 1つの機能・修正ごとにセッションを分ける

## 改善サイクル
- ユーザーが「Go」と言ったら `.claude/skills/improve-cycle` スキルを実行（ペルソナ → セキュリティ → CI/CD → シミュレーター → 改善 → `docs/improvement-log.md` に記録）

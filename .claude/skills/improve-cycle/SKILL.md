---
name: improve-cycle
description: DietApp の改善サイクル（ペルソナ5名 → SAST/DAST/Dependabot/セキュリティ → CI/CD → iOS シミュレーター検証 → 改善実装 → 記録）を1回まわす。ユーザーが「Go」「ゴー」「改善サイクル」と言ったら使う。
---

# 改善サイクル（Go）

目的：1回の実行で「見つける → 直す → 記録する」を小さく1周させる。**トークン節約が最優先**。

> 毎日の改善（定期実行・「Go」）では、ブランチ名・直す量・PR・マージ・報告は共通スキル `daily-improve`（`/Users/yuichiromori/GitApp/.claude/skills/daily-improve/`）の決まりを優先する。このスキルは「テストのやり方」（手順 1〜4）として使う。`daily/`（毎日）と `weekly/`（土曜の週の振り返り）の PR は CI がすべて合格したら確認なしでマージする

## 節約ルール（全ステップ共通）
- README・ソース全体を読まない。必要な箇所だけ `grep` / `sed -n` で読む
- 前回の結果は `docs/improvement-log.md` の**最新エントリだけ**読む（`sed -n '1,40p'`）
- ペルソナは `docs/personas.md` を再利用。無いときだけ作る
- `gh` の出力は `--json ... -q` / `--jq` で必要な列だけにする。ログ全文は取らない
- スクリーンショットは `scale` 0.5 以下、1シナリオ1〜2枚まで
- 直す量は共通スキルに従う（その日の目玉1つ＋小さな修正、「高」は全部）。残りはバックログとログの「次回候補」に1行ずつ
- サブエージェントは使わない（ユーザーが頼んだときと、共通スキルの決まり＝マージ前の確認役・土曜の「集める」は除く）

## 手順

### 0. 準備
- `git status -sb` がクリーンで `main` が最新か確認。作業ブランチは共通スキルの決まり（`daily/YYYYMMDD-HH`、土曜は `weekly/YYYYMMDD`）
- `docs/improvement-log.md` があれば最新エントリを読み、「次回候補」を今回の候補に加える

### 1. ペルソナ（5名）
- `docs/personas.md` があればそれを使う
- 無ければ `grep -n '^#' README.md` で機能の見出しだけ拾い、5名を作る。各ペルソナは5行以内：
  名前・年齢/状況、目的、よく使う機能、つまずきやすい点、**シミュレーターでの検証シナリオ1本**（3〜5操作）
- 偏らないように：初心者／継続中の中級者／ヘルスケア連携重視／食事記録中心（バーコード・写真）／アクセシビリティ配慮が必要な人

### 2. セキュリティ（SAST・DAST・Dependabot・依存関係）
次をまとめて取り、問題があるものだけ一覧にする：
```bash
gh api repos/YuiM/DietApp/code-scanning/alerts --jq '[.[]|select(.state=="open")|{n:.number,r:.rule.id,s:.rule.security_severity_level,f:.most_recent_instance.location.path}]'
gh api repos/YuiM/DietApp/dependabot/alerts --jq '[.[]|select(.state=="open")|{n:.number,p:.dependency.package.name,s:.security_advisory.severity}]'
gh pr list --author app/dependabot --json number,title,statusCheckRollup --jq '.[]|{number,title,ok:([.statusCheckRollup[]?.conclusion]|all(.=="SUCCESS" or .=="SKIPPED" or .=="NEUTRAL"))}'
gh run list --workflow dast-production.yml --limit 1 --json conclusion,createdAt
npm audit --omit=dev --audit-level=low 2>&1 | tail -5
npm audit --audit-level=high 2>&1 | tail -5   # CI と同じ条件（開発用の依存も含む）。落ちたら push の前に直す（2026-12-23 plist）
```
- DAST が失敗していれば、その run の ZAP の警告名だけ取る（`gh run view <id> --log-failed | grep -E 'WARN|FAIL' | head -20`）
- Dependabot PR：CI 合格のものは共通スキルの決まりでマージする（2026-12-19 ユーザー決定）。メジャー更新が個別 PR に分かれる問題が続くなら `.github/dependabot.yml` の groups を見直す
- 観点チェック（差分があったときだけ詳しく見る）：CSP（`index.html`）、localStorage に機微情報を置いていないか、`@anthropic-ai/sdk` の API キーがバンドルに入らないか（`grep -rE "sk-ant-(api|admin)[0-9]{2}-" dist/ src/`。`sk-ant-...` は入力欄の例文なので無視）、`Info.plist` の権限説明文

### 3. CI/CD
`.github/workflows/*.yml` を前回から変更があったときだけ読む（`git log -1 --format=%cs -- .github/workflows`）。確認観点：
- action は SHA 固定か／`permissions` は最小か／`pull_request_target` を使っていないか
- 直近の main の run が全部成功か：`gh run list --branch main --limit 6 --json name,conclusion`
- 改善案（例：iOS ビルドの CI 化、キャッシュ、所要時間）は**提案だけ**。ワークフローを変えるときはユーザー確認

### 4. シミュレーター検証
1. `npm run build && npx cap sync ios`
2. iOS Simulator の `attach`（ユーザーが見る前提なら先に）→ `build` ツールで `ios/App/App.xcodeproj`（scheme `App`）をビルド → `launch`（bundle id `com.yuim.dietapp`）
3. ペルソナごとのシナリオを1本ずつ実行。各シナリオで **問題が出た画面だけ** スクリーンショット。合否を1行で記録
   - simulator ツールは日本語を入力できない（ASCII のみ）。文字入力が要る操作は E2E（`e2e/`）で確認し、シミュレーターはネイティブ固有の確認（起動・権限ダイアログ・カメラ/写真ピッカー・セーフエリア・キーボード表示）に絞る
   - タップはキーボードの開閉アニメーションが終わってから（直後はタップ位置がずれる）
4. Web 側は `TZ=UTC npm run test:e2e` で代用確認（CI は UTC。時刻で変わる画面は E2E で `+09:00` 付きの時刻に固定する。2026-12-10 に CI で初めて落ちた）
5. **無人の回**（シミュレーターが起動していない・操作ツールが使えない）：シミュレーターは起動・操作せず「未検証」と記録する。代わりに dev サーバー（5173。`preview_start` が断られたら Bash のバックグラウンドで `npm run dev -- --port 5173 --strictPort`、終わったら止める）を立てて `node scripts/persona-walkthrough.mjs` で5人の通しを Web 版で流す（タップ数・文字200%のはみ出し・44px 未満のボタンも出る）。ネイティブ固有の確認は有人の「シミュレーターで確認」のリストに回す
   - ホームなどに新しい見せ方を足した目玉は、`persona-walkthrough.mjs` の関係するペルソナにも確かめる1行を足す（通しが古いままだと 5/5 ○ が新機能を見ていない。2026-12-19 の振り返りで P2 に連続記録・目安を足した）
- HealthKit の実データは Personal Team では検証不可。そこは「未検証」と明記してスキップ

### 5. 改善（上位3件まで）
- 優先度：セキュリティ（高・中） > シミュレーターで再現した不具合 > ペルソナのつまずき > CI 改善
- 1件ずつ：修正 → `npm run typecheck && npm test`（UI 変更は `TZ=UTC npm run test:e2e` も）→ 必要ならシミュレーターで該当シナリオだけ再確認
- 修正にはテストを足す（`src/__tests__/` または `e2e/`）
- コミットはファイル名を指定して `git add`
- **PR の前に自分で見る4つ**（2026-12-26。今週の確認役の指摘と CI の失敗は、ほとんどがこのどれかだった）：
  1. 文や量を読み取る機能（`spokenLog.ts`・`spokenMeals.ts`・`foods.ts`。食品を1つ足すだけのときも）：下の「読み取りの規則を変えるとき」の順に行う
  2. 開いたまま日付が変わる・21時をまたぐ（「記録済み」「取り消す」が前の日のまま残らないか）
  3. 記録したあとに行が消える・増えると、下のボタンが指の下に来て二度押しになる（行は残すか、押せない間を作る）
  4. 文字150%・200%・幅360px で5画面。字幅の広いフォント（CI の Linux）を見込み、E2E は字間を広げて測る

#### 読み取りの規則を変えるとき（2027-01-02）
先週の確認役の指摘25件の多くは「規則を広げた副作用」。#48 では3万通りを比べても重大2件を見逃した。比較が「言った値になったか」だけを見て、**変わってはいけない文が変わったこと**を見ていなかったため。

1. **コードを書く前に、変わってよい文の形を表にする**（PR の本文にも載せる）。1行に「文の形／例／前の結果／後の結果／その値がその料理・その食事の分と言い切れる理由」。理由が書けない形は入れない。例：〔最初の食事が「食品1品＋すぐ後ろの合計」で、後ろに別の食事が続く〕「昼はラーメン合計900kcal、夜は…」480 → 900・注意あり
2. **変わってはいけない隣の形も10個以上書く**：区切りをはさむ（「ラーメン、合計…」）、1日や2食の合計（「今日は合計」「合わせて」「3食合計」）、2品以上、値を言った料理がある、2つ目からの食事、後ろに料理が続く（と・も・空白・なし）、表にない料理（「さつまいも」のように助詞と同じ字を含む名前）、前に量やカロリーが付く
3. **main と総当たりで比べ、表にない変化は1件でも不合格**。全食品のよみ＋表にない料理 × 単位（「2個の〇〇」「〇〇2個」）× つなぎの言葉 × 2の形を、記録（履歴）あり・なしで。比べるのは品数・名前・食事・値・注意の全部。変わった文を1の表の形に自動で分け、どれにも当たらないものを一覧に出す。「言った値になった」「注意が出ている」は合格の理由にしない
   - 形の判定は、直したコードの関数を使わず別に書く（同じ関数だと同じ間違いを見逃す）
   - 違いが0件のときは、変わるはずの例が入力に入っているかを先に見る
   - 数万通りまで（長いと Mac のスリープで止まる）。単体テストに残すのは手元で1秒以内の分
4. 不合格が出たら、例外を足すのではなく、1の形を**狭める**。読めなくなった文は、止める・知らせる側に倒してバックログへ。確認役の指摘を直すときも1からやり直す
5. 台本にない言い方（「だけ」「2、3個」「朝は…昼は…」など）を30個以上流し、「注意なしで違う数字が出ないか」「前の料理が消えないか」を見る

### 6. 記録
`docs/improvement-log.md` の**先頭**に追記（20行以内）：
```
## YYYY-MM-DD
- セキュリティ: SAST n件 / DAST 合否 / Dependabot PR n件・alert n件 / audit
- CI/CD: 直近 run の状態、提案
- シミュレーター: ペルソナ別 ○/× （× は1行で理由）
- 対応: 直したもの（コミット短縮ハッシュ）
- 次回候補: 残りを1行ずつ
```

### 7. 報告
確認なしで push → PR 作成（下書きにしない）まで行う。GitHub の自動マージ（auto-merge）は使わない。
- `daily/`・`weekly/` の PR：CI がすべて合格したら、最新コミットの SHA を確かめて `gh pr merge <番号> --merge --delete-branch --match-head-commit <SHA>`（共通スキルの「4. CI を待ってマージ」）。結果は `daily-reports/` に記録する
- それ以外の PR：ユーザーが「マージ」と言ったときだけマージする。ユーザーには「対応したこと／未対応・次回候補／ユーザーの判断が要るもの」と PR の URL を短く伝える

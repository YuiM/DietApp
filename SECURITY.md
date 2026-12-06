# セキュリティポリシー

## 脆弱性の報告

脆弱性を見つけた場合は、公開の Issue ではなく GitHub の
[Private vulnerability reporting](https://github.com/YuiM/DietApp/security/advisories/new)
から非公開で報告してください。

## 対象

- `main` ブランチと、GitHub Pages で公開しているサイト（https://yuim.github.io/DietApp/）
- iOS アプリ（`ios/`）

## データの扱い

- 記録データはすべて端末内（localStorage）にだけ保存し、サーバーには送りません。
- Anthropic API キーは端末内にのみ保存し、バックアップには含めません。
- 外部に送信するのは、写真分析時の写真（Claude API）と、バーコード検索時のバーコード番号（Open Food Facts）だけです。

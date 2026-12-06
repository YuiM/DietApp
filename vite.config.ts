import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/**
 * 本番ビルドにだけ Content-Security-Policy を入れる
 * （開発サーバーは HMR のためにインラインスクリプトを使うので対象外）。
 * 通信先は Claude API（写真分析）と Open Food Facts（バーコード検索）だけに限る。
 */
const csp = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  "connect-src 'self' https://api.anthropic.com https://world.openfoodfacts.org",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ')

function securityHeaders(): Plugin {
  return {
    name: 'security-meta',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: csp }, injectTo: 'head-prepend' },
      { tag: 'meta', attrs: { name: 'referrer', content: 'no-referrer' }, injectTo: 'head-prepend' },
    ],
  }
}

export default defineConfig({
  plugins: [react(), securityHeaders()],
  // 相対パスで出力して、GitHub Pages（/DietApp/）と iOS アプリの両方で動くようにする
  base: './',
  build: {
    // Vite 8 で既定が Safari 16.4 に上がったが、iOS アプリは iOS 16.0 から対応しているので
    // Vite 7 と同じ出力先（baseline-widely-available 相当）に固定する
    target: ['chrome107', 'edge107', 'firefox104', 'safari16'],
  },
  test: {
    include: ['src/**/*.test.ts'],
  },
})

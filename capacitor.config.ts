import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.yuim.dietapp',
  appName: 'ダイエット記録',
  webDir: 'dist',
  ios: {
    // 読み込み中に白い画面が見えないよう、アプリの背景色（--bg）に合わせる
    backgroundColor: '#f4f6f5',
  },
  plugins: {
    Keyboard: {
      // キーボード表示時にページをずらさず WebView を縮める（見出しがステータスバーの下に潜るのを防ぐ）
      resize: 'native',
    },
  },
};

export default config;

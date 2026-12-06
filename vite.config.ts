import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // 相対パスで出力して、GitHub Pages（/DietApp/）と iOS アプリの両方で動くようにする
  base: './',
})

import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { readFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

export default defineConfig({
  // 相对路径，方便以后放到 GitHub Pages 的子目录
  base: './',
  // 版本号只在 package.json 里改一处
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'TTDairy',
        short_name: 'TTDairy',
        description: '日程、待办、作息和感想',
        lang: 'zh-CN',
        theme_color: '#ffffff',
        background_color: '#ffffff',
        display: 'standalone',
        start_url: '.',
        scope: '.',
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // 只缓存拉丁字符的字体，中文用系统字体
        globIgnores: ['**/*cyrillic*', '**/*greek*', '**/*vietnamese*'],
        // 分享页和安装包下载不能被离线缓存“兜底”成首页
        navigateFallbackDenylist: [/\/share\//, /\/download\//],
      },
    }),
  ],
  // 手机自带浏览器内核可能偏旧，语法往下转一些
  build: { target: 'es2020' },
  server: { port: 5180, host: true },
})

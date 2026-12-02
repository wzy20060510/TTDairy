import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { readFileSync } from 'node:fs'
import { NATIVE_REQUIRED, RELEASES, SITE, type UpdateInfo } from './src/lib/changelog'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

/** 生成网站上的 updates.json：App 靠它知道有没有新版本、看公告、下热更新包 */
function updatesJson(): Plugin {
  const make = () => {
    // jsDelivr 从仓库的某次提交里取安装包，国内比 GitHub Pages 快很多（实测 200–350 KB/s 对 16 KB/s）
    const sha = process.env.GITHUB_SHA
    const repo = 'wzy20060510/TTDairy'
    const apk = [
      ...(sha
        ? [
            `https://testingcf.jsdelivr.net/gh/${repo}@${sha}/downloads/TTDairy.apk`,
            `https://gcore.jsdelivr.net/gh/${repo}@${sha}/downloads/TTDairy.apk`,
          ]
        : []),
      SITE + 'download/TTDairy.apk',
    ]
    const info: UpdateInfo = { version: pkg.version, native: NATIVE_REQUIRED, bundle: 'bundle.zip', apk, releases: RELEASES }
    return JSON.stringify(info, null, 2) + '\n'
  }
  return {
    name: 'ttd-updates-json',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'updates.json', source: make() })
    },
    // 开发模式下也能读到，方便测试
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith('/updates.json')) return next()
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.end(make())
      })
    },
  }
}

export default defineConfig({
  // 相对路径，方便以后放到 GitHub Pages 的子目录
  base: './',
  // 版本号只在 package.json 里改一处
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [
    react(),
    updatesJson(),
    VitePWA({
      // 新的 Service Worker 下好后自己接管（0.2.2 及以前的页面只认这种方式，见 devlog P31）；
      // 页面什么时候刷新由 src/lib/updates.ts 的 onNeedReload 决定，不会正写着东西就被刷掉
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
        navigateFallbackDenylist: [/\/share\//, /\/download\//, /updates\.json$/, /bundle\.zip$/],
      },
    }),
  ],
  // 手机自带浏览器内核可能偏旧，语法往下转一些
  build: { target: 'es2020' },
  server: { port: 5180, host: true },
})

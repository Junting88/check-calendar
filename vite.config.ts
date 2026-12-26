import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { APP_VERSION } from './src/version';

/**
 * 僅在正式版建置注入嚴格 Content-Security-Policy (CSP)：
 * - 封鎖任何不明第三方腳本注入
 * - 限制所有網路傳輸僅能連向 Google 官方 API（防資料被惡意外傳）
 */
function injectStrictProductionCsp(): Plugin {
  const csp = [
    "default-src 'self'",
    "script-src 'self' https://accounts.google.com/gsi/client",
    "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
    "img-src 'self' data: blob: https://*.googleusercontent.com",
    "font-src 'self' data:",
    "connect-src 'self' https://generativelanguage.googleapis.com https://sheets.googleapis.com https://www.googleapis.com https://*.googleusercontent.com https://oauth2.googleapis.com https://accounts.google.com",
    "frame-src https://accounts.google.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'"
  ].join('; ');

  return {
    name: 'inject-strict-production-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        '<meta charset="UTF-8" />',
        `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`
      );
    }
  };
}

/**
 * 每次建置自動產出 dist/version.json，供手機端免進後台即自動比對線上版本是否更新！
 */
function emitVersionManifestPlugin(): Plugin {
  return {
    name: 'emit-version-manifest',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify(
          {
            version: APP_VERSION,
            builtAt: new Date().toISOString()
          },
          null,
          2
        )
      });
    }
  };
}

export default defineConfig(({ mode }) => {
  const base = mode === 'production' ? '/check-calendar/' : '/';

  return {
    base,
    plugins: [
      react(),
      tailwindcss(),
      injectStrictProductionCsp(),
      emitVersionManifestPlugin(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg'],
        workbox: {
          skipWaiting: true,
          clientsClaim: true,
          cleanupOutdatedCaches: true,
          // version.json 永遠直連線上，不快取，確保版本偵測 100% 即時準確
          navigateFallbackDenylist: [/version\.json$/]
        },
        manifest: {
          name: '票曆 CheckCalendar — 支票日曆管理系統',
          short_name: '票曆',
          description: '拍照辨識、日曆總覽、應收應付管理、甲存批次匯款與 Google 雲端同步的個人支票管理系統',
          theme_color: '#1e3a5f',
          background_color: '#f6f7f9',
          display: 'standalone',
          orientation: 'portrait',
          start_url: base,
          scope: base,
          icons: [
            {
              src: 'icon.svg',
              sizes: 'any',
              type: 'image/svg+xml',
              purpose: 'any maskable'
            }
          ]
        }
      })
    ]
  };
});

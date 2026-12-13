import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

const API_TARGET = process.env.VITE_API_PROXY_TARGET ?? 'http://localhost:8787';
/** Where the app is hosted: `/` (dev, Heroku) or a sub-path such as `/7-GS/` (GitHub Pages). */
const BASE = normalizeBase(process.env.VITE_BASE ?? '/');

function normalizeBase(base: string): string {
  return `/${base.replace(/^\/+|\/+$/g, '')}/`.replace(/^\/\/$/, '/');
}

export default defineConfig({
  base: BASE,
  plugins: [
    react(),
    VitePWA({
      // 'prompt': a new version waits until the user taps Reload (UpdateBar), instead of
      // only taking over on some later full reload.
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        id: BASE,
        name: '7-Game Series',
        short_name: '7GS',
        description: 'Every week is a best-of-7 playoff series. Win the day by finishing your lineup.',
        theme_color: '#123d2a',
        background_color: '#0c1f16',
        display: 'standalone',
        orientation: 'portrait',
        start_url: BASE,
        scope: BASE,
        categories: ['productivity', 'lifestyle', 'health'],
        icons: [
          { src: `${BASE}icons/icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: `${BASE}icons/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: `${BASE}icons/icon-maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Reminders: push and notification-click handlers (public/push-sw.js).
        importScripts: ['push-sw.js'],
        // App shell: everything the build emits (the plugin adds the manifest itself),
        // plus the Latin font subsets.
        globPatterns: [
          '**/*.{js,css,html,svg,png}',
          '**/*-latin-wght-normal-*.woff2',
          '**/*-latin-ext-wght-normal-*.woff2',
        ],
        // The admin Query page and its editor load when opened, so players never download them.
        globIgnores: ['**/Query-*.js'],
        navigateFallback: `${BASE}index.html`,
        navigateFallbackDenylist: [/^\/v1\//],
        runtimeCaching: [
          {
            // DATA_MODEL §9: the day's game, the series and the roster stay readable offline.
            // The saved copy answers only when the network fails, never because it's slow:
            // the app treats whatever comes back as current, so a timeout fallback showed
            // an old series (e.g. before a Scorer's review) until the next refetch.
            urlPattern: ({ url, request }) =>
              request.method === 'GET' &&
              url.origin === self.location.origin &&
              /^\/v1\/(?:today|series\/current|tasks|starters)$/.test(url.pathname),
            handler: 'NetworkFirst',
            options: {
              cacheName: '7gs-api',
              expiration: { maxEntries: 16, maxAgeSeconds: 7 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: ({ request }) => request.destination === 'font',
            handler: 'CacheFirst',
            options: {
              cacheName: '7gs-fonts',
              expiration: { maxEntries: 24, maxAgeSeconds: 365 * 24 * 60 * 60 },
            },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  build: {
    rolldownOptions: {
      output: {
        // Long-lived vendor chunks cache across app releases.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom|cookie)[\\/]/ },
            { name: 'query', test: /node_modules[\\/]@tanstack[\\/]/ },
            { name: 'zod', test: /node_modules[\\/]zod[\\/]/ },
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: { '/v1': { target: API_TARGET, changeOrigin: true } },
  },
  preview: {
    port: 4173,
    proxy: { '/v1': { target: API_TARGET, changeOrigin: true } },
  },
  test: {
    environment: 'happy-dom',
    setupFiles: ['./test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'test/**/*.test.{ts,tsx}'],
    css: false,
    restoreMocks: true,
  },
});

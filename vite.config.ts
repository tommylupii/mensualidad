import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const csp: Plugin = {
  name: 'csp',
  apply: 'build',
  transformIndexHtml: () => [{
    tag: 'meta',
    injectTo: 'head-prepend',
    attrs: {
      'http-equiv': 'Content-Security-Policy',
      content: "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' https://api.mercadopago.com; object-src 'none'; base-uri 'none'",
    },
  }],
};

export default defineConfig({
  base: '/mensualidad/',
  build: { outDir: 'docs', emptyOutDir: true },
  plugins: [
    csp,
    VitePWA({
      registerType: 'autoUpdate',
      workbox: { globPatterns: ['**/*.{js,css,html,wasm,png}'] },
      manifest: {
        name: 'Mensualidad',
        short_name: 'Mensualidad',
        lang: 'es-AR',
        display: 'standalone',
        background_color: '#0a0a12',
        theme_color: '#0a0a12',
        icons: [
          { src: 'icono-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icono-512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
    }),
  ],
});

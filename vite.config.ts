import { defineConfig } from 'vite'

// No code, style, font or picture from any other site may load. Data may come from intervals.icu, and from two map services once the rider
// has allowed real terrain. Added to the built page only, since the
// development server needs looser rules.
const policy = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; media-src 'self'; connect-src 'self' https://intervals.icu https://tiles.openfreemap.org https://s3.amazonaws.com/elevation-tiles-prod/; worker-src 'self'; base-uri 'none'; form-action 'none'"
export default defineConfig({
  base: './',
  build: { rollupOptions: { input: ['index.html', 'privacy.html'] } },
  plugins: [{ name: 'content-policy', apply: 'build', transformIndexHtml: { order: 'post', handler: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' }] } }],
})

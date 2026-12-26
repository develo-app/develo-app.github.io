import { defineConfig } from 'vite'
import { COUNTER, NEWS } from './src/connect/services.ts'

// No code, style, font or picture from any other site may load. Data may come from intervals.icu, and from map services once the rider
// has allowed real terrain or posters. Added to the built page only, since the
// development server needs looser rules.
const policy = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; media-src 'self'; connect-src 'self' https://intervals.icu https://tiles.openfreemap.org https://s3.amazonaws.com/elevation-tiles-prod/ https://elevation.nationalmap.gov https://tiles.mapterhorn.com" + (COUNTER ? ` https://${COUNTER}.goatcounter.com/count` : '') + "; worker-src 'self'; base-uri 'none'; form-action " + (NEWS ? 'https://buttondown.com/api/emails/embed-subscribe/' : "'none'")
/** The privacy page says what is true for this build. Its parts for the two services stand between marks with their names. */
const parts = (html: string) => html.replace(/<!--if (COUNTER|NEWS)-->([\s\S]*?)(?:<!--else-->([\s\S]*?))?<!--end-->/g, (_, name: string, yes: string, no = '') => (name === 'COUNTER' ? COUNTER : NEWS) ? yes : no)
export default defineConfig({
  base: './',
  build: { rollupOptions: { input: ['index.html', 'privacy.html'] } },
  plugins: [{ name: 'services', transformIndexHtml: { order: 'pre', handler: parts } }, { name: 'content-policy', apply: 'build', transformIndexHtml: { order: 'post', handler: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' }] } }],
})

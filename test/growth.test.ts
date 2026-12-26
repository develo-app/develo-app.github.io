import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { COUNTER, NEWS } from '../src/connect/services.ts'
import { addressFor } from '../src/ui/count.ts'
import { HEADLINE } from '../src/ui/share.ts'

const visit = { host: 'develo-app.github.io', private: false, off: false }, o = { code: 'x', visit }
test('a visit sends the name of the page and nothing else about the rider', () => {
  const q = (a: string | null) => Object.fromEntries(new URL(a!).searchParams); assert.deepEqual(q(addressFor({ page: 'plan', own: true }, o)), { p: '/plan/own rides' }); assert.deepEqual(q(addressFor({ page: 'climb', own: false }, o)), { p: '/climb' }); assert.deepEqual(q(addressFor({ step: 'connected' }, o)), { p: 'connected', e: 'true' })
  for (const page of ['ride/i123', 'i127-22', '', 'constructor']) assert.equal(addressFor({ page, own: true }, o), null, page)
  assert.deepEqual(q(addressFor({ page: 'welcome', own: false }, { ...o, from: 'https://forum.example/t/secret-topic?user=ann', search: '?ref=forum&code=abc', screen: '1280,800,1' })), { p: '/welcome', r: 'https://forum.example', q: 'ref=forum', s: '1280,800,1' }); assert.deepEqual(q(addressFor({ page: 'welcome', own: false }, { ...o, search: '?code=secret&state=x&ref=a%20b' })), { p: '/welcome' })
})
test('nothing is sent without a code, on another address, or when the visitor does not want it', () => {
  const p = { page: 'now', own: true }; assert.equal(addressFor(p, { ...o, code: '' }), null); assert.equal(addressFor(p, { ...o, code: 'a.evil.com/' }), null); assert.equal(addressFor(p, { ...o, visit: { ...visit, host: 'localhost:5173' } }), null); assert.equal(addressFor(p, { ...o, visit: { ...visit, private: true } }), null); assert.equal(addressFor(p, { ...o, visit: { ...visit, off: true } }), null)
})
test('the names of the services fit an address, the headline is the same everywhere, and the privacy page has a part for each service', () => {
  assert.match(COUNTER, /^[a-z0-9-]*$/); assert.match(NEWS, /^[\w-]*$/); const page = readFileSync('index.html', 'utf8'), privacy = readFileSync('privacy.html', 'utf8'); assert.equal(page.split(HEADLINE).length - 1, 2)
  assert.equal(privacy.match(/<!--if (COUNTER|NEWS)-->/g)?.length, 3); assert.equal(privacy.match(/<!--end-->/g)?.length, 3)
})
test('the text of a post about a picture names no place, time, power or heart rate', () => {
  for (const file of ['climb-picture', 'fitness-picture']) { const post = /post: '([^']+)'/.exec(readFileSync(`src/ui/${file}.ts`, 'utf8'))?.[1]; assert.ok(post, file); assert.doesNotMatch(post, /\d (?:W|bpm|%)|\$\{/) }
})

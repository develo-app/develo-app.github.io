// Signing in to a made-up intervals.icu.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { canConnect, finishSignIn, SIGN_IN_WHY, startSignIn, takeAnswer } from '../src/connect/sign-in.ts'
import type { Connection } from '../src/store/rides.ts'

const TOKEN = 'secret-token-1', good = { token_type: 'Bearer', access_token: TOKEN, scope: 'ACTIVITY:READ', athlete: { id: 'i55', name: 'Ann Example' } }
function tab(address = 'https://develo-app.github.io/#/settings') {
  const kept = new Map<string, string>(), shown: string[] = [], at = new URL(address)
  const page = {
    location: { origin: at.origin, pathname: at.pathname, search: at.search, hash: at.hash }, history: { replaceState: (_: unknown, __: string, to?: string | URL | null) => { shown.push(String(to)) } },
    session: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v) }, removeItem: (k: string) => { kept.delete(k) } },
  }
  return { page, kept, shown }
}
function server(answer: (n: number) => Response | Error = () => Response.json(good)) {
  const asked: { method: string; address: string; body: URLSearchParams; headers: Headers }[] = []
  return { asked, fetch: async (address: string, how: RequestInit) => {
    asked.push({ method: how.method ?? 'GET', address, body: how.body as URLSearchParams, headers: new Headers(how.headers) })
    if (address.endsWith('/disconnect-app')) return new Response(null, { status: 200 })
    const a = answer(asked.length); if (a instanceof Error) throw a; return a
  } }
}
const keeper = (result: object = { ok: true }) => { const got: Connection[] = []; return { got, connect: async (c: Connection) => { got.push(c); return result as { ok: true; value: undefined } } } }
const started = async (t: ReturnType<typeof tab>, clientId = '123') => { const s = await startSignIn({ clientId, page: t.page }); assert.ok(s.ok); return new URL(s.address) }

test('without a client number nothing can be started or finished', async () => {
  assert.equal(canConnect(''), false)
  assert.deepEqual(await startSignIn({ clientId: '', page: tab().page }), { ok: false, why: 'notReady' })
  const s = server(), r = await finishSignIn({ code: 'c', state: 's', error: '' }, keeper(), { clientId: '', fetch: s.fetch, page: tab().page })
  assert.ok(!r.ok && r.why === 'notReady'); assert.equal(s.asked.length, 0)
})

test('the rider is sent out with a hash, and the code is exchanged for a token once', async () => {
  const t = tab(), to = await started(t), q = to.searchParams, s = server(), k = keeper()
  assert.equal(to.origin + to.pathname, 'https://intervals.icu/oauth/authorize')
  assert.deepEqual([q.get('scope'), q.get('redirect_uri'), q.get('code_challenge_method'), q.get('client_id')], ['ACTIVITY:READ', 'https://develo-app.github.io/', 'S256', '123'])
  const { verifier } = JSON.parse([...t.kept.values()][0]!); assert.match(verifier, /^[\w-]{43}$/); assert.ok(!to.href.includes(verifier))
  assert.equal(q.get('code_challenge'), createHash('sha256').update(verifier).digest('base64url'))

  const answer = { code: 'code-1', state: q.get('state')!, error: '' }, r = await finishSignIn(answer, k, { clientId: '123', fetch: s.fetch, page: t.page })
  assert.deepEqual(r, { ok: true, athleteName: 'Ann Example', from: '#/settings' })
  assert.deepEqual(Object.fromEntries(s.asked[0]!.body), { client_id: '123', code: 'code-1', code_verifier: verifier }); assert.equal(s.asked[0]!.address, 'https://intervals.icu/api/oauth/token')
  assert.equal(k.got[0]!.token, TOKEN); assert.equal(k.got[0]!.athleteId, 'i55'); assert.deepEqual(k.got[0]!.scopes, ['ACTIVITY:READ'])
  const again = await finishSignIn(answer, k, { clientId: '123', fetch: s.fetch, page: t.page })
  assert.ok(!again.ok && again.why === 'otherTab'); assert.equal(s.asked.length, 1)
})

test('two sign-ins never share a random text', async () => {
  const a = tab(), b = tab(), x = await started(a), y = await started(b)
  assert.notEqual(x.searchParams.get('state'), y.searchParams.get('state')); assert.notEqual(x.searchParams.get('code_challenge'), y.searchParams.get('code_challenge'))
})

test('the code leaves the address bar, and everything else in the address stays', () => {
  const t = tab('https://develo-app.github.io/?code=abc&state=xyz&keep=1#/plan')
  assert.deepEqual(takeAnswer(t.page), { code: 'abc', state: 'xyz', error: '' }); assert.deepEqual(t.shown, ['/?keep=1#/plan'])
  const no = tab('https://develo-app.github.io/?error=access_denied&state=xyz'); assert.equal(takeAnswer(no.page)!.error, 'access_denied'); assert.deepEqual(no.shown, ['/'])
  const usual = tab(); assert.equal(takeAnswer(usual.page), null); assert.deepEqual(usual.shown, [])
})

test('every way it can go wrong has its own sentence, and no token is kept or shown', async () => {
  const cases: [string, Parameters<typeof server>[0], { state?: string; error?: string }, object?][] = [
    ['declined', undefined, { error: 'access_denied' }], ['mismatch', undefined, { state: 'other' }], ['mismatch', undefined, { state: 'other', error: 'access_denied' }],
    ['late', () => Response.json({ error: 'invalid_grant' }, { status: 400 }), {}], ['server', () => new Response('x', { status: 503 }), {}], ['server', () => new Response('<html>'), {}], ['server', () => Response.json({}), {}], ['server', () => Response.json(null), {}],
    ['unreachable', () => new TypeError('Failed to fetch'), {}], ['noActivities', () => Response.json({ ...good, scope: '' }), {}],
    ['otherAthlete', undefined, {}, { ok: false, why: 'otherAthlete', detail: '' }], ['notSaved', undefined, {}, { ok: false, why: 'full', detail: '' }],
  ]
  for (const [why, answer, change, saved] of cases) {
    const t = tab(), state = (await started(t)).searchParams.get('state')!, s = server(answer), r = await finishSignIn({ code: 'c', state, error: '', ...change }, keeper(saved), { clientId: '123', fetch: s.fetch, page: t.page, retryAfter: 1 })
    assert.ok(!r.ok); assert.equal(r.why, why); assert.ok(SIGN_IN_WHY[r.why].endsWith('.')); assert.ok(!JSON.stringify(r).includes(TOKEN)); assert.equal(t.kept.size, 0)
    if (['declined', 'mismatch'].includes(why)) assert.equal(s.asked.length, 0)
    // Access that is not used is given back.
    assert.equal(s.asked.some(a => a.method === 'DELETE' && a.headers.get('authorization') === `Bearer ${TOKEN}`), ['noActivities', 'otherAthlete', 'notSaved'].includes(why), why)
  }
})

test('a connection that drops for a moment does not end the sign-in', async () => {
  const t = tab(), state = (await started(t)).searchParams.get('state')!, s = server(n => n < 3 ? new TypeError('Failed to fetch') : Response.json(good))
  assert.ok((await finishSignIn({ code: 'c', state, error: '' }, keeper(), { clientId: '123', fetch: s.fetch, page: t.page, retryAfter: 1 })).ok); assert.equal(s.asked.length, 3)
})

test('only a registered address can be used, and a browser that keeps nothing says so', async () => {
  for (const at of ['https://example.org/', 'https://develo-app.github.io/other/', 'http://localhost.example.org:5173/']) assert.deepEqual(await startSignIn({ clientId: '1', page: tab(at).page }), { ok: false, why: 'wrongAddress' })
  for (const at of ['http://localhost:5173/', 'http://localhost:5290/', 'https://develo-app.github.io/index.html']) assert.ok((await startSignIn({ clientId: '1', page: tab(at).page })).ok, at)
  const t = tab(), page = { ...t.page, get session(): never { throw new DOMException('denied', 'SecurityError') } }
  assert.deepEqual(await startSignIn({ clientId: '1', page }), { ok: false, why: 'notKept' })
  const back = tab(); back.kept.set('develo.signIn', JSON.stringify({ state: 's', verifier: 'v', back: 'https://example.org' })); const r = await finishSignIn({ code: 'c', state: 's', error: '' }, keeper(), { clientId: '1', fetch: server().fetch, page: back.page })
  assert.equal(r.from, '', 'only a page of the app can be the way back')
})

import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { test } from 'node:test'
import { CLIPS } from '../src/ui/clips.ts'

const dir = new URL('../public/clips/', import.meta.url), clips = CLIPS.flatMap(g => g.clips)
test('every clip on the Help page has a film and a still picture, and no file is left over', () => {
  assert.deepEqual(readdirSync(dir).filter(f => !f.startsWith('.')).sort(), clips.flatMap(c => [`${c.file}.jpg`, `${c.file}.mp4`]).sort())
})
test('a clip is small enough for a phone, and starts before it is loaded in full', () => {
  for (const c of clips) {
    const film = readFileSync(new URL(`${c.file}.mp4`, dir)); assert.ok(film.length < 1e6, c.file); assert.ok(statSync(new URL(`${c.file}.jpg`, dir)).size < 120e3, c.file)
    assert.ok(film.indexOf('moov') < film.indexOf('mdat'), c.file)
  }
})

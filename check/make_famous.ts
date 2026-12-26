// Makes src/famous.json: the roads of well-known climbs, for "How fast would you ride it?". Run by hand with `node check/make_famous.ts`.
// The roads come from OpenStreetMap through the public OSRM server, and the heights from the Terrain Tiles on AWS.
// A road is routed to its summit and cut to its known length, so the foot is where riders expect it.
import { writeFileSync } from 'node:fs'
import { metersOf, readPng, tileX, tileY } from '../src/calc/tiles.ts'
import { rollingMean } from '../src/calc/stats.ts'

type P = [lat: number, lng: number]
/** The places the road goes through, the last one at the top, and the known length in kilometers and rise in meters, for checking. */
const CLIMBS: { id: string; name: string; place: string; via: P[]; km: number; gain: number }[] = [
  { id: 'alpe-dhuez', name: 'Alpe d’Huez', place: 'France', via: [[45.0617, 6.0342], [45.0931, 6.0689]], km: 13.8, gain: 1120 },
  { id: 'mont-ventoux', name: 'Mont Ventoux', place: 'From Bédoin, France', via: [[44.1235, 5.1800], [44.1735, 5.2787]], km: 21.4, gain: 1610 },
  { id: 'stelvio', name: 'Passo dello Stelvio', place: 'From Prato, Italy', via: [[46.6185, 10.5920], [46.5286, 10.4529]], km: 24.3, gain: 1808 },
  { id: 'tourmalet', name: 'Col du Tourmalet', place: 'From Luz-Saint-Sauveur, France', via: [[42.8720, -0.0030], [42.9080, 0.1452]], km: 19, gain: 1404 },
  { id: 'galibier', name: 'Col du Galibier', place: 'From Valloire, France', via: [[45.1655, 6.4300], [45.0641, 6.4078]], km: 18.1, gain: 1245 },
  { id: 'zoncolan', name: 'Monte Zoncolan', place: 'From Ovaro, Italy', via: [[46.4840, 12.8670], [46.5010, 12.9270]], km: 10.1, gain: 1210 },
  { id: 'angliru', name: 'Alto de l’Angliru', place: 'Spain', via: [[43.2320, -5.8800], [43.2307, -5.8820], [43.2215, -5.9420]], km: 12.5, gain: 1266 },
  { id: 'mortirolo', name: 'Passo del Mortirolo', place: 'From Mazzo, Italy', via: [[46.2610, 10.2570], [46.2486, 10.2987]], km: 12.4, gain: 1300 },
  { id: 'sa-calobra', name: 'Sa Calobra', place: 'Mallorca, Spain', via: [[39.8500, 2.7990], [39.8275, 2.8160]], km: 9.4, gain: 668 },
  { id: 'mount-lemmon', name: 'Mount Lemmon', place: 'Arizona', via: [[32.2650, -110.7360], [32.4430, -110.7600]], km: 40, gain: 1700 },
  { id: 'mauna-kea', name: 'Mauna Kea visitor station', place: 'From Hilo, Hawaii', via: [[19.7240, -155.0870], [19.7595, -155.4560]], km: 54, gain: 2800 },
  { id: 'haleakala', name: 'Haleakalā', place: 'From Pāʻia, Hawaii', via: [[20.9155, -156.3805], [20.7098, -156.2534]], km: 57, gain: 3050 },
  { id: 'mount-washington', name: 'Mount Washington', place: 'New Hampshire', via: [[44.2900, -71.2290], [44.2705, -71.3030]], km: 12.2, gain: 1420 },
  { id: 'pikes-peak', name: 'Pikes Peak', place: 'Colorado', via: [[38.9063, -104.9788], [38.8406, -105.0442]], km: 31, gain: 1950 },
  { id: 'old-la-honda', name: 'Old La Honda Road', place: 'California', via: [[37.3958, -122.2474], [37.3841, -122.2482], [37.3720, -122.2525]], km: 5.4, gain: 393 },
  { id: 'hawk-hill', name: 'Hawk Hill', place: 'San Francisco', via: [[37.8335, -122.4830], [37.8256, -122.4996]], km: 2.8, gain: 150 },
  { id: 'hardknott', name: 'Hardknott Pass', place: 'From Eskdale, England', via: [[54.3995, -3.2130], [54.4028, -3.1830]], km: 2.4, gain: 300 },
]
const agent = { 'User-Agent': 'climb-road-maker' }, wait = (ms: number) => new Promise(r => setTimeout(r, ms)), Z = 13
const tiles = new Map<string, Promise<Awaited<ReturnType<typeof readPng>>>>()
async function heightAt(lat: number, lng: number): Promise<number> {
  const x = tileX(lng, Z), y = tileY(lat, Z), at = async (px: number, py: number) => { const tx = Math.floor(px / 256), ty = Math.floor(py / 256), k = `${tx}/${ty}`; let t = tiles.get(k); if (!t) tiles.set(k, t = fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${k}.png`, { headers: agent }).then(async r => { if (!r.ok) throw new Error(`${k} ${r.status}`); return readPng(new Uint8Array(await r.arrayBuffer())) })); const p = await t; return metersOf(p.pixels, ((py - ty * 256) * 256 + (px - tx * 256)) * p.channels) }
  const u = x * 256 - .5, v = y * 256 - .5, i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, [a, b, c, d] = await Promise.all([at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)]); return (a! * (1 - f) + b! * f) * (1 - g) + (c! * (1 - f) + d! * f) * g
}
const apart = (a: P, b: P) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * Math.cos(a[0] * Math.PI / 180)) * 111195, only = process.argv.slice(2), out = []
for (const c of CLIMBS.filter(c => !only.length || only.includes(c.id))) {
  const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${c.via.map(p => `${p[1]},${p[0]}`).join(';')}?overview=full&geometries=geojson&continue_straight=true`, { headers: agent }), j = await r.json() as any; if (!j.routes?.length) { console.log(c.id, 'no route', j.code); continue }
  const all = (j.routes[0].geometry.coordinates as [number, number][]).map(([lng, lat]): P => [lat, lng]), far = [0]; for (let i = 1; i < all.length; i++) far.push(far[i - 1]! + apart(all[i - 1]!, all[i]!))
  const long = far.at(-1)!, from = Math.max(0, long - c.km * 1000), n = Math.min(520, Math.round((long - from) / 40)), road: P[] = [], even: P[] = []
  const place = (d: number): P => { let i = 1; while (i < far.length - 1 && far[i]! < d) i++; const f = (d - far[i - 1]!) / (far[i]! - far[i - 1]! || 1), a = all[i - 1]!, b = all[i]!; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f] }
  for (let d = from; d <= long + .1; d += 20) even.push(place(Math.min(d, long)))
  const raw: number[] = []; for (const p of even) raw.push(await heightAt(...p))
  // The road is cut into the slope, so single heights beside it are off. The mean of 240 m follows the road, and tunnels and bridges are smoothed over.
  const smooth = Array.from(rollingMean(raw, 13, 'center'), (v, i) => Number.isNaN(v) ? raw[i]! : v), up: number[] = []
  for (let k = 0; k <= n; k++) { const t = k / n * (even.length - 1), i = Math.min(even.length - 2, Math.floor(t)), f = t - i; road.push([+(even[i]![0] + (even[i + 1]![0] - even[i]![0]) * f).toFixed(5), +(even[i]![1] + (even[i + 1]![1] - even[i]![1]) * f).toFixed(5)]); up.push(Math.round(smooth[i]! + (smooth[i + 1]! - smooth[i]!) * f)) }
  let gain = 0; for (let i = 1; i < up.length; i++) gain += Math.max(0, up[i]! - up[i - 1]!)
  console.log(`${c.id.padEnd(18)} routed ${(long / 1000).toFixed(1)} km, kept ${((long - from) / 1000).toFixed(1)} of ${c.km}; ${up[0]} to ${up.at(-1)} m, rise ${up.at(-1)! - up[0]!} (climbing ${gain}) against ${c.gain}`)
  out.push({ id: c.id, name: c.name, place: c.place, meters: Math.round(long - from), road: road.map((p, i) => [...p, up[i]!]) }); await wait(1100)
}
if (!only.length) writeFileSync(new URL('../src/famous.json', import.meta.url), JSON.stringify(out) + '\n')

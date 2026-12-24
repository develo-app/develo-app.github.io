// Writes Zwift workout files (.zwo). Zwift stores power as a share of the FTP saved in Zwift,
// not in watts, so the watts are right only when that number is given. The R version is lib_zwo.R.
import { LIBRARY, type Step, type WorkoutId } from './library.ts'
import { roundEven } from './stats.ts'

const escape = (x: string) => x.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
/** Five decimals, with an exact half going to the even digit as in R. Only whole 64ths can end in an exact half. */
const share = (x: number) => (x * 64 % 2 === 1 ? roundEven(x * 1e5) / 1e5 : x).toFixed(5)
export const ftpFits = (ftp: number) => Number.isFinite(ftp) && ftp >= 50 && ftp <= 600

export function zwoXml(name: string, about: string, steps: Step[], zwiftFtp: number): string {
  if (!ftpFits(zwiftFtp) || !steps.length || steps.some(s => !Number.isInteger(s.secs) || s.secs <= 0 || !s.free && (!Number.isFinite(s.watts) || s.watts <= 0))) throw new Error('A Zwift file needs an FTP from 50 to 600 W, and steps with time and power.')
  // Steps ridden by feel become one stretch without set power. Messages mark the changes inside it.
  const parts: Step[][] = []; for (const s of steps) { const p = parts.at(-1); if (s.free && p?.[0]!.free) p.push(s); else parts.push([s]) }
  const cue = (offset: number, text: string) => `            <textevent timeoffset="${offset}" message="${escape(text)}"/>`
  function section(part: Step[], index: number) {
    const s = part[0]!
    if (s.free) {
      let t = 0
      const cues = part.map((v, i) => {
        const at = i || v.reference !== undefined ? t : Math.min(5, v.secs - 1)
        t += v.secs
        return cue(at, v.text || (v.hard ? 'Hard' : 'Easy'))
      })
      return [`        <FreeRide Duration="${t}" FlatRoad="1">`, ...cues, '        </FreeRide>'].join('\n')
    }
    const head = `        <SteadyState Duration="${s.secs}" Power="${share(s.watts / zwiftFtp)}" pace="0"`
    const cues = s.text ? [cue(Math.min(5, s.secs - 1), s.text)] : []
    // A cue five seconds into a six-second sprint comes too late. Announce it during the recovery as well.
    const next = parts[index + 1]?.[0]
    if (next?.reference !== undefined && s.secs >= 20) cues.push(cue(s.secs - 10, `Sprint for ${next.secs} s in 10 seconds`))
    return cues.length ? [head + '>', ...cues, '        </SteadyState>'].join('\n') : head + '/>'
  }
  return ['<workout_file>', `    <name>${escape(name)}</name>`, `    <description>${escape(about)}</description>`, '    <sportType>bike</sportType>', '    <tags/>', '    <workout>',
    ...parts.map(section), '    </workout>', '</workout_file>'].join('\n')
}

/** One planned workout as a Zwift file. `watts` is NaN for an easy ride. */
export function workoutFile(date: string, session: string, watts: number, steps: Step[], zwiftFtp: number, title = Object.hasOwn(LIBRARY, session) ? LIBRARY[session as WorkoutId].title : session): { file: string; name: string; xml: string } {
  const showTarget = Number.isFinite(watts) && !steps.some(s => s.hard && s.free)
  const variable = steps.some(s => s.hard && s.watts !== roundEven(watts))
  const name = `${date.slice(5)} ${title}${showTarget ? ` at ${roundEven(watts)} W${variable ? ' average' : ''}` : ''}`, month = new Date(date + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' })
  return { file: `${date}_${session.replace(/[^A-Za-z0-9]+/g, '_').toLowerCase()}.zwo`, name, xml: zwoXml(name, `Planned for ${month} ${+date.slice(8)}. Written for a Zwift FTP of ${zwiftFtp} W.`, steps, zwiftFtp) }
}

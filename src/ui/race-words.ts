// What the three kinds of race mean for the plan. The numbers come from the rules, so the words and the plan always agree.
import { TAPER, type Priority } from '../calc/adapt.ts'
import { RETURN } from '../calc/returning.ts'

const cut = (share: number) => share === 0.5 ? 'half as long' : `${Math.round(100 * (1 - share))}% shorter`
export const RACES: Record<Priority, { name: string; what: string; plan: string }> = {
  A: { name: 'A race', what: 'Main race', plan: `Rides are ${cut(TAPER.share)} for the ${TAPER.days} days before it. Workouts keep their power with about half the sets or intervals. No hard workout for ${RETURN.race.days} days after it, or ${RETURN.race.longer} after ${RETURN.race.hours} hours of racing.` },
  B: { name: 'B race', what: 'Important race', plan: `Rides are ${cut(TAPER.B.share)} for the ${TAPER.B.days} days before it. Most workouts lose one set or interval and keep their power. No hard workout for ${RETURN.race.B.days} days after it, or ${RETURN.race.B.longer} after ${RETURN.race.hours} hours of racing.` },
  C: { name: 'C race', what: 'Training race', plan: 'No taper. The race takes the place of one workout in that week, and the others move if they are too close to it.' }
}

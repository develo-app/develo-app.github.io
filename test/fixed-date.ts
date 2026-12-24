// Import this first in any test that uses src/ui/state.ts. The made-up riders end near the date on the device, so the clock is
// set to the date the tests were written for, at noon in whatever time zone they run in.
import { mock } from 'node:test'
import { TODAY } from '../src/demo.ts'

mock.timers.enable({ apis: ['Date'], now: new Date(`${TODAY}T12:00:00`) })

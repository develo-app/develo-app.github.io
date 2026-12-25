// The way to the rider's own rides, wherever a made-up rider is on screen.
import { canConnect } from '../connect/connect.ts'
import { h } from './dom.ts'
import { connect } from './own.ts'
import { go } from './shared.ts'

/** Goes straight to the sign-in at intervals.icu. When that cannot start, Your rides says why. */
export function connectButton(css = 'button'): HTMLElement | false {
  if (!canConnect()) return false
  const b = h('button', { type: 'button', class: `${css} connect-now`, click: async () => { b.disabled = true; const why = await connect(); if (why) { b.disabled = false; location.hash = go('your-rides') } } }, 'Connect intervals.icu'); return b
}

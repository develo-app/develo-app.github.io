// Plan and Now export the same steps and save the same prescription for the ride.
import { isoOf } from '../calc/plan.ts'
import { ftpFits, workoutFile } from '../calc/zwo.ts'
import { h } from './dom.ts'
import { watts } from './format.ts'
import { LIMITS, rememberWorkout, type Coming, type Kept, type Workout } from './plan-choices.ts'
import { state } from './state.ts'

export function exportPanel(k: Kept, c: Coming, w: Workout, save: () => void, prefix: string): HTMLElement {
  const { source } = state, [min, max] = LIMITS.zwift, id = `${prefix}-ftp`
  const guess = Math.min(max, Math.max(min, Math.round(source.ftp)))
  const input = h('input', { id, type: 'number', inputmode: 'decimal', min, max, step: 1, 'aria-describedby': `${id}-wrong` })
  const wrong = h('span', { class: 'plan-wrong', id: `${id}-wrong`, role: 'alert' })
  const field = h('div', { class: 'plan-field' }, h('label', { for: id }, 'FTP saved in Zwift, in watts'), input, wrong)
  const hint = h('p', { class: 'note' }), status = h('p', { class: 'note', role: 'status' })

  // Clearing the field restores the suggested value and its explanation.
  function showFtp() {
    const saved = ftpFits(k.zwift)
    input.value = String(saved ? k.zwift : guess)
    const origin = source.ftp !== source.estimate ? 'your threshold power from Settings' : source.guess ? 'a starting number, because your rides give no estimate yet' : 'the estimate from your rides'
    hint.textContent = (saved ? '' : `${watts(guess)} is ${origin}. `) +
      'Zwift stores power as a share of your FTP, so the watts are right only if this number matches the one in your Zwift profile.'
  }
  showFtp()
  input.addEventListener('change', () => {
    const ftp = input.valueAsNumber, ok = ftpFits(ftp) || input.value === '' && !input.validity.badInput
    input.setAttribute('aria-invalid', String(!ok))
    wrong.textContent = ok ? '' : `Enter ${min} to ${max}`
    status.textContent = ''
    if (ok) { k.zwift = ftp; save(); showFtp() }
  })

  function download() {
    const ftp = input.valueAsNumber
    if (!ftpFits(ftp)) {
      status.textContent = `Enter the FTP saved in your Zwift profile first, from ${min} to ${max} W.`
      input.focus()
      return
    }
    const file = workoutFile(isoOf(w.day.date), w.day.session, w.watts, w.steps, ftp, w.title.replace('Easy ride', 'Easy'))
    const scheduled = c.plan.find(day => day.date === w.day.date)
    if (scheduled && rememberWorkout(k, c, scheduled)) save()
    const url = URL.createObjectURL(new Blob([file.xml], { type: 'application/xml' }))
    h('a', { href: url, download: file.file }).click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    status.textContent = `${file.file} was sent to your downloads. Move it to Documents/Zwift/Workouts, into the folder with your Zwift number, and restart Zwift.`
  }
  return h('div', { class: 'plan-zwift' }, h('h3', {}, 'Zwift file'),
    h('div', { class: 'plan-row' }, field, h('button', { type: 'button', class: 'button', id: `${prefix}-file`, click: download, disabled: !w.steps.length }, 'Download for Zwift')),
    w.feel && h('p', { class: 'note plan-free-note' }, 'In the hard parts the trainer will not hold the power for you, so use your gears to set it. The warm-up and the easy parts have set power.'),
    hint, status)
}

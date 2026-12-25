// The form for emails about Develo. It is an ordinary form that opens Buttondown in a new tab, where a robot check can follow. Nothing about the rides goes with it.
import { NEWS } from '../connect/services.ts'
import { countStep } from './count.ts'
import { h } from './dom.ts'
import { away } from './links.ts'

export function newsForm(user = NEWS): HTMLElement | null {
  if (!/^[\w-]+$/.test(user)) return null
  const email = h('input', { id: 'news-email', type: 'email', name: 'email', required: true, autocomplete: 'email', placeholder: 'you@example.com' })
  return h('section', { class: 'news' }, h('h2', {}, 'Emails about Develo'), h('p', {}, 'Leave your email if you would like to hear about new features. You do not need it to use Develo, and you can unsubscribe at any time.'),
    h('form', { action: `https://buttondown.com/api/emails/embed-subscribe/${user}`, method: 'post', target: '_blank', submit: () => countStep('email') }, h('label', { class: 'hide', for: 'news-email' }, 'Email'), email, h('input', { type: 'hidden', name: 'embed', value: '1' }), h('button', { type: 'submit', class: 'button' }, 'Sign up')),
    h('p', { class: 'note' }, 'Your email goes to ', away('https://buttondown.com/legal/privacy', 'Buttondown'), ', which sends the emails. It is not connected to your rides.'))
}

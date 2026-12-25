import { h } from './dom.ts'
/** A link to another website, in a new tab. */
export const away = (href: string, text: string) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text)

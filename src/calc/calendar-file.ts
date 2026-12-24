import { dayOf, isoOf } from './plan.ts'

export interface CalendarEntry { date: string; title: string; description: string }
const text = (value: string) => value.replace(/\\/g, '\\\\').replace(/\r\n?|\n/g, '\\n').replace(/([;,])/g, '\\$1')
const compact = (iso: string) => iso.replaceAll('-', '')

// iCalendar lines fold at 75 octets, without splitting a multibyte character.
function fold(line: string) {
  let bytes = 0, out = ''
  for (const char of line) {
    const cp = char.codePointAt(0)!, size = cp < 128 ? 1 : cp < 2048 ? 2 : cp < 65536 ? 3 : 4
    if (bytes + size > 75) { out += '\r\n '; bytes = 1 }
    out += char; bytes += size
  }
  return out
}

/** The rider picked dates, not start times. All-day entries stay on their day across time zones. */
export function calendarFile(entries: CalendarEntry[], now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Develo//Training plan//EN',
    ...entries.flatMap(({ date, title, description }) => [
      'BEGIN:VEVENT', `UID:training-${compact(date)}@develo.local`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compact(date)}`, `DTEND;VALUE=DATE:${compact(isoOf(dayOf(date) + 1))}`,
      `SUMMARY:${text(title)}`, `DESCRIPTION:${text(description)}`, 'TRANSP:TRANSPARENT', 'END:VEVENT',
    ]), 'END:VCALENDAR', ''].map(fold).join('\r\n')
}

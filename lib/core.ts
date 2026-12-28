// Pure helpers, shared by server, browser and tests.

// One office. India has no daylight saving, so a fixed offset is safe.
export const OFFICE_TZ = 'Asia/Kolkata'
const OFFSET = '+05:30'

export type Visitor = { name: string; contact: string; company: string }

export type Status = 'valid' | 'too_early' | 'expired' | 'cancelled' | 'revoked' | 'inside' | 'used'

export type PassDetails = {
  status: Status | 'checked_in' | 'not_found'
  name: string
  company: string
  title: string
  host_name: string
  room: string
  starts_at: string
  ends_at: string
  checked_in_at: string | null
}

export const STATUS_LABEL: Record<Status, string> = {
  valid: 'Expected',
  too_early: 'Expected',
  inside: 'Inside',
  used: 'Left',
  expired: 'No show',
  cancelled: 'Cancelled',
  revoked: 'Revoked',
}

export function parseVisitors(text: string): Visitor[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name = '', contact = '', ...company] = line.split(line.includes('\t') ? '\t' : ',').map((s) => s.trim())
      return { name, contact, company: company.join(', ') }
    })
}

/** Returns a message for the first problem, or null when the list is fine. */
export function checkVisitors(list: Visitor[]): string | null {
  if (list.length === 0) return 'Add at least one visitor.'
  if (list.length > 100) return 'Add 100 visitors at most.'
  const bad = list.findIndex(
    (v) => !v.name || v.name.length > 100 || !(isEmail(v.contact) || isPhone(v.contact)) || v.contact.length > 200 || v.company.length > 100,
  )
  return bad < 0 ? null : `Visitor ${bad + 1} needs a name and a real email address or phone number.`
}

export const isPhone = (s: string) => /^\+?[\d\s()-]+$/.test(s) && s.replace(/\D/g, '').length >= 7

export const isEmail = (s: string) => /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(s)

export function toCsv(rows: (string | null)[][]): string {
  const cell = (v: string | null) => {
    const s = v ?? ''
    // A leading = + - @ would run as a formula in Excel.
    return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replaceAll('"', '""')}"`
  }
  return rows.map((r) => r.map(cell).join(',')).join('\r\n')
}

export function toInstant(date: string, time: string): string | null {
  const d = new Date(`${date}T${time}:00${OFFSET}`)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

/** An evening meeting that ends in the small hours ends the next day. Other backwards times stay backwards, to be refused. */
export function meetingTimes(date: string, starts: string, ends: string): [string, string] | null {
  const from = toInstant(date, starts)
  const to = toInstant(date, ends)
  if (!from || !to) return null
  const overnight = starts >= '18:00' && ends <= '06:00'
  return [from, overnight ? new Date(Date.parse(to) + 86_400_000).toISOString() : to]
}

const format = (opts: Intl.DateTimeFormatOptions, locale = 'en-GB') => (value: string | Date) =>
  new Intl.DateTimeFormat(locale, { timeZone: OFFICE_TZ, ...opts }).format(new Date(value))

export const fmtDate = format({ day: 'numeric', month: 'short', year: 'numeric' })
export const fmtTime = format({ hour: '2-digit', minute: '2-digit' })
export const fmtLongDate = format({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
/** yyyy-mm-dd, for date inputs. */
export const isoDay = format({ year: 'numeric', month: '2-digit', day: '2-digit' }, 'en-CA')

export function dayRange(now = new Date()): [string, string] {
  const start = new Date(`${isoDay(now)}T00:00:00${OFFSET}`)
  return [start.toISOString(), new Date(start.getTime() + 86_400_000).toISOString()]
}

// Secure only when the site is served over https. A Secure cookie on an http address gets dropped by some browsers.
export const sessionCookie = () => ({ httpOnly: true, secure: process.env.APP_URL?.startsWith('https:') ?? false })

/** The QR holds the pass link, so that any phone camera opens the pass. Older codes were the bare token. */
export const codeFrom = (scanned: string) => scanned.trim().match(/\/p\/([0-9a-f]{32})\/?$/)?.[1] ?? scanned.trim()

// shortcut: counts live in one server process and reset on restart; use a shared store if the app runs as several.
export function createLimiter(max: number, windowMs: number) {
  const seen = new Map<string, { count: number; until: number }>()
  const live = (key: string, now: number) => {
    const entry = seen.get(key)
    if (entry && entry.until <= now) seen.delete(key)
    return seen.get(key)
  }
  return {
    blocked: (key: string, now = Date.now()) => (live(key, now)?.count ?? 0) >= max,
    fail: (key: string, now = Date.now()) => {
      if (seen.size > 10_000) seen.clear() // bounds memory if someone cycles through addresses
      const entry = live(key, now)
      seen.set(key, { count: (entry?.count ?? 0) + 1, until: entry?.until ?? now + windowMs })
    },
  }
}

'use server'
// Row-level security in the database is the real guard; requireStaff only gives a clean redirect.
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { headers } from 'next/headers'
import { checkVisitors, createLimiter, dayRange, fmtDate, fmtTime, meetingTimes, type PassDetails, type Visitor } from '@/lib/core'
import { db, requireStaff, sendCancellations, sendPasses, unwrap } from '@/lib/server'

export type FormState = { error?: string; email?: string }

const text = (form: FormData, key: string) => String(form.get(key) ?? '').trim()

// Failed sign-ins only, so staff sharing one office address are not limited by signing in normally.
const failures = createLimiter(5, 5 * 60_000)

export async function signIn(_: FormState, form: FormData): Promise<FormState> {
  // The last entry is the one added by the web host's proxy; earlier ones can be typed by the caller.
  const ip = (await headers()).get('x-forwarded-for')?.split(',').at(-1)?.trim() ?? 'unknown'
  if (failures.blocked(ip)) return { error: 'Too many wrong passwords. Wait five minutes and try again.', email: text(form, 'email') }
  // Set by worker.ts on Cloudflare, where the counter above only sees the attempts that reach one instance.
  const shared = (globalThis as { signInLimit?: { limit(o: { key: string }): Promise<{ success: boolean }> } }).signInLimit
  if (shared && !(await shared.limit({ key: ip })).success) return { error: 'Too many sign-in attempts. Wait a minute and try again.', email: text(form, 'email') }
  const supabase = await db()
  const { error } = await supabase.auth.signInWithPassword({ email: text(form, 'email'), password: text(form, 'password') })
  if (error) {
    failures.fail(ip)
    return { error: 'Wrong email or password, or too many attempts.', email: text(form, 'email') }
  }
  redirect('/')
}

export async function signOut() {
  const supabase = await db()
  await supabase.auth.signOut()
  redirect('/login')
}

function readMeeting(form: FormData) {
  const meeting = { title: text(form, 'title'), room: text(form, 'room'), host_name: text(form, 'host_name') }
  const times = meetingTimes(text(form, 'date'), text(form, 'starts'), text(form, 'ends'))
  if (!meeting.title || !meeting.room || !meeting.host_name || !times) return 'Fill in every meeting detail.'
  const [starts_at, ends_at] = times
  if (ends_at <= starts_at) return 'The meeting must end after it starts.'
  if (ends_at < new Date().toISOString()) return `That meeting would have ended at ${fmtTime(ends_at)} on ${fmtDate(ends_at)}, which has passed. Check AM and PM.`
  return { ...meeting, starts_at, ends_at }
}

function readVisitors(form: FormData): Visitor[] | string {
  try {
    const raw: unknown = JSON.parse(text(form, 'visitors'))
    if (!Array.isArray(raw)) return 'Could not read the visitor list.'
    const list = raw.map((v) => ({
      name: String(v?.name ?? '').trim(),
      contact: String(v?.contact ?? '').trim(),
      company: String(v?.company ?? '').trim(),
    }))
    return checkVisitors(list) ?? list
  } catch {
    return 'Could not read the visitor list.'
  }
}

async function issue(meetingId: string, visitors: Visitor[]) {
  const supabase = await db()
  const meeting = unwrap(await supabase.from('meetings').select().eq('id', meetingId).single())
  const passes = unwrap(
    await supabase.from('passes').insert(visitors.map((v) => ({ ...v, meeting_id: meetingId }))).select(),
  )
  const mail = await sendPasses(meeting, passes)
  return `${passes.length} issued, ${mail.sent} emailed${mail.failed ? `, ${mail.failed} email failed` : ''}`
}

export async function createMeeting(_: FormState, form: FormData): Promise<FormState> {
  await requireStaff('host')
  const meeting = readMeeting(form)
  if (typeof meeting === 'string') return { error: meeting }
  const visitors = readVisitors(form)
  if (typeof visitors === 'string') return { error: visitors }
  const supabase = await db()
  const { id } = unwrap(await supabase.from('meetings').insert(meeting).select('id').single())
  const note = await issue(id, visitors)
  redirect(`/meetings/${id}?note=${encodeURIComponent(note)}`)
}

export async function updateMeeting(id: string, _: FormState, form: FormData): Promise<FormState> {
  await requireStaff('host')
  const meeting = readMeeting(form)
  if (typeof meeting === 'string') return { error: meeting }
  const supabase = await db()
  const before = unwrap(await supabase.from('meetings').select('cancelled_at, starts_at, ends_at').eq('id', id).single())
  if (before.cancelled_at) return { error: 'This meeting was cancelled. Reload the page.' }
  unwrap(await supabase.from('meetings').update(meeting).eq('id', id).select('id').single())
  let note = 'Saved. Visitors’ pass links now show the new details.'
  // A moved meeting is mailed to everyone still expected; other edits are not worth an email.
  const moved = Date.parse(before.starts_at) !== Date.parse(meeting.starts_at) || Date.parse(before.ends_at) !== Date.parse(meeting.ends_at)
  if (moved) {
    const passes = unwrap(await supabase.from('passes').select().eq('meeting_id', id).is('revoked_at', null).is('checked_in_at', null))
    const mail = await sendPasses(meeting, passes, 'New time: ')
    note = `Meeting moved. ${mail.sent} emailed the new time${mail.failed ? `, ${mail.failed} email failed` : ''}. Tell anyone without an email yourself.`
  }
  redirect(`/meetings/${id}?note=${encodeURIComponent(note)}`)
}

export async function addVisitors(id: string, _: FormState, form: FormData): Promise<FormState> {
  await requireStaff('host')
  const visitors = readVisitors(form)
  if (typeof visitors === 'string') return { error: visitors }
  const supabase = await db()
  const meeting = unwrap(await supabase.from('meetings').select('cancelled_at, ends_at').eq('id', id).single())
  if (meeting.cancelled_at || new Date(meeting.ends_at) < new Date()) {
    return { error: 'This meeting was cancelled or has ended. Reload the page.' }
  }
  const note = await issue(id, visitors)
  redirect(`/meetings/${id}?note=${encodeURIComponent(note)}`)
}

/** Cancels one upcoming meeting and emails its visitors. Null if it was already cancelled or over. */
async function cancelOne(id: string) {
  const supabase = await db()
  const now = new Date().toISOString()
  // Only the request that actually cancels sends email, so a second tab cannot send it twice.
  const [meeting] = unwrap(await supabase.from('meetings').update({ cancelled_at: now }).eq('id', id).is('cancelled_at', null).gt('ends_at', now).select())
  if (!meeting) return null
  const passes = unwrap(await supabase.from('passes').select().eq('meeting_id', id).is('revoked_at', null).is('checked_in_at', null))
  return sendCancellations(meeting, passes)
}

const mailed = (sent: number, failed: number) => `${sent} emailed${failed ? `, ${failed} email failed` : ''}. Tell anyone without an email yourself.`

export async function cancelMeeting(id: string) {
  await requireStaff('host')
  const mail = await cancelOne(id)
  if (!mail) redirect(`/meetings/${id}`)
  redirect(`/meetings/${id}?note=${encodeURIComponent(`Meeting cancelled. ${mailed(mail.sent, mail.failed)}`)}`)
}

export async function cancelMeetings(form: FormData) {
  await requireStaff('host')
  const done: { sent: number; failed: number }[] = []
  // One at a time, so a long selection does not open many mail connections at once.
  for (const id of form.getAll('id')) {
    const mail = await cancelOne(String(id))
    if (mail) done.push(mail)
  }
  const sum = (key: 'sent' | 'failed') => done.reduce((n, m) => n + m[key], 0)
  const skipped = form.getAll('id').length - done.length
  const note = `${done.length} cancelled. ${mailed(sum('sent'), sum('failed'))}${skipped ? ` ${skipped} already over or cancelled.` : ''}`
  redirect(`/meetings?note=${encodeURIComponent(note)}`)
}

export async function deleteMeetings(form: FormData) {
  await requireStaff('host')
  const ids = form.getAll('id').map(String)
  const supabase = await db()
  // The database skips any meeting a visitor has checked in to.
  const gone = unwrap(await supabase.from('meetings').delete().in('id', ids).select('id'))
  const kept = ids.length - gone.length
  const note = `${gone.length} deleted.${kept ? ` ${kept} kept, because a visitor checked in.` : ''}`
  redirect(`/meetings?note=${encodeURIComponent(note)}`)
}

export async function deleteMeeting(id: string) {
  await requireStaff('host')
  const supabase = await db()
  // The database refuses once anyone has checked in, and then returns no row.
  const gone = unwrap(await supabase.from('meetings').delete().eq('id', id).select('id'))
  if (!gone.length) redirect(`/meetings/${id}?note=${encodeURIComponent('A visitor has checked in, so this meeting stays in History.')}`)
  redirect('/meetings')
}

export async function revokePass(id: string) {
  await requireStaff('host')
  const supabase = await db()
  unwrap(await supabase.from('passes').update({ revoked_at: new Date().toISOString() }).eq('id', id).select('id').single())
  revalidatePath('/meetings/[id]', 'page')
}

export async function resendPass(id: string) {
  await requireStaff('host')
  const supabase = await db()
  const pass = unwrap(await supabase.from('passes').select('*, status, meetings(*)').eq('id', id).single())
  // The page may be older than a revoke or cancel done elsewhere.
  if (pass.status !== 'valid' && pass.status !== 'too_early') {
    redirect(`/meetings/${pass.meeting_id}?note=${encodeURIComponent(`${pass.name}’s pass can no longer be sent.`)}`)
  }
  const mail = await sendPasses(pass.meetings, [pass])
  redirect(`/meetings/${pass.meeting_id}?note=${encodeURIComponent(mail.sent ? `Emailed ${pass.name}` : 'Email failed')}`)
}

export async function gate(token: string, action: 'status' | 'check_in' | 'check_out'): Promise<PassDetails> {
  await requireStaff()
  const fn = { status: 'gate_status', check_in: 'gate_check_in', check_out: 'gate_check_out' }[action]
  const supabase = await db()
  const result = unwrap(await supabase.rpc(fn, { p_token: token }))
  revalidatePath('/gate')
  return result as PassDetails
}

/** Today's visitors matching a name, for guards when a code cannot be scanned. */
export async function findToday(query: string) {
  await requireStaff()
  const q = query.replace(/[%_\\]/g, '').trim()
  if (q.length < 2) return []
  const [from, to] = dayRange()
  const supabase = await db()
  return unwrap(
    await supabase
      .from('passes')
      .select('id, name, company, token, meetings!inner(title, starts_at)')
      .ilike('name', `%${q}%`)
      // Overlaps today, so a meeting that began last night is still found.
      .gt('meetings.ends_at', from)
      .lt('meetings.starts_at', to)
      .limit(10),
  ) as unknown as { id: string; name: string; company: string; token: string; meetings: { title: string; starts_at: string } }[]
}

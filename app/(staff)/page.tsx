import Link from 'next/link'
import { dayRange, fmtLongDate, fmtTime, STATUS_LABEL, type Status } from '@/lib/core'
import { db, requireStaff, unwrap } from '@/lib/server'

export default async function Today() {
  await requireStaff('host')
  const supabase = await db()
  const [from, to] = dayRange()
  const meetings = unwrap(
    await supabase.from('meetings').select('*, passes(*, status)').gte('starts_at', from).lt('starts_at', to).order('starts_at'),
  )
  const visitors = meetings.flatMap((m) => m.passes.map((p: { id: string; name: string; company: string; status: Status }) => ({ ...p, meeting: m })))
  const count = (...s: Status[]) => visitors.filter((v) => s.includes(v.status)).length
  // Includes anyone still inside from an earlier day.
  const inside = (await supabase.from('passes').select('id', { count: 'exact', head: true }).not('checked_in_at', 'is', null).is('checked_out_at', null)).count

  return (
    <>
      <div className="row between">
        <div>
          <h1>Today</h1>
          <div className="muted">{fmtLongDate(new Date())}</div>
        </div>
        <Link className="btn primary" href="/meetings/new">New meeting</Link>
      </div>
      <div className="grid">
        <div className="card pad stat hero">Inside now<b>{inside ?? 0}</b></div>
        <div className="card pad stat">Expected<b>{count('valid', 'too_early')}</b></div>
        <div className="card pad stat">Left<b>{count('used')}</b></div>
        <div className="card pad stat">Meetings today<b>{meetings.length}</b></div>
      </div>
      <section className="card scroll">
        <div className="card-head row"><h2>Visitors</h2></div>
        {visitors.length === 0 ? (
          <p className="pad muted">No visitors today.</p>
        ) : (
          <table>
            <thead><tr><th>Visitor</th><th>Company</th><th>Meeting</th><th>Time</th><th>Status</th></tr></thead>
            <tbody>
              {visitors.map((v) => (
                <tr key={v.id}>
                  <td><b>{v.name}</b></td>
                  <td>{v.company}</td>
                  <td><Link href={`/meetings/${v.meeting.id}`}>{v.meeting.title}</Link></td>
                  <td>{fmtTime(v.meeting.starts_at)}</td>
                  <td><span className={`chip ${v.status}`}>{STATUS_LABEL[v.status as Status]}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  )
}

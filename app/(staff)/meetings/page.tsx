import Link from 'next/link'
import { fmtDate, fmtTime } from '@/lib/core'
import { db, requireStaff, unwrap } from '@/lib/server'

export default async function Meetings() {
  await requireStaff('host')
  const supabase = await db()
  const meetings = unwrap(
    await supabase.from('meetings').select('*, passes(count)').gte('ends_at', new Date().toISOString()).order('starts_at').limit(100),
  )
  return (
    <>
      <div className="row between">
        <h1>Upcoming meetings</h1>
        <Link className="btn primary" href="/meetings/new">New meeting</Link>
      </div>
      <section className="card scroll">
        {meetings.length === 0 ? (
          <p className="pad muted">No upcoming meetings. Past visits are under History.</p>
        ) : (
          <table>
            <thead><tr><th>Meeting</th><th>Date</th><th>Time</th><th>Room</th><th>Visitors</th></tr></thead>
            <tbody>
              {meetings.map((m) => (
                <tr key={m.id}>
                  <td><Link href={`/meetings/${m.id}`}><b>{m.title}</b></Link> {m.cancelled_at && <span className="chip cancelled">Cancelled</span>}</td>
                  <td>{fmtDate(m.starts_at)}</td>
                  <td>{fmtTime(m.starts_at)} to {fmtTime(m.ends_at)}</td>
                  <td>{m.room}</td>
                  <td data-label="Visitors">{m.passes[0].count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  )
}

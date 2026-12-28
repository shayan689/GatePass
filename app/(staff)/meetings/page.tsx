import Link from 'next/link'
import { fmtDate, fmtTime } from '@/lib/core'
import { db, requireStaff, unwrap } from '@/lib/server'
import { cancelMeetings, deleteMeetings } from '../../actions'
import { BulkButton } from '../../client'

type Row = { id: string; title: string; room: string; starts_at: string; ends_at: string; cancelled_at: string | null; passes: { count: number }[] }

function List({ name, rows, empty }: { name: string; rows: Row[]; empty: string }) {
  return (
    <section className="card scroll" aria-label={name}>
      {rows.length === 0 ? (
        <p className="pad muted">{empty}</p>
      ) : (
        <table>
          <thead><tr><th>Select</th><th>Meeting</th><th>Date</th><th>Time</th><th>Room</th><th>Visitors</th></tr></thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id}>
                <td><label className="tick"><input type="checkbox" name="id" value={m.id} aria-label={`Select ${m.title}, ${fmtDate(m.starts_at)} ${fmtTime(m.starts_at)}`} /></label></td>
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
  )
}

export default async function Meetings({ searchParams }: { searchParams: Promise<{ note?: string }> }) {
  await requireStaff('host')
  const { note } = await searchParams
  const supabase = await db()
  const now = new Date().toISOString()
  const all = () => supabase.from('meetings').select('*, passes(count)')
  const upcoming = unwrap(await all().gte('ends_at', now).order('starts_at').limit(100))
  const past = unwrap(await all().lt('ends_at', now).order('starts_at', { ascending: false }).limit(100))
  return (
    <>
      <div className="row between">
        <h1>Upcoming meetings</h1>
        <Link className="btn primary" href="/meetings/new">New meeting</Link>
      </div>
      {note && <p className="note" role="status">{note}</p>}
      {/* Remounted after each action, so no tick survives onto a different list. */}
      <form className="stack" key={note}>
        {upcoming.length + past.length > 0 && (
          <div className="row">
            <BulkButton action={cancelMeetings} label="Cancel selected" ask="Cancel the ticked upcoming meetings? Visitors with an email address are told." />
            <BulkButton action={deleteMeetings} label="Delete selected" ask="Delete the ticked meetings and their visitors? No email is sent." />
          </div>
        )}
        <List name="Upcoming meetings" rows={upcoming} empty="No upcoming meetings." />
        <h2>Past meetings</h2>
        <List name="Past meetings" rows={past} empty="No past meetings yet." />
      </form>
    </>
  )
}

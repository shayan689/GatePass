import { notFound } from 'next/navigation'
import { fmtDate, fmtTime, isEmail, isoDay, STATUS_LABEL, type Status } from '@/lib/core'
import { db, passLink, requireStaff, unwrap } from '@/lib/server'
import { addVisitors, cancelMeeting, resendPass, revokePass, updateMeeting } from '../../../actions'
import { ConfirmButton, CopyLink } from '../../../client'
import { MeetingForm } from '../../../MeetingForm'

type Row = { id: string; name: string; company: string; contact: string; token: string; status: Status; created_at: string; emailed_at: string | null }

export default async function Meeting({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ note?: string }> }) {
  await requireStaff('host')
  const { id } = await params
  const { note } = await searchParams
  const supabase = await db()
  const { data: m } = await supabase.from('meetings').select().eq('id', id).maybeSingle()
  if (!m) notFound()
  const passes = unwrap(await supabase.from('passes').select('*, status').eq('meeting_id', id).order('created_at')) as Row[]
  const open = !m.cancelled_at && new Date(m.ends_at) > new Date()

  return (
    <>
      <div className="row between">
        <div>
          <h1>{m.title}</h1>
          <div className="muted">{fmtDate(m.starts_at)}, {fmtTime(m.starts_at)} to {fmtTime(m.ends_at)}, {m.room}. Host: {m.host_name}</div>
        </div>
        {m.cancelled_at ? (
          <span className="chip cancelled">Cancelled</span>
        ) : (
          open && <ConfirmButton action={cancelMeeting.bind(null, id)} label="Cancel meeting" ask="Cancel this meeting? No pass will work at the gate. This cannot be undone." />
        )}
      </div>
      {note && <p className="note" role="status">{note}</p>}
      <section className="card scroll">
        <table>
          <thead><tr><th>Visitor</th><th>Contact</th><th>Status</th><th>Pass</th></tr></thead>
          <tbody>
            {passes.map((p) => (
              <tr key={p.id}>
                <td><b>{p.name}</b><div className="muted">{p.company}</div></td>
                <td>{p.contact}<div className="muted">{p.emailed_at ? 'Emailed' : 'Not emailed'}</div></td>
                <td><span className={`chip ${p.status}`}>{STATUS_LABEL[p.status]}</span></td>
                <td>
                  <div className="row">
                    <CopyLink url={passLink(p.token)} />
                    {open && isEmail(p.contact) && (
                      <form action={resendPass.bind(null, p.id)}><button>{p.emailed_at ? 'Email again' : 'Email'}</button></form>
                    )}
                    {open && (p.status === 'valid' || p.status === 'too_early') && (
                      <ConfirmButton action={revokePass.bind(null, p.id)} label="Revoke" ask={`Revoke the pass for ${p.name}? This cannot be undone.`} />
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {open && (
        <>
          <h2>Add visitors</h2>
          <MeetingForm key={passes.length} action={addVisitors.bind(null, id)} visitors submit="Issue gatepasses" />
          <details>
            <summary><b>Edit meeting details</b></summary>
            <MeetingForm
              action={updateMeeting.bind(null, id)}
              details
              submit="Save changes"
              defaults={{ title: m.title, room: m.room, host_name: m.host_name, date: isoDay(m.starts_at), starts: fmtTime(m.starts_at), ends: fmtTime(m.ends_at) }}
            />
          </details>
        </>
      )}
    </>
  )
}

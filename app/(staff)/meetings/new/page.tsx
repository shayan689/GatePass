import { fmtTime, isoDay } from '@/lib/core'
import { requireStaff } from '@/lib/server'
import { createMeeting } from '../../../actions'
import { MeetingForm } from '../../../MeetingForm'

export default async function NewMeeting() {
  const staff = await requireStaff('host')
  const quarter = 15 * 60_000
  const next = new Date(Math.ceil(Date.now() / quarter) * quarter)
  const later = new Date(next.getTime() + 60 * 60_000)
  const starts = fmtTime(next)
  const ends = isoDay(later) === isoDay(next) ? fmtTime(later) : '23:45'

  return (
    <>
      <div>
        <h1>New meeting</h1>
        <div className="muted">Add the details once, then every visitor gets their own pass.</div>
      </div>
      <MeetingForm action={createMeeting} details visitors submit="Issue gatepasses" defaults={{ host_name: staff.name, date: isoDay(next), starts, ends }} />
    </>
  )
}

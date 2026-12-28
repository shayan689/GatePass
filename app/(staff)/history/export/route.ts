import { fmtDate, fmtTime, STATUS_LABEL, toCsv } from '@/lib/core'
import { currentStaff } from '@/lib/server'
import { visits } from '../visits'

// Route handlers skip layouts, so the role check is here.
export async function GET(request: Request) {
  const staff = await currentStaff()
  if (staff?.role !== 'host') return new Response('Not allowed', { status: 403 })
  const rows = await visits(new URL(request.url).searchParams.get('q') ?? '', 1000)
  const csv = toCsv([
    ['Visitor', 'Company', 'Contact', 'Meeting', 'Host', 'Date', 'In', 'Out', 'Status'],
    ...rows.map((r) => [
      r.name, r.company, r.contact, r.meetings.title, r.meetings.host_name, fmtDate(r.meetings.starts_at),
      r.checked_in_at && fmtTime(r.checked_in_at), r.checked_out_at && fmtTime(r.checked_out_at), STATUS_LABEL[r.status],
    ]),
  ])
  return new Response('\uFEFF' + csv, {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="visits.csv"' },
  })
}

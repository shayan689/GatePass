import { fmtDate, fmtTime, STATUS_LABEL } from '@/lib/core'
import { requireStaff } from '@/lib/server'
import { visits } from './visits'

export default async function History({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireStaff('host')
  const { q = '' } = await searchParams
  const rows = await visits(q, 200)
  return (
    <>
      <div className="row between">
        <h1>History</h1>
        <a className="btn" href={`/history/export?q=${encodeURIComponent(q)}`}>Export CSV</a>
      </div>
      <form className="row" role="search">
        <input name="q" defaultValue={q} aria-label="Search name or company" placeholder="Search name or company" style={{ maxWidth: 360 }} />
        <button>Search</button>
      </form>
      <section className="card scroll">
        {rows.length === 0 ? (
          <p className="pad muted">No visits found.</p>
        ) : (
          <table>
            <thead><tr><th>Visitor</th><th>Meeting</th><th>Date</th><th>In</th><th>Out</th><th>Status</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td><b>{r.name}</b><div className="muted">{r.company}</div></td>
                  <td>{r.meetings.title}</td>
                  <td>{fmtDate(r.meetings.starts_at)}</td>
                  <td data-label="In">{r.checked_in_at ? fmtTime(r.checked_in_at) : ''}</td>
                  <td data-label="Out">{r.checked_out_at ? fmtTime(r.checked_out_at) : ''}</td>
                  <td><span className={`chip ${r.status}`}>{STATUS_LABEL[r.status]}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  )
}

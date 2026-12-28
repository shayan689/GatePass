'use client'
import { startTransition, useActionState, useRef, useState, type FormEvent } from 'react'
import { parseVisitors, type Visitor } from '@/lib/core'
import type { FormState } from './actions'

type Defaults = { title?: string; room?: string; host_name?: string; date?: string; starts?: string; ends?: string }
type Props = {
  action: (state: FormState, form: FormData) => Promise<FormState>
  defaults?: Defaults
  details?: boolean
  visitors?: boolean
  submit: string
}

const EMPTY: Visitor = { name: '', contact: '', company: '' }

const pad = (n: number) => String(n).padStart(2, '0')
const QUARTERS = Array.from({ length: 96 }, (_, i) => `${pad(Math.floor(i / 4))}:${pad((i % 4) * 15)}`)

const twelveHour = (value: string) => {
  const [h, m] = value.split(':').map(Number)
  return `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`
}

function TimeSelect({ name, label, value = '' }: { name: string; label: string; value?: string }) {
  // An older meeting may not start on a quarter hour; keep its time selectable.
  const times = value && !QUARTERS.includes(value) ? [...QUARTERS, value].sort() : QUARTERS
  return (
    <label>
      {label}
      <select name={name} defaultValue={value} required>
        <option value="" disabled>Select time</option>
        {times.map((t) => <option key={t} value={t}>{twelveHour(t)}</option>)}
      </select>
    </label>
  )
}

export function MeetingForm({ action, defaults = {}, details = false, visitors = false, submit }: Props) {
  const [state, run, pending] = useActionState(action, {})
  const nextId = useRef(1)
  const [rows, setRows] = useState([{ id: 0, ...EMPTY }])
  const [paste, setPaste] = useState<string | null>(null)

  const filled = rows.filter((r) => r.name || r.contact || r.company)
  const add = (list: Visitor[]) => list.map((v) => ({ ...v, id: nextId.current++ }))
  const change = (id: number, key: keyof Visitor, value: string) =>
    setRows((all) => all.map((r) => (r.id === id ? { ...r, [key]: value } : r)))

  // Submitting through onSubmit keeps what was typed when the server returns an error.
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    data.set('visitors', JSON.stringify(filled))
    startTransition(() => run(data))
  }

  const field = (name: keyof Defaults, label: string, type = 'text') => (
    <label>
      {label}
      <input name={name} type={type} defaultValue={defaults[name]} required maxLength={name === 'title' ? 200 : 100} />
    </label>
  )

  return (
    <form onSubmit={onSubmit} className="stack">
      {details && (
        <section className="card pad stack">
          <div className="grid">{field('title', 'Meeting title')}{field('room', 'Room')}</div>
          <div className="grid">
            {field('date', 'Date', 'date')}<TimeSelect name="starts" label="Starts" value={defaults.starts} /><TimeSelect name="ends" label="Ends" value={defaults.ends} />{field('host_name', 'Host')}
          </div>
        </section>
      )}
      {visitors && (
        <section className="card">
          <div className="card-head row between">
            <h2>Visitors ({filled.length})</h2>
            <div className="row">
              <button type="button" onClick={() => setPaste(paste === null ? '' : null)}>Paste a list</button>
              <button type="button" onClick={() => setRows([...rows, ...add([EMPTY])])}>Add visitor</button>
            </div>
          </div>
          <div className="pad stack">
            {paste !== null && (
              <>
                <label>
                  One visitor per line: name, email or phone, company
                  <textarea rows={5} value={paste} onChange={(e) => setPaste(e.target.value)} />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setRows([...filled, ...add(parseVisitors(paste))])
                    setPaste(null)
                  }}
                >
                  Add these visitors
                </button>
              </>
            )}
            {rows.map((r, i) => (
              <div className="grid" key={r.id}>
                <input aria-label={`Visitor ${i + 1} name`} placeholder="Name" value={r.name} maxLength={100} onChange={(e) => change(r.id, 'name', e.target.value)} />
                <input aria-label={`Visitor ${i + 1} email or phone`} placeholder="Email or phone" value={r.contact} maxLength={200} onChange={(e) => change(r.id, 'contact', e.target.value)} />
                <input aria-label={`Visitor ${i + 1} company`} placeholder="Company" value={r.company} maxLength={100} onChange={(e) => change(r.id, 'company', e.target.value)} />
                <button type="button" aria-label={`Remove visitor ${i + 1}`} onClick={() => setRows(rows.filter((x) => x.id !== r.id))}>Remove</button>
              </div>
            ))}
          </div>
        </section>
      )}
      {state.error && <p className="error" role="alert">{state.error}</p>}
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button className="primary" disabled={pending}>{pending ? 'Working…' : submit}</button>
      </div>
    </form>
  )
}

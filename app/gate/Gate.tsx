'use client'
import { useEffect, useRef, useState } from 'react'
import jsQR from 'jsqr'
import { codeFrom, fmtDate, fmtTime, type PassDetails } from '@/lib/core'
import { findToday, gate } from '../actions'

type Inside = { id: string; name: string; token: string; since: string }
type Found = Awaited<ReturnType<typeof findToday>>

function Camera({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState('')
  const found = useRef(onCode)
  found.current = onCode

  useEffect(() => {
    let stream: MediaStream | undefined
    let timer: ReturnType<typeof setTimeout>
    let stopped = false
    const canvas = document.createElement('canvas')
    const look = () => {
      const v = video.current
      if (stopped || !v) return
      if (v.videoWidth) {
        canvas.width = v.videoWidth
        canvas.height = v.videoHeight
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!
        ctx.drawImage(v, 0, 0)
        const code = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)
        if (code?.data) return found.current(code.data)
      }
      timer = setTimeout(look, 150)
    }
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: 'environment' } })
      .then((s) => {
        stream = s
        if (stopped) return s.getTracks().forEach((t) => t.stop())
        video.current!.srcObject = s
        look()
      })
      .catch(() => setError('Camera blocked. Allow camera access, or search by name.'))
    // Browsers only expose the camera on https or localhost.
    if (!navigator.mediaDevices) setError('The camera needs a secure (https) address. Search by name instead.')
    return () => {
      stopped = true
      clearTimeout(timer)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  return (
    <>
      {error ? <p className="error" role="alert">{error}</p> : <video ref={video} autoPlay playsInline muted aria-label="Camera view" />}
      <button type="button" onClick={onClose}>Stop scanning</button>
    </>
  )
}

const VIEW = {
  valid: ['ok', '✓', 'Valid', 'Let them in, then tap Check in.'],
  checked_in: ['ok', '✓', 'Checked in', 'Entry recorded.'],
  inside: ['warn', '!', 'Already inside', 'Do not admit a second person on this pass.'],
  used: ['no', '✕', 'Refused', 'This pass has already been used.'],
  too_early: ['no', '✕', 'Too early', 'Entry opens 30 minutes before the meeting.'],
  expired: ['no', '✕', 'Refused', 'This pass has expired.'],
  cancelled: ['no', '✕', 'Refused', 'The meeting was cancelled.'],
  revoked: ['no', '✕', 'Refused', 'This pass was revoked.'],
  not_found: ['no', '✕', 'Refused', 'This is not a VSP gatepass.'],
} as const

export function Gate({ code, inside }: { code?: string; inside: Inside[] }) {
  const [scanning, setScanning] = useState(false)
  const [result, setResult] = useState<{ token: string; pass: PassDetails } | null>(null)
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<Found | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await work()
    } catch {
      // Never show a green screen on a failed request.
      setResult(null)
      setError('Could not reach the server. Check the connection and try again.')
    } finally {
      setBusy(false)
    }
  }
  const act = (token: string, action: 'status' | 'check_in' | 'check_out') =>
    run(async () => setResult({ token, pass: await gate(token, action) }))

  // Only looks the pass up; checking in still needs the guard's tap.
  useEffect(() => {
    if (code) act(code, 'status')
  }, [code])

  if (result) {
    const { pass, token } = result
    const [tone, mark, head, detail] = VIEW[pass.status]
    return (
      <section className={`result ${tone}`} role="alert">
        <div><div className="mark" aria-hidden="true" style={{ margin: '0 auto' }}>{mark}</div></div>
        <h1>{head}</h1>
        <div className="box">
          {pass.name && (
            <>
              <h2>{pass.name}</h2>
              <div>{pass.company}</div>
              <div>Meeting with {pass.host_name}, {fmtDate(pass.starts_at)} at {fmtTime(pass.starts_at)}</div>
              <div>{pass.room}</div>
            </>
          )}
          <p>{detail}</p>
        </div>
        {pass.status === 'valid' && <button className="push" disabled={busy} onClick={() => act(token, 'check_in')}>Check in</button>}
        {pass.status === 'inside' && <button className="push" disabled={busy} onClick={() => act(token, 'check_out')}>Check out</button>}
        <button className={pass.status === 'valid' || pass.status === 'inside' ? 'quiet' : 'push'} onClick={() => setResult(null)}>Done</button>
      </section>
    )
  }

  return (
    <>
      {scanning ? (
        <Camera
          onClose={() => setScanning(false)}
          onCode={(scanned) => {
            setScanning(false)
            act(codeFrom(scanned), 'status')
          }}
        />
      ) : (
        <button className="primary scan" disabled={busy} onClick={() => setScanning(true)}>Scan gatepass</button>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <form
        className="stack"
        role="search"
        onSubmit={(e) => {
          e.preventDefault()
          run(async () => setFound(await findToday(query)))
        }}
      >
        <label>
          Or search today’s visitors by name
          <input value={query} onChange={(e) => setQuery(e.target.value)} minLength={2} />
        </label>
        <button disabled={busy}>Search</button>
      </form>
      {found && found.length === 0 && <p className="muted">No visitor today matches that name.</p>}
      {found?.map((p) => (
        <button key={p.id} onClick={() => act(p.token, 'status')}><span>
            {p.name}{p.company && `, ${p.company}`}, {p.meetings.title}
            <span className="muted"> at {fmtTime(p.meetings.starts_at)}</span>
          </span>
        </button>
      ))}
      <h2>Inside now ({inside.length})</h2>
      {inside.map((p) => (
        <div key={p.id} className="card row between" style={{ padding: 12 }}>
          <span><b>{p.name}</b><div className="muted">In at {p.since}</div></span>
          <button disabled={busy} onClick={() => act(p.token, 'check_out')}>Check out</button>
        </div>
      ))}
    </>
  )
}

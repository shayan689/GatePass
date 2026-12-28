import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import QRCode from 'qrcode'
import { fmtDate, fmtTime, type PassDetails } from '@/lib/core'
import { currentStaff, db, passLink, unwrap } from '@/lib/server'

// The link is the key to the pass, so never leak it as a referrer.
export const metadata: Metadata = { title: 'Your VSP gatepass', referrer: 'no-referrer' }

const DEAD: Partial<Record<PassDetails['status'], string>> = {
  expired: 'This pass has expired.',
  cancelled: 'This meeting was cancelled.',
  revoked: 'This pass is no longer valid.',
  used: 'This pass has been used.',
}

export default async function PassPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const supabase = await db()
  const pass = unwrap(await supabase.rpc('public_pass', { p_token: token })) as PassDetails | null
  if (!pass) notFound()
  const dead = DEAD[pass.status]
  const staff = await currentStaff()
  // Library output built only from our own link.
  const svg = dead ? null : await QRCode.toString(passLink(token), { type: 'svg', margin: 0, color: { dark: '#011d6b' } })

  return (
    <main className="ticket-page">
      <div className="ticket">
        <div><img src="/vsp-logo.png" alt="VSP AI & Robotics" width={168} /></div>
        <div className="stripe" />
        <div>
          <span className="chip">Visitor gatepass</span>
          <h1 style={{ marginTop: 8 }}>{pass.name}</h1>
          <div className="muted">{pass.company}</div>
          <dl>
            <div><dt>Date</dt><dd>{fmtDate(pass.starts_at)}</dd></div>
            <div><dt>Time</dt><dd>{fmtTime(pass.starts_at)} to {fmtTime(pass.ends_at)}</dd></div>
            <div><dt>Host</dt><dd>{pass.host_name}</dd></div>
            <div><dt>Room</dt><dd>{pass.room}</dd></div>
          </dl>
        </div>
        <div className="tear">
          {svg ? (
            <>
              <div role="img" aria-label="Gatepass QR code" dangerouslySetInnerHTML={{ __html: svg }} />
              <div className="muted">Show this code at the gate</div>
            </>
          ) : (
            <p className="error">{dead}</p>
          )}
          {/* A guard who used the phone's own camera lands here; take them to the check-in screen. */}
          {staff && <Link className="btn primary" style={{ marginTop: 16 }} href={`/gate?code=${token}`}>Check in at gate</Link>}
        </div>
      </div>
    </main>
  )
}

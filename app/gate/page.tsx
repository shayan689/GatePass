import Link from 'next/link'
import { fmtTime } from '@/lib/core'
import { db, requireStaff, unwrap } from '@/lib/server'
import { signOut } from '../actions'
import { Gate } from './Gate'

export default async function GatePage({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const staff = await requireStaff()
  const { code } = await searchParams
  const supabase = await db()
  const inside = unwrap(
    await supabase.from('passes').select('id, name, token, checked_in_at').not('checked_in_at', 'is', null).is('checked_out_at', null).order('checked_in_at'),
  )
  return (
    <main className="phone">
      <header className="row between">
        <img src="/vsp-logo.png" alt="VSP AI & Robotics" width={108} />
        {staff.role === 'host' ? (
          <Link className="btn" href="/">Back</Link>
        ) : (
          <form action={signOut}><button>Sign out</button></form>
        )}
      </header>
      <h1>Gate</h1>
      <Gate code={code} inside={inside.map((p) => ({ id: p.id, name: p.name, token: p.token, since: fmtTime(p.checked_in_at) }))} />
    </main>
  )
}

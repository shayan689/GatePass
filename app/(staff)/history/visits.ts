import type { Status } from '@/lib/core'
import { db, unwrap } from '@/lib/server'

type Visit = {
  id: string
  name: string
  company: string
  contact: string
  status: Status
  checked_in_at: string | null
  checked_out_at: string | null
  meetings: { title: string; host_name: string; starts_at: string }
}

// shortcut: newest passes first, capped by the API at 1000 rows; add paging when history outgrows that.
export async function visits(q: string, limit: number): Promise<Visit[]> {
  const supabase = await db()
  let query = supabase
    .from('passes')
    .select('*, status, meetings(title, host_name, starts_at)')
    .order('created_at', { ascending: false })
    .limit(limit)
  // Strip characters that have meaning inside a PostgREST filter.
  const term = q.replace(/[%_\\,()*"]/g, '').trim()
  if (term) query = query.or(`name.ilike.%${term}%,company.ilike.%${term}%`)
  return unwrap(await query) as Visit[]
}

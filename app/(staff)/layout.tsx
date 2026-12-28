import type { ReactNode } from 'react'
import { requireStaff } from '@/lib/server'
import { NavLink } from '../client'
import { signOut } from '../actions'

export default async function StaffLayout({ children }: { children: ReactNode }) {
  const staff = await requireStaff('host')
  return (
    <div className="shell">
      <nav className="side" aria-label="Main">
        <img className="logo" src="/vsp-logo.png" alt="VSP AI & Robotics" width={156} />
        <NavLink href="/">Today</NavLink>
        <NavLink href="/meetings/new">New meeting</NavLink>
        <NavLink href="/meetings">Meetings</NavLink>
        <NavLink href="/history">History</NavLink>
        <NavLink href="/gate">Gate</NavLink>
        <form action={signOut} className="foot row between">
          <span>{staff.name}</span>
          <button>Sign out</button>
        </form>
      </nav>
      <main className="main">{children}</main>
    </div>
  )
}

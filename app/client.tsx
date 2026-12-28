'use client'
import { useActionState, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { signIn } from './actions'

export function NavLink({ href, children }: { href: string; children: string }) {
  const path = usePathname()
  const current = href === '/' || href === '/meetings/new' ? path === href : path.startsWith(href) && path !== '/meetings/new'
  return (
    <Link href={href} aria-current={current ? 'page' : undefined}>
      {children}
    </Link>
  )
}

export function CopyLink({ url }: { url: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(url)
          setDone(true)
        } catch {
          window.prompt('Copy this link', url)
        }
      }}
    >
      {done ? 'Copied' : 'Copy link'}
    </button>
  )
}

export function ConfirmButton({ action, ask, label }: { action: () => Promise<void>; ask: string; label: string }) {
  return (
    <form action={action} onSubmit={(e) => window.confirm(ask) || e.preventDefault()}>
      <button className="danger">{label}</button>
    </form>
  )
}

export function LoginForm() {
  const [state, action, pending] = useActionState(signIn, {})
  return (
    <form action={action} className="card pad stack">
      <h1>Welcome back</h1>
      <label>
        Work email
        <input name="email" type="email" defaultValue={state.email} autoComplete="username" required />
      </label>
      <label>
        Password
        <input name="password" type="password" autoComplete="current-password" required />
      </label>
      {state.error && <p className="error" role="alert">{state.error}</p>}
      <button className="primary" disabled={pending}>Sign in</button>
    </form>
  )
}

/** Submits the surrounding form to `action` for the ticked rows, after asking. */
export function BulkButton({ action, ask, label }: { action: (form: FormData) => Promise<void>; ask: string; label: string }) {
  return (
    <button
      className="danger"
      formAction={action}
      onClick={(e) => {
        const count = e.currentTarget.form?.querySelectorAll('input[name=id]:checked').length
        if (!count) window.alert('Tick at least one meeting first.')
        if (!count || !window.confirm(`${ask} Selected: ${count}. This cannot be undone.`)) e.preventDefault()
      }}
    >
      {label}
    </button>
  )
}

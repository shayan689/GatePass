import { cache } from 'react'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { createServerClient } from '@supabase/ssr'
import tls from 'node:tls'
import nodemailer from 'nodemailer'
import QRCode from 'qrcode'
import { mailHtml } from './mail'
import { fmtDate, fmtTime, isEmail, sessionCookie } from './core'
import { LOGO_PNG } from './logo'

// Public values are passed in spelled out, because the Cloudflare build only fills in literal process.env names.
function required(name: string, value = process.env[name]): string {
  if (!value) throw new Error(`Missing environment variable ${name}`)
  return value
}

export async function db() {
  const store = await cookies()
  return createServerClient(
    required('NEXT_PUBLIC_SUPABASE_URL', process.env.NEXT_PUBLIC_SUPABASE_URL),
    required('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY),
    {
      cookieOptions: sessionCookie(),
      cookies: {
        getAll: () => store.getAll(),
        setAll: (list) => {
          try {
            list.forEach(({ name, value, options }) => store.set(name, value, options))
          } catch {
            // Server Components cannot set cookies; proxy.ts refreshes the session.
          }
        },
      },
    },
  )
}

export type Staff = { id: string; name: string; role: 'host' | 'guard' }

export const currentStaff = cache(async (): Promise<Staff | null> => {
  const supabase = await db()
  const { data } = await supabase.auth.getUser()
  if (!data.user) return null
  const { data: staff } = await supabase.from('staff').select().eq('id', data.user.id).maybeSingle()
  return staff
})

/** Redirects unless signed in; 'host' pages send guards to the gate. */
export async function requireStaff(role?: 'host'): Promise<Staff> {
  const staff = await currentStaff()
  if (!staff) redirect('/login')
  if (role === 'host' && staff.role !== 'host') redirect('/gate')
  return staff
}

/** Throws the database error so a failed query is never shown as an empty list. */
export function unwrap<R extends { data: unknown; error: { message: string } | null }>(res: R): NonNullable<R['data']> {
  if (res.error) throw new Error(res.error.message)
  return res.data as NonNullable<R['data']>
}

export const passLink = (token: string) => `${required('APP_URL')}/p/${token}`

type Meeting = { title: string; room: string; host_name: string; starts_at: string; ends_at: string }
type Pass = { id: string; name: string; contact: string; token: string }

type Attachment = { filename: string; cid: string; content: Buffer }
type Message = { subject: string; lines: string[]; html: string; qr?: string }

export function mailer() {
  const transport = nodemailer.createTransport({ url: process.env.SMTP_URL, connectionTimeout: 5000 })
  const { protocol, hostname, port } = new URL(process.env.SMTP_URL!)
  // nodemailer connects to an IP address it looked up itself, which Cloudflare refuses, so smtps connects by name.
  // shortcut: only smtps (port 465). A STARTTLS server on port 587 would need the same before it works on Cloudflare.
  if (protocol === 'smtps:') {
    transport.getSocket = (_, done) => {
      const socket = tls.connect({ host: hostname, port: Number(port) || 465, servername: hostname })
      const fail = (error: Error) => {
        clearTimeout(timer)
        socket.destroy()
        done(error, false)
      }
      const timer = setTimeout(() => fail(Object.assign(new Error('Mail server did not answer'), { code: 'ETIMEDOUT' })), 5000)
      socket.once('error', fail)
      socket.once('secureConnect', () => {
        clearTimeout(timer)
        socket.off('error', fail)
        done(null, { connection: socket, secured: true })
      })
    }
  }
  return transport
}

/** Sends one message to each pass that has an email address. */
async function mailVisitors(passes: Pass[], write: (p: Pass) => Message) {
  const targets = passes.filter((p) => isEmail(p.contact))
  if (!process.env.SMTP_URL || targets.length === 0) return { sentIds: [] as string[], failed: targets.length }
  const transport = mailer()
  const results = await Promise.allSettled(
    targets.map(async (p) => {
      const { subject, lines, html, qr } = write(p)
      // Images travel inside the email, so they show even where this server cannot be reached.
      const attachments: Attachment[] = [{ filename: 'vsp-logo.png', content: Buffer.from(LOGO_PNG, 'base64'), cid: 'logo' }]
      if (qr) attachments.push({ filename: 'gatepass-qr.png', content: await QRCode.toBuffer(qr, { width: 400, margin: 2, color: { dark: '#011d6b' } }), cid: 'qr' })
      await transport.sendMail({ from: { name: 'VSP AI & Robotics', address: required('MAIL_FROM') }, to: p.contact, subject, text: lines.join('\n'), html, attachments })
      return p.id
    }),
  )
  const sentIds = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
  results.forEach((r) => r.status === 'rejected' && console.error('Visitor email failed:', r.reason?.code, r.reason?.responseCode))
  return { sentIds, failed: targets.length - sentIds.length }
}

const when = (m: Meeting) => `${fmtDate(m.starts_at)}, ${fmtTime(m.starts_at)} to ${fmtTime(m.ends_at)}, ${m.room}`

const rows = (m: Meeting): [string, string][] => [
  ['Meeting', m.title],
  ['Date', fmtDate(m.starts_at)],
  ['Time', `${fmtTime(m.starts_at)} to ${fmtTime(m.ends_at)}`],
  ['Room', m.room],
  ['Host', m.host_name],
]

/** Emails each pass link. Returns how many were sent and failed. */
export async function sendPasses(meeting: Meeting, passes: Pass[], prefix = '') {
  const { sentIds, failed } = await mailVisitors(passes, (p) => ({
    subject: `${prefix}Your gatepass for ${fmtDate(meeting.starts_at)}`,
    lines: [
      `Hello ${p.name},`,
      '',
      `Looking forward to seeing you with ${meeting.host_name} at VSP AI & Robotics.`,
      meeting.title,
      when(meeting),
      '',
      `Open your gatepass and show the code at the gate: ${passLink(p.token)}`,
    ],
    qr: passLink(p.token),
    html: mailHtml({
      heading: prefix ? 'Your meeting has a new time' : 'Your gatepass',
      name: p.name,
      intro: `Looking forward to seeing you with ${meeting.host_name} at VSP AI & Robotics.`,
      rows: rows(meeting),
      link: passLink(p.token),
    }),
  }))
  if (sentIds.length) {
    const supabase = await db()
    unwrap(await supabase.from('passes').update({ emailed_at: new Date().toISOString() }).in('id', sentIds).select('id'))
  }
  return { sent: sentIds.length, failed }
}

export async function sendCancellations(meeting: Meeting, passes: Pass[]) {
  const { sentIds, failed } = await mailVisitors(passes, (p) => ({
    subject: `Cancelled: your visit on ${fmtDate(meeting.starts_at)}`,
    lines: [
      `Hello ${p.name},`,
      '',
      'This meeting at VSP AI & Robotics has been cancelled. Your gatepass will not work at the gate.',
      meeting.title,
      when(meeting),
      '',
      `Questions? Please contact ${meeting.host_name}.`,
    ],
    html: mailHtml({
      heading: 'Meeting cancelled',
      name: p.name,
      intro: `This meeting at VSP AI & Robotics has been cancelled, and your gatepass will not work at the gate. Questions? Please contact ${meeting.host_name}.`,
      rows: rows(meeting),
      cancelled: true,
    }),
  }))
  return { sent: sentIds.length, failed }
}

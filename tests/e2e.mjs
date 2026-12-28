// Full flow in Chrome against a running app and the local Supabase: npm run test:e2e
import assert from 'node:assert/strict'
import { writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { createClient } from '@supabase/supabase-js'
import QRCode from 'qrcode'

// The in-app camera only works on localhost or https; pass links may use the network address.
const APP = process.env.E2E_URL ?? 'http://localhost:3000'
const DB = process.env.NEXT_PUBLIC_SUPABASE_URL
assert.match(DB, /127\.0\.0\.1|localhost/, 'e2e only runs against a local database')
const shots = process.env.SHOTS ?? join(tmpdir(), 'gatepass-e2e')
mkdirSync(shots, { recursive: true })

const admin = createClient(DB, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } })
const run = Date.now()
// The office's day, matching lib/core.ts.
const isoDay = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(ms)
const password = 'e2e-password-123'
const users = []
async function addStaff(role, name) {
  const email = `${role}-${run}@test.local`
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  assert.ifError(error)
  users.push(data.user.id)
  assert.ifError((await admin.from('staff').insert({ id: data.user.id, name, role })).error)
  return email
}

/** A still video of a QR code, fed to Chrome as its camera. */
function qrVideo(token) {
  const { modules } = QRCode.create(token)
  const scale = 10
  const side = (modules.size + 8) * scale
  const y = Buffer.alloc(side * side, 255)
  for (let r = 0; r < side; r++) {
    for (let c = 0; c < side; c++) {
      const mr = Math.floor(r / scale) - 4
      const mc = Math.floor(c / scale) - 4
      if (mr >= 0 && mc >= 0 && mr < modules.size && mc < modules.size && modules.get(mr, mc)) y[r * side + c] = 0
    }
  }
  const chroma = Buffer.alloc((side * side) / 2, 128)
  const file = join(shots, 'camera.y4m')
  writeFileSync(file, Buffer.concat([Buffer.from(`YUV4MPEG2 W${side} H${side} F10:1 C420jpeg\nFRAME\n`), y, chroma]))
  return file
}

const clock = (d) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }).format(d)
const quarter = (ms) => clock(ms - (ms % (15 * 60_000)))
const launch = (args = []) => chromium.launch({ channel: 'chrome', args })
const errors = []
async function newPage(browser, viewport) {
  const page = await (await browser.newContext({ viewport, permissions: ['camera'] })).newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('dialog', (d) => d.accept())
  return page
}
async function signIn(page, email) {
  await page.goto(`${APP}/login`)
  await page.getByLabel('Work email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL((u) => !u.pathname.startsWith('/login'))
}
const shot = (page, name) => page.screenshot({ path: join(shots, `${name}.png`) })
const step = (s) => process.stdout.write(`ok - ${s}\n`)

const title = `E2E review ${run}`
let browser, camera
try {
  const hostEmail = await addStaff('host', 'CEO')
  const guardEmail = await addStaff('guard', 'Main gate')

  browser = await launch()
  const host = await newPage(browser, { width: 1280, height: 850 })
  await host.goto(`${APP}/`)
  assert.match(host.url(), /\/login$/)
  step('signed-out visitors are sent to sign in')

  await host.getByLabel('Work email').fill(hostEmail)
  await host.getByLabel('Password').fill('wrong-password')
  await host.getByRole('button', { name: 'Sign in' }).click()
  await host.getByText(/Wrong email/).waitFor()
  assert.equal(await host.getByLabel('Work email').inputValue(), hostEmail)
  step('a wrong password keeps the email')

  const stranger = await (await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': `203.0.113.${run % 250}` } })).newPage()
  await stranger.goto(`${APP}/login`)
  for (let i = 0; i < 6; i++) {
    await stranger.getByLabel('Work email').fill('nobody@test.local')
    await stranger.getByLabel('Password').fill(`guess-${i}`)
    await stranger.getByRole('button', { name: 'Sign in' }).click()
    await stranger.getByRole('button', { name: 'Sign in', disabled: false }).waitFor()
    await stranger.getByRole('alert').filter({ hasText: i < 5 ? 'Wrong email' : 'Too many' }).waitFor()
  }
  await stranger.close()
  step('a stranger guessing passwords is stopped, and staff can still sign in')

  await signIn(host, hostEmail)
  // A Secure cookie on a plain-http address is dropped by some browsers: signed in, then out on the next click.
  const session = (await host.context().cookies()).find((c) => c.name.includes('auth-token'))
  assert.equal(session?.secure, APP.startsWith('https:'))
  await host.getByRole('link', { name: 'New meeting' }).first().click()
  await host.waitForURL(/\/meetings\/new$/)
  step('the session survives moving between pages')
  await host.getByLabel('Meeting title').fill(title)
  await host.getByLabel('Room').fill('Boardroom')
  const now = Date.now()
  await host.getByLabel('Starts').selectOption(quarter(now))
  await host.getByLabel('Ends').selectOption(isoDay(now + 60 * 60_000) === isoDay(now) ? quarter(now + 60 * 60_000) : '23:45')
  await host.getByRole('button', { name: 'Issue gatepasses' }).click()
  await host.getByText('Add at least one visitor.').waitFor()
  assert.equal(await host.getByLabel('Meeting title').inputValue(), title)
  step('an error keeps what was typed')

  await host.getByRole('button', { name: 'Paste a list' }).click()
  await host.getByLabel('One visitor per line').fill(`Asha Rao, asha-${run}@example.com, Northwind\nDaniel Cho, +91 90000 00001, Contoso`)
  await host.getByRole('button', { name: 'Add these visitors' }).click()
  await host.getByRole('button', { name: 'Issue gatepasses' }).click()
  await host.getByText('2 issued, 1 emailed').waitFor()
  await shot(host, 'meeting')
  step('two passes issued from a pasted list, one emailed')

  await host.goto(`${APP}/login`)
  assert.ok(!host.url().endsWith('/login'), 'a signed-in user is still shown the sign-in page')
  assert.equal((await host.request.get(`${APP}/icon.png`)).status(), 200)
  step('signed-in users skip the sign-in page; the tab has an icon')

  await host.setViewportSize({ width: 375, height: 800 })
  await host.goto(`${APP}/meetings`)
  await host.getByRole('link', { name: title }).click()
  const revoke = host.getByRole('button', { name: 'Revoke' }).first()
  await revoke.waitFor()
  const box = await revoke.boundingBox()
  assert.ok(box.x + box.width <= 375, `Revoke ends at ${box.x + box.width}px on a 375px phone`)
  await host.setViewportSize({ width: 1280, height: 850 })
  step('pass buttons are on screen on a phone')

  const mail = await (await fetch(`http://127.0.0.1:54324/api/v1/search?query=${encodeURIComponent(`to:asha-${run}@example.com`)}`)).json()
  assert.equal(mail.messages.length, 1)
  const body = await (await fetch(`http://127.0.0.1:54324/api/v1/message/${mail.messages[0].ID}`)).json()
  const link = body.Text.match(/https?:\S+\/p\/[0-9a-f]{32}/)[0]
  const token = link.split('/').pop()
  step('the email holds the pass link')

  const visitor = await newPage(browser, { width: 390, height: 844 })
  await visitor.goto(`${APP}/p/${token}`)
  await visitor.getByRole('img', { name: 'Gatepass QR code' }).waitFor()
  await shot(visitor, 'pass')
  step('the visitor sees their QR code without signing in')

  camera = await launch(['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${qrVideo(link)}`])
  const guard = await newPage(camera, { width: 390, height: 844 })
  await signIn(guard, guardEmail)
  await guard.waitForURL(/\/gate$/)
  await guard.goto(`${APP}/history`)
  assert.match(guard.url(), /\/gate$/)
  step('a guard can only reach the gate')

  await guard.getByRole('button', { name: 'Scan gatepass' }).click()
  await guard.getByRole('heading', { name: 'Valid' }).waitFor()
  await shot(guard, 'valid')
  await guard.getByRole('button', { name: 'Check in' }).click()
  await guard.getByRole('heading', { name: 'Checked in' }).waitFor()
  await guard.getByRole('button', { name: 'Done' }).click()
  step('camera scan reads the code and checks the visitor in')

  await guard.goto(`${APP}/p/${token}`)
  await guard.getByRole('link', { name: 'Check in at gate' }).click()
  await guard.getByRole('heading', { name: 'Already inside' }).waitFor()
  await guard.getByRole('button', { name: 'Done' }).click()
  assert.equal(await visitor.getByRole('link', { name: 'Check in at gate' }).count(), 0)
  step('a guard who used the phone camera reaches the gate screen; visitors see no button')

  await guard.getByRole('button', { name: 'Scan gatepass' }).click()
  await guard.getByRole('heading', { name: 'Already inside' }).waitFor()
  await shot(guard, 'inside')
  await guard.getByRole('button', { name: 'Check out' }).click()
  await guard.getByRole('heading', { name: 'Refused' }).waitFor()
  await guard.getByRole('button', { name: 'Done' }).click()
  step('a second scan is flagged, check-out uses up the pass')

  const stale = await host.context().newPage()
  await host.reload()
  await stale.goto(host.url())
  await host.getByRole('row', { name: /Daniel Cho/ }).getByRole('button', { name: 'Revoke' }).click()
  await host.getByText('Revoked', { exact: true }).waitFor()
  await guard.getByLabel('Or search today').fill('Daniel')
  await guard.getByRole('button', { name: 'Search' }).click()
  await guard.getByRole('button', { name: 'Daniel Cho, Contoso' }).first().click()
  await guard.getByText('This pass was revoked.').waitFor()
  step('a revoked pass is refused when found by name')
  await guard.getByRole('button', { name: 'Done' }).click()
  await guard.getByRole('button', { name: `Daniel Cho, Contoso, ${title}` }).waitFor()
  step('search results name the meeting')
  await guard.getByRole('button', { name: `Daniel Cho, Contoso, ${title}` }).click()
  await shot(guard, 'revoked')

  await host.goto(stale.url())
  await stale.reload()
  await stale.getByRole('button', { name: 'Cancel meeting' }).waitFor()
  await host.getByRole('button', { name: 'Cancel meeting' }).click()
  await host.getByText('Cancelled', { exact: true }).first().waitFor()
  await stale.getByRole('button', { name: 'Email again' }).click()
  await stale.getByText('can no longer be sent').waitFor()
  step('a stale tab cannot email a dead pass')
  await stale.goto(stale.url())

  await admin.from('passes').update({ company: 'C'.repeat(100) }).eq('token', token)
  for (const [page, path] of [[visitor, `/p/${token}`], [host, '/history'], [host, '/']]) {
    await page.goto(`${APP}${path}`)
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    assert.ok(extra <= 0, `${path} scrolls sideways by ${extra}px`)
  }
  step('one long word does not stretch the page')
  await admin.from('passes').update({ company: 'Northwind' }).eq('token', token)

  await host.goto(`${APP}/`)
  await host.getByRole('heading', { name: 'Today' }).waitFor()
  await shot(host, 'today')
  await host.goto(`${APP}/history?q=Asha`)
  const csv = await (await host.request.get(`${APP}/history/export?q=Asha`)).text()
  assert.match(csv, /"Asha Rao","Northwind"/)
  assert.equal((await visitor.request.get(`${APP}/history/export`)).status(), 403)
  step('history exports for hosts and refuses everyone else')

  const { data: later } = await admin.from('meetings')
    .insert({ title, room: 'R1', host_name: 'E2E', starts_at: new Date(Date.now() + 3600e3).toISOString(), ends_at: new Date(Date.now() + 7200e3).toISOString() })
    .select('id').single()
  await admin.from('passes').insert({ meeting_id: later.id, name: 'Priya N', contact: `priya-${run}@example.com` })
  await host.goto(`${APP}/meetings/${later.id}`)
  await host.getByText('Postpone or edit meeting').click()
  await host.getByLabel('Date').fill(new Date(Date.now() + 3 * 86400e3).toISOString().slice(0, 10))
  await host.getByRole('button', { name: 'Save changes' }).click()
  await host.getByText('Meeting moved. 1 emailed the new time').waitFor()
  step('postponing emails visitors the new time')

  await host.getByRole('button', { name: 'Cancel meeting' }).click()
  await host.getByText('Meeting cancelled. 1 emailed').waitFor()
  const sent = await (await fetch(`http://127.0.0.1:54324/api/v1/search?query=${encodeURIComponent(`to:priya-${run}@example.com`)}`)).json()
  assert.equal(sent.messages.filter((m) => m.Subject.startsWith('Cancelled: ')).length, 1)
  step('cancelling emails the visitors')

  await host.getByRole('button', { name: 'Delete meeting' }).click()
  await host.waitForURL(`${APP}/meetings`)
  assert.equal((await admin.from('meetings').select('id').eq('id', later.id)).data.length, 0)
  step('an unused meeting can be deleted')

  const add = async (room, from, to) => (await admin.from('meetings')
    .insert({ title, room, host_name: 'E2E', starts_at: new Date(Date.now() + from * 60e3).toISOString(), ends_at: new Date(Date.now() + to * 60e3).toISOString() })
    .select('id').single()).data.id
  const [future, missed, attended] = [await add('Bulk-future', 60, 120), await add('Bulk-missed', -120, -60), await add('Bulk-attended', -120, -60)]
  await admin.from('passes').insert({ meeting_id: attended, name: 'Was Here', contact: 'here@example.com', checked_in_at: new Date().toISOString() })
  await host.goto(`${APP}/meetings`)
  const past = host.getByRole('region', { name: 'Past meetings' })
  await past.getByRole('row', { name: /Bulk-missed/ }).waitFor()
  assert.equal(await past.getByRole('row', { name: /Bulk-future/ }).count(), 0)
  step('ended meetings are listed under Past meetings')

  const tick = (room) => host.getByRole('row', { name: new RegExp(room) }).getByRole('checkbox').check()
  await tick('Bulk-future')
  await host.getByRole('button', { name: 'Cancel selected' }).click()
  await host.getByText('1 cancelled.').waitFor()
  assert.ok((await admin.from('meetings').select('cancelled_at').eq('id', future).single()).data.cancelled_at)
  for (const room of ['Bulk-future', 'Bulk-missed', 'Bulk-attended']) await tick(room)
  await host.getByRole('button', { name: 'Delete selected' }).click()
  await host.getByText('2 deleted. 1 kept, because a visitor checked in.').waitFor()
  const left = (await admin.from('meetings').select('id').in('id', [future, missed, attended])).data.map((m) => m.id)
  assert.deepEqual(left, [attended])
  step('several meetings can be cancelled or deleted at once, and attended ones are kept')

  assert.deepEqual(errors, [])
  step('no page errors')
  process.stdout.write(`Screenshots: ${shots}\n`)
} finally {
  await browser?.close()
  await camera?.close()
  await admin.from('meetings').delete().eq('title', title)
  for (const id of users) await admin.auth.admin.deleteUser(id)
}

// Needs the Cloudflare preview on port 3000 (npm run start:vinext -- --port 3000) and the local database.
// Correct passwords never trip the app's own wrong-password counter, so a refusal here is Cloudflare's shared limit.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createClient } from '@supabase/supabase-js'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
if (!url.includes('127.0.0.1')) throw new Error('only runs against a local database')
const APP = process.env.E2E_URL ?? 'http://localhost:3000'
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } })
const email = `limit-${Date.now()}@test.local`, password = crypto.randomUUID()
const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
if (error) throw error
await admin.from('staff').insert({ id: data.user.id, name: 'Limit check', role: 'host' })
const browser = await chromium.launch({ channel: 'chrome' })
try {
  let refusedAt = 0
  for (let attempt = 1; attempt <= 15 && !refusedAt; attempt++) {
    // Its own made-up address, so the count is not shared with other test runs.
    const page = await (await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': `10.9.${data.user.id.slice(0, 2)}` } })).newPage()
    await page.goto(`${APP}/login`)
    await page.getByLabel('Work email').fill(email)
    await page.getByLabel('Password').fill(password)
    await page.getByRole('button', { name: 'Sign in' }).click()
    const refused = page.getByText('Too many sign-in attempts')
    await Promise.race([refused.waitFor(), page.waitForURL((u) => !u.pathname.startsWith('/login'))])
    if (await refused.isVisible()) refusedAt = attempt
    await page.context().close()
  }
  assert.equal(refusedAt, 11, 'the eleventh attempt within a minute is refused')
  process.stdout.write('ok - more than ten sign-in attempts a minute are refused\n')
} finally {
  await browser.close()
  await admin.auth.admin.deleteUser(data.user.id)
}

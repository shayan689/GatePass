// Runs against the local Supabase stack: npm run test:db
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createClient } from '@supabase/supabase-js'

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL
const ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
// These tests create and delete users and rows, so never point them at a real project.
assert.match(URL, /127\.0\.0\.1|localhost/, 'test:db only runs against a local database')

const opts = { auth: { persistSession: false, autoRefreshToken: false } }
const admin = createClient(URL, process.env.SUPABASE_SECRET_KEY, opts)
const anon = createClient(URL, ANON, opts)
const run = Date.now()
const users = []
const meetingIds = []
let host, guard, outsider

async function signedIn(name, role) {
  const email = `${name}-${run}@test.local`
  const password = 'test-password-123'
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  assert.ifError(error)
  users.push(data.user.id)
  if (role) assert.ifError((await admin.from('staff').insert({ id: data.user.id, name, role })).error)
  const client = createClient(URL, ANON, opts)
  assert.ifError((await client.auth.signInWithPassword({ email, password })).error)
  return client
}

const minutes = (n) => new Date(Date.now() + n * 60_000).toISOString()

async function newPass(startMin, endMin) {
  const { data: meeting, error } = await host
    .from('meetings')
    .insert({ title: 'T', room: 'R', host_name: 'CEO', starts_at: minutes(startMin), ends_at: minutes(endMin) })
    .select()
    .single()
  assert.ifError(error)
  meetingIds.push(meeting.id)
  const res = await admin.from('passes').insert({ meeting_id: meeting.id, name: 'Asha', contact: 'a@example.com' }).select().single()
  assert.ifError(res.error)
  return res.data
}

const gate = (client, fn, pass) => client.rpc(fn, { p_token: pass.token })
const status = async (fn, pass) => (await gate(guard, fn, pass)).data.status

before(async () => {
  host = await signedIn('host', 'host')
  guard = await signedIn('guard', 'guard')
  outsider = await signedIn('outsider', null)
})

after(async () => {
  if (meetingIds.length) await admin.from('meetings').delete().in('id', meetingIds)
  for (const id of users) await admin.auth.admin.deleteUser(id)
})

test('token is 32 random hex characters', async () => {
  const pass = await newPass(-5, 60)
  assert.match(pass.token, /^[0-9a-f]{32}$/)
})

test('a valid pass checks in once, then reports already inside, then checks out', async () => {
  const pass = await newPass(-5, 60)
  assert.equal(await status('gate_status', pass), 'valid')
  assert.equal(await status('gate_check_in', pass), 'checked_in')
  assert.equal(await status('gate_check_in', pass), 'inside')
  assert.equal(await status('gate_check_out', pass), 'used')
  assert.equal(await status('gate_check_in', pass), 'used')
})

test('two simultaneous check-ins admit only one', async () => {
  const pass = await newPass(-5, 60)
  const results = await Promise.all([status('gate_check_in', pass), status('gate_check_in', pass)])
  assert.deepEqual(results.sort(), ['checked_in', 'inside'])
})

test('early, expired, revoked and cancelled passes are refused', async () => {
  const early = await newPass(120, 180)
  const expired = await newPass(-180, -120)
  const revoked = await newPass(-5, 60)
  const cancelled = await newPass(-5, 60)
  assert.ifError((await host.from('passes').update({ revoked_at: minutes(0) }).eq('id', revoked.id)).error)
  assert.ifError((await host.from('meetings').update({ cancelled_at: minutes(0) }).eq('id', cancelled.meeting_id)).error)
  for (const [pass, expected] of [[early, 'too_early'], [expired, 'expired'], [revoked, 'revoked'], [cancelled, 'cancelled']]) {
    assert.equal(await status('gate_check_in', pass), expected)
  }
})

test('entry opens 30 minutes before the start', async () => {
  assert.equal(await status('gate_status', await newPass(20, 80)), 'valid')
})

test('pass lists carry the same status as the gate', async () => {
  const pass = await newPass(-180, -120)
  const { data, error } = await guard.from('passes').select('name, status').eq('id', pass.id).single()
  assert.ifError(error)
  assert.equal(data.status, 'expired')
})

test('an unknown code is reported as not found', async () => {
  assert.equal(await status('gate_status', { token: 'nope' }), 'not_found')
})

test('guards can read but cannot create or change passes and meetings', async () => {
  const pass = await newPass(-5, 60)
  assert.equal((await guard.from('passes').select().eq('id', pass.id)).data.length, 1)
  await guard.from('passes').update({ name: 'Changed' }).eq('id', pass.id)
  assert.equal((await host.from('passes').select().eq('id', pass.id).single()).data.name, 'Asha')
  const ins = await guard.from('meetings').insert({ title: 'x', room: 'x', host_name: 'x', starts_at: minutes(0), ends_at: minutes(5) })
  assert.ok(ins.error)
})

test('non-staff and anonymous visitors see nothing and cannot use the gate', async () => {
  const pass = await newPass(-5, 60)
  for (const client of [outsider, anon]) {
    assert.equal((await client.from('passes').select()).data?.length ?? 0, 0)
    assert.equal((await client.from('staff').select()).data?.length ?? 0, 0)
    assert.ok((await gate(client, 'gate_check_in', pass)).error)
  }
})

test('the public pass shows one visitor and never the contact details', async () => {
  const pass = await newPass(-5, 60)
  const { data } = await anon.rpc('public_pass', { p_token: pass.token })
  assert.equal(data.name, 'Asha')
  assert.equal(data.status, 'valid')
  assert.equal(data.contact, undefined)
  assert.equal((await anon.rpc('public_pass', { p_token: 'nope' })).data, null)
})

test('a host cannot add visitors to a cancelled or ended meeting', async () => {
  const open = await newPass(-5, 60)
  const ended = await newPass(-180, -120)
  const cancelled = await newPass(-5, 60)
  assert.ifError((await host.from('meetings').update({ cancelled_at: minutes(0) }).eq('id', cancelled.meeting_id)).error)
  const add = (pass) => host.from('passes').insert({ meeting_id: pass.meeting_id, name: 'Late', contact: 'l@example.com' })
  assert.ifError((await add(open)).error)
  assert.ok((await add(ended)).error)
  assert.ok((await add(cancelled)).error)
})

test('old meetings and their visitors are purged, recent ones kept, by the server only', async () => {
  const recent = await newPass(-180, -120)
  const old = await newPass(-4000 * 1440, -4000 * 1440 + 60)
  assert.ok((await host.rpc('purge_visits', { p_days: 3650 })).error)
  assert.ifError((await admin.rpc('purge_visits', { p_days: 3650 })).error)
  const left = (await admin.from('passes').select('id').in('id', [recent.id, old.id])).data
  assert.deepEqual(left.map((p) => p.id), [recent.id])
})

test('a host can delete a meeting only while nobody has checked in', async () => {
  const unused = await newPass(-5, 60)
  const used = await newPass(-5, 60)
  assert.ifError((await admin.from('passes').update({ checked_in_at: minutes(0) }).eq('id', used.id)).error)
  const remove = (id) => host.from('meetings').delete().eq('id', id).select('id')
  assert.equal((await remove(used.meeting_id)).data.length, 0)
  assert.equal((await remove(unused.meeting_id)).data.length, 1)
  assert.equal((await admin.from('passes').select('id').eq('id', unused.id)).data.length, 0)
})

test('a host cannot rewrite the entry record through the API', async () => {
  const pass = await newPass(-5, 60)
  assert.ifError((await admin.from('passes').update({ checked_in_at: minutes(0) }).eq('id', pass.id)).error)
  for (const change of [{ checked_in_at: null }, { checked_out_at: minutes(0) }, { token: 'chosen' }, { meeting_id: pass.meeting_id }]) {
    assert.ok((await host.from('passes').update(change).eq('id', pass.id)).error, Object.keys(change)[0])
  }
  assert.ok((await host.from('passes').insert({ meeting_id: pass.meeting_id, name: 'n', contact: 'abc', checked_in_at: minutes(0) })).error)
  assert.ifError((await host.from('passes').update({ revoked_at: minutes(0) }).eq('id', pass.id)).error)
})

test('a meeting cannot end before it starts', async () => {
  const { error } = await host
    .from('meetings')
    .insert({ title: 'x', room: 'x', host_name: 'x', starts_at: minutes(10), ends_at: minutes(5) })
  assert.ok(error)
})

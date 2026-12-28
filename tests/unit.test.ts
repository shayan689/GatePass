import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseVisitors, checkVisitors, isEmail, toCsv, toInstant, dayRange, codeFrom, createLimiter, meetingTimes } from '../lib/core.ts'
import { mailHtml } from '../lib/mail.ts'

test('parses a pasted list, skipping blank lines', () => {
  assert.deepEqual(parseVisitors('Asha Rao, asha@example.com, Northwind\n\n Daniel Cho,+91 90000 00001 \n'), [
    { name: 'Asha Rao', contact: 'asha@example.com', company: 'Northwind' },
    { name: 'Daniel Cho', contact: '+91 90000 00001', company: '' },
  ])
})

test('parses tab-separated rows copied from a spreadsheet, keeping commas in company', () => {
  assert.deepEqual(parseVisitors('Meera\tm@example.com\tAcme, Inc'), [
    { name: 'Meera', contact: 'm@example.com', company: 'Acme, Inc' },
  ])
})

test('rejects missing names, missing contacts and an empty list', () => {
  assert.match(checkVisitors([]) ?? '', /at least one/)
  assert.match(checkVisitors([{ name: '', contact: 'a@b.co', company: '' }]) ?? '', /Visitor 1/)
  assert.match(checkVisitors([{ name: 'A', contact: '', company: '' }]) ?? '', /Visitor 1/)
  assert.equal(checkVisitors([{ name: 'A', contact: 'a@b.co', company: '' }]), null)
  assert.equal(checkVisitors([{ name: 'A', contact: '+91 (90000) 000-01', company: '' }]), null)
  for (const contact of ['kjwebfj', 'a@b', '12345', 'call 9000000001']) {
    assert.match(checkVisitors([{ name: 'A', contact, company: '' }]) ?? '', /Visitor 1/, contact)
  }
})

test('tells email from phone', () => {
  assert.ok(isEmail('a@b.co'))
  assert.ok(!isEmail('+91 90000 00001'))
  assert.ok(!isEmail('a@b.co, c@d.co'))
})

test('csv quotes values and defuses spreadsheet formulas', () => {
  assert.equal(toCsv([['a"b', '=1+1', '+91', null]]), '"a""b","\'=1+1","\'+91",""')
})

test('office date and time become a UTC instant', () => {
  assert.equal(toInstant('2026-12-30', '11:00'), '2026-12-30T05:30:00.000Z')
  assert.equal(toInstant('2026-12-30', ''), null)
  assert.equal(toInstant('nonsense', '11:00'), null)
})

test('a day runs from office midnight to office midnight', () => {
  assert.deepEqual(dayRange(new Date('2026-12-29T20:00:00Z')), ['2026-12-29T18:30:00.000Z', '2026-12-30T18:30:00.000Z'])
})

test('the gate reads the code from a pass link or a bare code', () => {
  const token = 'f19ad20c3f39459aaf73039ca9cfa1f7'
  assert.equal(codeFrom(`http://192.168.0.75:3000/p/${token}`), token)
  assert.equal(codeFrom(` ${token} `), token)
  assert.equal(codeFrom('https://example.com/other'), 'https://example.com/other')
})

test('blocks an address after five failures, until the window passes', () => {
  const limit = createLimiter(5, 1000)
  for (let i = 0; i < 5; i++) {
    assert.equal(limit.blocked('a', 0), false)
    limit.fail('a', 0)
  }
  assert.equal(limit.blocked('a', 999), true)
  assert.equal(limit.blocked('b', 999), false)
  assert.equal(limit.blocked('a', 1000), false)
})

test('visitor email shows the details and never runs what was typed', () => {
  const html = mailHtml({
    heading: 'Your gatepass', name: '<img src=x onerror=alert(1)>', intro: 'A & B is expecting you.',
    rows: [['Meeting', '"Review" <b>']], link: 'http://x/p/abc',
  })
  assert.ok(!html.includes('<img src=x') && !html.includes('<b>'))
  assert.match(html, /&lt;img src=x/)
  assert.match(html, /cid:qr/)
  assert.match(html, /href="http:\/\/x\/p\/abc"/)
  assert.ok(!mailHtml({ heading: 'Cancelled', name: 'A', intro: 'Off.', rows: [] }).includes('cid:qr'))
})

test('an evening meeting may run past midnight, but an AM/PM slip is not rolled over', () => {
  assert.deepEqual(meetingTimes('2026-12-29', '23:00', '00:30'), ['2026-12-29T17:30:00.000Z', '2026-12-29T19:00:00.000Z'])
  assert.deepEqual(meetingTimes('2026-12-29', '10:00', '11:00'), ['2026-12-29T04:30:00.000Z', '2026-12-29T05:30:00.000Z'])
  const [from, to] = meetingTimes('2026-12-29', '16:45', '07:15')!
  assert.ok(to <= from)
  assert.equal(meetingTimes('', '10:00', '11:00'), null)
})

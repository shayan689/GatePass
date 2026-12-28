// node --env-file=.env.local scripts/reset-password.mjs <email>
import { randomBytes } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

const email = process.argv[2]?.trim().toLowerCase()
if (!email) {
  console.error('Usage: node --env-file=<env file> scripts/reset-password.mjs <email>')
  process.exit(1)
}

const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false },
})
// shortcut: one page of 1000 logins is far more than one office has.
const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 })
if (error) throw error
const user = data.users.find((u) => u.email === email)
if (!user) {
  console.error(`No login with the email ${email}`)
  process.exit(1)
}

const password = randomBytes(12).toString('base64url')
const { error: updateError } = await admin.auth.admin.updateUserById(user.id, { password })
if (updateError) throw updateError
process.stdout.write(`New password for ${email} (shown once): ${password}\n`)

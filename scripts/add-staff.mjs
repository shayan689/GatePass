// npm run add-staff -- <email> <host|guard> "<name>"
import { randomBytes } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

const [email, role, name] = process.argv.slice(2)
if (!email || !['host', 'guard'].includes(role) || !name) {
  console.error('Usage: npm run add-staff -- <email> <host|guard> "<name>"')
  process.exit(1)
}

const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false },
})
const password = randomBytes(12).toString('base64url')
const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
if (error) throw error
const { error: staffError } = await admin.from('staff').insert({ id: data.user.id, name, role })
if (staffError) {
  await admin.auth.admin.deleteUser(data.user.id)
  throw staffError
}
process.stdout.write(`Created ${role} ${email}\nPassword (shown once): ${password}\n`)

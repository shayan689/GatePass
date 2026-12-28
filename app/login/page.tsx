import { redirect } from 'next/navigation'
import { currentStaff } from '@/lib/server'
import { LoginForm } from '../client'

export default async function Login() {
  if (await currentStaff()) redirect('/')
  return (
    <main className="phone" style={{ paddingTop: 72 }}>
      <img src="/vsp-logo.png" alt="VSP AI & Robotics" width={250} style={{ margin: '0 auto 24px' }} />
      <LoginForm />
      <p className="muted" style={{ textAlign: 'center' }}>For VSP staff and security. Visitors do not need to sign in.</p>
    </main>
  )
}

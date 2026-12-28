// Cloudflare entry point: hands the app the shared sign-in limiter, then lets vinext serve the request.
import { env } from 'cloudflare:workers'
import handler from 'vinext/server/fetch-handler'

Object.assign(globalThis, { signInLimit: (env as { SIGN_IN_LIMIT?: unknown }).SIGN_IN_LIMIT })

export default handler

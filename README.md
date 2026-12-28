# VSP Gatepass

A host creates a meeting and adds visitors. Each visitor gets a link with a QR code, and the guard checks them in at the gate.

## Run it on this computer

Needs Node 22 and Docker.

```sh
npm install
npx supabase start          # local database, login and a test mailbox
npm run dev                 # http://localhost:3000
npm run add-staff -- ceo@example.com host "CEO"
npm run add-staff -- gate@example.com guard "Main gate"
```

The QR code holds the pass link. For a phone on the same Wi-Fi to open it, set `APP_URL` to this computer's network address (for example `http://192.168.0.75:3000`) and restart. The in-app camera still needs `localhost` or https.

Local emails are not delivered. Read them at http://127.0.0.1:54324.

`.env.local` needs these (get the first three from `npx supabase status`):

```
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
SUPABASE_SECRET_KEY=        # only for add-staff and tests; do not set it on the web host
APP_URL=http://localhost:3000
SMTP_URL=smtp://127.0.0.1:54325
MAIL_FROM=gatepass@vsp.local
```

## Run against the hosted Supabase project

Put the project URL, publishable key, secret key, `APP_URL` and mail settings in `.env.hosted` (ignored by git), then:

```sh
npm run build:hosted && npm run start:hosted
node --env-file=.env.hosted scripts/add-staff.mjs name@company.com host "Full Name"
```

Run `npm run build` again before testing locally, because the database address is fixed at build time.

## Forgotten password, and backups

```sh
node --env-file=.env.hosted scripts/reset-password.mjs name@company.com   # prints a new password once
npm run backup:hosted                                                     # meetings and visitors, into backups/
```

A backup holds visitor details, so keep it private. Restoring one has not been tried.

## Cloudflare Workers (tested locally, not deployed)

```sh
npm run build:vinext && npm run start:vinext   # preview with the local database
npm run build:cloudflare                       # build against the Supabase project
```

The preview reads `APP_URL`, `SMTP_URL` and `MAIL_FROM` from `.dev.vars` if it exists, otherwise from `.env.local`. Point it at the test inbox before running browser tests.

To publish, `npm run deploy:cloudflare`, then set `APP_URL`, `SMTP_URL` and `MAIL_FROM` as Worker secrets. Mail must use `smtps://` (port 465). On Cloudflare, sign-in is also limited to 10 attempts a minute per network address (`cloudflare.config.ts`); Cloudflare counts per location and only approximately. `npm run test:cloudflare` checks it against the local preview.

## Tests

```sh
npm test            # pure logic
npm run test:db     # gate rules and access policies, local database only
npm run test:e2e    # whole flow in Chrome, with `npm run build && npm start` running
```

## Going live

1. Create a Supabase project, run `npx supabase link` then `npx supabase db push`.
2. In Supabase, turn off new user sign-ups (Authentication settings).
3. Host the Next.js app somewhere with **https** (the guard's camera needs it) and set the variables above, with a real mail server in `SMTP_URL`. Use `smtps://`, or add `?requireTLS=true`, so pass links are never sent unencrypted.
4. In Supabase, set the minimum password length to 12 and a session time limit.
5. Put the app behind the web host's proxy. Five wrong passwords block an address for five minutes, and the address is read from the proxy's `x-forwarded-for` header; without a proxy a caller can fake it.
6. Run `add-staff` once per person, pointing `.env.local` at the live project.

## Rules and limits

- Entry opens 30 minutes before the start and closes at the end time.
- A pass admits one person once. Someone who leaves and comes back needs a new pass.
- One office, times in India Standard Time (`lib/core.ts`).
- A meeting starting 6 PM or later may end up to 6 AM the next day.
- Meetings and their visitors are deleted 90 days after the meeting ends, every night. Change the number in a new migration that reschedules the `purge-visits` job.
- Anyone who has a visitor's link can show that pass. The guard should check the name.

# Staging runbook

How to stand up a staging copy of Excel Connect Hub on **Supabase** (database and image storage), **Render** (API) and **Vercel** (website), then prove it works with `scripts/smoke-staging.mjs`. Budget 30 to 45 minutes. Everything here runs on free plans.

**Status of this document.** Render's settings were read from Render's own docs and Supabase's connection and key settings from Supabase's docs on 2026-11-09 (links inline). `render.yaml`, `AUTO_MIGRATE` and the smoke script were rehearsed against a local stack. **Nothing has been run on real Render, Supabase or Vercel yet**: the first real run is yours, and the smoke script (section 6) is how we find out what differs.

## What you will have at the end

```
Browser ──► Vercel (frontend, Root Directory = frontend)
   │
   └──────► Render (API, render.yaml)  ──► Supabase Postgres (session pooler, TLS)
                                      └──► Supabase Storage (public bucket "media")
```

## Free-plan facts that shape staging

From Render's [free instance docs](https://render.com/docs/free):

| Fact | Consequence here |
|---|---|
| Sleeps after 15 minutes without traffic; wakes in about a minute | The first request after a quiet period is slow. The smoke script reports it. Not a fault. |
| Filesystem is wiped on every restart | Uploads **must** go to Supabase Storage (`STORAGE_DRIVER=supabase`), never local disk. |
| No shell, no one-off jobs; pre-deploy command is paid-only | The database migration runs when the API boots (`AUTO_MIGRATE=true`). The admin is created from **your** computer (section 4). |
| Outbound SMTP ports 25, 465 and 587 are blocked | A normal SMTP sender will not work on the free plan. Staging uses the console mailer: verification codes and reset links appear in the **Render logs**. Real email needs a paid instance or an email provider with an HTTPS API (a code change, not built). |
| Single instance only | The in-process rate limiter is correct for one instance. Redis is not needed for staging. |
| 750 free instance hours a month | Enough for one always-on service; sleeping services do not consume hours. |

From Supabase's [connection docs](https://supabase.com/docs/guides/database/connecting-to-postgres): a free project's **direct** connection is **IPv6 only**; the **shared pooler** is IPv4 on every plan. Use the **session pooler** (port 5432). Do not use transaction mode (port 6543): it does not support prepared statements.

## 1. Supabase

1. Create a project. Choose the region closest to your users and note it (you will put Render in the nearest region to it). Save the **database password** somewhere safe.
2. **Connect** (top of the dashboard) > **Session pooler**. Copy the string. It looks like `postgresql://postgres.<project-ref>:[YOUR-PASSWORD]@aws-…pooler.supabase.com:5432/postgres`. Replace `[YOUR-PASSWORD]`, percent-encoding any `& # ? @ /` or spaces in the password. Take the host from the dialog; it cannot be derived from the region. This is `DATABASE_URL`.
3. **Storage** > **New bucket**: name `media`, **Public** on. Restrict allowed MIME types to `image/jpeg, image/png, image/gif, image/webp, image/avif` and the file size limit to 4 MB. (The API also checks the file's real type and size; the bucket limit is a second lock.)
4. From the same **Connect** dialog / API keys page copy: the **Project URL** (`https://<ref>.supabase.co`), the **secret key** (`sb_secret_…`, bypasses all access rules: Render only, never Vercel, never git) and the **publishable key** (`sb_publishable_…`, safe to use in the smoke test).

## 2. Render

1. Push this repository (branch you want to deploy) to GitHub. In Render: **New** > **Blueprint**, pick the repo. Render reads `render.yaml` at the repo root and creates the service `excel-connect-hub-api` (free plan; edit `region` in the file first to match Supabase if you like).
2. Render asks for the variables marked `sync: false`. Fill them:

| Variable | Value | Why |
|---|---|---|
| `DATABASE_URL` | the session-pooler string from 1.2 | the database |
| `DB_SSL_CA` | leave **empty** for the first deploy | see "TLS verification" below |
| `CLIENT_ORIGIN` | your Vercel production URL, e.g. `https://excel-connect-hub.vercel.app` (no trailing slash) | CORS allows exactly this origin |
| `PUBLIC_API_ORIGIN` | the service URL Render shows, e.g. `https://excel-connect-hub-api.onrender.com` | link building |
| `SUPABASE_URL` | the Project URL from 1.4 | storage driver |
| `SUPABASE_SECRET_KEY` | the `sb_secret_…` key from 1.4 | storage driver |
| `ALERT_EMAILS` | your address (alerts are only logged until an email sender exists) | operator alerts |

   Already set by the file: `NODE_ENV=production`, `NODE_VERSION=22`, `TRUST_PROXY=1`, `AUTO_MIGRATE=true`, `JWT_SECRET` (generated), `JWT_EXPIRES_IN=24h`, `DB_SSL=true`, `DB_POOL_MAX=5`, `DB_RLS=true`, `STORAGE_DRIVER=supabase`, `SUPABASE_BUCKET=media`, `PAYMENTS_ENABLED=false`. Render's `PORT` (10000) is used automatically.
3. Deploy. In the **Logs**, success looks like: `AUTO_MIGRATE is on…`, a list of `ok` migration steps, `PostgreSQL connected`, `Excel Connect Hub API running on port 10000`. The health check path is `/health/ready`, so Render marks the deploy live only once the database answers.
4. Open `https://<your-service>.onrender.com/health/ready`: you should see a 200.

**TLS verification.** `DB_SSL=true` encrypts the database connection. Without `DB_SSL_CA` the server's identity is not checked (the API logs a warning). To verify, download the project's CA certificate from **Database settings > SSL Configuration**, paste it into `DB_SSL_CA` with each line break written as `\n`, and redeploy. Supabase's docs say to use the project root certificate with `verify-full`; they do not say outright that the **pooler** presents a certificate from that same chain. So add the CA **after** the first deploy works, and if the API then cannot connect, remove it again and note it; that is a real finding to record, not a failure of your setup.

## 3. Vercel

1. Project > **Settings** > **General** > **Root Directory** = `frontend`.
2. **Settings** > **Environment Variables**: `NEXT_PUBLIC_API_URL` = `https://<your-service>.onrender.com/api` for **Production and Preview**. This is read at **build time** and baked into the site's Content-Security-Policy, so **redeploy after setting it**.
3. Open the production URL, then check it equals `CLIENT_ORIGIN` on Render exactly. Preview URLs change per deploy and are **not** allowed by CORS; test staging on the production domain.

## 4. Create the staging admin (from your computer)

Free Render services have no shell, so this runs locally against the same database. Use a **throwaway staging-only admin** and rotate its password afterwards.

```bash
cd backend
npm install
DATABASE_URL='<the session pooler string>' DB_SSL=true npm run seed:admin -- --email=staging-admin@yourdomain.com --password='<a throwaway password>' --name="Staging Admin"
```

Then sign in on the site, open **Settings > Verification** and confirm the email. With no email sender the code is in the **Render logs** (search for "verification code"). An unverified admin cannot publish or upload, and the smoke test will say so.

## 5. Optional: allow the sandbox to run the smoke test for you

If you would like Claude to run the smoke test against your URLs, it needs network access to exactly three hosts: your Render host, your Vercel host and `<ref>.supabase.co`. That is an environment setting you approve; Claude does not widen it on its own. You can also simply run the script yourself (section 6).

## 6. Run the smoke test

```bash
API_URL=https://<your-service>.onrender.com/api \
SITE_URL=https://<your-site>.vercel.app \
STAGING_ADMIN_EMAIL=staging-admin@yourdomain.com \
STAGING_ADMIN_PASSWORD='<the throwaway password>' \
SUPABASE_URL=https://<ref>.supabase.co \
SUPABASE_PUBLISHABLE_KEY=sb_publishable_... \
EXPECT_STORAGE=supabase \
node scripts/smoke-staging.mjs
```

| Check | What a failure usually means |
|---|---|
| `/health`, `/health/ready` | Service asleep (wait a minute, rerun) or cannot reach the database (see troubleshooting) |
| CORS allows the site / blocks a foreign origin / exposes headers | `CLIENT_ORIGIN` is not exactly the site's origin |
| Site security headers and CSP names the API | `NEXT_PUBLIC_API_URL` was missing or different when the site was built: set it and redeploy |
| Admin sign-in, audit log | Wrong credentials, or the account is not an admin |
| Image upload, public fetch, delete | Wrong `SUPABASE_URL` or key, bucket not public, or the admin's email is not verified |
| Supabase REST returns no rows | `DB_RLS` is not on, or the migration has not re-run since: restart the API |
| Login throttle (6 wrong passwords, then 429) | `TRUST_PROXY` wrong (everyone shares one bucket) or a limiter is off. "Inconclusive" means the IP allowance was already spent: wait 15 minutes |

It makes six failed logins for a made-up address and uploads then deletes a 1x1 image. A skipped check proves nothing; supply the inputs it names.

## 7. Then try it as a user

Register a student and a company, confirm their emails (codes are in the Render logs), post a job, approve it as admin, apply, and so on. The same flows are automated in `frontend/e2e/` for a local stack; they have **not** been pointed at staging.

## Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| API logs `ENETUNREACH`, `ETIMEDOUT` or `ENOTFOUND db.<ref>.supabase.co` | You used the **direct** string (IPv6 only on free). Use the **session pooler** string. |
| `password authentication failed` | Wrong password, or special characters not percent-encoded in the URL; pooler user is `postgres.<ref>`, not `postgres`. |
| `prepared statement … already exists` / odd errors | You used the transaction pooler (port 6543). Use session mode (5432). |
| `self-signed certificate in certificate chain` | `DB_SSL_CA` is set to a certificate the pooler does not use. Clear it (see TLS verification). |
| Deploy never goes live | `/health/ready` is failing (database). Read the logs from the first line. |
| Browser shows a CORS error | `CLIENT_ORIGIN` is not exactly the site's origin (scheme, host, no slash), or you are on a Vercel preview URL. |
| Site calls `localhost` | `NEXT_PUBLIC_API_URL` not set for that environment before the build; set and redeploy. |
| Everyone gets "too many requests" | `TRUST_PROXY` not set to `1`, so all users share the proxy's address. |
| First page load takes a minute | The free instance was asleep. Expected. |
| Uploads vanish after a while | `STORAGE_DRIVER` is not `supabase`, so files are on Render's wiped disk. |

## Tearing down

Delete the Render service, the Supabase project (or just the `media` bucket and the tables) and the Vercel env vars. The throwaway admin disappears with the database.

## What staging does not cover

Real email (blocked on the free plan), shared rate-limit counters across instances (needs Redis and more than one instance), real payments (off; no gateway driver exists yet for Tanzania), and anything that depends on a custom domain.

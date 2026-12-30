# Setup Guide

**Purpose**: This document provides step-by-step instructions for setting up the GigWrangler application for both local development and production environments using Supabase.

**Last Updated**: 2026-09-23

> **Deploying to production?** See [deployment.md](./deployment.md) — it covers the deploy pipeline, every hosted service, the complete environment-variable and secret inventory, and rollback procedures. This guide covers *configuring* each service; that one covers *shipping*.

---

## Table of Contents

1. [Prerequisites](#prerequisites)
2. [Local Development Setup](#local-development-setup)
3. [Environment Switching](#environment-switching)
4. [Production Setup](#production-setup)
5. [Continuous Integration & Deploy Gates](#continuous-integration--deploy-gates)
6. [Edge Functions & External Integrations](#edge-functions--external-integrations)
7. [Supabase CLI Procedures](#supabase-cli-procedures)
8. [Troubleshooting](#troubleshooting)
9. [Checklists](#checklists)

---

## Prerequisites

- **Node.js**: version 20.19+ (CI runs Node 20). ESLint 10 needs `^20.19`, and `@supabase/supabase-js` and Vitest 4 need 20+, so Node 18 no longer works.
- **Docker**: Required for local Supabase development (Desktop or Colima)
- **Supabase CLI**: `brew install supabase/tap/supabase`, or run it without installing as `npx supabase <command>`. The CLI does not support `npm install -g supabase`.
- **Supabase Account**: Sign up at https://supabase.com for production hosting

---

## Local Development Setup

GigWrangler uses the Supabase CLI to provide a complete local development environment, including PostgreSQL, Auth, and Edge Functions.

### 1. Project Initialization
The project is already initialized with Supabase configuration in `supabase/config.toml`. If you are starting fresh:
```bash
npm install
supabase init
```

### 2. Start Local Supabase
This command starts the Docker containers, applies every migration in `supabase/migrations/` in order, then loads `supabase/seed.sql`.
```bash
supabase start
```
*Note: This may take several minutes the first time as it downloads Docker images.*

### 3. Verify Database State
You can check if the database is properly seeded by running:
```bash
# Count seeded organizations (seed.sql loads organizations, staff roles, assets and kits; it loads no gigs)
PGPASSWORD=postgres psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -c "SELECT count(*) FROM organizations;"
```

### 4. Configure Frontend
The app automatically detects the environment. Ensure your `.env.development.local` (not committed) matches the local settings provided by `supabase status`.

Default local settings:
- **API URL**: `http://127.0.0.1:54321`
- **Anon Key**: (Get from `supabase status` output)

Then run `npm run dev`. The dev server listens on **http://localhost:3000** (`server.port` in `vite.config.ts`). Keep that port: it is on the edge functions' CORS allow-list (`supabase/functions/_shared/cors.ts`) and in the Google Calendar redirect URIs below.

#### 5. Access the Dashboard

The local Supabase Dashboard (Supabase Studio) is available at **http://127.0.0.1:54323**.  *Note: This matches the `[studio]` port in `supabase/config.toml`.*

#### 6. Reset Local Database

To wipe the database, re-run all migrations, and re-populate the seed data, run:

```bash
supabase db reset
```

---

## Environment Switching

The frontend application uses environment variables to connect to the correct Supabase instance. `npm run dev` reads `.env.development.local`; the production build (`./deploy_prod.sh`) reads `.env.production.local`. Both are git-ignored. Avoid `.env.local`: Vite loads it in every mode, including the production build, so a variable missing from `.env.production.local` would silently fall back to its dev value.

### 1. Local Development
To connect to your local Docker-based Supabase instance:
```env
# .env.development.local
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_ANON_KEY=your-local-anon-key-from-supabase-status
```

### 2. Hosted Development Project
To run `npm run dev` against the hosted development project (`qcrzwsazasaojqoqxwnr`):
```env
# .env.development.local
VITE_SUPABASE_URL=https://qcrzwsazasaojqoqxwnr.supabase.co
VITE_SUPABASE_ANON_KEY=your-dev-anon-key
```

Production values belong only in `.env.production.local` on the machine that runs `./deploy_prod.sh` — see [deployment.md](./deployment.md#configuration-inventory).

### 3. Verification
The application exports these values in `src/utils/supabase/info.tsx`. If these variables are missing, the app will throw an error on startup to prevent accidental connections to the wrong database.

---

## Production Setup

### 1. Project Creation
- Create a new project in the [Supabase Dashboard](https://supabase.com).
- Note your **Project Reference ID** (found in project settings).

### 2. Apply the Migrations
Apply every migration in `supabase/migrations/` with the CLI. The schema is no longer a single file: `20260209000000_initial_schema.sql` is only the first migration, and later ones add tables, policies and the health-check cron job, so pasting that one file into the SQL Editor leaves the database incomplete.

1. Link your local project to the remote one, and verify the link (see [AGENTS.md](../../AGENTS.md)):
   ```bash
   supabase link --project-ref <your-project-id>
   cat supabase/.temp/project-ref
   ```
2. Push the migrations:
   ```bash
   supabase db push
   ```

For the existing dev and prod projects, use `./deploy_dev.sh` and `./deploy_prod.sh` instead. They wrap these steps with the project-ref checks (see [deployment.md](./deployment.md)).

### 3. Configure Authentication
- Go to **Authentication -> Providers** and ensure **Email** is enabled.
- (Optional) Configure **Google OAuth** as described in the next section.
- For development/testing, you may want to disable "Confirm email" in **Auth Settings** to allow immediate signups.

### 4. Deploy Edge Functions
There are two functions, `server` and `ai-scan`. With no name, the CLI deploys both:
```bash
supabase functions deploy --project-ref <your-project-id>
```
Then set their secrets. The full list, with what breaks when each one is missing, is the [Configuration Inventory in deployment.md](./deployment.md#configuration-inventory).

---

## Continuous Integration & Deploy Gates

### GitHub Actions CI

`.github/workflows/ci.yml` runs on every push and pull request to `main`:

1. `npm ci`
2. `npm run typecheck` — TypeScript strict mode against the root `tsconfig.json`
3. `npm run lint` — ESLint flat config (`eslint.config.mjs`)
4. `npm run test:run` — full Vitest suite
5. `npm run build` — production Vite build

No repository secrets are required: the build step uses obviously-fake placeholder values for `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` (the client only validates their presence at runtime, and nothing contacts Supabase during a build).

### Production deploy gates (`deploy_prod.sh`)

The deploy script refuses to run unless all of the following hold, checked **before** linking to the prod Supabase project:

- `git status --porcelain` is empty (no uncommitted/untracked changes)
- the current branch is `main`
- `npm run typecheck`, `npm run lint`, and `npm run test:run` all pass

After the gates, the script keeps its existing safety behavior: explicit prod-ref verification, schema + data backups before migrations, and an exit trap that relinks to dev. The trap is registered before the gates, so **every** exit path — including a gate failure — leaves the CLI linked to dev.

### Dev deploys (`deploy_dev.sh`)

Pushes migrations and deploys edge functions to the **dev** Supabase project, encoding the AGENTS.md safety ritual (link → hard-verify project-ref → deploy). No branch/cleanliness/test gates and no backups: dev is where unmerged work lands and its data is disposable.

```bash
./deploy_dev.sh           # link to dev, verify, db push, functions deploy
./deploy_dev.sh --check   # dry run: verifies link state, lists pending
                          # migrations and functions, deploys nothing
```

The script refuses to continue if the verified project-ref is prod (or anything other than dev), and its exit trap guarantees the CLI is left linked to dev on every exit path. Run `--check` first when unsure — the migration list shows which migrations the remote is missing.

---

## Error Monitoring (Sentry)

Sentry is integrated in three places, all **no-ops when the DSN env var is unset** (local dev and tests are unaffected):

| Surface | Init location | Env vars |
|---------|--------------|----------|
| Web app | `src/main.tsx` (`Sentry.init` + top-level `ErrorBoundary`) | `VITE_SENTRY_DSN` |
| `server` edge function | `supabase/functions/_shared/sentry.ts`, capture in the top-level catch | `SENTRY_DSN`, `SENTRY_ENVIRONMENT` |
| `ai-scan` edge function | same shared helper | `SENTRY_DSN`, `SENTRY_ENVIRONMENT` |

The web app tags events with `environment` (Vite mode) and `release` (`gigwrangler@<build timestamp>`). Edge functions flush events explicitly before responding because isolates can terminate immediately after the response.

### Setup

1. Create a Sentry organization/project at [sentry.io](https://sentry.io) — one **React** project for the web app and (optionally separate) one **Deno** project for edge functions. Copy each DSN.
2. **Web (production)**: add `VITE_SENTRY_DSN=https://<key>@o<org>.ingest.us.sentry.io/<project>` to `.env.production.local` (git-ignored) on the machine that runs `./deploy_prod.sh`. It is a build-time variable, so it takes effect at the next `./deploy_prod.sh` run. Cloudflare Pages dashboard env vars are not used (the deploy is a direct upload of a locally built `build/`). Web (dev): `npm run dev` reads `.env.development.local`.
3. **Edge functions (dev first)**:
   ```bash
   cat supabase/.temp/project-ref   # verify target before setting secrets
   supabase secrets set SENTRY_DSN=<dsn> SENTRY_ENVIRONMENT=development
   ```
   Repeat against prod with `SENTRY_ENVIRONMENT=production` when ready.
4. Verify: after a prod deploy, search the deployed bundle for your Sentry ingest host (see [deployment.md → Verifying](./deployment.md#verifying)) to confirm the DSN was baked in. Then throw a test error (e.g. temporarily `throw new Error('sentry test')` in a button handler, or trigger a 500 in a function) and confirm the event appears in Sentry.

---

## Google OAuth Setup (Optional)

1. **Google Cloud Console**:
   - Create a project and configure the OAuth consent screen (External).
   - Create "OAuth 2.0 Client ID" for a Web Application.
   - Authorized Redirect URI: `https://YOUR-PROJECT-ID.supabase.co/auth/v1/callback`
2. **Supabase Configuration**:
   - In Supabase Dashboard, go to **Authentication -> Providers -> Google**.
   - Enable it and paste your Client ID and Client Secret.

## Edge Functions & External Integrations

GigWrangler uses Supabase Edge Functions for complex server-side logic and external integrations, such as Google Places and AI-powered invoice scanning.

### 1. Google Places API Configuration

The Google account currently used is: `cameron.orourke@gmail.com`.

The `server` edge function requires a `GOOGLE_PLACES_API_KEY` to perform place searches. This should be a Google Cloud API key with the "Places API (New)" enabled.

Set up the Google Cloud API key here: `https://console.cloud.google.com/`

#### Local Development
Edge Functions do not automatically read from your root `.env.development.local`. You must provide the key specifically to the functions runtime:

1. Create a file at `supabase/functions/server/.env` (or use the root `.env.development.local`). `--env-file` accepts any path.
2. Add your key:
   ```env
   GOOGLE_PLACES_API_KEY=your_actual_google_places_key
   ```
3. When running functions locally, use the `--env-file` flag:
   ```bash
   supabase functions serve server --env-file .env.development.local
   ```

#### Production
You must set the secret in your remote Supabase project:
```bash
supabase secrets set GOOGLE_PLACES_API_KEY=your_actual_google_places_key
```

### 2. AI Scanning Configuration (Anthropic)
The `ai-scan` edge function uses Anthropic's Claude models to extract structured data from invoices and receipts.

1. **API Key**: Obtain an API key from the [Anthropic Console](https://console.anthropic.com/).
2. **Model Support**:
   - **Claude Sonnet 5.5** (`claude-sonnet-5-5`) at `low` effort, set in `supabase/functions/ai-scan/scanRequest.ts`. It reads PDFs natively. About 2–4¢ per invoice.
3. **PDF Support Requirement**: 
   - **Tier 1+ Required**: To use PDF scanning support, your Anthropic API account must be **Tier 1 or higher** (requires at least $5 in credits and a successful payment). 
   - **Tier 0 (Free/Build)**: Accounts on the free tier only support **image scanning** (JPG, PNG, WebP). PDF uploads will trigger a manual entry fallback in the UI.
4. **Verification**: 
   To verify if your API key has access to the latest models, run this command in your terminal (replace `YOUR_KEY_HERE`):
   ```bash
   curl https://api.anthropic.com/v1/messages \
     --header "x-api-key: YOUR_KEY_HERE" \
     --header "anthropic-version: 2023-06-01" \
     --header "content-type: application/json" \
     --data '{
       "model": "claude-sonnet-5-5",
       "max_tokens": 10,
       "messages": [{"role": "user", "content": "test"}]
     }'
   ```
   - **Success**: Returns a JSON message object.
   - **Failure**: Returns a `404` error (model not found) or `400` (bad request), confirming the model is unavailable for your current configuration.

5. **Local Development**: Add the key to your `.env.development.local`:
   ```env
   ANTHROPIC_API_KEY=your_anthropic_key
   ```
   Run the function locally:
   ```bash
   supabase functions serve ai-scan --env-file .env.development.local
   ```
6. **Production**: Set the secret in Supabase:
   ```bash
   supabase secrets set ANTHROPIC_API_KEY=your_anthropic_key
   ```

### 3. Google Calendar Integration
The Google Calendar integration requires OAuth 2.0 credentials and specific Edge Function secrets.

#### OAuth Configuration
1. Create a project in the [Google Cloud Console](https://console.cloud.google.com/).
2. Enable the **Google Calendar API**.
3. Configure the **OAuth Consent Screen** (External).
4. Create **OAuth 2.0 Client IDs** for a Web Application.
   - **Authorized JavaScript Origins**: 
     - `http://localhost:3000` (Local)
     - `https://your-app-domain.com` (Production)
   - **Authorized Redirect URIs**: 
     - `http://localhost:3000/auth/google-calendar/callback`
     - `https://your-app-domain.com/auth/google-calendar/callback`

#### Environment Variables
Add the client ID to your frontend environment variables:
```env
# .env.development.local
VITE_GOOGLE_CLIENT_ID=your-google-client-id
```

#### Edge Function Secrets
Set the client ID and secret as Supabase secrets so the Edge Function can perform token exchanges:
```bash
supabase secrets set GOOGLE_CLIENT_ID=your-google-client-id
supabase secrets set GOOGLE_CLIENT_SECRET=your-google-client-secret
```

#### Per-user calendar write access (not an app config step, but a common support issue)
OAuth scope and calendar sharing are two separate permission layers in Google Calendar, and users
routinely trip over this: the app already requests the full `https://www.googleapis.com/auth/calendar`
scope, which lets a connected account attempt writes on *any* calendar it can see — but each individual
calendar also has its own sharing/ACL role, and Google enforces that independently of scope. A user can
be "Connected" and have a calendar selected while only holding **read** access on it (e.g. "See all event
details"), and every sync will then fail with a `403 Forbidden` / `"You need to have writer access to this
calendar."` error from Google's API (see issue #9).

If a user reports Google Calendar sync failing for every gig, check first whether they have write access
to the calendar they selected:
- Simplest fix: connect using the Google account that **owns** the target calendar.
- Or: in Google Calendar's settings for that calendar → **Share with specific people** → give the
  connected account **"Make changes to events"** access (or higher).

The app's calendar picker only offers calendars where Google reports `accessRole` as `writer` or `owner`,
and shows a warning if a previously-selected calendar's access has since been downgraded — but it can't
detect or fix a sharing permission that was never granted in the first place.

### 4. Secrets Management
- **List Secrets**: `supabase secrets list`

- **Set Secret**: `supabase secrets set NAME=VALUE`

- **Unset Secret**: `supabase secrets unset NAME`

  Add: 

  - `--project-ref hqnnhtxcxedisasvtbqv` for Production
  - `--project-ref qcrzwsazasaojqoqxwnr` for Dev

---

## Supabase CLI Procedures

### Deploying Edge Functions
```bash
supabase functions deploy --project-ref <your-project-id>          # both functions
supabase functions deploy server --project-ref <your-project-id>   # just one
```

### Managing Migrations
- **Apply to Remote**: `supabase db push` (pushes unapplied local migrations).
- **Check Status**: `supabase migration list` (compares local vs remote).
- **Repair History**: `supabase migration repair --status applied <timestamp>` (manually marks as applied).

### Schema and Data Dumps
- **Dump Schema**: `supabase db dump -f schema_dump.sql`
- **Dump Data**: `supabase db dump --data-only --use-copy -f data_dump.sql`
- **Convert to Seed**: Use `supabase/dump/convert_seed.py` to convert COPY commands to INSERTs for `seed.sql`.

### Resetting Remote Database

**Warning: This is destructive!** It will wipe all data and schema in your production database and re-apply migrations.

#### Method A: Supabase CLI (Preferred)
1. Ensure your project is linked:
   ```bash
   supabase link --project-ref <your-project-id>
   ```
2. Reset the linked database:
   ```bash
   supabase db reset --linked
   ```
   *Note: This command will prompt for confirmation. It drops the `public` schema and re-runs all local migrations.*

#### Method B: Supabase Dashboard (Manual)
If the CLI reset fails or you want a fresh start without local migrations:
1. Go to **Project Settings -> Database**.
2. Scroll to the bottom and look for **Reset Database** (if available) or manually drop the public schema in the **SQL Editor**:
   ```sql
   DROP SCHEMA public CASCADE;
   CREATE SCHEMA public;
   GRANT ALL ON SCHEMA public TO postgres;
   GRANT ALL ON SCHEMA public TO anon;
   GRANT ALL ON SCHEMA public TO authenticated;
   GRANT ALL ON SCHEMA public TO service_role;
   ```
3. Re-apply the schema by following [Apply the Migrations](#2-apply-the-migrations).
4. **Redeploy Edge Functions**: If you have modified any Edge Functions, remember to redeploy them:
   ```bash
   supabase functions deploy --project-ref <your-project-id>
   ```

---

## Troubleshooting

### Common Database Issues
- **"relation 'gigs' does not exist"**: Usually caused by an empty `search_path`. Ensure your SQL files set `search_path` to `public, extensions`.
- **"trailing junk after numeric literal"**: Occurs when `seed.sql` contains `COPY` commands that the CLI cannot parse. Use `INSERT` statements instead.
- **RLS Policy errors**: Verify that the user has the correct organization membership in the `organization_members` table.

### Authentication Issues
- **"Email not confirmed"**: Disable "Confirm email" in Supabase settings for dev/testing.
- **Google OAuth Redirect Loop**: Check that redirect URIs in Google Console match your Supabase project URL exactly.

### Local Development Issues
- **Docker not running**: Ensure Docker Desktop or Colima is active before running `supabase start`.
- **Port conflicts**: If port 54321 or 54322 is taken, modify `supabase/config.toml`.

### Common Edge Function Issues
- **500 (Internal Server Error)**: Often caused by missing environment variables. Check the logs (`supabase functions serve` output locally) to see if a specific key like `GOOGLE_PLACES_API_KEY` is missing.
- **CORS Errors**: Ensure the function returns the correct `Access-Control-Allow-Origin` headers. The `server` function includes a helper for this.

---

## Checklists

### New Developer Onboarding
- [ ] Install Node.js 20.19+, Docker and the Supabase CLI.
- [ ] Run `npm install`.
- [ ] Run `supabase start`.
- [ ] Create `.env.development.local` (copy `.env.example`) with `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` from `supabase status`.
- [ ] Run `npm run dev`, open http://localhost:3000 and sign up.

### Production Deployment
- [ ] Enable Email confirmation / Configure OAuth.
- [ ] Set up custom SMTP provider.
- [ ] Review and test all RLS policies.
- [ ] Configure session timeouts.
- [ ] Create database backup schedule.

---

Enjoy managing your gigs! 🎭🎪🎬

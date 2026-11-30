# WorkLog Tracker

A personal, Jira-independent work log app. It uses Supabase Authentication and PostgreSQL for cloud records while retaining the existing Dexie/IndexedDB database as a migration source. Existing features include calendar and list history, search and date filtering, summaries, duplicate/edit/delete, and versioned JSON backup and restore.

## Requirements

- Node.js 20.19+ or 22.12+
- npm
- A Supabase project

## Supabase setup

1. Create a Supabase project.
2. In **Project Settings → API** (or **API Keys** in the newer dashboard), copy the project URL and the client-side **publishable** key. The legacy `anon` key is also supported. Never use a `service_role` or secret key in this application.
3. Copy `.env.example` to `.env` and set:

   ```dotenv
   VITE_SUPABASE_URL=https://your-project-id.supabase.co
   VITE_SUPABASE_ANON_KEY=your-publishable-or-anon-key
   ```

   `VITE_SUPABASE_PUBLISHABLE_KEY` can be used instead of `VITE_SUPABASE_ANON_KEY` for the newer key format. Environment variables are embedded in the browser build; only public client keys belong here.
4. Apply the checked-in database migration from the repository root:

   ```bash
   npx supabase init
   npx supabase login
   npx supabase link --project-ref your-project-id
   npx supabase db push
   ```

   `supabase init` creates the local CLI configuration because this app did not previously have one; keep the checked-in migration file in `supabase/migrations`. Alternatively, run `supabase/migrations/20261130000000_work_logs_auth.sql` in the Supabase SQL Editor. The migration creates the schema, indexes, update trigger, RLS policies and atomic per-user replacement function. Applying it is required; creating a table manually is not sufficient.
5. In **Authentication → URL Configuration**, add your local URL (for example `http://localhost:5173`) and deployed application URL to the allowed redirect URLs. Configure the email provider and signup confirmation policy to suit your project.
6. Start the app. After signup/sign-in, any existing IndexedDB records are counted and shown for explicit review and migration. Local records are retained; migration preserves UUIDs and incomplete start times, never overwrites existing cloud rows, and can be retried.

## Run locally

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (normally http://localhost:5173).

## Production build

```bash
npm run build
npm run preview
```

For deployment, configure the same `VITE_SUPABASE_URL` and public key in the hosting provider's build environment, then build the Vite app. Keep `.env` private; it is ignored by Git. Add the final deployed URL to the Supabase Auth redirect allowlist.

## Deploy to Vercel from GitHub

1. Push this repository to GitHub. The local `.env` is ignored by Git; do not commit it.
2. In Vercel, choose **Add New → Project**, import the connected GitHub repository, and keep the repository root as the project root.
3. Vercel uses the checked-in [`vercel.json`](./vercel.json): `npm ci`, `npm run build`, and `dist` output. No serverless backend is needed.
4. Before the first deployment, open **Project Settings → Environment Variables** and add:
   - `VITE_SUPABASE_URL` — the Supabase project URL.
   - `VITE_SUPABASE_ANON_KEY` — the Supabase publishable key (or legacy anon key). Alternatively use `VITE_SUPABASE_PUBLISHABLE_KEY` instead of this variable.

   Use only the client-side publishable/anon key. Never add a Supabase `service_role` or secret key to Vercel's `VITE_` variables. Set variables for **Production**; enable Preview too only if you want preview deployments to connect to the same Supabase project. Vite embeds `VITE_` values in browser assets, so they are not secret.
5. Click **Deploy**. Later pushes to the connected production branch trigger deployments automatically. Vercel redeploys when environment variables change.
6. After Vercel assigns the production domain, open Supabase **Authentication → URL Configuration**:
   - Set **Site URL** to the production Vercel URL.
   - Add that exact URL to **Redirect URLs**. Add your local development URL if you still use it. If using Vercel Preview deployments, allow only the preview URL pattern you intend to use.
7. Confirm the Supabase SQL migration has been applied before signing in. Test signup/login and password-reset email redirects on the deployed domain.

Do not upload or commit `.env` to GitHub. Enter the two public client settings directly in Vercel's Environment Variables UI. If a service-role or secret key is present in any local env file, do not deploy it; rotate it if it has already been exposed.

## Data, security and compatibility

Cloud work-log CRUD runs through the service layer and Supabase client. PostgreSQL RLS restricts reads, inserts, updates and deletes to `auth.uid() = user_id`. No service-role key or separate backend server is used. Work dates and wall-clock start times are stored as PostgreSQL `date` and `time` values; historical records with no start time remain nullable and are flagged for completion in the app. End times continue to be calculated from local work date, start time and duration.

The browser's `WorkLogTrackerDB` remains available for migration and local application preferences. Cloud records are the dashboard's source of truth after sign-in. Local migration records are never automatically deleted. JSON backups export cloud work logs; merge keeps matching IDs unchanged, while replace performs one atomic per-user database operation.

## Validation

Run `npm run build` for TypeScript checking and the production Vite build. Live authentication, database access and RLS behavior require a configured Supabase project and authenticated test accounts; they cannot be verified from a build alone.

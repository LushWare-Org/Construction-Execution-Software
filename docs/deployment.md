# Deployment (free tier)

```
feature branch ──PR──► staging ──auto──► https://<staging-name>.onrender.com
                          │
                          └──PR──► main ──auto──► https://<production-name>.onrender.com
```

Each environment is one free Render web service built from `deploy/Dockerfile`. One Node process runs every service in `services.json` and the gateway (portal + `/api`), using about 200 MB of memory. Portal and API share one origin, so the login cookies work without CORS.

| Part | Where | Cost |
|---|---|---|
| Portal + API | Render free web service, Singapore, HTTPS included | free, no card |
| Database | Supabase: one project for staging, one for production | free tier |
| CI/CD | GitHub Actions | free (2,000 min/month) |

## Workflows

- `.github/workflows/ci.yml`: on every pull request to `staging` or `main`, runs typecheck, tests and build.
- `.github/workflows/deploy.yml`: on push to `staging` or `main`, runs the same checks, applies new `supabase/migrations` to that environment's database, tells Render to build and deploy that commit, waits until it is live and checks that the site answers.
- `.github/workflows/material-alerts.yml`: every morning, sends the procurement reminders.

## One-time setup

### 1. Render account

1. Sign up at https://render.com with **GitHub**.
2. When asked, give Render access to the repository. If it belongs to a GitHub organization, an organization owner may have to approve.

### 2. Render services (once for staging, once for production)

**New > Web Service**, choose the repository, then:

| Field | Staging | Production |
|---|---|---|
| Name | `lushware-cems-staging` | `lushware-cems` |
| Language | Docker | Docker |
| Branch | `staging` | `main` |
| Region | Singapore | Singapore |
| Dockerfile Path (Advanced) | `./deploy/Dockerfile` | `./deploy/Dockerfile` |
| Docker Build Context Directory | `.` | `.` |
| Instance Type | Free | Free |
| Health Check Path (Advanced) | `/api/public/branding` | `/api/public/branding` |
| Auto-Deploy (Advanced) | **Off** (GitHub Actions deploys after migrations) | **Off** |

**Environment Variables**:

| Key | Value |
|---|---|
| `DATABASE_URL` | that environment's Supabase session pooler URI |
| `AUTH_JWT_SECRET` | long random string (keep the existing one if already set) |
| `INTERNAL_SERVICE_TOKEN` | long random string; same value as the matching GitHub secret |
| `CORS_ORIGIN` | the service's address, e.g. `https://lushware-cems-staging.onrender.com` |
| `APP_URL` | same as `CORS_ORIGIN` |
| `COOKIE_SECURE` | `true` |
| Optional: `CLOUDINARY_*`, `SMTP_*` | photo uploads and email |

Create the service. The first build starts on its own. Note the address at the top (`https://….onrender.com`) and the **service ID** from the browser address bar (`srv-…`).

### 3. Render API key

Account menu (top right) > **Account Settings > API Keys > Create API Key**. Copy it.

### 4. Supabase

- **Staging**: the existing project (the one in your local `.env`).
- **Production**: create a new project (free plan allows two) in region **Southeast Asia (Singapore)**. Migrations are applied by the first deploy of `main`.
- For each: **Connect > Session pooler**, copy the URI and put the database password into it. Percent-encode special characters in the password (`@` → `%40`, `#` → `%23`, `/` → `%2F`).

### 5. GitHub secrets and variables

Repository **Settings > Secrets and variables > Actions**.

| Secret | Value |
|---|---|
| `RENDER_API_KEY` | from step 3 |
| `STAGING_DATABASE_URL`, `PRODUCTION_DATABASE_URL` | Supabase session pooler URIs (used for migrations) |
| `STAGING_INTERNAL_SERVICE_TOKEN`, `PRODUCTION_INTERNAL_SERVICE_TOKEN` | the same values as `INTERNAL_SERVICE_TOKEN` on Render (used by the morning reminders) |

| Variable | Value |
|---|---|
| `STAGING_DOMAIN`, `PRODUCTION_DOMAIN` | the Render addresses without `https://`, e.g. `lushware-cems-staging.onrender.com` |
| `RENDER_STAGING_SERVICE_ID`, `RENDER_PRODUCTION_SERVICE_ID` | the `srv-…` IDs |

The old `GCP_*`, `*_AUTH_JWT_SECRET` and `APP_URL` GitHub secrets are no longer used (those values now live on Render) and can be deleted.

### 6. First admin user

Run locally once per environment, with that environment's database URL (PowerShell):

```powershell
$env:DATABASE_URL = "<staging or production session pooler URI>"
pnpm --filter @cems/auth-service exec tsx src/create-user.ts --email you@example.com --name "Admin" --role admin
Remove-Item Env:DATABASE_URL
```

Demo data (`pnpm demo:seed`) is for staging only.

## Day to day

1. Work on a feature branch; open a pull request into `staging` (CI runs).
2. Merge → staging deploys. Test on the staging address.
3. Open a pull request `staging` → `main`, merge → production deploys.

Write migrations so the previous app version still works while they apply (add columns before using them, remove later), because migrations run just before the new version goes live.

## Rollback

- **Quick**: Render service > **Events** > a previous successful deploy > **Rollback**.
- **Clean**: revert the commit on the branch and push; the pipeline redeploys.

Database migrations are not rolled back automatically: fix forward with a new migration.

## Free plan limits

- A free service sleeps after 15 minutes without visitors; the next visit takes about a minute to wake it.
- 750 free instance hours a month per Render workspace, shared by both services. Sleeping time does not count.
- 512 MB memory and a small share of CPU: fine for a small team; heavy reports are slower than on a paid plan.
- A Supabase free project pauses after about a week with no activity; restore it from the Supabase dashboard.

## Test the container locally

```bash
docker build -f deploy/Dockerfile -t cems .
docker run --rm --env-file .env -e COOKIE_SECURE=false -p 8090:8080 cems
```

Open http://localhost:8090.

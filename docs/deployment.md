# Deployment (free tier)

```
feature branch ──PR──► staging ──auto──► https://cems-staging-<number>.asia-southeast1.run.app
                          │
                          └──PR──► main ──auto──► https://cems-production-<number>.asia-southeast1.run.app
```

Each environment is one Cloud Run service: a single container runs the gateway (portal + `/api`) and every service in `services.json`. Portal and API share one origin, so the login cookies work without CORS.

| Part | Where | Cost |
|---|---|---|
| Portal + API | Cloud Run, `asia-southeast1`, scale to zero, max 1 instance | free tier |
| Images | Artifact Registry, newest 3 kept | free (0.5 GB) |
| Database | Supabase: one project for staging, one for production | free tier |
| CI/CD | GitHub Actions | free (2,000 min/month) |

## Workflows

- `.github/workflows/ci.yml`: on every pull request to `staging` or `main`, runs typecheck, tests and build.
- `.github/workflows/deploy.yml`: on push to `staging` or `main`, runs the same checks, applies new `supabase/migrations` to that environment's database, builds `deploy/Dockerfile`, deploys to Cloud Run and checks that the site answers.

## One-time setup

### 1. Google Cloud project

1. Open https://console.cloud.google.com, create a project (e.g. `cems-app`) and link a billing account. Nothing is charged inside the free tier.
2. **Billing > Budgets & alerts > Create budget**: amount `1` USD, alerts at 50%, 90%, 100%.
3. Open **Cloud Shell** (the `>_` icon at the top right), upload `deploy/gcp-setup.sh` (⋮ menu > Upload), and run:

   ```bash
   bash gcp-setup.sh <project-id>
   ```

   It prints the GitHub secrets to add, including newly generated auth secrets, and your two site URLs.

### 2. Supabase

- **Staging**: the existing project (the one in your local `.env`).
- **Production**: create a new project (free plan allows two) in region **Southeast Asia (Singapore)**, next to Cloud Run. Migrations are applied by the first deploy of `main`.
- For each: **Connect > Session pooler**, copy the URI and put the database password into it. Percent-encode special characters in the password (`@` → `%40`, `#` → `%23`, `/` → `%2F`).

### 3. GitHub secrets

Repository **Settings > Secrets and variables > Actions > New repository secret**.

| Secret | Value |
|---|---|
| `GCP_PROJECT_ID`, `GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_SERVICE_ACCOUNT` | printed by `gcp-setup.sh` |
| `STAGING_AUTH_JWT_SECRET`, `STAGING_INTERNAL_SERVICE_TOKEN` | printed by `gcp-setup.sh` |
| `PRODUCTION_AUTH_JWT_SECRET`, `PRODUCTION_INTERNAL_SERVICE_TOKEN` | printed by `gcp-setup.sh` |
| `STAGING_DATABASE_URL`, `PRODUCTION_DATABASE_URL` | Supabase session pooler URIs |
| Optional: `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_UPLOAD_FOLDER` | photo uploads |
| Optional: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | email notifications and the morning procurement reminders (without them, reminders only show in the app) |
| Optional: `APP_URL` | the address people open the app at, used for links in emails; only needed with a custom domain (defaults to the Cloud Run address) |

### 4. First deploy

```bash
git checkout -b staging
git push -u origin staging
```

Watch **Actions** on GitHub. When it is green, open the staging URL.

### 5. First admin user

Run locally once per environment, with that environment's database URL (PowerShell):

```powershell
$env:DATABASE_URL = "<staging or production session pooler URI>"
pnpm --filter @cems/auth-service exec tsx src/create-user.ts --email you@example.com --name "Admin" --role admin
Remove-Item Env:DATABASE_URL
```

Demo data (`pnpm demo:seed`) is for staging only.

## Day to day

1. Work on a feature branch; open a pull request into `staging` (CI runs).
2. Merge → staging deploys. Test on the staging URL.
3. Open a pull request `staging` → `main`, merge → production deploys.

Write migrations so the previous app version still works while they apply (add columns before using them, remove later), because migrations run just before the new version goes live.

## Rollback

- **Quick**: Cloud Run console > service > **Revisions** > previous revision > **Manage traffic** > 100%. Return to normal later with `gcloud run services update-traffic <service> --to-latest --region asia-southeast1`.
- **Clean**: revert the commit on the branch and push; the pipeline redeploys.

Database migrations are not rolled back automatically: fix forward with a new migration.

## Staying free

- Keep `--min-instances 0` and `--cpu-throttling` (set by the workflow). The first request after an idle period takes about 5-10 s.
- `--max-instances 1` caps cost and database connections; one instance handles a small team.
- A Supabase free project pauses after about a week with no activity; restore it from the Supabase dashboard.

## Test the container locally

```bash
docker build -f deploy/Dockerfile -t cems .
docker run --rm --env-file .env -e COOKIE_SECURE=false -p 8090:8080 cems
```

Open http://localhost:8090.

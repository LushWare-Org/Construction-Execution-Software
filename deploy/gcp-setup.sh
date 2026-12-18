#!/usr/bin/env bash
# One-time Google Cloud setup. Run in Cloud Shell:
#   bash gcp-setup.sh <gcp-project-id> [github-owner/repo]
set -euo pipefail

PROJECT_ID="${1:?Usage: bash gcp-setup.sh <gcp-project-id> [github-owner/repo]}"
GITHUB_REPO="${2:-LushWare-Org/Construction-Execution-Software}"
REGION=asia-southeast1
POOL=github
DEPLOYER="cems-deployer@$PROJECT_ID.iam.gserviceaccount.com"
RUNTIME="cems-runtime@$PROJECT_ID.iam.gserviceaccount.com"

gcloud config set project "$PROJECT_ID" >/dev/null
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format 'value(projectNumber)')"

echo "Enabling APIs..."
gcloud services enable run.googleapis.com artifactregistry.googleapis.com iam.googleapis.com \
  iamcredentials.googleapis.com sts.googleapis.com cloudresourcemanager.googleapis.com

echo "Creating the image registry (keeps the 3 newest images, to stay inside the free 0.5 GB)..."
gcloud artifacts repositories describe cems --location "$REGION" >/dev/null 2>&1 \
  || gcloud artifacts repositories create cems --repository-format docker --location "$REGION"
cat > /tmp/cems-cleanup.json <<'JSON'
[
  { "name": "delete-old", "action": { "type": "Delete" }, "condition": { "tagState": "ANY", "olderThan": "1d" } },
  { "name": "keep-newest", "action": { "type": "Keep" }, "mostRecentVersions": { "keepCount": 3 } }
]
JSON
gcloud artifacts repositories set-cleanup-policies cems --location "$REGION" --policy /tmp/cems-cleanup.json --no-dry-run

echo "Creating service accounts..."
gcloud iam service-accounts describe "$DEPLOYER" >/dev/null 2>&1 \
  || gcloud iam service-accounts create cems-deployer --display-name "CEMS GitHub deployer"
gcloud iam service-accounts describe "$RUNTIME" >/dev/null 2>&1 \
  || gcloud iam service-accounts create cems-runtime --display-name "CEMS Cloud Run runtime"

for role in roles/run.admin roles/artifactregistry.writer; do
  gcloud projects add-iam-policy-binding "$PROJECT_ID" --member "serviceAccount:$DEPLOYER" --role "$role" --condition None >/dev/null
done
gcloud iam service-accounts add-iam-policy-binding "$RUNTIME" \
  --member "serviceAccount:$DEPLOYER" --role roles/iam.serviceAccountUser >/dev/null

echo "Letting GitHub Actions from $GITHUB_REPO sign in without a key..."
gcloud iam workload-identity-pools describe "$POOL" --location global >/dev/null 2>&1 \
  || gcloud iam workload-identity-pools create "$POOL" --location global --display-name "GitHub Actions"
gcloud iam workload-identity-pools providers describe "$POOL" --location global --workload-identity-pool "$POOL" >/dev/null 2>&1 \
  || gcloud iam workload-identity-pools providers create-oidc "$POOL" --location global --workload-identity-pool "$POOL" \
       --issuer-uri "https://token.actions.githubusercontent.com" \
       --attribute-mapping "google.subject=assertion.sub,attribute.repository=assertion.repository" \
       --attribute-condition "assertion.repository == '$GITHUB_REPO'"
gcloud iam service-accounts add-iam-policy-binding "$DEPLOYER" --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/$POOL/attribute.repository/$GITHUB_REPO" >/dev/null

secret() { openssl rand -base64 48 | tr -d '\n/+='; }

cat <<EOF

Done. Add these in GitHub: repository Settings > Secrets and variables > Actions > New repository secret

  GCP_PROJECT_ID                     $PROJECT_ID
  GCP_WORKLOAD_IDENTITY_PROVIDER     projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/$POOL/providers/$POOL
  GCP_SERVICE_ACCOUNT                $DEPLOYER

  STAGING_AUTH_JWT_SECRET            $(secret)
  STAGING_INTERNAL_SERVICE_TOKEN     $(secret)
  PRODUCTION_AUTH_JWT_SECRET         $(secret)
  PRODUCTION_INTERNAL_SERVICE_TOKEN  $(secret)

  STAGING_DATABASE_URL               (Supabase staging project: Connect > Session pooler)
  PRODUCTION_DATABASE_URL            (Supabase production project: Connect > Session pooler)

Your sites, after the first deploy of each branch:
  staging     https://cems-staging-$PROJECT_NUMBER.$REGION.run.app
  production  https://cems-production-$PROJECT_NUMBER.$REGION.run.app
EOF

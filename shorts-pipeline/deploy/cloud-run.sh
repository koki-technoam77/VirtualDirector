#!/usr/bin/env bash
# Deploys shorts-pipeline to Google Cloud Run. Safe to run again: every step skips what exists.
#
#   PROJECT=virtualdirector-shorts REGION=asia-northeast1 ./deploy/cloud-run.sh
#
# What it sets up (see DEPLOY.md for the picture):
#   bucket   gs://$PROJECT-data   content/ (recordings, job state), videos/ (finished shorts), bgm/ (music)
#   job      shorts-pipeline-render   one execution per recording: transcribe, plan, render
#   service  shorts-pipeline          the HTTP API (/api/shorts) and the finished files (/videos)
#   secrets  openai-api-key (you add the value), pipeline-token (generated here)
set -euo pipefail

PROJECT="${PROJECT:?set PROJECT}"
REGION="${REGION:-asia-northeast1}"
BUCKET="${BUCKET:-$PROJECT-data}"
REPO="shorts-pipeline"
SERVICE="shorts-pipeline"
JOB="shorts-pipeline-render"
# Pass IMAGE=<an image already in the registry> to deploy it again without rebuilding.
IMAGE_GIVEN="${IMAGE:-}"
IMAGE="${IMAGE:-$REGION-docker.pkg.dev/$PROJECT/$REPO/shorts-pipeline:$(date +%Y%m%d-%H%M%S)}"
API_SA="shorts-api@$PROJECT.iam.gserviceaccount.com"
JOB_SA="shorts-render@$PROJECT.iam.gserviceaccount.com"
g() { gcloud --project "$PROJECT" --quiet "$@"; }
# A service account created a moment ago is not visible to IAM bindings for up to a minute.
retry() { for i in 1 2 3 4 5 6; do "$@" && return 0; echo "   (retrying in 10 s)"; sleep 10; done; return 1; }
cd "$(dirname "$0")/.."

echo "== Artifact Registry, bucket, service accounts"
g artifacts repositories describe "$REPO" --location "$REGION" >/dev/null 2>&1 ||
  g artifacts repositories create "$REPO" --location "$REGION" --repository-format docker
g storage buckets describe "gs://$BUCKET" >/dev/null 2>&1 ||
  g storage buckets create "gs://$BUCKET" --location "$REGION" --uniform-bucket-level-access --public-access-prevention
# The mounts below each show one folder of the bucket; create the folders so the mounts find them.
for dir in content/videos videos bgm; do
  g storage objects describe "gs://$BUCKET/$dir/.keep" >/dev/null 2>&1 ||
    printf '' | g storage cp - "gs://$BUCKET/$dir/.keep"
done
for sa in shorts-api shorts-render; do
  g iam service-accounts describe "$sa@$PROJECT.iam.gserviceaccount.com" >/dev/null 2>&1 ||
    g iam service-accounts create "$sa" --display-name "shorts-pipeline ($sa)"
done
for sa in "$API_SA" "$JOB_SA"; do
  retry g storage buckets add-iam-policy-binding "gs://$BUCKET" --member "serviceAccount:$sa" --role roles/storage.objectUser >/dev/null
done

echo "== Secrets"
g secrets describe openai-api-key >/dev/null 2>&1 || g secrets create openai-api-key --replication-policy automatic
g secrets describe pipeline-token >/dev/null 2>&1 || {
  g secrets create pipeline-token --replication-policy automatic
  openssl rand -hex 32 | tr -d '\n' | g secrets versions add pipeline-token --data-file=-
}
retry g secrets add-iam-policy-binding openai-api-key --member "serviceAccount:$JOB_SA" --role roles/secretmanager.secretAccessor >/dev/null
retry g secrets add-iam-policy-binding pipeline-token --member "serviceAccount:$API_SA" --role roles/secretmanager.secretAccessor >/dev/null
# Cloud Run refuses to attach a secret with no value, so without the key the job is deployed
# without it (renders then fail at the transcribe step). Run this script again after adding it.
JOB_SECRETS=(--set-secrets LLM_API_KEY=openai-api-key:latest)
if ! g secrets versions list openai-api-key --filter "state=ENABLED" --format "value(name)" | grep -q .; then
  JOB_SECRETS=(--clear-secrets)
  echo "!! openai-api-key has no value yet. Add it (the key is read from your clipboard, never echoed),"
  echo "   then run this script again:"
  echo "   pbpaste | gcloud --project $PROJECT secrets versions add openai-api-key --data-file=-"
fi

if [ -z "$IMAGE_GIVEN" ]; then
  echo "== Image (Cloud Build, linux/amd64)"
  g builds submit --region "$REGION" --tag "$IMAGE" .
fi

# The same bucket, mounted three times over the folders the code already uses.
VOLUMES=(
  --add-volume "name=content,type=cloud-storage,bucket=$BUCKET,mount-options=only-dir=content;metadata-cache-ttl-secs=0"
  --add-volume-mount "volume=content,mount-path=/app/content"
  --add-volume "name=videos,type=cloud-storage,bucket=$BUCKET,mount-options=only-dir=videos"
  --add-volume-mount "volume=videos,mount-path=/app/public/videos"
  --add-volume "name=bgm,type=cloud-storage,bucket=$BUCKET,mount-options=only-dir=bgm"
  --add-volume-mount "volume=bgm,mount-path=/app/assets/bgm"
)

echo "== Render job"
g run jobs deploy "$JOB" --region "$REGION" --image "$IMAGE" --service-account "$JOB_SA" \
  --command node,scripts/pipeline-job.mjs --tasks 1 --max-retries 0 --task-timeout 3600 \
  --cpu 4 --memory 16Gi ${JOB_SECRETS[@]+"${JOB_SECRETS[@]}"} "${VOLUMES[@]}"
# The API service may start this job, with a video id as the override argument, and nothing else.
retry g run jobs add-iam-policy-binding "$JOB" --region "$REGION" --member "serviceAccount:$API_SA" --role roles/run.developer >/dev/null

echo "== API service"
g run deploy "$SERVICE" --region "$REGION" --image "$IMAGE" --service-account "$API_SA" \
  --execution-environment gen2 --allow-unauthenticated \
  --cpu 1 --memory 2Gi --concurrency 20 --timeout 900 --min-instances 0 --max-instances 3 \
  --set-env-vars "PIPELINE_JOB=projects/$PROJECT/locations/$REGION/jobs/$JOB" \
  --set-secrets PIPELINE_TOKEN=pipeline-token:latest "${VOLUMES[@]}"

URL=$(g run services describe "$SERVICE" --region "$REGION" --format 'value(status.url)')
echo
echo "Deployed: $URL"
echo "Token for the Cloudflare Worker: gcloud --project $PROJECT secrets versions access latest --secret pipeline-token"

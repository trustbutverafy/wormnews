#!/bin/bash
# Deploy wormnews.net frontend to S3 + CloudFront

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TERRAFORM_DIR="$SCRIPT_DIR/../terraform"

PROFILE="${AWS_PROFILE:-terraform-user}"
REGION="${AWS_REGION:-us-west-1}"

die() { echo "Error: $*" >&2; exit 1; }

# Get bucket and distribution from terraform outputs
cd "$TERRAFORM_DIR"
BUCKET=$(terraform output -raw s3_bucket_name 2>/dev/null) || die "Could not get bucket name from terraform"
DIST_ID=$(terraform output -raw cloudfront_distribution_id 2>/dev/null) || die "Could not get distribution ID from terraform"
cd "$SCRIPT_DIR"

echo "Deploying to bucket: $BUCKET"
echo "CloudFront distribution: $DIST_ID"

# Build
echo "Building..."
pnpm install --frozen-lockfile 2>/dev/null || pnpm install
pnpm build

# Deploy static assets with long cache
echo "Uploading assets..."
aws --profile "$PROFILE" --region "$REGION" s3 sync dist/ s3://"$BUCKET"/ \
  --delete \
  --cache-control "max-age=31536000" \
  --exclude "*.html" --exclude "*.json"

# Deploy HTML with no-cache
echo "Uploading HTML..."
aws --profile "$PROFILE" --region "$REGION" s3 sync dist/ s3://"$BUCKET"/ \
  --cache-control "max-age=0, no-cache, no-store, must-revalidate" \
  --exclude "*" --include "*.html" --include "*.json"

# Invalidate CloudFront
echo "Invalidating CloudFront cache..."
aws --profile "$PROFILE" --region "$REGION" cloudfront create-invalidation \
    --distribution-id "$DIST_ID" \
    --paths "/*" >/dev/null

echo "Done! Site deployed to https://wormnews.net"

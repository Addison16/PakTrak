#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
docker run --rm --user "$(id -u):$(id -g)" -e npm_config_cache=/tmp/npm \
  -v "$PWD:/workspace" -w /workspace/apps/web \
  node:24-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f npm ci
docker run --rm --name mtg-scanner-browser-test --network host --ipc host --user "$(id -u):$(id -g)" \
  -e SCANNER_FAULT_TEST="${SCANNER_FAULT_TEST:-0}" \
  -e SCANNER_ACCOUNTS_E2E_URL="${SCANNER_ACCOUNTS_E2E_URL:-}" \
  -v "$PWD:/workspace" -w /workspace/apps/web \
  mcr.microsoft.com/playwright:v1.65.2-noble@sha256:d25b33f3d4d72b7cdc149823ebe8ced8df5d9cd2ceb543cfc92e1bfac071d2e5 \
  npm run test:e2e -- "$@"

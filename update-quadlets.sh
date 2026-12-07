#!/usr/bin/env bash
# update-quadlets.sh — Easy Zero-Guesswork Updater for UCB-HRMS Frontend & Backend Quadlets
#
# Usage:
#   ./update-quadlets.sh [all|backend|frontend] [--pull]
#
# Examples:
#   ./update-quadlets.sh                 # rebuild image, run db:init, update both backend & frontend
#   ./update-quadlets.sh backend --pull  # git pull, rebuild image, run db:init, restart hrms-backend
#   ./update-quadlets.sh frontend        # rebuild/refresh frontend dist into hrms-page & restart hrms-nginx

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CONFIG_DIR="${HOME}/.config/ucb-hrms"
ENV_FILE="${CONFIG_DIR}/.env"
NET_STATE_FILE="${CONFIG_DIR}/network.env"
IMAGE_BACKEND="localhost/hrms-backend:latest"
NET_NAME="hrms-net"
IP_MYSQL="10.89.42.10"
IP_REDIS="10.89.42.30"
if [[ -f "$NET_STATE_FILE" ]]; then
  # shellcheck disable=SC1090
  source "$NET_STATE_FILE"
fi

TARGET="all"
DO_PULL=0

for arg in "$@"; do
  case "$arg" in
    all|backend|frontend) TARGET="$arg" ;;
    --pull) DO_PULL=1 ;;
    --help|-h) sed -n '2,12p' "$0"; exit 0 ;;
    *) echo "Unknown argument: $arg" >&2; exit 1 ;;
  esac
done

log() { printf '[update-quadlets] %s\n' "$*"; }
fail() { printf '[update-quadlets] ERROR: %s\n' "$*" >&2; exit 1; }

if [[ "$DO_PULL" -eq 1 ]]; then
  log "Pulling latest commits..."
  git -C "$SCRIPT_DIR" pull --ff-only
fi

log "Building ${IMAGE_BACKEND} from Containerfile..."
podman build -f "${SCRIPT_DIR}/Containerfile" -t "${IMAGE_BACKEND}" "${SCRIPT_DIR}"

if [[ "$TARGET" == "all" || "$TARGET" == "backend" ]]; then
  [[ -f "$ENV_FILE" ]] || fail "Missing ${ENV_FILE}"
  log "Running additive DB migration (src/scripts/dbInit.js)..."
  podman run --rm --network "${NET_NAME}" \
    --env-file "${ENV_FILE}" \
    -e "DB_HOST=${IP_MYSQL}" \
    -e "REDIS_URL=redis://${IP_REDIS}:6379" \
    "${IMAGE_BACKEND}" node src/scripts/dbInit.js

  log "Restarting hrms-backend Quadlet..."
  systemctl --user restart hrms-backend
fi

if [[ "$TARGET" == "all" || "$TARGET" == "frontend" ]]; then
  log "Updating hrms-page volume with fresh frontend/dist..."
  TMP_DIST="$(mktemp -d)"
  trap 'rm -rf "$TMP_DIST"' EXIT
  CTR_ID="$(podman create "${IMAGE_BACKEND}")"
  podman cp "${CTR_ID}:/app/frontend/dist/." "${TMP_DIST}/"
  podman rm "${CTR_ID}" >/dev/null

  podman volume exists hrms-page 2>/dev/null || podman volume create hrms-page >/dev/null
  podman run --rm -v hrms-page:/target:z -v "${TMP_DIST}":/src:Z docker.io/library/alpine:3 \
    sh -c 'rm -rf /target/* && cp -r /src/. /target/ && test -f /target/index.html'

  log "Restarting hrms-nginx Quadlet..."
  systemctl --user restart hrms-nginx
fi

log "Checking service health..."
systemctl --user is-active --quiet hrms-backend && log "hrms-backend: active"
systemctl --user is-active --quiet hrms-nginx && log "hrms-nginx: active"
log "Update complete (${TARGET})."

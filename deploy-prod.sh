#!/usr/bin/env bash
# deploy-prod.sh — Secure Rootless Podman + Quadlet Production Deployment for UCB-HRMS
#
# Usage:
#   ./deploy-prod.sh --host hrms.example.bank [--http-port 80] [--tls-port 443]
#   ./deploy-prod.sh --help
#
# Prerequisites:
#   - Rootless Podman >= 4.4 (Quadlet support) + systemd user linger enabled
#   - Production secrets file at ~/.config/ucb-hrms/.env (mode 600)
#   - Production TLS certificate/key at ~/.config/ucb-hrms/tls/server.crt & server.key
#     (or --self-signed-fallback for internal LAN/UAT testing only)

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CONFIG_DIR="${HOME}/.config/ucb-hrms"
ENV_FILE="${CONFIG_DIR}/.env"
TLS_DIR="${CONFIG_DIR}/tls"
NGINX_DIR="${CONFIG_DIR}/nginx"
QUADLET_DIR="${HOME}/.config/containers/systemd"
SYSTEMD_USER_DIR="${HOME}/.config/systemd/user"

NET_NAME="hrms-net"
NET_SUBNET="10.89.0.0/24"
NET_GATEWAY="10.89.0.1"
IP_MYSQL="10.89.0.10"
IP_BACKEND="10.89.0.20"
IP_REDIS="10.89.0.30"
IP_NGINX="10.89.0.40"
IMAGE_BACKEND="localhost/hrms-backend:latest"
DB_NAME="ucb_hrms"

PUBLIC_HOST=""
HTTP_PORT="80"
TLS_PORT="443"
SELF_SIGNED_FALLBACK=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --host) PUBLIC_HOST="$2"; shift 2 ;;
    --http-port) HTTP_PORT="$2"; shift 2 ;;
    --tls-port) TLS_PORT="$2"; shift 2 ;;
    --self-signed-fallback) SELF_SIGNED_FALLBACK=1; shift ;;
    --help|-h) sed -n '2,15p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
done

log() { printf '[deploy-prod] %s\n' "$*"; }
fail() { printf '[deploy-prod] ERROR: %s\n' "$*" >&2; exit 1; }

get_env() {
  local key="$1"
  grep -E "^${key}=" "$ENV_FILE" | tail -n 1 | cut -d'=' -f2- | sed -e 's/^"//' -e 's/"$//' || true
}

# 1. Preflight & Rootless Podman validation
command -v podman >/dev/null 2>&1 || fail "podman is required"
command -v systemctl >/dev/null 2>&1 || fail "systemd is required"
[[ "$(id -u)" -ne 0 ]] || fail "Run as a non-root user (rootless Podman required)."

PODMAN_VER="$(podman --version | awk '{print $3}')"
log "Podman version: ${PODMAN_VER}"
if command -v loginctl >/dev/null 2>&1; then
  loginctl enable-linger "$(id -un)" >/dev/null 2>&1 || true
fi

[[ -n "$PUBLIC_HOST" ]] || fail "--host <hostname> is required for production deployment."

# 2. Validate production .env secrets (fail-closed)
mkdir -p "$CONFIG_DIR" "$TLS_DIR" "$NGINX_DIR" "$QUADLET_DIR" "$SYSTEMD_USER_DIR"
chmod 700 "$CONFIG_DIR" "$TLS_DIR"

[[ -f "$ENV_FILE" ]] || fail "Missing ${ENV_FILE}. Copy .env.example and set production secrets before deploying."
chmod 600 "$ENV_FILE"

NODE_ENV_VAL="$(get_env NODE_ENV)"
DB_DIALECT_VAL="$(get_env DB_DIALECT)"
JWT_VAL="$(get_env JWT_SECRET)"
DB_PASS_VAL="$(get_env DB_PASSWORD)"
ROOT_PASS_VAL="$(get_env MYSQL_ROOT_PASSWORD)"
ALLOW_SETUP_VAL="$(get_env ALLOW_PROD_SETUP)"

[[ "$NODE_ENV_VAL" == "production" ]] || fail "NODE_ENV must be 'production' in ${ENV_FILE}"
[[ "$DB_DIALECT_VAL" == "mysql" ]] || fail "DB_DIALECT must be 'mysql' in ${ENV_FILE}"
[[ ${#JWT_VAL} -ge 32 ]] || fail "JWT_SECRET must be at least 32 characters"
[[ -n "$DB_PASS_VAL" && ${#DB_PASS_VAL} -ge 12 ]] || fail "DB_PASSWORD must be at least 12 characters"
[[ -n "$ROOT_PASS_VAL" && ${#ROOT_PASS_VAL} -ge 12 ]] || fail "MYSQL_ROOT_PASSWORD must be at least 12 characters"
[[ -z "$ALLOW_SETUP_VAL" ]] || fail "ALLOW_PROD_SETUP must NOT be set in production"

# 3. Validate TLS certificates
if [[ ! -f "$TLS_DIR/server.crt" || ! -f "$TLS_DIR/server.key" ]]; then
  if [[ "$SELF_SIGNED_FALLBACK" -eq 1 ]]; then
    log "Generating self-signed TLS certificate for ${PUBLIC_HOST}..."
    openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
      -keyout "$TLS_DIR/server.key" -out "$TLS_DIR/server.crt" \
      -subj "/CN=${PUBLIC_HOST}" >/dev/null 2>&1
  else
    fail "Missing ${TLS_DIR}/server.crt or server.key. Install your CA-signed cert or pass --self-signed-fallback."
  fi
fi
chmod 600 "$TLS_DIR/server.key"
chmod 644 "$TLS_DIR/server.crt"

# 4. Build rootless production image
log "Building ${IMAGE_BACKEND} from Containerfile..."
podman build -f "${SCRIPT_DIR}/Containerfile" -t "${IMAGE_BACKEND}" "${SCRIPT_DIR}"

# 5. Refresh frontend static volume (hrms-page) with SELinux shared label (:z)
log "Refreshing frontend static assets in hrms-page volume..."
podman volume exists hrms-page 2>/dev/null || podman volume create hrms-page >/dev/null
TMP_DIST="$(mktemp -d)"
trap 'rm -rf "$TMP_DIST"' EXIT
CTR_ID="$(podman create "${IMAGE_BACKEND}")"
podman cp "${CTR_ID}:/app/frontend/dist/." "${TMP_DIST}/"
podman rm "${CTR_ID}" >/dev/null
podman run --rm -v hrms-page:/target:z -v "${TMP_DIST}":/src:Z docker.io/library/alpine:3 \
  sh -c 'rm -rf /target/* && cp -r /src/. /target/ && test -f /target/index.html'

# 6. Write hardened Nginx production edge config (TLS 1.2/1.3, HTTP/2, gzip, immutable /assets/)
cat > "${NGINX_DIR}/prod.conf" <<NGINX
server {
  listen 80;
  server_name ${PUBLIC_HOST};
  location = /health { access_log off; return 200 'ok'; }
  location / { return 301 https://\$host:${TLS_PORT}\$request_uri; }
}

server {
  listen 443 ssl;
  http2 on;
  server_name ${PUBLIC_HOST};

  ssl_certificate     /etc/nginx/tls/server.crt;
  ssl_certificate_key /etc/nginx/tls/server.key;
  ssl_protocols       TLSv1.2 TLSv1.3;
  ssl_ciphers         HIGH:!aNULL:!MD5;
  ssl_prefer_server_ciphers on;

  server_tokens off;
  client_max_body_size 12m;

  gzip on;
  gzip_vary on;
  gzip_min_length 1024;
  gzip_types text/plain text/css application/javascript application/json image/svg+xml;

  add_header X-Content-Type-Options "nosniff" always;
  add_header X-Frame-Options "DENY" always;
  add_header Referrer-Policy "same-origin" always;

  root /usr/share/nginx/html;
  index index.html;

  location = /index.html {
    add_header Cache-Control "no-cache, no-store, must-revalidate" always;
  }

  location / {
    try_files \$uri /index.html;
  }

  location ~ ^/assets/(platform|org)/ {
    proxy_pass http://${IP_BACKEND}:3000;
    proxy_set_header Host \$host;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-For \$remote_addr;
  }

  location /assets/ {
    try_files \$uri @backend_assets;
    expires 1y;
    add_header Cache-Control "public, immutable" always;
  }

  location @backend_assets {
    proxy_pass http://${IP_BACKEND}:3000;
    proxy_set_header Host \$host;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-For \$remote_addr;
  }

  location ~ ^/(healthz|ready)\$ {
    proxy_pass http://${IP_BACKEND}:3000;
    proxy_set_header Host \$host;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-For \$remote_addr;
  }

  location /api {
    proxy_pass http://${IP_BACKEND}:3000;
    proxy_set_header Host \$host;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-For \$remote_addr;
  }
}
NGINX

# 7. Write Quadlet units
podman volume exists hrms-mysql-data 2>/dev/null || podman volume create hrms-mysql-data >/dev/null
podman volume exists hrms-redis-data 2>/dev/null || podman volume create hrms-redis-data >/dev/null
podman volume exists hrms-backups 2>/dev/null || podman volume create hrms-backups >/dev/null

cat > "${QUADLET_DIR}/hrms-net.network" <<UNIT
[Network]
Subnet=${NET_SUBNET}
Gateway=${NET_GATEWAY}
UNIT

cat > "${QUADLET_DIR}/hrms-mysql.container" <<UNIT
[Unit]
Description=UCB HRMS MySQL 8.0 (Production)
[Container]
Image=docker.io/library/mysql:8.0
Network=hrms-net.network
PodmanArgs=--ip=${IP_MYSQL} --network-alias=mysql
EnvironmentFile=%h/.config/ucb-hrms/.env
Environment=MYSQL_DATABASE=${DB_NAME}
Volume=hrms-mysql-data:/var/lib/mysql:Z
Exec=--character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci
HealthCmd=mysqladmin ping -h 127.0.0.1 --silent
HealthInterval=10s
HealthRetries=10
[Service]
Restart=always
[Install]
WantedBy=default.target
UNIT

cat > "${QUADLET_DIR}/hrms-redis.container" <<UNIT
[Unit]
Description=UCB HRMS Redis (Rate Limits & Sessions)
[Container]
Image=docker.io/library/redis:7-alpine
Network=hrms-net.network
PodmanArgs=--ip=${IP_REDIS} --network-alias=redis
Volume=hrms-redis-data:/data:Z
Exec=redis-server --appendonly yes
HealthCmd=redis-cli ping | grep -q PONG
HealthInterval=10s
HealthRetries=6
[Service]
Restart=always
[Install]
WantedBy=default.target
UNIT

cat > "${QUADLET_DIR}/hrms-backend.container" <<UNIT
[Unit]
Description=UCB HRMS Backend (Node/Express)
After=hrms-mysql.service hrms-redis.service
[Container]
Image=${IMAGE_BACKEND}
Network=hrms-net.network
PodmanArgs=--ip=${IP_BACKEND} --network-alias=backend
EnvironmentFile=%h/.config/ucb-hrms/.env
Environment=DB_HOST=${IP_MYSQL}
Environment=REDIS_URL=redis://${IP_REDIS}:6379
HealthCmd=wget -qO- http://localhost:3000/healthz || exit 1
HealthInterval=10s
HealthRetries=6
[Service]
Restart=always
[Install]
WantedBy=default.target
UNIT

cat > "${QUADLET_DIR}/hrms-nginx.container" <<UNIT
[Unit]
Description=UCB HRMS Nginx Edge (TLS)
After=hrms-backend.service
[Container]
Image=docker.io/library/nginx:1.27-alpine
Network=hrms-net.network
PodmanArgs=--ip=${IP_NGINX} --network-alias=nginx
PublishPort=${HTTP_PORT}:80
PublishPort=${TLS_PORT}:443
Volume=hrms-page:/usr/share/nginx/html:ro,z
Volume=%h/.config/ucb-hrms/nginx:/etc/nginx/conf.d:ro,Z
Volume=%h/.config/ucb-hrms/tls:/etc/nginx/tls:ro,Z
HealthCmd=wget -qO- http://127.0.0.1/health || exit 1
HealthInterval=10s
HealthRetries=6
[Service]
Restart=always
[Install]
WantedBy=default.target
UNIT

chmod 600 "${QUADLET_DIR}/hrms-mysql.container" "${QUADLET_DIR}/hrms-backend.container"

# Nightly MySQL backup service + timer
cat > "${SYSTEMD_USER_DIR}/hrms-backup.service" <<UNIT
[Unit]
Description=UCB HRMS Nightly MySQL Backup
[Service]
Type=oneshot
ExecStart=/usr/bin/podman run --rm --network ${NET_NAME} -v hrms-backups:/backups:Z --env-file %h/.config/ucb-hrms/.env docker.io/library/mysql:8.0 /bin/sh -c 'mysqldump -h ${IP_MYSQL} -uroot -p"\$\$MYSQL_ROOT_PASSWORD" --single-transaction --routines --triggers ${DB_NAME} | gzip > /backups/ucb_hrms-\$\$(date -u +%%Y%%m%%d-%%H%%M%%S).sql.gz && ls /backups/*.sql.gz | sort -r | tail -n +15 | xargs -r rm'
UNIT

cat > "${SYSTEMD_USER_DIR}/hrms-backup.timer" <<UNIT
[Unit]
Description=UCB HRMS Nightly Backup Timer
[Timer]
OnCalendar=02:00:00
Persistent=true
[Install]
WantedBy=timers.target
UNIT

# 8. Reload systemd, start DB & Redis, run additive db:init, start Backend & Nginx
log "Reloading systemd user units and starting database & cache..."
systemctl --user daemon-reload
systemctl --user start hrms-mysql hrms-redis

log "Waiting for MySQL to accept connections..."
for _ in $(seq 1 30); do
  if podman exec systemd-hrms-mysql mysqladmin ping -h 127.0.0.1 --silent >/dev/null 2>&1; then
    break
  fi
  sleep 2
done

log "Running non-destructive production DB initialization (npm run db:init)..."
podman run --rm --network "${NET_NAME}" \
  --env-file "${ENV_FILE}" \
  -e "DB_HOST=${IP_MYSQL}" \
  -e "REDIS_URL=redis://${IP_REDIS}:6379" \
  "${IMAGE_BACKEND}" node src/scripts/dbInit.js

log "Starting backend, nginx, and nightly backup timer..."
systemctl --user restart hrms-backend hrms-nginx
systemctl --user enable --now hrms-backup.timer

# 9. Verify live health & schema readiness
log "Verifying /healthz and /ready..."
for _ in $(seq 1 20); do
  if curl -kfsS "https://127.0.0.1:${TLS_PORT}/ready" >/dev/null 2>&1; then
    log "Deployment healthy! https://${PUBLIC_HOST}:${TLS_PORT}/ready returned 200 OK."
    exit 0
  fi
  sleep 2
done

fail "Backend /ready check did not pass within timeout. Check: journalctl --user -u hrms-backend -n 50"

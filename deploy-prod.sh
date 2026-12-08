#!/usr/bin/env bash
# deploy-prod.sh — Interactive & Hardened Rootless Podman + Quadlet Production Deployment
#
# Usage:
#   ./deploy-prod.sh
#   ./deploy-prod.sh --host hrms.yourbank.in --cert /path/to/fullchain.pem --key /path/to/privkey.pem
#   ./deploy-prod.sh --non-interactive --host hrms.yourbank.in --self-signed-fallback
#
# The script interactively prompts for Domain/Hostname, Ports, TLS Certificate & Key paths,
# Database Name/User/Passwords, JWT Secret, Rate Limits, and optional SMTP/VAPID settings,
# writes ~/.config/ucb-hrms/.env (mode 600), provisions rootless Quadlets, initializes MySQL,
# and verifies /ready.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CONFIG_DIR="${HOME}/.config/ucb-hrms"
ENV_FILE="${CONFIG_DIR}/.env"
TLS_DIR="${CONFIG_DIR}/tls"
NGINX_DIR="${CONFIG_DIR}/nginx"
QUADLET_DIR="${HOME}/.config/containers/systemd"
SYSTEMD_USER_DIR="${HOME}/.config/systemd/user"

NET_NAME="hrms-net"
NET_STATE_FILE="${CONFIG_DIR}/network.env"
IMAGE_BACKEND="localhost/hrms-backend:latest"

# Default dedicated subnet (avoids Podman's default 10.89.0.0/24 bridge);
# pick_free_subnet() verifies no route or existing Podman network collides.
NET_PREFIX="10.89.42"
NET_SUBNET="${NET_PREFIX}.0/24"
NET_GATEWAY="${NET_PREFIX}.1"
NET_IP_RANGE="${NET_PREFIX}.100-${NET_PREFIX}.250"
IP_MYSQL="${NET_PREFIX}.10"
IP_BACKEND="${NET_PREFIX}.20"
IP_REDIS="${NET_PREFIX}.30"
IP_NGINX="${NET_PREFIX}.40"

PUBLIC_HOST=""
HTTP_PORT="80"
TLS_PORT="443"
TLS_CERT_PATH=""
TLS_KEY_PATH=""
SELF_SIGNED_FALLBACK=0
NON_INTERACTIVE=0
SUPER_ADMIN_NAME="${SUPER_ADMIN_NAME:-Banihal Super Admin}"
SUPER_ADMIN_EMAIL="${SUPER_ADMIN_EMAIL:-}"
SUPER_ADMIN_PASSWORD="${SUPER_ADMIN_PASSWORD:-}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --host) PUBLIC_HOST="$2"; shift 2 ;;
    --http-port) HTTP_PORT="$2"; shift 2 ;;
    --tls-port) TLS_PORT="$2"; shift 2 ;;
    --cert) TLS_CERT_PATH="$2"; shift 2 ;;
    --key) TLS_KEY_PATH="$2"; shift 2 ;;
    --admin-email) SUPER_ADMIN_EMAIL="$2"; shift 2 ;;
    --admin-name) SUPER_ADMIN_NAME="$2"; shift 2 ;;
    --self-signed-fallback) SELF_SIGNED_FALLBACK=1; shift ;;
    --non-interactive) NON_INTERACTIVE=1; shift ;;
    --help|-h) sed -n '2,14p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
done

log() { printf '[deploy-prod] %s\n' "$*"; }
fail() { printf '[deploy-prod] ERROR: %s\n' "$*" >&2; exit 1; }

subnet_in_use() {
  local cidr="$1"
  # Check host routing table and existing non-hrms-net Podman networks
  if ip -o route show 2>/dev/null | grep -Fq "$cidr"; then
    return 0
  fi
  local net
  for net in $(podman network ls --format '{{.Name}}' 2>/dev/null || true); do
    [[ "$net" == "$NET_NAME" ]] && continue
    if podman network inspect "$net" 2>/dev/null | grep -Fq "$cidr"; then
      return 0
    fi
  done
  return 1
}

resolve_network_ips() {
  if podman network exists "$NET_NAME" 2>/dev/null; then
    local existing_sub
    existing_sub="$(podman network inspect "$NET_NAME" --format '{{range .Subnets}}{{.Subnet}}{{end}}' 2>/dev/null || true)"
    if [[ "$existing_sub" =~ ^([0-9]+\.[0-9]+\.[0-9]+)\.0/24$ ]]; then
      NET_PREFIX="${BASH_REMATCH[1]}"
    elif [[ -f "$NET_STATE_FILE" ]]; then
      # shellcheck disable=SC1090
      source "$NET_STATE_FILE"
    fi
  else
    local oct created=0
    for oct in 42 43 44 45 50 60 70 80 90 100 110 120 130 140 150 160 170 180 190 200 210 220 230 240; do
      if subnet_in_use "10.89.${oct}.0/24"; then
        continue
      fi
      if podman network create \
        --subnet="10.89.${oct}.0/24" \
        --gateway="10.89.${oct}.1" \
        --ip-range="10.89.${oct}.100-10.89.${oct}.250" \
        "${NET_NAME}" >/dev/null 2>&1; then
        NET_PREFIX="10.89.${oct}"
        created=1
        log "Created Podman network ${NET_NAME} (${NET_PREFIX}.0/24)."
        break
      fi
    done
    [[ "$created" -eq 1 ]] || fail "Could not find a free 10.89.x.0/24 subnet for ${NET_NAME}."
  fi

  NET_SUBNET="${NET_PREFIX}.0/24"
  NET_GATEWAY="${NET_PREFIX}.1"
  NET_IP_RANGE="${NET_PREFIX}.100-${NET_PREFIX}.250"
  IP_MYSQL="${NET_PREFIX}.10"
  IP_BACKEND="${NET_PREFIX}.20"
  IP_REDIS="${NET_PREFIX}.30"
  IP_NGINX="${NET_PREFIX}.40"

  # Assert all 4 static pod IPs are distinct
  local uniq_count
  uniq_count="$(printf '%s\n' "$IP_MYSQL" "$IP_BACKEND" "$IP_REDIS" "$IP_NGINX" | sort -u | wc -l)"
  [[ "$uniq_count" -eq 4 ]] || fail "Static container IP collision detected."

  {
    printf 'NET_PREFIX=%s\n' "$NET_PREFIX"
    printf 'NET_SUBNET=%s\n' "$NET_SUBNET"
    printf 'NET_GATEWAY=%s\n' "$NET_GATEWAY"
    printf 'NET_IP_RANGE=%s\n' "$NET_IP_RANGE"
    printf 'IP_MYSQL=%s\n' "$IP_MYSQL"
    printf 'IP_BACKEND=%s\n' "$IP_BACKEND"
    printf 'IP_REDIS=%s\n' "$IP_REDIS"
    printf 'IP_NGINX=%s\n' "$IP_NGINX"
  } > "$NET_STATE_FILE"
  chmod 600 "$NET_STATE_FILE"
  log "Assigned collision-free network ${NET_NAME} (${NET_SUBNET}, static .10-.40, ephemeral pool ${NET_IP_RANGE})."
}

get_existing_env() {
  local key="$1"
  [[ -f "$ENV_FILE" ]] || return 0
  grep -E "^${key}=" "$ENV_FILE" | tail -n 1 | cut -d'=' -f2- | sed -e 's/^"//' -e 's/"$//' || true
}

prompt_val() {
  local label="$1" default_val="$2" input=""
  if [[ "$NON_INTERACTIVE" -eq 1 ]]; then
    printf '%s' "$default_val"
    return 0
  fi
  if [[ -n "$default_val" ]]; then
    read -r -p "${label} [${default_val}]: " input
    printf '%s' "${input:-$default_val}"
  else
    read -r -p "${label}: " input
    printf '%s' "$input"
  fi
}

prompt_secret() {
  local label="$1" existing="$2" min_len="$3" gen_bytes="$4" input=""
  if [[ "$NON_INTERACTIVE" -eq 1 ]]; then
    if [[ -n "$existing" ]]; then
      printf '%s' "$existing"
      return 0
    fi
    openssl rand -hex "$gen_bytes"
    return 0
  fi
  if [[ -n "$existing" ]]; then
    read -r -s -p "${label} [press Enter to keep existing]: " input
    echo "" >&2
    if [[ -z "$input" ]]; then
      printf '%s' "$existing"
      return 0
    fi
  else
    read -r -s -p "${label} (min ${min_len} chars, Enter to auto-generate): " input
    echo "" >&2
    if [[ -z "$input" ]]; then
      local generated
      generated="$(openssl rand -hex "$gen_bytes")"
      log "Auto-generated secure value for ${label}." >&2
      printf '%s' "$generated"
      return 0
    fi
  fi
  while [[ ${#input} -lt $min_len ]]; do
    read -r -s -p "${label} must be at least ${min_len} characters. Try again: " input
    echo "" >&2
  done
  printf '%s' "$input"
}

# 1. Preflight & Rootless Podman validation (auto-install missing tools)
[[ "$(id -u)" -ne 0 ]] || fail "Run as a non-root user (rootless Podman required)."
command -v systemctl >/dev/null 2>&1 || fail "systemd is required on this host."

install_packages() {
  local pkgs=("$@")
  [[ ${#pkgs[@]} -eq 0 ]] && return 0
  local run_as=""
  if [[ "$(id -u)" -ne 0 ]]; then
    command -v sudo >/dev/null 2>&1 || fail "sudo is required to auto-install missing packages: ${pkgs[*]}"
    run_as="sudo"
  fi
  log "Auto-installing missing packages: ${pkgs[*]}..."
  if command -v apt-get >/dev/null 2>&1; then
    $run_as apt-get update -qq
    DEBIAN_FRONTEND=noninteractive $run_as apt-get install -y -qq "${pkgs[@]}"
  elif command -v dnf >/dev/null 2>&1; then
    $run_as dnf install -y -q "${pkgs[@]}"
  elif command -v yum >/dev/null 2>&1; then
    $run_as yum install -y -q "${pkgs[@]}"
  elif command -v zypper >/dev/null 2>&1; then
    $run_as zypper --non-interactive install -y "${pkgs[@]}"
  elif command -v pacman >/dev/null 2>&1; then
    $run_as pacman -Sy --noconfirm "${pkgs[@]}"
  else
    fail "Unsupported package manager. Please install manually: ${pkgs[*]}"
  fi
}

ensure_prereqs() {
  local missing=()
  command -v podman >/dev/null 2>&1 || missing+=("podman")
  command -v openssl >/dev/null 2>&1 || missing+=("openssl")
  command -v curl >/dev/null 2>&1 || missing+=("curl")
  command -v git >/dev/null 2>&1 || missing+=("git")
  if ! command -v newuidmap >/dev/null 2>&1; then
    if command -v apt-get >/dev/null 2>&1; then
      missing+=("uidmap")
    else
      missing+=("shadow-utils")
    fi
  fi
  if ! command -v slirp4netns >/dev/null 2>&1 && ! command -v pasta >/dev/null 2>&1; then
    missing+=("slirp4netns")
  fi

  if [[ ${#missing[@]} -gt 0 ]]; then
    install_packages "${missing[@]}"
  fi

  command -v podman >/dev/null 2>&1 || fail "podman installation failed"
  command -v openssl >/dev/null 2>&1 || fail "openssl installation failed"
  command -v curl >/dev/null 2>&1 || fail "curl installation failed"
}

ensure_prereqs

PODMAN_VER="$(podman --version | awk '{print $3}')"
log "Podman version: ${PODMAN_VER}"
if command -v loginctl >/dev/null 2>&1; then
  loginctl enable-linger "$(id -un)" >/dev/null 2>&1 || true
fi

mkdir -p "$CONFIG_DIR" "$TLS_DIR" "$NGINX_DIR" "$QUADLET_DIR" "$SYSTEMD_USER_DIR"
chmod 700 "$CONFIG_DIR" "$TLS_DIR"
resolve_network_ips

# 2. Interactive / Flag-driven Configuration Collection
echo ""
log "=== UCB-HRMS Production Configuration ==="

EXISTING_HOST="$(get_existing_env APP_BASE_URL | sed -E 's|^https?://||; s|:[0-9]+$||')"
PUBLIC_HOST="$(prompt_val "Domain / Hostname (e.g. hrms.yourbank.in)" "${PUBLIC_HOST:-$EXISTING_HOST}")"
[[ -n "$PUBLIC_HOST" ]] || fail "Domain / Hostname is required."

HTTP_PORT="$(prompt_val "HTTP redirect port" "${HTTP_PORT}")"
TLS_PORT="$(prompt_val "HTTPS TLS port" "${TLS_PORT}")"

# TLS Certificate & Key
if [[ "$NON_INTERACTIVE" -eq 0 && -z "$TLS_CERT_PATH" ]]; then
  echo ""
  log "--- TLS / SSL Certificates ---"
  if [[ -f "$TLS_DIR/server.crt" && -f "$TLS_DIR/server.key" ]]; then
    TLS_CERT_PATH="$(prompt_val "Path to TLS Certificate (.crt/.pem) [Enter to keep existing]" "")"
    if [[ -n "$TLS_CERT_PATH" ]]; then
      TLS_KEY_PATH="$(prompt_val "Path to TLS Private Key (.key/.pem)" "")"
    fi
  else
    TLS_CERT_PATH="$(prompt_val "Path to TLS Certificate (.crt/.pem) [Leave blank to generate self-signed]" "")"
    if [[ -n "$TLS_CERT_PATH" ]]; then
      TLS_KEY_PATH="$(prompt_val "Path to TLS Private Key (.key/.pem)" "")"
    else
      SELF_SIGNED_FALLBACK=1
    fi
  fi
fi

if [[ -n "$TLS_CERT_PATH" ]]; then
  [[ -f "$TLS_CERT_PATH" ]] || fail "Certificate file not found: ${TLS_CERT_PATH}"
  [[ -n "$TLS_KEY_PATH" && -f "$TLS_KEY_PATH" ]] || fail "Private key file not found: ${TLS_KEY_PATH}"
  cp "$TLS_CERT_PATH" "$TLS_DIR/server.crt"
  cp "$TLS_KEY_PATH" "$TLS_DIR/server.key"
  log "Installed TLS certificate & key into ${TLS_DIR}/"
elif [[ ! -f "$TLS_DIR/server.crt" || ! -f "$TLS_DIR/server.key" ]]; then
  if [[ "$SELF_SIGNED_FALLBACK" -eq 1 ]]; then
    log "Generating self-signed TLS certificate for ${PUBLIC_HOST}..."
    openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
      -keyout "$TLS_DIR/server.key" -out "$TLS_DIR/server.crt" \
      -subj "/CN=${PUBLIC_HOST}" >/dev/null 2>&1
  else
    fail "TLS certificate and key are required."
  fi
fi
chmod 600 "$TLS_DIR/server.key"
chmod 644 "$TLS_DIR/server.crt"

# Database configuration
echo ""
log "--- MySQL Database Configuration ---"
DB_NAME="$(prompt_val "MySQL Database Name" "$(get_existing_env DB_NAME | grep . || echo 'ucb_hrms')")"
DB_USER="$(prompt_val "MySQL Application User" "$(get_existing_env DB_USER | grep . || echo 'ucb_hrms_user')")"
DB_PASSWORD="$(prompt_secret "MySQL Application Password (DB_PASSWORD)" "$(get_existing_env DB_PASSWORD)" 12 18)"
MYSQL_ROOT_PASSWORD="$(prompt_secret "MySQL Root Password (MYSQL_ROOT_PASSWORD)" "$(get_existing_env MYSQL_ROOT_PASSWORD)" 12 18)"
DB_POOL_MAX="$(prompt_val "DB Pool Max Connections" "$(get_existing_env DB_POOL_MAX | grep . || echo '20')")"
DB_POOL_MIN="$(prompt_val "DB Pool Min Connections" "$(get_existing_env DB_POOL_MIN | grep . || echo '2')")"

# Auth & Rate Limiting
echo ""
log "--- Security & Rate Limiting ---"
JWT_SECRET="$(prompt_secret "JWT Signing Secret (JWT_SECRET)" "$(get_existing_env JWT_SECRET)" 32 48)"
JWT_EXPIRY="$(prompt_val "JWT Expiry" "$(get_existing_env JWT_EXPIRY | grep . || echo '12h')")"
LOGIN_MAX_FAILURES="$(prompt_val "Login max failures / 15m per IP" "$(get_existing_env LOGIN_MAX_FAILURES | grep . || echo '20')")"
MFA_MAX_FAILURES="$(prompt_val "MFA max failures / 15m per IP" "$(get_existing_env MFA_MAX_FAILURES | grep . || echo '10')")"
API_RATE_LIMIT="$(prompt_val "API rate limit / 15m per IP" "$(get_existing_env API_RATE_LIMIT | grep . || echo '600')")"

# Optional SMTP & Web Push
SMTP_HOST="$(get_existing_env SMTP_HOST)"
SMTP_PORT="$(get_existing_env SMTP_PORT)"
SMTP_USER="$(get_existing_env SMTP_USER)"
SMTP_PASS="$(get_existing_env SMTP_PASS)"
SMTP_FROM="$(get_existing_env SMTP_FROM)"
VAPID_PUBLIC_KEY="$(get_existing_env VAPID_PUBLIC_KEY)"
VAPID_PRIVATE_KEY="$(get_existing_env VAPID_PRIVATE_KEY)"
VAPID_SUBJECT="$(get_existing_env VAPID_SUBJECT)"

if [[ -z "$VAPID_PUBLIC_KEY" || -z "$VAPID_PRIVATE_KEY" ]]; then
  VAPID_DER_B64="$(openssl ecparam -name prime256v1 -genkey -noout | openssl ec -outform DER 2>/dev/null | base64 -w0)"
  VAPID_PRIVATE_KEY="$(printf '%s' "$VAPID_DER_B64" | base64 -d | dd bs=1 skip=7 count=32 2>/dev/null | base64 -w0 | tr '+/' '-_' | tr -d '=')"
  VAPID_PUBLIC_KEY="$(printf '%s' "$VAPID_DER_B64" | base64 -d | tail -c 65 | base64 -w0 | tr '+/' '-_' | tr -d '=')"
  log "Auto-generated Web Push VAPID keypair."
fi
VAPID_SUBJECT="${VAPID_SUBJECT:-mailto:${SUPER_ADMIN_EMAIL:-admin@${PUBLIC_HOST}}}"

if [[ "$NON_INTERACTIVE" -eq 0 ]]; then
  echo ""
  read -r -p "Configure optional SMTP email & Web Push (VAPID) now? [y/N]: " CFG_EXT
  if [[ "${CFG_EXT,,}" == "y" ]]; then
    SMTP_HOST="$(prompt_val "SMTP Host" "$SMTP_HOST")"
    SMTP_PORT="$(prompt_val "SMTP Port" "${SMTP_PORT:-587}")"
    SMTP_USER="$(prompt_val "SMTP Username" "$SMTP_USER")"
    if [[ -n "$SMTP_USER" ]]; then
      SMTP_PASS="$(prompt_secret "SMTP Password" "$SMTP_PASS" 1 16)"
    fi
    SMTP_FROM="$(prompt_val "SMTP From Address" "$SMTP_FROM")"
    VAPID_PUBLIC_KEY="$(prompt_val "VAPID Public Key (optional)" "$VAPID_PUBLIC_KEY")"
    if [[ -n "$VAPID_PUBLIC_KEY" ]]; then
      VAPID_PRIVATE_KEY="$(prompt_secret "VAPID Private Key" "$VAPID_PRIVATE_KEY" 16 24)"
      VAPID_SUBJECT="$(prompt_val "VAPID Subject (mailto:...)" "${VAPID_SUBJECT:-mailto:admin@${PUBLIC_HOST}}")"
    fi
  fi

  echo ""
  log "--- Initial Platform Admin (SUPER_ADMIN) ---"
  SUPER_ADMIN_EMAIL="$(prompt_val "Platform Admin Email (leave blank if already created)" "$SUPER_ADMIN_EMAIL")"
  if [[ -n "$SUPER_ADMIN_EMAIL" ]]; then
    SUPER_ADMIN_NAME="$(prompt_val "Platform Admin Name" "$SUPER_ADMIN_NAME")"
    if [[ -z "$SUPER_ADMIN_PASSWORD" ]]; then
      read -r -s -p "Platform Admin Password (min 12 chars): " SUPER_ADMIN_PASSWORD
      echo "" >&2
      while [[ ${#SUPER_ADMIN_PASSWORD} -lt 12 ]]; do
        read -r -s -p "Platform Admin Password must be at least 12 characters. Try again: " SUPER_ADMIN_PASSWORD
        echo "" >&2
      done
    fi
  fi
fi

# 3. Write production .env securely (chmod 600)
APP_BASE_URL="https://${PUBLIC_HOST}"
if [[ "$TLS_PORT" != "443" ]]; then
  APP_BASE_URL="https://${PUBLIC_HOST}:${TLS_PORT}"
fi

{
  printf 'NODE_ENV=production\n'
  printf 'PORT=3000\n'
  printf 'APP_BASE_URL=%s\n' "$APP_BASE_URL"
  printf 'DB_DIALECT=mysql\n'
  printf 'DB_HOST=%s\n' "$IP_MYSQL"
  printf 'DB_PORT=3306\n'
  printf 'DB_NAME=%s\n' "$DB_NAME"
  printf 'DB_USER=%s\n' "$DB_USER"
  printf 'DB_PASSWORD=%s\n' "$DB_PASSWORD"
  printf 'MYSQL_DATABASE=%s\n' "$DB_NAME"
  printf 'MYSQL_USER=%s\n' "$DB_USER"
  printf 'MYSQL_PASSWORD=%s\n' "$DB_PASSWORD"
  printf 'MYSQL_ROOT_PASSWORD=%s\n' "$MYSQL_ROOT_PASSWORD"
  printf 'DB_POOL_MAX=%s\n' "$DB_POOL_MAX"
  printf 'DB_POOL_MIN=%s\n' "$DB_POOL_MIN"
  printf 'REDIS_URL=redis://%s:6379\n' "$IP_REDIS"
  printf 'JWT_SECRET=%s\n' "$JWT_SECRET"
  printf 'JWT_EXPIRY=%s\n' "$JWT_EXPIRY"
  printf 'LOGIN_MAX_FAILURES=%s\n' "$LOGIN_MAX_FAILURES"
  printf 'MFA_MAX_FAILURES=%s\n' "$MFA_MAX_FAILURES"
  printf 'API_RATE_LIMIT=%s\n' "$API_RATE_LIMIT"
  printf 'AUTO_MIGRATE=true\n'
  [[ -n "$SMTP_HOST" ]] && printf 'SMTP_HOST=%s\n' "$SMTP_HOST"
  [[ -n "$SMTP_PORT" ]] && printf 'SMTP_PORT=%s\n' "$SMTP_PORT"
  [[ -n "$SMTP_USER" ]] && printf 'SMTP_USER=%s\n' "$SMTP_USER"
  [[ -n "$SMTP_PASS" ]] && printf 'SMTP_PASS=%s\n' "$SMTP_PASS"
  [[ -n "$SMTP_FROM" ]] && printf 'SMTP_FROM=%s\n' "$SMTP_FROM"
  [[ -n "$VAPID_PUBLIC_KEY" ]] && printf 'VAPID_PUBLIC_KEY=%s\n' "$VAPID_PUBLIC_KEY"
  [[ -n "$VAPID_PRIVATE_KEY" ]] && printf 'VAPID_PRIVATE_KEY=%s\n' "$VAPID_PRIVATE_KEY"
  [[ -n "$VAPID_SUBJECT" ]] && printf 'VAPID_SUBJECT=%s\n' "$VAPID_SUBJECT"
} > "$ENV_FILE"
chmod 600 "$ENV_FILE"
log "Saved production secrets to ${ENV_FILE} (mode 600)."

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

# 6. Write hardened Nginx production edge config (TLS 1.2/1.3, HTTP/2, gzip, edge WAF, immutable /assets/)
cat > "${NGINX_DIR}/prod.conf" <<NGINX
limit_req_zone \$binary_remote_addr zone=edge_api:10m rate=30r/s;
limit_req_zone \$binary_remote_addr zone=edge_auth:10m rate=5r/s;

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
  client_body_timeout 15s;
  client_header_timeout 15s;
  keepalive_timeout 30s;
  send_timeout 15s;

  gzip on;
  gzip_vary on;
  gzip_min_length 1024;
  gzip_types text/plain text/css application/javascript application/json image/svg+xml;

  add_header X-Content-Type-Options "nosniff" always;
  add_header X-Frame-Options "DENY" always;
  add_header Referrer-Policy "same-origin" always;

  # Edge WAF: block hidden dotfiles (.env, .git) and common scanner probes
  location ~ /\.(?!well-known) {
    return 403;
  }
  location ~* ^/(wp-admin|wp-login\.php|phpmyadmin|xmlrpc\.php|server-status|actuator) {
    return 403;
  }
  if (\$request_method !~ ^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)\$) {
    return 405;
  }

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

  location ^~ /api/v1/auth/ {
    limit_req zone=edge_auth burst=15 nodelay;
    proxy_pass http://${IP_BACKEND}:3000;
    proxy_set_header Host \$host;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-For \$remote_addr;
  }

  location /api {
    limit_req zone=edge_api burst=60 nodelay;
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
NetworkName=${NET_NAME}
Subnet=${NET_SUBNET}
Gateway=${NET_GATEWAY}
IPRange=${NET_IP_RANGE}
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

if [[ -n "$SUPER_ADMIN_EMAIL" && -n "$SUPER_ADMIN_PASSWORD" ]]; then
  log "Ensuring initial Platform Admin (${SUPER_ADMIN_EMAIL})..."
  podman run --rm --network "${NET_NAME}" \
    --env-file "${ENV_FILE}" \
    -e "DB_HOST=${IP_MYSQL}" \
    -e "REDIS_URL=redis://${IP_REDIS}:6379" \
    -e "SUPER_ADMIN_EMAIL=${SUPER_ADMIN_EMAIL}" \
    -e "SUPER_ADMIN_NAME=${SUPER_ADMIN_NAME}" \
    -e "SUPER_ADMIN_PASSWORD=${SUPER_ADMIN_PASSWORD}" \
    "${IMAGE_BACKEND}" node -e "
      const { User, sequelize } = require('./src/models');
      const { hashPassword } = require('./src/services/authService');
      (async () => {
        const existing = await User.findOne({ where: { role: 'SUPER_ADMIN' } });
        if (existing) {
          console.log('Platform Admin already exists (' + existing.email + '), skipping.');
        } else {
          const u = await User.create({
            organizationId: null,
            email: String(process.env.SUPER_ADMIN_EMAIL).toLowerCase().trim(),
            name: process.env.SUPER_ADMIN_NAME || 'Banihal Super Admin',
            role: 'SUPER_ADMIN',
            passwordHash: await hashPassword(process.env.SUPER_ADMIN_PASSWORD),
            mustChangePassword: false,
            status: 'ACTIVE',
          });
          console.log('Created Platform Admin:', u.email);
        }
        await sequelize.close();
      })().catch(e => { console.error(e.message); process.exit(1); });
    "
fi

log "Starting backend, nginx, and nightly backup timer..."
systemctl --user restart hrms-backend hrms-nginx
systemctl --user enable --now hrms-backup.timer

# 9. Verify live health & schema readiness
log "Verifying /healthz and /ready..."
for _ in $(seq 1 20); do
  if curl -kfsS "https://127.0.0.1:${TLS_PORT}/ready" >/dev/null 2>&1; then
    log "Deployment healthy! ${APP_BASE_URL}/ready returned 200 OK."
    exit 0
  fi
  sleep 2
done

fail "Backend /ready check did not pass within timeout. Check: journalctl --user -u hrms-backend -n 50"

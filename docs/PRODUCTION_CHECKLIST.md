# UCB-HRMS Production Deployment Checklist (`v0.4.1`)

Use this checklist before, during, and after deploying the **`production/v0.4.1`** branch with [`deploy-prod.sh`](../deploy-prod.sh) and [`update-quadlets.sh`](../update-quadlets.sh).

---

## 1. Infrastructure & OS Prerequisites
- [ ] **OS:** Rocky Linux 9 / RHEL 9 (or Ubuntu 24.04+ / Debian 12+) on x86_64
- [ ] **Hardware:** Minimum 4 vCPU / 8 GB RAM / 80 GB SSD (Recommended: 8 vCPU / 16 GB RAM / 160 GB NVMe)
- [ ] **Podman:** `podman --version` is **$\ge$ 4.4** (Quadlet support)
- [ ] **Non-root user:** Dedicated deployment user (e.g., `ucbhrms`) with `loginctl enable-linger <user>` enabled
- [ ] **Firewall:** Only **TCP 80** and **TCP 443** open publicly; **3306** (MySQL), **6379** (Redis), and **3000** (Backend) remain closed externally
- [ ] **DNS:** Production domain (e.g., `hrms.yourbank.in`) resolves to the server's public IP

---

## 2. TLS, Secrets & Environment Hardening
- [ ] **CA-Signed TLS Certificate:** Valid `server.crt` (fullchain) and `server.key` ready (required for Web & Mobile HTTPS trust)
- [ ] **Repository Cleanliness:** Checked out `origin/production/v0.4.1`; `.env`, `*.key`, `*.pem`, `*.sqlite`, `backups/`, and `uploads/` are ignored by `.gitignore`
- [ ] **Run [`./deploy-prod.sh`](../deploy-prod.sh):**
  - [ ] `NODE_ENV=production`
  - [ ] `DB_DIALECT=mysql`
  - [ ] `JWT_SECRET` $\ge$ 32 characters (auto-generated or strong random)
  - [ ] `DB_PASSWORD` & `MYSQL_ROOT_PASSWORD` $\ge$ 12 characters
  - [ ] `ALLOW_PROD_SETUP` is **unset** (keeps `/admin/setup/*` disabled in production)
  - [ ] `~/.config/ucb-hrms/.env` has permissions `600` and `~/.config/ucb-hrms/tls/server.key` has permissions `600`
- [ ] **SMTP & Web Push (if used):** `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, and `VAPID_*` keys configured

---

## 3. Database & Backup Readiness
- [ ] **MySQL Charset:** `hrms-mysql` running with `utf8mb4` / `utf8mb4_unicode_ci` (verified for English + Malayalam `മലയാളം` text)
- [ ] **Additive Schema Migration:** `dbInit.js` completed with zero errors
- [ ] **Schema Verification:** `GET /ready` returns `{"status":"ok","dialect":"mysql","redis":"ok"}` (verifies `assertSchemaCurrent` across all 113 models)
- [ ] **Nightly Backups:** `systemctl --user status hrms-backup.timer` is `active (waiting)` and triggers `hrms-backup.service` at `02:00` daily (retaining 14 compressed dumps in `hrms-backups`)
- [ ] **Manual Backup Test:** Run `systemctl --user start hrms-backup.service` once and verify a `.sql.gz` file is created in `hrms-backups`

---

## 4. Security & RBAC Verification
- [ ] **Platform Admin Account:** Sign in as `SUPER_ADMIN` and enable **2FA / MFA** (`My Account`)
- [ ] **Platform-Only RBAC:** Verify `Security & Access → RBAC & Feature Control` (`/platform-role-control`) loads per-bank roles and modules, and verify `/roles-permissions` is not exposed in Organisation Admin navigation
- [ ] **CSP & Headers:** Confirm browser DevTools shows no `localhost:8400` in CSP and `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, and `HSTS` are present
- [ ] **Rate Limiting:** Confirm Redis (`hrms-redis`) is connected (`redis: "ok"` in `/ready`) so brute-force and API rate limiters persist across restarts
- [ ] **Organisation Onboarding:** For each bank, verify Head Office, Branches, Bank Class/Rules, and Admin handover are complete

---

## 5. Application & Mobile Smoke Tests
- [ ] **Employee Portal (`/#/`):** Hero greeting, KPI cards, 8-card Quick Services grid, Leave Balances, Service Book, and Payslips render cleanly
- [ ] **Exams & Bilingual Certificates:**
  - [ ] Super Admin creates/publishes bilingual (EN/ML) questions, template, org policy, and assigns an exam (`/#/platform-exams`)
  - [ ] Employee receives in-app notification, completes exam in English / മലയാളം / Bilingual mode (`/#/my/exams`), and downloads the **Certificate PDF** (verify Malayalam font renders cleanly)
  - [ ] Organisation Admin views compliance and downloads employee Certificate PDF (`/#/exams`)
- [ ] **Security Training (`/#/my/cyber-security`):** Modules and guided exam runner display cleanly with proper spacing
- [ ] **Notifications:** TopBar bell popover shows unread badge, marks items read, and **Mark all read** works
- [ ] **Mobile App (`UCB-HRMS`):**
  - [ ] Recompile APK with `EXPO_PUBLIC_API_BASE_URL=https://hrms.yourbank.in` (using your production HTTPS domain & CA-signed cert)
  - [ ] Test Privacy Onboarding → QR Device Linking → Home Check-in/Check-out → Header Notification Bell → Exams & Certificate PDF share

---

## 6. Ongoing Operations & Updates
- [ ] **Future Updates:** Use [`./update-quadlets.sh`](../update-quadlets.sh):
  - Full update: `./update-quadlets.sh all --pull`
  - Backend only: `./update-quadlets.sh backend --pull`
  - Frontend only: `./update-quadlets.sh frontend --pull`
- [ ] **Logs & Health Monitoring:**
  - `systemctl --user status hrms-mysql hrms-redis hrms-backend hrms-nginx`
  - `journalctl --user -u hrms-backend -n 100`

# UBC HRMS & Payroll — Complete Project Specification & Slack Bug/Update Tracking Guide

**Application:** `ucb-hrms-payroll` (`v0.4.0`)  
**Provider:** Banihal Technologies  
**Architecture:** Multi-tenant SaaS HRMS, Policy-Driven Service Book, Increment & Pay Fixation Engine for Urban Co-operative Banks (UCBs)

---

## 📗 Background

### Product Overview, Purpose & Scope
**UBC HRMS & Payroll** is a multi-tenant, policy-driven Human Resource Management and Payroll platform purpose-built for **Urban Co-operative Banks (UCBs)** operating under **RBI** and **Kerala Co-operative Societies / KSR** frameworks.

Rather than hard-coding service rules, the platform separates:
1. **Platform Provider Console (`SUPER_ADMIN`)**: Multi-tenant onboarding, commercial licence & seat management, master Bank Class catalogues, DPDP privacy document publishing, global SMTP/branding, and per-tenant **Role & Feature Control**.
2. **Organisation HRMS (`ORG_ADMIN`, `HR_ADMIN`, `PAYROLL_OFFICER`, `BRANCH_MANAGER`, `APPROVING_AUTHORITY`, `EMPLOYEE`)**: Branch/Head Office structure, employee master & onboarding, attendance & geofencing, leave management, policy-driven pay fixation & monthly payroll runs, DA arrears, reimbursements, year-end summaries, and DPDP compliance.

### Complete Technology Stack

| Layer | Technologies & Libraries |
| :--- | :--- |
| **Backend Runtime** | Node.js, Express `^4.19.2` (`src/server.js`) |
| **Database & ORM** | MySQL (`mysql2 ^3.11.0`) in production, SQLite (`sqlite3 ^5.1.7`) for isolated test suites via Sequelize `^6.37.3` |
| **Security & Auth** | `jsonwebtoken ^9.0.2`, `bcryptjs ^2.4.3`, `otplib ^12.0.1` (TOTP MFA), `qrcode ^1.5.4`, `helmet ^7.1.0`, `express-rate-limit ^8.7.1`, `rate-limit-redis ^5.0.0`, `ioredis ^6.0.0` |
| **Documents & Workbooks** | `exceljs 4.4.0` (`.xlsx` import/export & signed previews), `pdfkit ^0.20.2` (payslips, statutory PDFs) |
| **Messaging & Alerts** | `nodemailer ^10.1.2` (tenant & platform SMTP), `web-push ^3.6.7` (push notifications), Slack Incoming Webhooks / Block Kit |
| **Frontend Framework** | React `^18.3.1`, Vite `^5.4.9`, TypeScript tooling (`tsc -b`), `react-router-dom ^6.27.0` (HashRouter) |
| **State, Forms & Charts** | `@tanstack/react-query ^5.59.0`, `react-hook-form ^7.53.0`, `zod ^3.23.8`, `recharts ^2.13.0` |
| **Testing & Quality** | Node native test runner (`node --test tests/*.test.js`), UI standards enforcement (`tests/professionalUiStandards.test.js`) |

---

## ✅ Requirements

### Core Use Cases
1. **Platform Provider Operations (`SUPER_ADMIN`)**:
   - Onboard banks with Bank Class (`SPECIAL_GRADE` through `CLASS_V`), licence dates, seat limits (`maxUsers`, `maxEmployees`), and custom CNAME domains.
   - Monitor tenant health, licence expiry, service & DB latency, and failed sign-in telemetry in **Platform Control Centre**.
   - Control module availability and granular RBAC permission ceilings per organisation via **Role & Feature Control**.
2. **Organisation Structure & Bulk Operations**:
   - Manage Head Office, branches, departments, reporting positions, staffing assignments, and dated responsibilities (`BRANCH_MANAGER`, `SENIOR_MANAGER`, `GENERAL_MANAGER`).
   - Contextual per-area `.xlsx` export, template download, signed server preview, duplicate prevention, and bulk import.
3. **Payroll, KSR Rules & Financial Governance**:
   - Adopt bank-class pay scales, run monthly payroll with maker-checker approvals, compute DA arrears, manage allowances/deductions/loans, and generate year-end summaries.
4. **Employee Self-Service & Compliance**:
   - View payslips, apply for leave, log attendance, submit reimbursements, acknowledge HR policies, and file DPDP privacy requests.
5. **Slack Bug & Update Tracking**:
   - Standardised channels, severity SLAs, manual & automated Block Kit templates, and DPDP-safe logging for defects, deployments, and security alerts.

---

## 🏛️ Architecture and Design

### System & Multi-Tenant Architecture

```mermaid
flowchart LR
    Browser["Web / Mobile Client\n(React 18 + Vite + React Query)"] -->|HTTPS + JWT| Express["Express API Gateway\n(/api/v1/* + Rate Limiting + Helmet)"]
    Express --> Auth["RBAC & Feature Guard\n(requireFeaturePermission + Tenant Scope)"]
    Auth --> Services["Domain Services\n(Payroll, Structure, ExcelJS, PDFKit, Mailer)"]
    Services --> DB[("MySQL / SQLite\nSequelize ORM")]
    Services --> Redis[("Redis\nRate-Limit Store")]
    Services -->|Async Non-Blocking Webhook| Slack["Slack Channels\n(#bugs, #releases, #alerts, #security)"]
```

### How the Application Works
1. **Authentication & Tenant Resolution**: Users sign in via `/o/<ORG_CODE>` or a verified custom domain. JWT tokens bind `userId`, `organizationId`, and `role`. Optional TOTP MFA is enforced where configured.
2. **Authorisation & Feature Isolation**: Every API route enforces `organizationId` scoping from the verified JWT (never trusting client-supplied tenant IDs for org users) and checks `OrganizationFeature` + `OrganizationRolePermission`.
3. **Workbook Import Pipeline**: Uploaded `.xlsx` files are parsed in-memory via `exceljs`, validated against intra-workbook and DB duplicates, returned as a signed preview (`previewSignature`), and committed atomically inside a Sequelize transaction on apply.
4. **Slack Monitoring Flow**: CI/CD pushes, uncaught 5xx exceptions, auth failure spikes, and manual QA reports post formatted Block Kit payloads to dedicated Slack channels without blocking core transactions.

---

## 🎨 UI Components

### Web & Mobile Interaction Design
- **Global Shell (`AppShell.jsx`, `TopBar.jsx`, `Sidebar.jsx`, `CommandPalette.jsx`)**:
  - **Command Centre & Hierarchical Accordion Sidebar**: Separates top-level entry points (`Organisation Overview` / `Platform Control Centre`) from collapsible operational modules (`Workforce`, `Time & Attendance`, `Pay & Benefits` with 4 sub-categories, `Governance & Compliance`, `Reports & Analytics`, `My Self-Service`, `Administration`).
  - **Global Quick Search (`Ctrl+K`)**: Accessible from the `TopBar` search button or keyboard shortcut to jump directly to any authorised screen or staff profile.
  - **Responsive Breakpoints**:
    - *Desktop (`>= 1024px`)*: Collapsible `260px` / `64px` sidebar with multi-column operational tables and analytics.
    - *Tablet & Mobile (`< 1024px`)*: Off-canvas slide-out navigation drawer, stacked KPI cards, horizontal scroll wrappers for dense tables, and touch-friendly action buttons.
- **Unified Organisation Settings (`SettingsPage.jsx`)**: Consolidates General Details, Statutory Identity, Board Members, Statutory Documents, Branding, Custom Domain, and SMTP into 5 tabbed views.
- **Per-Area Bulk Import Modal (`AreaBulkImportModal.jsx`)**: Drag-and-drop `.xlsx` upload, template download, live export, signed server preview, and conflict table directly inside each structure tab.

---

## ⚙️ APIs

All APIs are mounted under `/api/v1` (`src/server.js`):

| Domain | Key Endpoints | Purpose |
| :--- | :--- | :--- |
| **Auth & Security** | `POST /auth/login`, `POST /auth/mfa/verify-login`, `POST /auth/forgot-password`, `POST /auth/reset-password` | JWT authentication, MFA verification, password recovery |
| **Platform Admin** | `GET /admin/dashboard`, `GET/POST/PUT /admin/organizations`, `GET/PUT /admin/organizations/:id/features/:code`, `GET/PUT /admin/organizations/:id/roles/:roleId/permissions`, `GET /admin/permission-catalogue` | Platform Control Centre telemetry (DB health, org matrix, 7d auth trend), tenant lifecycle, feature & RBAC control |
| **Org Structure** | `GET/POST/PUT /org/structure/:entity`, `GET /org/structure/:entity/export`, `GET /org/structure/:entity/import/template`, `POST /org/structure/:entity/import/preview`, `POST /org/structure/:entity/import/apply` | Branches, departments, positions, staffing, responsibilities & bulk `.xlsx` import/export |
| **Org Settings & Profile** | `GET/PUT /org/settings`, `GET/PUT /org/profile`, `GET/POST/PUT/DELETE /org/profile/board`, `GET/POST/DELETE /org/documents` | Unified bank identity, board members, statutory documents, branding & SMTP |
| **Payroll & Compensation** | `GET/POST /payroll/*`, `GET/POST /compensation/*`, `GET/POST /arrears/*`, `GET/POST /year-end/*` | Salary scales, monthly payroll runs, DA arrears & year-end closing |
| **Dashboard & Analytics** | `GET /org/dashboard-analytics`, `GET /org/branches/:id/dashboard` | Executive KPIs, branch health, action centre & workforce insights |
| **DPDP & Audit** | `GET /audit`, `GET/POST /privacy/*`, `GET/PUT /admin/settings/retention` | Immutable audit trail, privacy requests & retention configuration |

---

## 📈 Metrics

### Success & Operational Health Metrics
- **Build & Release Reliability**: `100%` clean Vite/TypeScript production builds (`npm run build:frontend`) and `0` test regressions across `tests/*.test.js`.
- **Platform Availability & Latency**: Real-time DB `sequelize.authenticate()` latency (`< 50ms` target), backend uptime, and zero unverified "fake healthy" indicators.
- **Defect & Incident SLAs**:
  - `SEV-1` Critical: Initial response `<= 15 mins`, resolution `<= 2 hours`
  - `SEV-2` High: Initial response `<= 1 hour`, resolution `<= 8 hours`
  - `SEV-3` Medium: Initial response `<= 4 hours`, resolution `<= 2 business days`
- **Adoption & Data Integrity**: Zero duplicate structure/employee records on `.xlsx` bulk imports; `100%` maker-checker separation on financial transfers and payroll approvals.

---

## 🔒 Compliance

### Data Retention, DPDP & Discovery Controls
- **Immutable Audit Trail (`AuditLog`)**: Append-only table (`updatedAt: false`) recording sign-ins (success/failure), MFA changes, role/permission edits, organisation lifecycle actions, and settings updates with `organizationId`, `actorUserId`, `actorEmail`, `ip`, and timestamp.
- **Configurable Retention (`src/services/auditRetention.js`)**: Platform retention policies (`auditRetentionDays`, default `365`) are configurable under **Platform Settings** (`PUT /admin/settings`).
- **DPDP Compliance & Discovery**:
  - Dedicated employee **Privacy Requests** (`/my/privacy`) and admin **DPDP Compliance** (`/dpdp-compliance`) workflows.
  - Platform-managed **DPDP Documents** (`/dpdp-documents`) with mandatory user acknowledgement gates (`/dpdp-acknowledgement`) on login.
- **Slack Privacy Guardrail (Mandatory)**:
  - **Never** post employee PII (Aadhaar, PAN, UAN, phone, address), salary/bank figures, passwords, JWTs, or raw SQL rows to Slack. Reference records strictly by `organizationId`/`code`, `employeeId`/`empCode`, `requestId`, or `auditLogId`.

---

## 🦮 Accessibility (A11y)

### Standards & Verification
- **Keyboard Navigation**: Full keyboard support across `Sidebar` accordions, `CommandPalette` (`Ctrl+K`, `ArrowUp`/`ArrowDown`, `Enter`, `Escape`), modal focus/close controls, and form inputs.
- **ARIA & Semantic Landmarks**: Explicit `aria-label`, `aria-expanded`, `aria-controls`, `aria-current="page"`, `role="alert"`, `role="status"`, and `role="dialog"` attributes across navigation, modals, and error banners.
- **Visual Contrast & Iconography**: Verified against WCAG AA contrast targets in light and dark themes; enforced via automated `tests/professionalUiStandards.test.js` (prohibits improvised unicode glyphs/emojis in favour of accessible SVG vector icons with `aria-hidden="true"`).

---

## ⚠️ Risk

| Risk | Impact | Mitigation |
| :--- | :--- | :--- |
| **Tenant Data Leakage** | Critical regulatory & trust breach | `organizationId` derived strictly from verified JWT; backend authorisation independent of UI visibility |
| **Duplicate / Corrupt Bulk Imports** | Broken org hierarchy or payroll errors | Signed server previews (`previewSignature`), intra-workbook & DB duplicate checks, atomic transactions |
| **PII Exposure in Slack Alerts** | DPDP non-compliance | Sanitise all webhook payloads; strip request bodies/emails/IDs before posting to Slack |
| **Slack Webhook Outage Blocking API** | Slow or failed user requests | Fire-and-forget async calls with `3000ms` timeout, `try/catch`, and 5-minute deduplication |
| **Missing Infrastructure Telemetry** | False sense of system health | Unmonitored services (workers, backups, storage) explicitly display `Not verified` (`UNKNOWN`) |

---

## 🧪 Test Plan

1. **Automated Unit & Integration Suite (`npm test`)**:
   - Structure & ExcelJS workbook import/export (`tests/structureWorkbook.test.js`, `tests/orgStructureApi.test.js`)
   - RBAC, role ceilings, and platform permission control (`tests/orgRolesApi.test.js`)
   - Dashboard analytics & branch scoping (`tests/dashboardAnalytics.test.js`)
   - Payroll, rounding, arrears, loans, and year-end (`tests/*.test.js`)
   - UI iconography, typography & spacing standards (`tests/professionalUiStandards.test.js`)
2. **Production Bundle Verification (`npm run build:frontend`)**:
   - TypeScript (`tsc -b`) + Vite production build must exit with code `0`.
3. **Manual Smoke Checklist (Pre-Release)**:
   - Platform Admin login → Platform Control Centre → Role & Feature Control → Organisation Detail.
   - Org Admin login → Sidebar accordions → TopBar `Ctrl+K` Search → Organisation Structure per-area Export & Bulk Import → Unified Organisation Settings.

---

## 🐛 Bug Tracking & Slack Technical Specifications

### Channel Architecture

| Channel | Purpose | Who Monitors | Auto-Post Source |
| :--- | :--- | :--- | :--- |
| `#ubc-hrms-bugs` | Bug reports, triage, and resolution threads | Engineering, QA, Support | Slack Workflow / Support |
| `#ubc-hrms-releases` | Version deployments, commit summaries, migrations | Engineering, Ops, PM | CI/CD (`main` push / tag) |
| `#ubc-hrms-alerts` | DB latency, 5xx spikes, failed jobs | Platform Ops, On-Call | Backend Alert Webhook |
| `#ubc-hrms-security` | Auth failure spikes, RBAC edits, lockouts | Security Admin, Super Admin | Audit / SIEM Hook |

### Standard Slack Templates (Copy-Paste)

#### 1. Bug Report (`#ubc-hrms-bugs`)
```text
*[BUG] <Short Descriptive Title>*
• *Bug ID:* BUG-YYYYMMDD-XX
• *Severity:* SEV-1 (Critical) | SEV-2 (High) | SEV-3 (Medium) | SEV-4 (Low)
• *Environment:* Production | Staging | Local
• *Tenant / Bank Code:* <e.g., MCUB | ALL | Platform Admin>
• *Module / Route:* <e.g., /organisation-structure | /payroll>
• *User Role:* <e.g., ORG_ADMIN | BRANCH_MANAGER | SUPER_ADMIN>
• *App Version:* <e.g., v0.4.0 (commit 9c75ad1)>

*Steps to Reproduce:*
1. Navigate to `...`
2. Click `...`
3. Observe error

*Expected vs Actual Behaviour:*
• Expected: <...>
• Actual / Error: <HTTP status / console message — NO PII>

*Evidence & Ownership:*
• Request ID / Screenshot: `<req-id>`
• Assigned To: @developer · Status: `OPEN`
```

#### 2. Release & Update Notification (`#ubc-hrms-releases`)
```text
*[RELEASE] UBC HRMS — <Version / Tag>*
• *Environment:* Production | Staging
• *Commit / Branch:* `<short-sha>` (`main`)
• *Deployed By:* <Actor / CI Pipeline> · *Time:* YYYY-MM-DD HH:MM IST

*Summary of Updates:*
• *feat:* <New feature summary>
• *fix:* <Bug fix summary (BUG-ID)>

*Database & Verification:*
• DB Migrations: `None` | `<migration-file>`
• Frontend Build (`npm run build:frontend`): `PASS`
• Automated Tests (`npm test`): `PASS`
• Rollback Target: `<previous-commit-sha>`
```

#### 3. Hotfix / Incident Resolution (`#ubc-hrms-bugs` / `#ubc-hrms-alerts`)
```text
*[RESOLVED] <BUG-ID / INC-ID> — <Short Title>*
• *Affected Tenants:* <e.g., MCUB | All Tenants>
• *Root Cause:* <1–2 sentence technical explanation>
• *Fix Commit:* `<short-sha>` · *Verified By:* @qa on <Environment>
• *Follow-up:* <Regression test added in `tests/...`>
```

### Slack Block Kit Webhook Payloads

#### Automated Bug / Error Alert JSON
```json
{
  "blocks": [
    {
      "type": "header",
      "text": { "type": "plain_text", "text": "[BUG-20261127-01] Organisation Structure Page Error" }
    },
    {
      "type": "section",
      "fields": [
        { "type": "mrkdwn", "text": "*Severity:*\nSEV-2 (High)" },
        { "type": "mrkdwn", "text": "*Environment:*\nProduction" },
        { "type": "mrkdwn", "text": "*Tenant Code:*\nMCUB" },
        { "type": "mrkdwn", "text": "*Module:*\n/organisation-structure" },
        { "type": "mrkdwn", "text": "*Role:*\nORG_ADMIN" },
        { "type": "mrkdwn", "text": "*Version:*\nv0.4.0 (9c75ad1)" }
      ]
    },
    {
      "type": "context",
      "elements": [{ "type": "mrkdwn", "text": "Status: *OPEN* · Non-PII Trace · Logged IST" }]
    }
  ]
}
```

#### Environment Variables & Integration Rules
```ini
SLACK_NOTIFICATIONS_ENABLED=false
SLACK_WEBHOOK_BUGS=https://hooks.slack.com/services/T000/B000/XXXX
SLACK_WEBHOOK_RELEASES=https://hooks.slack.com/services/T000/B000/YYYY
SLACK_WEBHOOK_ALERTS=https://hooks.slack.com/services/T000/B000/ZZZZ
SLACK_WEBHOOK_SECURITY=https://hooks.slack.com/services/T000/B000/WWWW
```
- **Thread Lifecycle**: Keep all updates (`OPEN` → `TRIAGED / IN PROGRESS` → `READY FOR QA` → `VERIFIED & CLOSED`) inside the original message thread.
- **Non-blocking & Deduplicated**: 3-second HTTP timeout, `try/catch` isolation, and 5-minute alert deduplication per `${module}:${errorCode}:${organizationId}`.

---

## ⏳ Project Timeline

* **Milestone 1 — 2026-11-26 (Completed)**: Core HRMS & UX Foundation — Per-area bulk `.xlsx` import/export, unified Organisation Settings, hierarchical Command Centre navigation, TopBar `Ctrl+K` search, and Platform Role & Feature Control.
* **Milestone 2 — 2026-11-27 (Completed)**: Platform Control Centre & Slack Tracking Spec — Operational Platform telemetry API (`orgMatrix`, DB latency, 7-day auth trend), Platform Control Centre dashboard, and Slack bug/update tracking technical specification.
* **Milestone 3 — 2026-12-05 (Planned)**: Automated Telemetry & Slack Webhook Integration — Wire `src/services/slackNotifier.js` to CI/CD releases and runtime alerts, connect automated backup/worker health telemetry, and complete end-to-end UAT sign-off.

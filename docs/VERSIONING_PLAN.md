# Seva versioning and release plan

Status: proposal, 16 December 2026. Separate mobile versioning is agreed and applied to the version check; the rest is not implemented.

## 1. Goal

At any moment we can answer four questions about production:

1. Which exact code is running?
2. What changed since the previous release?
3. Can we go back, and how?
4. Which app version and settings produced a given payslip?

Today we cannot answer any of them reliably.

## 2. Where we are

| Finding | Effect |
|---|---|
| `package.json` is 0.4.0, `mobile/package.json` is 0.4.2 | `npm run version:check` fails, so the CI quality gate fails and nothing after it runs |
| Tag `v0.4.1` points at code that says 0.4.0 | The tag and the running app disagree |
| `main` has 7 commits since `v0.4.1`; **Unreleased** in the changelog is empty | No record of what a deployment contains |
| Server image is always `localhost/hrms-backend:latest` | No named previous image to roll back to |
| CI publishes an image to GHCR, but deployment rebuilds on the server | What was tested is not what runs |
| `/healthz` reports the version but no commit | Two different builds can look identical |
| Any `v*.*.*` tag triggers the production job | An unreviewed commit can be released |
| CI lists `maintenance/production-*` branches that do not exist | Misleading configuration |
| Database changes are additive at startup, with no recorded schema version | Cannot tell which schema a server has |

## 3. Versioning policy

### 3.1 What carries a version

| Item | Scheme | Changes when |
|---|---|---|
| **Seva platform** (server + web) | SemVer `MAJOR.MINOR.PATCH` | Each release. Single source: root `package.json` |
| **Mobile app** | Its own SemVer, plus a `versionCode` that only increases | A mobile build is published |
| **API** | Path: `/api/v1` | Only for a breaking change |
| **Database schema** | Ordered migration number | A migration is added |
| **Bank rules and pay scales** | Revision number and effective date (already exists) | A government order or board decision |

**Agreed:** the mobile app gets its own version because store releases follow a different timetable. Forcing one number is what broke the version check. Compatibility is handled through the API (section 7).

Rules are **data**, not releases. A new DA rate must never need a new application version.

### 3.2 When to raise each number

| Change | Bump | Example |
|---|---|---|
| A bank or integration must act, or old API calls or data stop working | MAJOR | Removing an API field |
| New feature, backwards compatible | MINOR | DA Rules page |
| Bug or security fix | PATCH | Two-factor sign-in lockout |

While the version is `0.x`, a breaking change raises MINOR and is marked **BREAKING** in the changelog.

A change that alters **how pay is calculated** is always called out under its own changelog heading, **Pay calculation**, whatever the bump.

### 3.3 Next versions

- `0.4.2`: the sign-in fix, on its own.
- `0.5.0`: PF controls, leave approval chains and timeout, service book, DA rules.
- `1.0.0`: when all of these hold: tested restore from backup, tested rollback, migrations run against MySQL in CI, payroll reconciled with at least one bank's existing system, and monitoring with alerts.

A published version number is never reused or moved.

## 4. Branches and tags

- `main` is always releasable. Work happens on short-lived branches merged by pull request with passing checks.
- A release is an **annotated tag** `vX.Y.Z` on a commit in `main`.
- **Hotfix:** branch `hotfix/X.Y.Z` from the tag that production runs, fix, tag, deploy, then merge back into `main` the same day.
- Mobile releases are tagged `mobile-vX.Y.Z`.
- Protect `main` and `v*` tags in GitHub.

## 5. Release process

1. Every pull request with a user-visible change adds a line under **Unreleased** in `CHANGELOG.md`.
2. A release pull request runs `npm version` for the root and `frontend`, and moves **Unreleased** into a dated section.
3. After merge, tag the merge commit.
4. CI checks that the tag is on `main`, equals the `package.json` version and has a changelog section. It then runs tests (including migrations on MySQL) and builds **one** image.
5. Deploy that image to UAT and run the acceptance checks.
6. A named approver promotes the **same image** to production.
7. Verify `/healthz` shows the expected version and commit, sign in as a bank admin, and open one payslip.

Commit messages already follow the `feat:` / `fix:` style; keep it. A release automation tool can come later if preparing the changelog by hand becomes a burden.

## 6. Build identity and deployment

- Pass `GIT_SHA` and `BUILD_TIME` into the image at build.
- `/healthz` returns `{ version, commit, builtAt, schema }`. The web footer shows `0.5.0 (a1b2c3d)`.
- Tag images `X.Y.Z` and `sha-<commit>`. Never deploy `latest`.
- The server **pulls** the tested image instead of building its own. `deploy.sh` takes the version as an argument.
- Keep the last three images on the server.

**Rollback** is deploying the previous version tag. It is only safe if the previous code works with the current schema, which section 8 guarantees.

## 7. API and mobile compatibility

- Within `/api/v1`: add fields freely; never rename, remove or change the meaning of one.
- A breaking change goes to `/api/v2`, with `v1` kept until supported mobile versions no longer use it.
- The mobile app sends its version with each request. The server can declare a minimum supported version and the app then asks the user to update.
- The server supports the current and previous mobile minor versions.

## 8. Database changes

- Numbered migration files, each recorded in a `schema_migrations` table.
- **Expand, then contract:** add new columns in one release; remove old ones only in a later release, once no supported version reads them. Release N-1 must run against schema N.
- Back up and verify the backup before every production deployment that migrates.
- A migration failure stops the deployment; the server does not report ready.

## 9. Payroll traceability

Store the application version and commit on every payroll run, beside the settings and rule revision already used to compute it. A disputed payslip can then be explained months later. Finalised runs are never recalculated by an upgrade.

## 10. Implementation order

| Phase | Work | Size |
|---|---|---|
| **1. Unblock** | ~~Separate the mobile version check~~ (done, not yet committed); fill the changelog for what `main` already holds; release `0.4.2` | Small |
| **2. Identify** | Commit and build time in the image, `/healthz` and footer; version-tagged images; app version on payroll runs | Small |
| **3. Control** | Tag and changelog checks in CI; protected branch and tags; production approval; remove unused branch names | Small |
| **4. Promote** | Deploy the GHCR image instead of rebuilding; rehearse rollback | Medium |
| **5. Schema** | `schema_migrations`, numbered migrations, MySQL in CI | Medium |
| **6. Mobile** | Version header and minimum supported version | Small |

Phase 1 comes first: until it is done, the pipeline cannot release anything.

## 11. Decisions needed

1. Who approves a production release?
2. Can the production server pull from GHCR? If not, the image must be copied to it as a file.
3. Which commit is production running now? Read it on the server with `git log -1` in the deployment folder.

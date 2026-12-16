# UAT application: restrictions

Branch: `UATApplication`. Values are the defaults in code; an environment
variable, where named, changes them.

## What differs from production
- **Two-factor sign-in is optional.** Password alone signs in. A user who has
  turned two-factor on is still asked for a code. Set `ENFORCE_2MFA=true` to
  make it compulsory again.
- Because of this, use test data only and give UAT passwords that are not used
  anywhere else.

## Sign-in and sessions
| Restriction | Limit |
|---|---|
| Failed sign-ins per network address | 20 in 15 minutes (`LOGIN_MAX_FAILURES`) |
| Failed two-factor codes / password-reset submissions | 10 in 15 minutes (`MFA_MAX_FAILURES`) |
| Password-reset emails per network address | 5 an hour |
| Emailed two-factor code | valid 10 minutes, 5 attempts |
| Password reset link | valid 5 minutes, single use |
| Password length | at least 8 characters |
| Temporary password | must be changed at first sign-in |
| Web session | 12 hours (`JWT_EXPIRY`) |
| Sign-in page | bank users use `/o/<CODE>`; only the Super Admin uses `/` |
| Role or access change | signs the user out |

## Organisation access
- A suspended bank, or one whose licence has not started or has expired, cannot sign in.
- Each bank has a maximum number of active users and employees set by its licence.
- Users see only their own bank, and within it only what their role and branch scope allow.
- Employees must accept the current data-protection (DPDP) notice before using the portal or mobile app.
- Features can be switched off per bank. Geofenced attendance is off by default; the others are on.

## Requests and uploads
| Restriction | Limit |
|---|---|
| API requests per network address | 600 in 15 minutes (`API_RATE_LIMIT`) |
| Ordinary request body | 8 MB |
| Receipts, attachments, organisation documents | 5 MB |
| Logo and board photo / favicon | 512 KB / 128 KB |
| Excel imports (most screens) | 2 MB |
| Organisation structure and branch imports | 1,000 rows |
| Intelligent import | 25 MB, 50,000 rows |
| Web address length | 4,096 characters |

A web application firewall rejects requests that look like SQL injection,
script injection, path traversal or scanner tools (`WAF_MODE`).

## Devices
- Mobile access needs the bank's mobile feature on and a device linked from the portal.
- Device link requests: 10 in 15 minutes. Approvals: 5 in 15 minutes.
- Changing or resetting a password unlinks the user's devices.

## UAT server
- HTTPS with the server's own certificate, so browsers may show a warning.
- Setup endpoints are enabled (`ALLOW_PROD_SETUP=true`) and protected by `SETUP_TOKEN`.
- Database upgrades are applied on start (`AUTO_MIGRATE=true`).
- A push to `main` also deploys to the same UAT server and replaces this build.

## Not in this branch
- Custom leave approval chains and the 3-day leave timeout (`feat/leave-approval-chains`).
- Approval workflow fixes (`fix/approval-workflow-review`).

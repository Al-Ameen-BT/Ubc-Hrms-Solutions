# Audit Review — Intelligent Bulk Data Import Engine

**Date:** 2026-12-11
**Scope:** Uncommitted changes on `main` (new `src/modules/intelligent-import/`, new `import_*` models, one route mount, `imports.*` permission codes, tests).
**Reviewer:** Senior developer who will be paged when this breaks.

## What this change does

It adds a self-contained bulk import engine for employees, departments, branches and attendance, with parsing, mapping, staging, validation, execution, audit and mapping profiles. It also registers the `import_*` models, adds `imports.*` permissions, and mounts the API at `/api/v1/imports`. I assumed the expected load is one backend container serving many bank tenants, with HR admins uploading 1,000–50,000 rows while other users continue using the API.

## Must fix

### 1. UPDATE and UPSERT erase fields that are not in the file
`src/modules/intelligent-import/adapters/employees.js:89-140`, `adapters/branches.js:33-46`, `adapters/departments.js:39`, `adapters/attendance.js:40`

- **What this is:** The adapters build a full set of database values even when a column was not mapped. Missing fields become `null`, `false` or `0`.
- **Problem:** An UPDATE file with only the four required employee columns wipes email, PAN, Aadhaar, UAN, PF, bank details and date of birth. Branch update wipes address, phone, email and number. Department update resets `displayOrder` to 0.
- **Fix:** Build update values only from fields actually present in `record`. On UPDATE, omit missing keys so the database keeps the old value; on INSERT, let model defaults apply.
- **If we skip it:** A routine update import destroys employee master data, and support has to restore from backup.

### 2. “Mobile Number” is mapped but never saved
`src/modules/intelligent-import/schemas.js:79`, `adapters/employees.js:89-113`

- **What this is:** The employee schema offers `mobileNumber` and aliases such as `mobile` and `phone`, but `employeeValues` never writes it. `Employee` has no mobile column.
- **Problem:** The user maps and validates a phone column, the import reports success, and the phone number is silently discarded. It also violates the rule that mapped data must not be silently dropped.
- **Fix:** Remove `mobileNumber` from the schema until there is a real destination, or save it to `EmployeeContactAddress.contactNumber` with an explicit address type.
- **If we skip it:** Every employee import promises to import phone numbers and quietly loses them.

### 3. One source column can be mapped to two destinations
`src/modules/intelligent-import/mapping.js:124-138`

- **What this is:** `validateMappings` checks duplicate destinations but never duplicate sources.
- **Problem:** A client can map `Emp ID` to both `employeeCode` and `fullName`. Every required field is present, validation passes, and each employee’s name becomes their employee code.
- **Fix:** Keep a `Set` of sources next to the destination set and return an error when the same source appears twice.
- **If we skip it:** A malformed mapping silently writes wrong names and other wrong values into the master data.

### 4. Moving an employee leaves the old branch assignment active
`src/modules/intelligent-import/adapters/employees.js:115-140`

- **What this is:** Updating an employee changes `Employee.branchId` and `departmentId`, but `branchCode` is not updated and `EmployeeOrganizationAssignment` is never touched.
- **Problem:** Access control reads the current assignment (`services/accessControl.js:70`), so the employee still sees the old branch’s data, and `branchCode` still reports the old branch.
- **Fix:** On update, update `branchCode` and reconcile the active assignment using the same close-and-create pattern as `services/employeeTransfers.js:175`.
- **If we skip it:** Branch moves leave a user with access to the wrong branch, which is a security and reporting problem.

### 5. Cancel says “cancelled” while the import keeps running
`src/modules/intelligent-import/jobs.js:316-323`, `executor.js:49-108`

- **What this is:** `cancelJob` allows `IMPORTING` and `VALIDATING` and sets status `CANCELLED`. The executor never re-reads the job status and later overwrites it with `COMPLETED`.
- **Problem:** The user presses Cancel, gets HTTP 200, rows keep being inserted, and the job ends `COMPLETED`.
- **Fix:** Reject cancel for `IMPORTING`/`VALIDATING` with 409. Do not return success while work continues.
- **If we skip it:** Users believe a bad import was stopped, but it keeps changing payroll data.

### 6. Invalid calendar dates silently become “no value”
`src/modules/intelligent-import/transform.js:42-51`

- **What this is:** The slash-date branch returns `{ value: isoDate(...) }` without checking for `null`. `31/02/2022` and `02/30/2022` produce `null` with no error.
- **Problem:** For a required date the user gets “Date of Joining is required” instead of “not a real date”; for an optional date such as date of birth the bad value is dropped and the row is accepted.
- **Fix:** Store the result and return the same “not a real calendar date” error the dash branch already uses when `isoDate` returns `null`.
- **If we skip it:** Invalid dates pass validation as empty values, which is data loss and confusing error messages.

## Should fix

### 7. An executed job can be reset and run again
`src/modules/intelligent-import/jobs.js:126-143`, `163-191`

- **What this is:** `uploadFile` blocks completed jobs, but `reprofile` and `saveMapping` do not.
- **Problem:** After a job completes, `reprofile` → save mapping → validate → execute runs it a second time.
- **Fix:** Apply the same terminal-status guard to `reprofile` and `saveMapping`.
- **If we skip it:** A completed import can be replayed by anyone who knows the job ID.

### 8. Editing a staged row skips type, enum and duplicate checks
`src/modules/intelligent-import/staging.js:111-138`

- **What this is:** `updateStagedRecord` merges edits into `normalizedData` and runs only `validateConstraints`.
- **Problem:** Editing `gender` to `BANANA` is marked `VALID` and fails or corrupts at execution. Editing an employee code to match another row is not caught until execution.
- **Fix:** Re-run the transformation, reference, constraint and duplicate-in-file checks for the edited row.
- **If we skip it:** The edit screen can produce rows that are “valid” but fail or write wrong data.

### 9. Every 500 rows reloads whole reference tables
`src/modules/intelligent-import/executor.js:57`

- **What this is:** `adapter.loadLookups` runs inside the batch loop. For attendance it loads every attendance row in the organisation on every batch.
- **Problem:** A 50,000-row attendance import makes 100 full scans of a growing table.
- **Fix:** Load the lookups once before the loop.
- **If we skip it:** Large imports get slower every month and can time out the database.

### 10. “Async” validation and execution still block the whole server
`src/modules/intelligent-import/staging.js:65`, `executor.js:57-98`

- **What this is:** `setImmediate` only delays the work; it does not move CPU work off the event loop.
- **Problem:** One 50,000-row import can freeze login, payroll and every other tenant’s requests for seconds.
- **Fix:** Process rows in chunks and yield to the event loop between chunks.
- **If we skip it:** One bank’s import slows or times out every other bank using the system.

### 11. Super Admin is blocked by the router
`src/modules/intelligent-import/router.js:9-16`

- **What this is:** `jobs.createJob` and `scopeOrganization` support `SUPER_ADMIN`, but the route role lists contain only `ORG_ADMIN` and `HR_ADMIN`.
- **Problem:** A Super Admin sending `POST /api/v1/imports/jobs` gets 403.
- **Fix:** Add `'SUPER_ADMIN'` to `VIEWERS` and `WRITERS`.
- **If we skip it:** Platform staff cannot use or support the feature.

### 12. Existing permission-mode banks will get 403 after deploy
`src/services/permissionCatalog.js:36,98-100`, `src/services/accessBootstrap.js:100-101`

- **What this is:** The new `imports.*` codes are added to role templates, but the only code that applies templates to an organisation refuses any organisation already in `PERMISSIONS` mode.
- **Problem:** A bank that converted before this change has protected roles without `imports.*`.
- **Fix:** Add a small bootstrap that grants the four import permissions to protected `ORGANISATION_ADMIN` and `HR_ADMIN` roles in existing permission-mode orgs, and run it from `db:init`.
- **If we skip it:** The feature looks broken for every already-converted customer.

### 13. A failed execution cannot be resumed
`src/modules/intelligent-import/jobs.js:239-247`, `executor.js:109-116`

- **What this is:** A partially executed job is set to `FAILED`. `executeJob` only accepts `READY_TO_IMPORT` and `REVIEW_REQUIRED`.
- **Problem:** If the database drops after 10,000 rows, the remaining 40,000 stay unprocessed.
- **Fix:** Allow execution to resume a `FAILED` job when `processedRows > 0`. Committed rows are already excluded by the `VALID`/`WARNING` query.
- **If we skip it:** A short network problem forces manual database cleanup or a risky new import job.

### 14. The report is incomplete and shows the wrong row number
`src/modules/intelligent-import/jobs.js:303-304,311`

- **What this is:** Errors are capped at 2,000 and ledger rows at 50 with no “truncated” flag. The `row` field is `stagingRecordId`, not the sheet row number.
- **Problem:** A 50,000-row import with many failures shows only 2,000 errors, and “row 57” may really be sheet row 12.
- **Fix:** Return a `truncated` flag when a cap is hit, and include `sourceRowNumber` from the staging record.
- **If we skip it:** Users cannot reliably find or fix the rows that failed.

## Nice to have

### 15. Uploaded files are never deleted
`src/modules/intelligent-import/storage.js`, `jobs.js:74`

- **What this is:** Files are written under `storage/imports` and the job has an `expiresAt`, but nothing removes old files.
- **Problem:** Disk use only grows.
- **Fix:** Delete the file when a job is cancelled or expired, or add a small cleanup on job creation.
- **If we skip it:** Storage grows silently until someone notices.

### 16. A cached formula result that is a date becomes blank
`src/modules/intelligent-import/parser.js:25-26`

- **What this is:** Formula results are accepted only when they are not objects. A cached `Date` result is an object, so it returns an empty string.
- **Problem:** A cell like `=TODAY()` imports as empty.
- **Fix:** Convert `value.result instanceof Date` to an ISO date string before returning it.
- **If we skip it:** Some users get “required field missing” for a date they can see in the workbook.

### 17. Dead code and duplicate routes
`src/modules/intelligent-import/staging.js:9-11,70,82,141`, `storage.js:30-32`, `transform.js:12`, `jobs.js:283-285`, `router.js:76-78`

- **What this is:** `deleteValidationErrors`, `deleteFile`, the `AMBIGUOUS` constant and the `created` array are unused. `revalidate` is the same as `validate` on a second route.
- **Problem:** Every unused helper and duplicate endpoint is code someone must read and maintain.
- **Fix:** Delete them. Keep one validate route.
- **If we skip it:** Small but permanent maintenance cost.

---

**Verdict:** fix 1–6 first; 7–14 before rollout to any bank already in permission mode.

**Lean:** -18 lines possible.

**Not checked:** real MySQL behaviour and the access-control mode of each deployed organisation; SQLite tests cannot prove either.

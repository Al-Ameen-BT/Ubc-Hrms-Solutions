import { useMemo, useState } from "react";
import {
  Callout,
  Card,
  CardBody,
  CardHeader,
  Code,
  Divider,
  Grid,
  H1,
  H2,
  H3,
  Pill,
  Row,
  Stack,
  Stat,
  Table,
  Text,
} from "cursor/canvas";

type Severity = "High" | "Medium" | "Low";

const FINDINGS: Array<{
  id: string;
  severity: Severity;
  title: string;
  where: string;
  effect: string;
}> = [
  {
    id: "RBAC-1",
    severity: "High",
    title: "Legacy allowlists override the permission catalog",
    where: "src/middleware/permissions.js",
    effect:
      "In LEGACY mode the gate is users.role membership. After it passes, the request’s grants are replaced with every code on that route at ORGANISATION scope. Branch and department scope are ignored, and the route can hand out codes the template does not contain.",
  },
  {
    id: "RBAC-2",
    severity: "High",
    title: "Payroll pay is granted to the approver and withheld from accounts",
    where: "src/routes/payroll.js mark-paid",
    effect:
      "mark-paid requires payments.pay, but the legacy allowlist is SUPER_ADMIN, ORG_ADMIN, and APPROVING_AUTHORITY. Accounts Officer holds payments.pay in the catalog and is excluded. Approving Authority does not hold payments.pay and is included. Legacy mode therefore lets the approver record payment.",
  },
  {
    id: "RBAC-3",
    severity: "High",
    title: "Custom roles are not capped to their template",
    where: "src/services/userAdmin.js writeRole",
    effect:
      "The catalog says a tenant role may only select a subset of its template. writeRole accepts any known permission except roles.manage. One custom role can combine prepare, approve, and pay. Mutual exclusion compares template codes across assignments, so a conflict inside a single role is invisible.",
  },
  {
    id: "RBAC-4",
    severity: "High",
    title: "users.role still denies people the permission gate already allowed",
    where: "userAdmin.synchronizeRole, serviceBook master-information",
    effect:
      "Branch Manager, Auditor, Data Protection Officer, and every unprotected custom role are stored as EMPLOYEE because those names are not in the users.role enum. Master information then returns 404 for any other employee, with no permission-mode exception.",
  },
  {
    id: "RBAC-5",
    severity: "Medium",
    title: "Editing a protected role clears isProtected",
    where: "src/services/userAdmin.js writeRole update",
    effect:
      "Only the Organisation Admin copy is immutable. Updating any other protected copy sets isProtected to false. Assignees then fall through synchronizeRole to EMPLOYEE, and the protected employee baseline lookup can fail.",
  },
  {
    id: "RBAC-6",
    severity: "Medium",
    title: "Guardrail names are not enforced by can()",
    where: "permissionCatalog.js vs accessControl.can",
    effect:
      "ORG_ADMIN_ONLY, NO_SELF_ESCALATION, LAST_ORG_ADMIN, MASKED_PAYMENT_DATA, and TENANT_ISOLATION are labels. can() implements preparer, approver, and self-approval conflicts for a fixed set of models. Masking and last-admin rules live in individual routes and userAdmin.",
  },
  {
    id: "RBAC-7",
    severity: "Medium",
    title: "The web console authorizes on codes, not scope",
    where: "AuthContext.canPermission, organizationAccess.js",
    effect:
      "Legacy screens trust a second copy of the role allowlists. Permission mode checks permissionCodes.includes only. A department-scoped grant shows the same navigation as an organisation-wide grant. The API remains the enforcement point, so the UI can offer actions the server will reject.",
  },
  {
    id: "RBAC-8",
    severity: "Medium",
    title: "Platform capability flags do not restrict Super Admin",
    where: "examManagement.hasPlatformCapability, admin.js",
    effect:
      "The platform role screen stores exam.content.edit, exam.translate, and exam.review. hasPlatformCapability returns true for every SUPER_ADMIN before reading that list. Other admin routers are a single requireRole('SUPER_ADMIN') with no capability check.",
  },
  {
    id: "RBAC-9",
    severity: "Low",
    title: "Record scope and query scope can disagree",
    where: "organizationAccessPolicy.matchesScope vs scopedWhere",
    effect:
      "can() matches branch and department columns on the row. List filters use the current organisation assignment. A stale employee.branchId or departmentId can allow a single-record check that the list query would exclude, or the reverse.",
  },
];

const LAYERS = [
  ["1. Session", "Bearer JWT. authenticate reloads the user, rejects a stale accessVersion, and pins organizationId."],
  ["2. Coarse role", "users.role is a nine-value enum. SUPER_ADMIN has no organisation. The other eight map onto templates, except three templates have no enum value."],
  ["3. Bank mode", "organizations.access_control_mode is LEGACY or PERMISSIONS. Activation is one-way and bumps accessVersion for every user."],
  ["4. Catalog", "permissionCatalog.js is the server ceiling: 79 codes, 11 templates, four scopes, and separation-of-duties pairs."],
  ["5. Tenant copies", "organization_role plus organization_role_permission. Protected copies are seeded from templates. Custom copies are meant to be subsets."],
  ["6. Assignment", "user_role_assignment with effective dates, plus branch or department rows. Own-record self-service is granted again for every linked employee."],
  ["7. Decision", "effectiveAccess builds grants. requireFeaturePermission is the route gate. scopedWhere is the query gate."],
  ["8. Clients", "Web reads permissionCodes from /auth/me. Mobile self-service does not evaluate the catalog. Platform admin is a separate SUPER_ADMIN gate."],
];

export default function RbacArchitectureReport() {
  const [severity, setSeverity] = useState<"All" | Severity>("All");
  const rows = useMemo(
    () => FINDINGS.filter((finding) => severity === "All" || finding.severity === severity),
    [severity],
  );
  const high = FINDINGS.filter((finding) => finding.severity === "High").length;
  const medium = FINDINGS.filter((finding) => finding.severity === "Medium").length;

  return (
    <Stack gap={24}>
      <Stack gap={8}>
        <H1>RBAC architecture report</H1>
        <Text tone="secondary">
          UBC HRMS tenant and platform access, read from the current server, web console, and catalog. Source is the application code as of 14 Dec 2026.
        </Text>
      </Stack>

      <Callout tone="danger" title="Two policies decide the same request">
        Permission mode evaluates grants from role assignments. Legacy mode evaluates the users.role enum, then rewrites the request as organisation-wide access to every code on the route. Custom roles can also exceed the template the catalog claims is a ceiling. Those three facts are the access-control risk.
      </Callout>

      <Grid columns={4} gap={16}>
        <Stat value="2" label="Access modes" />
        <Stat value="79" label="Catalog permissions" />
        <Stat value={String(high)} label="High findings" tone="danger" />
        <Stat value={String(medium)} label="Medium findings" tone="warning" />
      </Grid>

      <Stack gap={8}>
        <H2>How a request is authorized</H2>
        <Text>
          A bank starts in LEGACY. Bootstrap copies the eleven templates into organisation roles and backfills assignments from users.role. Activation switches the bank to PERMISSIONS, invalidates sessions, and from then on effectiveAccess reads assignments instead of the enum. The enum is still written on every assignment change, and several handlers still read it.
        </Text>
        <Table
          headers={["Layer", "What it decides"]}
          rows={LAYERS.map(([layer, decision]) => [layer, decision])}
          columnAlign={["left", "left"]}
        />
        <Text size="small" tone="tertiary">
          Identity enum: SUPER_ADMIN, ORG_ADMIN, HR_ADMIN, HR_OFFICER, ACCOUNTS_OFFICER, PAYROLL_OFFICER, APPROVING_AUTHORITY, DEPARTMENT_HEAD, EMPLOYEE. Templates with no enum value: BRANCH_MANAGER, DATA_PROTECTION_OFFICER, AUDITOR.
        </Text>
      </Stack>

      <Grid columns={2} gap={16}>
        <Card>
          <CardHeader>LEGACY decision</CardHeader>
          <CardBody>
            <Stack gap={8}>
              <Text>
                <Code>requireFeaturePermission</Code> allows the call when <Code>users.role</Code> is on the route allowlist. Bootstrap-restricted admins are the exception: they also need a real grant.
              </Text>
              <Text>
                The middleware then replaces <Code>req.access.grants</Code> with organisation scope for every code listed on that route, including codes the caller’s template does not have.
              </Text>
            </Stack>
          </CardBody>
        </Card>
        <Card>
          <CardHeader>PERMISSIONS decision</CardHeader>
          <CardBody>
            <Stack gap={8}>
              <Text>
                The same middleware ignores the allowlist. The caller needs one matching grant, the same organisation, and, when the route names a row, a <Code>scopedWhere</Code> hit.
              </Text>
              <Text>
                Grants come from active assignments whose scope is legal for both the template and the permission. A linked employee always receives the employee self-service set at OWN scope.
              </Text>
            </Stack>
          </CardBody>
        </Card>
      </Grid>

      <Stack gap={8}>
        <H2>What the catalog intends</H2>
        <Text>
          Financial work is split across Payroll Officer (prepare), Approving Authority (approve), and Accounts Officer (pay). Organisation Admin can view payroll and close the year, and is not given prepare, approve, or pay. Auditor, Data Protection Officer, and Organisation Admin are mutually exclusive with the financial templates. Scopes are OWN, DEPARTMENT, SELECTED_BRANCHES, and ORGANISATION. DEPARTMENT_HEAD is department-only. HR Officer and Branch Manager are branch-scoped in the template, then widened to the whole bank by the legacy gate.
        </Text>
      </Stack>

      <Stack gap={10}>
        <H2>Findings</H2>
        <Row gap={8} wrap>
          {(["All", "High", "Medium", "Low"] as const).map((value) => (
            <Pill key={value} active={severity === value} onClick={() => setSeverity(value)}>
              {value}
            </Pill>
          ))}
        </Row>
        <Table
          headers={["ID", "Severity", "Issue", "Effect"]}
          columnAlign={["left", "left", "left", "left"]}
          rowTone={rows.map((finding) =>
            finding.severity === "High" ? "danger" : finding.severity === "Medium" ? "warning" : "info",
          )}
          rows={rows.map((finding) => [
            finding.id,
            finding.severity,
            finding.title,
            finding.effect,
          ])}
          striped
        />
        <Text size="small" tone="tertiary">
          {rows.length} of {FINDINGS.length} findings. Filter is local to this report.
        </Text>
      </Stack>

      <Stack gap={8}>
        <H2>Sharpest mismatches</H2>
        <H3>Pay versus approve</H3>
        <Text>
          Accounts Officer is the only template with <Code>payments.pay</Code>. Payroll <Code>mark-paid</Code> allowlists the approving authority and the organisation admin, and omits the accounts officer. In LEGACY that allowlist is the decision. In PERMISSIONS the permission code is the decision, so the same route flips who may record payment when the bank activates permission mode.
        </Text>
        <H3>Ceiling versus custom role</H3>
        <Text>
          <Code>subset()</Code> runs for the protected Organisation Admin assignment check. It does not run when a custom role’s permission list is saved. <Code>users.manage</Code>, <Code>payroll.approve</Code>, and <Code>payments.pay</Code> can sit on a role whose template is HR Officer. Separation of duties never sees that, because the user still has one template code.
        </Text>
        <H3>Enum versus grant</H3>
        <Text>
          <Code>synchronizeRole</Code> keeps <Code>users.role</Code> aligned only with a protected template that exists in the enum. A branch manager or a custom HR role is stored as EMPLOYEE. <Code>GET /employees/:id/master-information</Code> then refuses every record except the caller’s own, after the permission middleware has already allowed the row.
        </Text>
      </Stack>

      <Divider />

      <Stack gap={8}>
        <H2>What is sound</H2>
        <Text>
          Tenant isolation on organisation routes is real for non-platform users: a mismatched organisation id is rejected, and <Code>scopedWhere</Code> always adds the tenant predicate. Sessions die when <Code>accessVersion</Code> changes, including permission-mode activation. Role assignment refuses self-edit, refuses removing the last effective Organisation Admin, and blocks known exclusive template pairs before activation. Route coverage tests require every mounted organisation method to carry permission middleware or a strict device-ownership guard, and platform routers are limited to <Code>requireRole(&apos;SUPER_ADMIN&apos;)</Code>.
        </Text>
        <Text tone="secondary">
          Cache entries are keyed by user and access version for ten minutes. Assignment changes that go through userAdmin bump the version, so the token is rejected. Direct model writes rely on hooks that clear cache and swallow errors, which can leave a grant visible until that entry expires.
        </Text>
      </Stack>

      <Stack gap={8}>
        <H2>Order of repair</H2>
        <Table
          headers={["Order", "Change", "Closes"]}
          rows={[
            ["1", "Make PERMISSIONS the only allow decision. Keep legacy role lists as a migration map, not a second grant.", "RBAC-1, RBAC-2"],
            ["2", "Reject permission codes outside the source template in writeRole, including users.manage and financial actions.", "RBAC-3"],
            ["3", "Stop reading users.role inside permission mode. Fix master-information to honor the grant that already passed.", "RBAC-4"],
            ["4", "Preserve isProtected on template copies, and drive guardrails from the catalog inside can().", "RBAC-5, RBAC-6"],
            ["5", "Teach the console to hide out-of-scope actions, and either enforce platform capabilities or remove the flags.", "RBAC-7, RBAC-8"],
          ]}
        />
      </Stack>
    </Stack>
  );
}

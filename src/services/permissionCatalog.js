'use strict';

// Server-owned ceilings: tenant role copies select a subset, never invent powers.
const ALL_SCOPES = ['OWN', 'DEPARTMENT', 'SELECTED_BRANCHES', 'ORGANISATION'];
const MANAGEMENT_SCOPES = ALL_SCOPES.slice(1);
const definitions = [
  ['structure', ['view', 'manage'], ['ORGANISATION']],
  ['branches', ['view', 'manage'], ['ORGANISATION']],
  ['departments', ['view', 'manage'], MANAGEMENT_SCOPES],
  ['positions', ['view', 'manage'], ['ORGANISATION']],
  ['assignments', ['view', 'manage'], ['ORGANISATION']],
  ['transfers', ['view', 'propose', 'approve', 'manage'], ['ORGANISATION']],
  ['promotions', ['view', 'propose', 'approve'], ['ORGANISATION']],
  ['exams', ['view', 'take'], ALL_SCOPES],
  ['people', ['view', 'create', 'edit', 'export'], MANAGEMENT_SCOPES],
  ['hr', ['view', 'manage'], MANAGEMENT_SCOPES],
  ['leave', ['view', 'manage', 'approve'], ALL_SCOPES],
  ['attendance', ['view', 'manage'], ALL_SCOPES],
  ['documents', ['view', 'manage'], ALL_SCOPES],
  ['payroll', ['view', 'prepare', 'approve', 'export'], ['ORGANISATION']],
  ['arrears', ['view', 'prepare', 'approve', 'pay'], ['ORGANISATION']],
  ['compensation', ['view', 'prepare', 'approve'], ['ORGANISATION']],
  ['financialChanges', ['view', 'prepare', 'approve'], ['ORGANISATION']],
  ['expenses', ['view', 'verify', 'approve'], ALL_SCOPES],
  ['payments', ['view', 'pay', 'export'], ['ORGANISATION']],
  ['advances', ['view', 'prepare', 'approve'], ['ORGANISATION']],
  ['yearend', ['view', 'close'], ['ORGANISATION']],
  ['settings', ['view', 'configure'], ['ORGANISATION']],
  ['roles', ['manage'], ['ORGANISATION']],
  ['users', ['manage'], ['ORGANISATION']],
  ['audit', ['view'], ['ORGANISATION']],
  ['chart', ['view'], ALL_SCOPES],
  ['geofence', ['view', 'manage'], ['SELECTED_BRANCHES', 'ORGANISATION']],
  ['dpdp', ['view', 'manage'], ['ORGANISATION']],
  ['dpdp.sensitive', ['view'], ['ORGANISATION']],
  ['imports', ['view', 'create', 'execute', 'profiles', 'rollback'], ['ORGANISATION']],
  ['self', ['profile', 'payslips', 'leave', 'attendance', 'policies', 'claims', 'documents', 'devices'], ['OWN']],
];

const PERMISSIONS = Object.freeze(definitions.flatMap(([module, actions, scopes]) => actions.map(action => Object.freeze({
  code: `${module}.${action}`,
  module,
  action,
  allowedScopes: Object.freeze([...scopes]),
  risk: ['prepare', 'approve', 'pay', 'close'].includes(action) ? 'FINANCIAL' : ['view', 'profile', 'payslips', 'policies'].includes(action) ? 'READ' : 'WRITE',
  guardrails: Object.freeze([
    'TENANT_ISOLATION',
    ...(['payroll', 'arrears', 'compensation', 'financialChanges', 'expenses', 'advances', 'transfers', 'promotions'].includes(module) && ['approve', 'verify'].includes(action) ? ['PREPARER_CANNOT_APPROVE'] : []),
    ...(['payments', 'arrears'].includes(module) && action === 'pay' ? ['PREPARER_CANNOT_PAY', 'APPROVER_CANNOT_PAY', 'APPROVED_PAYMENT_ONLY', 'MASKED_PAYMENT_DATA'] : []),
    ...(['leave', 'expenses'].includes(module) && ['approve', 'verify'].includes(action) ? ['SELF_APPROVAL_BLOCKED'] : []),
    ...(['roles', 'users', 'yearend'].includes(module) ? ['ORG_ADMIN_ONLY', 'NO_SELF_ESCALATION', 'LAST_ORG_ADMIN'] : []),
  ]),
  ...(module === 'geofence' ? { requiresFeature: 'geofence' } : {}),
}))));

const MUTUALLY_EXCLUSIVE_ROLE_GROUPS = Object.freeze([
  ['PAYROLL_OFFICER', 'APPROVING_AUTHORITY'],
  ['PAYROLL_OFFICER', 'ACCOUNTS_OFFICER'],
  ['APPROVING_AUTHORITY', 'ACCOUNTS_OFFICER'],
  ['DATA_PROTECTION_OFFICER', 'PAYROLL_OFFICER'],
  ['DATA_PROTECTION_OFFICER', 'APPROVING_AUTHORITY'],
  ['DATA_PROTECTION_OFFICER', 'ACCOUNTS_OFFICER'],
  ['DATA_PROTECTION_OFFICER', 'ORGANISATION_ADMIN'],
  ['AUDITOR', 'ORGANISATION_ADMIN'],
  ['AUDITOR', 'PAYROLL_OFFICER'],
  ['AUDITOR', 'APPROVING_AUTHORITY'],
  ['AUDITOR', 'ACCOUNTS_OFFICER'],
  ['AUDITOR', 'HR_ADMIN'],
  ['AUDITOR', 'HR_OFFICER'],
  ['AUDITOR', 'DATA_PROTECTION_OFFICER'],
]);

function areRolesMutuallyExclusive(codeA, codeB) {
  if (!codeA || !codeB || codeA === codeB) return false;
  return MUTUALLY_EXCLUSIVE_ROLE_GROUPS.some(
    ([a, b]) => (a === codeA && b === codeB) || (a === codeB && b === codeA)
  );
}

const codes = (...modules) => PERMISSIONS.filter(p => modules.includes(p.module)).map(p => p.code);
const descriptions = {
  ORGANISATION_ADMIN: 'Manage organisation structure, users, roles, settings and audit. Financial preparation, approval and payment remain separate responsibilities.',
  HR_ADMIN: 'Manage organisation-wide people, HR policy, leave and attendance without financial powers.',
  HR_OFFICER: 'Manage non-financial employee records, leave and attendance within selected branches.',
  ACCOUNTS_OFFICER: 'Process approved payments and permitted masked payment data. Cannot prepare or approve the same transaction.',
  PAYROLL_OFFICER: 'Prepare payroll, arrears and financial proposals. Cannot approve or pay the same transaction.',
  APPROVING_AUTHORITY: 'Approve or reject financial proposals prepared by another user. Cannot record their payment.',
  DEPARTMENT_HEAD: 'View assigned department members, leave, expenses and attendance. No default final financial approval authority.',
  BRANCH_MANAGER: 'View branch operations, verify expense claims and approve branch leave. Geofence controls require the separate feature to be available.',
  DATA_PROTECTION_OFFICER: 'Manage organisation DPDP compliance readiness, employee data requests, incident records, and privacy documentation.',
  AUDITOR: 'Independent read-only audit and compliance inspection over organisation data, transactions, access logs and privacy registers. Barred from all write and administrative actions.',
  EMPLOYEE: 'Own-record self-service, linked mobile devices and the permitted organisation chart.',
};
const role = (code, name, allowedScopes, permissionCodes) => Object.freeze({
  code, name, description: descriptions[code], allowedScopes: Object.freeze(allowedScopes), permissionCodes: Object.freeze([...new Set(permissionCodes)]), isProtected: true,
});
const HR = ['people.view', 'people.create', 'people.edit', 'people.export', 'hr.view', 'hr.manage', 'leave.view', 'leave.manage', 'leave.approve', 'attendance.view', 'attendance.manage', 'documents.view', 'documents.manage', 'chart.view'];
const ROLE_TEMPLATES = Object.freeze([
  role('ORGANISATION_ADMIN', 'Organisation Admin', ['ORGANISATION'], codes('structure', 'branches', 'departments', 'positions', 'assignments', 'transfers', 'promotions', 'exams', 'people', 'hr', 'leave', 'attendance', 'documents', 'settings', 'roles', 'users', 'audit', 'chart', 'geofence', 'yearend', 'imports').concat(['payroll.view', 'arrears.view', 'compensation.view', 'financialChanges.view', 'expenses.view', 'payments.view', 'advances.view', 'dpdp.sensitive.view'])),
  role('HR_ADMIN', 'HR Admin', ['ORGANISATION'], [...HR, 'departments.view', 'departments.manage', 'structure.view', 'positions.view', 'transfers.view', 'transfers.propose', 'promotions.view', 'promotions.propose', 'exams.view', 'exams.take', 'imports.view', 'imports.create', 'imports.execute', 'imports.profiles']),
  role('HR_OFFICER', 'HR Officer', ['SELECTED_BRANCHES'], [...HR, 'exams.take']),
  role('ACCOUNTS_OFFICER', 'Accounts Officer', ['ORGANISATION'], codes('payments').concat(['arrears.pay', 'chart.view', 'exams.take'])),
  role('PAYROLL_OFFICER', 'Payroll Officer', ['ORGANISATION'], ['payroll.view', 'payroll.prepare', 'payroll.export', 'arrears.view', 'arrears.prepare', 'compensation.view', 'compensation.prepare', 'financialChanges.view', 'financialChanges.prepare', 'advances.view', 'advances.prepare', 'attendance.view', 'chart.view', 'exams.take']),
  role('APPROVING_AUTHORITY', 'Approving Authority', ['ORGANISATION'], ['payroll.view', 'payroll.approve', 'arrears.view', 'arrears.approve', 'compensation.view', 'compensation.approve', 'financialChanges.view', 'financialChanges.approve', 'expenses.view', 'expenses.approve', 'advances.view', 'advances.approve', 'transfers.view', 'transfers.approve', 'promotions.view', 'promotions.approve', 'yearend.view', 'yearend.close', 'chart.view', 'exams.take']),
  role('DEPARTMENT_HEAD', 'Department Head', ['DEPARTMENT'], ['people.view', 'attendance.view', 'leave.view', 'expenses.view', 'expenses.verify', 'chart.view', 'exams.take']),
  role('BRANCH_MANAGER', 'Branch Manager', ['SELECTED_BRANCHES'], ['people.view', 'attendance.view', 'leave.view', 'leave.approve', 'expenses.view', 'expenses.verify', 'geofence.view', 'geofence.manage', 'chart.view', 'exams.view', 'exams.take']),
  role('DATA_PROTECTION_OFFICER', 'Data Protection Officer', ['ORGANISATION'], ['dpdp.view', 'dpdp.manage', 'dpdp.sensitive.view', 'chart.view', 'exams.take']),
  role('AUDITOR', 'Auditor / Inspector', ['ORGANISATION'], ['audit.view', 'people.view', 'hr.view', 'payroll.view', 'arrears.view', 'compensation.view', 'expenses.view', 'payments.view', 'advances.view', 'promotions.view', 'exams.view', 'yearend.view', 'dpdp.view', 'dpdp.sensitive.view', 'chart.view', 'settings.view', 'structure.view', 'branches.view', 'departments.view', 'positions.view']),
  role('EMPLOYEE', 'Employee', ['OWN'], codes('self').concat(['chart.view', 'exams.take'])),
]);

function permission(code) { return PERMISSIONS.find(p => p.code === code) || null; }
function template(code) { return ROLE_TEMPLATES.find(t => t.code === code) || null; }
module.exports = { PERMISSIONS, ROLE_TEMPLATES, MUTUALLY_EXCLUSIVE_ROLE_GROUPS, areRolesMutuallyExclusive, permission, template };

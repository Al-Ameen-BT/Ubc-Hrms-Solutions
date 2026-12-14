'use strict';
const { Op } = require('sequelize');
const {
  OrgApprovalWorkflow,
  OrganizationBranch,
  OrganizationResponsibilityAssignment,
  OrganizationRole,
  OrganizationRolePermission,
  Employee,
  User,
  AuditLog,
} = require('../models');
const { PERMISSIONS, ROLE_TEMPLATES, permission, template } = require('./permissionCatalog');
const { effectiveAccess, can } = require('./accessControl');
const { todayIST } = require('./orgAccess');

class ApprovalWorkflowError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const fail = (message, status = 400) => { throw new ApprovalWorkflowError(message, status); };

const DEFAULT_WORKFLOWS = Object.freeze({
  LEAVE: {
    processType: 'LEAVE',
    name: 'Leave Approval Chain',
    leaveRoutingMode: 'STRICT_SINGLE_HOLDER',
    transferStrictSeparation: false,
    steps: [
      { stepOrder: 1, label: 'Branch / Reporting Manager', approverType: 'RESPONSIBILITY', approverValue: 'BRANCH_MANAGER', scopeType: 'BRANCH', required: true },
    ],
  },
  EXPENSE_CLAIM: {
    processType: 'EXPENSE_CLAIM',
    name: 'Expense Reimbursement Chain',
    leaveRoutingMode: 'STRICT_SINGLE_HOLDER',
    transferStrictSeparation: false,
    steps: [
      { stepOrder: 1, label: 'Financial Preparation / Verification', approverType: 'PERMISSION', approverValue: 'financialChanges.prepare', scopeType: 'ORGANISATION', required: true },
      { stepOrder: 2, label: 'Independent Approval', approverType: 'PERMISSION', approverValue: 'expenses.approve', scopeType: 'ORGANISATION', required: true },
      { stepOrder: 3, label: 'Accounts Disbursement', approverType: 'PERMISSION', approverValue: 'payments.pay', scopeType: 'ORGANISATION', required: true },
    ],
  },
  FINANCIAL_CHANGE: {
    processType: 'FINANCIAL_CHANGE',
    name: 'Financial Change Proposal Chain',
    leaveRoutingMode: 'STRICT_SINGLE_HOLDER',
    transferStrictSeparation: false,
    steps: [
      { stepOrder: 1, label: 'Proposal Preparation', approverType: 'PERMISSION', approverValue: 'financialChanges.prepare', scopeType: 'ORGANISATION', required: true },
      { stepOrder: 2, label: 'Approving Authority Sign-off', approverType: 'PERMISSION', approverValue: 'financialChanges.approve', scopeType: 'ORGANISATION', required: true },
    ],
  },
  TRANSFER: {
    processType: 'TRANSFER',
    name: 'Employee Transfer Chain',
    leaveRoutingMode: 'STRICT_SINGLE_HOLDER',
    transferStrictSeparation: false,
    steps: [
      { stepOrder: 1, label: 'Transfer Initiation', approverType: 'PERMISSION', approverValue: 'transfers.propose', scopeType: 'ORGANISATION', required: true },
      { stepOrder: 2, label: 'Transfer Approval', approverType: 'PERMISSION', approverValue: 'transfers.approve', scopeType: 'ORGANISATION', required: true },
    ],
  },
  PROMOTION: {
    processType: 'PROMOTION',
    name: 'Employee Promotion Chain',
    leaveRoutingMode: 'STRICT_SINGLE_HOLDER',
    transferStrictSeparation: false,
    steps: [
      { stepOrder: 1, label: 'Promotion Proposal', approverType: 'PERMISSION', approverValue: 'promotions.propose', scopeType: 'ORGANISATION', required: true },
      { stepOrder: 2, label: 'Promotion Approval', approverType: 'PERMISSION', approverValue: 'promotions.approve', scopeType: 'ORGANISATION', required: true },
    ],
  },
  PAYROLL_RUN: {
    processType: 'PAYROLL_RUN',
    name: 'Monthly Payroll Run Chain',
    leaveRoutingMode: 'STRICT_SINGLE_HOLDER',
    transferStrictSeparation: false,
    steps: [
      { stepOrder: 1, label: 'Payroll Preparation', approverType: 'PERMISSION', approverValue: 'payroll.prepare', scopeType: 'ORGANISATION', required: true },
      { stepOrder: 2, label: 'Payroll Approval', approverType: 'PERMISSION', approverValue: 'payroll.approve', scopeType: 'ORGANISATION', required: true },
      { stepOrder: 3, label: 'Salary Disbursement', approverType: 'PERMISSION', approverValue: 'payments.pay', scopeType: 'ORGANISATION', required: true },
    ],
  },
});

const VALID_APPROVER_TYPES = ['RESPONSIBILITY', 'ROLE_TEMPLATE', 'PERMISSION'];
const VALID_RESPONSIBILITIES = ['BRANCH_MANAGER', 'SENIOR_MANAGER', 'GENERAL_MANAGER'];
const VALID_STEP_SCOPES = ['BRANCH', 'DEPARTMENT', 'ORGANISATION'];

function normalizeSteps(steps) {
  if (!Array.isArray(steps) || !steps.length) fail('At least one approval step is required.');
  if (steps.length > 8) fail('An approval chain cannot exceed 8 steps.');
  return steps.map((step, index) => {
    if (!step || typeof step !== 'object') fail(`Invalid step at position ${index + 1}.`);
    const label = String(step.label || '').trim();
    if (!label || label.length > 120) fail(`Step ${index + 1} label must be 1–120 characters.`);
    if (!VALID_APPROVER_TYPES.includes(step.approverType)) fail(`Step ${index + 1} has an invalid approverType.`);
    const approverValue = String(step.approverValue || '').trim();
    if (step.approverType === 'RESPONSIBILITY' && !VALID_RESPONSIBILITIES.includes(approverValue)) {
      fail(`Step ${index + 1} responsibility must be one of ${VALID_RESPONSIBILITIES.join(', ')}.`);
    }
    if (step.approverType === 'ROLE_TEMPLATE' && !template(approverValue)) {
      fail(`Step ${index + 1} unknown role template: ${approverValue}.`);
    }
    if (step.approverType === 'PERMISSION' && !permission(approverValue)) {
      fail(`Step ${index + 1} unknown permission: ${approverValue}.`);
    }
    const scopeType = VALID_STEP_SCOPES.includes(step.scopeType) ? step.scopeType : 'ORGANISATION';
    return {
      stepOrder: index + 1,
      label,
      approverType: step.approverType,
      approverValue,
      scopeType,
      required: step.required !== false,
    };
  });
}

async function listWorkflows(organizationId) {
  const saved = await OrgApprovalWorkflow.findAll({ where: { organizationId }, order: [['id', 'ASC']] });
  const byType = new Map(saved.map(row => [row.processType, row]));

  const workflows = OrgApprovalWorkflow.PROCESS_TYPES.map(processType => {
    const custom = byType.get(processType);
    const def = DEFAULT_WORKFLOWS[processType];
    if (custom) {
      return {
        ...custom.toJSON(),
        isCustom: true,
        steps: Array.isArray(custom.steps) && custom.steps.length ? custom.steps : def.steps,
      };
    }
    return {
      id: null,
      organizationId,
      ...def,
      isActive: true,
      minAmount: null,
      maxAmount: null,
      isCustom: false,
    };
  });

  const roles = await OrganizationRole.findAll({ where: { organizationId, status: 'ACTIVE' }, order: [['id', 'ASC']] });
  const rolePerms = await OrganizationRolePermission.findAll({ where: { organizationId, roleId: roles.map(r => r.id) } });
  const permsByRole = new Map();
  for (const rp of rolePerms) {
    if (!permsByRole.has(rp.roleId)) permsByRole.set(rp.roleId, []);
    permsByRole.get(rp.roleId).push(rp.permissionCode);
  }
  const transferMatrix = roles.map(role => {
    const codes = permsByRole.get(role.id) || [];
    return {
      roleId: role.id,
      code: role.code,
      name: role.name,
      templateCode: role.templateCode,
      hasView: codes.includes('transfers.view'),
      hasPropose: codes.includes('transfers.propose'),
      hasApprove: codes.includes('transfers.approve'),
      hasLegacyManage: codes.includes('transfers.manage'),
    };
  }).filter(r => r.hasView || r.hasPropose || r.hasApprove || r.hasLegacyManage);

  return {
    workflows,
    transferMatrix,
    catalog: {
      processTypes: OrgApprovalWorkflow.PROCESS_TYPES,
      leaveRoutingModes: OrgApprovalWorkflow.LEAVE_ROUTING_MODES,
      responsibilities: VALID_RESPONSIBILITIES,
      roleTemplates: ROLE_TEMPLATES.map(t => ({ code: t.code, name: t.name })),
      approvalPermissions: PERMISSIONS.filter(p => ['approve', 'verify', 'propose', 'prepare', 'pay', 'manage'].includes(p.action)).map(p => p.code),
    },
  };
}

async function upsertWorkflow({ organizationId, processType, data, actor }) {
  if (!OrgApprovalWorkflow.PROCESS_TYPES.includes(processType)) fail('Unsupported process type.');
  const def = DEFAULT_WORKFLOWS[processType];
  const name = String(data.name || def.name).trim();
  if (!name || name.length > 160) fail('Workflow name must be 1–160 characters.');

  const leaveRoutingMode = data.leaveRoutingMode || def.leaveRoutingMode;
  if (!OrgApprovalWorkflow.LEAVE_ROUTING_MODES.includes(leaveRoutingMode)) {
    fail('Invalid leaveRoutingMode.');
  }
  const transferStrictSeparation = Boolean(data.transferStrictSeparation);
  const isActive = data.isActive !== undefined ? Boolean(data.isActive) : true;
  const minAmount = data.minAmount != null && data.minAmount !== '' ? Number(data.minAmount) : null;
  const maxAmount = data.maxAmount != null && data.maxAmount !== '' ? Number(data.maxAmount) : null;
  if (minAmount != null && (!Number.isFinite(minAmount) || minAmount < 0)) fail('Invalid minAmount.');
  if (maxAmount != null && (!Number.isFinite(maxAmount) || maxAmount < 0)) fail('Invalid maxAmount.');
  if (minAmount != null && maxAmount != null && minAmount > maxAmount) fail('minAmount cannot exceed maxAmount.');

  const steps = normalizeSteps(data.steps || def.steps);

  const [row, created] = await OrgApprovalWorkflow.findOrCreate({
    where: { organizationId, processType },
    defaults: {
      organizationId,
      processType,
      name,
      isActive,
      leaveRoutingMode,
      transferStrictSeparation,
      minAmount,
      maxAmount,
      steps,
      updatedBy: actor?.id || null,
    },
  });
  if (!created) {
    await row.update({
      name,
      isActive,
      leaveRoutingMode,
      transferStrictSeparation,
      minAmount,
      maxAmount,
      steps,
      updatedBy: actor?.id || null,
    });
  }

  await AuditLog.create({
    organizationId,
    actorUserId: actor?.id || null,
    action: 'org.approval_workflow.upsert',
    targetType: 'org_approval_workflow',
    targetId: String(row.id),
    details: { processType, leaveRoutingMode, transferStrictSeparation, stepCount: steps.length, isActive },
  });

  return { ...row.toJSON(), isCustom: true };
}

async function deleteWorkflow({ organizationId, processType, actor }) {
  if (!OrgApprovalWorkflow.PROCESS_TYPES.includes(processType)) fail('Unsupported process type.');
  const existing = await OrgApprovalWorkflow.findOne({ where: { organizationId, processType } });
  if (!existing) return { reset: true };
  await existing.destroy();
  await AuditLog.create({
    organizationId,
    actorUserId: actor?.id || null,
    action: 'org.approval_workflow.reset',
    targetType: 'org_approval_workflow',
    targetId: String(existing.id),
    details: { processType },
  });
  return { reset: true };
}

async function getLeaveRoutingMode(organizationId, transaction) {
  const row = await OrgApprovalWorkflow.findOne({
    where: { organizationId, processType: 'LEAVE', isActive: true },
    transaction,
  });
  return row?.leaveRoutingMode || 'STRICT_SINGLE_HOLDER';
}

async function isTransferStrictSeparation(organizationId, transaction) {
  const row = await OrgApprovalWorkflow.findOne({
    where: { organizationId, processType: 'TRANSFER', isActive: true },
    transaction,
  });
  return Boolean(row?.transferStrictSeparation);
}

async function auditLeaveRouting(organizationId) {
  const date = todayIST();
  const [branches, responsibilities, mode] = await Promise.all([
    OrganizationBranch.findAll({ where: { organizationId, status: 'ACTIVE' }, order: [['name', 'ASC']] }),
    OrganizationResponsibilityAssignment.findAll({
      where: {
        organizationId,
        status: 'ACTIVE',
        effectiveFrom: { [Op.lte]: date },
        [Op.or]: [{ effectiveTo: null }, { effectiveTo: { [Op.gte]: date } }],
      },
      include: [{ model: Employee, attributes: ['id', 'empCode', 'name'] }],
    }),
    getLeaveRoutingMode(organizationId),
  ]);

  const orgWide = responsibilities.filter(r => r.scopeType === 'ORGANISATION');
  const branchAudit = await Promise.all(branches.map(async branch => {
    const inScope = r => r.scopeType === 'ORGANISATION' || (r.scopeType === 'BRANCH' && String(r.branchId) === String(branch.id));
    const bmHolders = responsibilities.filter(r => r.responsibility === 'BRANCH_MANAGER' && inScope(r));
    const smHolders = responsibilities.filter(r => r.responsibility === 'SENIOR_MANAGER' && inScope(r));
    const gmHolders = orgWide.filter(r => r.responsibility === 'GENERAL_MANAGER');

    let status = 'READY';
    let issue = null;
    if (bmHolders.length === 0) {
      status = mode === 'ESCALATE_ON_VACANCY' && (smHolders.length > 0 || gmHolders.length > 0) ? 'ESCALATED' : 'VACANT';
      issue = 'No active BRANCH_MANAGER assigned';
    } else if (bmHolders.length > 1) {
      status = mode === 'FIRST_ELIGIBLE_HOLDER' ? 'MULTI_HOLDER_FIRST' : 'AMBIGUOUS';
      issue = `${bmHolders.length} active BRANCH_MANAGER holders in scope`;
    } else {
      const holder = bmHolders[0];
      const user = await User.findOne({
        where: {
          organizationId,
          employeeId: holder.employeeId,
          status: 'ACTIVE',
          ...(holder.userId ? { id: holder.userId } : {}),
        },
      });
      if (!user) {
        status = 'NO_LINKED_USER';
        issue = 'Branch Manager has no active linked User account';
      } else {
        const access = await effectiveAccess(user.id, date);
        if (!can(access, 'leave.approve')) {
          status = 'NO_APPROVE_PERMISSION';
          issue = 'Branch Manager user lacks leave.approve permission';
        }
      }
    }

    return {
      branchId: branch.id,
      branchCode: branch.code,
      branchName: branch.name,
      unitType: branch.unitType,
      status,
      issue,
      branchManagers: bmHolders.map(h => ({ employeeId: h.employeeId, name: h.Employee?.name, empCode: h.Employee?.empCode })),
      seniorManagerCount: smHolders.length,
      generalManagerCount: gmHolders.length,
    };
  }));

  return {
    leaveRoutingMode: mode,
    summary: {
      totalBranches: branchAudit.length,
      ready: branchAudit.filter(b => b.status === 'READY' || b.status === 'ESCALATED' || b.status === 'MULTI_HOLDER_FIRST').length,
      vacant: branchAudit.filter(b => b.status === 'VACANT').length,
      ambiguous: branchAudit.filter(b => b.status === 'AMBIGUOUS').length,
      misconfigured: branchAudit.filter(b => ['NO_LINKED_USER', 'NO_APPROVE_PERMISSION'].includes(b.status)).length,
    },
    branches: branchAudit,
  };
}

async function simulateWorkflow({ organizationId, processType, branchId }) {
  const { workflows } = await listWorkflows(organizationId);
  const wf = workflows.find(w => w.processType === processType);
  if (!wf) fail('Unsupported process type.');

  const date = todayIST();
  const [responsibilities, roles, rolePerms, users] = await Promise.all([
    OrganizationResponsibilityAssignment.findAll({
      where: {
        organizationId,
        status: 'ACTIVE',
        effectiveFrom: { [Op.lte]: date },
        [Op.or]: [{ effectiveTo: null }, { effectiveTo: { [Op.gte]: date } }],
      },
      include: [{ model: Employee, attributes: ['id', 'empCode', 'name'] }],
    }),
    OrganizationRole.findAll({ where: { organizationId, status: 'ACTIVE' } }),
    OrganizationRolePermission.findAll({ where: { organizationId } }),
    User.findAll({ where: { organizationId, status: 'ACTIVE' }, attributes: ['id', 'name', 'email', 'employeeId'] }),
  ]);

  const resolvedSteps = wf.steps.map(step => {
    let candidates = [];
    if (step.approverType === 'RESPONSIBILITY') {
      candidates = responsibilities
        .filter(r => r.responsibility === step.approverValue && (r.scopeType === 'ORGANISATION' || !branchId || String(r.branchId) === String(branchId)))
        .map(r => r.Employee ? `${r.Employee.name} (${r.Employee.empCode})` : `Employee #${r.employeeId}`);
    } else if (step.approverType === 'ROLE_TEMPLATE') {
      const matchingRoles = roles.filter(r => r.templateCode === step.approverValue);
      candidates = matchingRoles.map(r => `${r.name} (${r.code})`);
    } else if (step.approverType === 'PERMISSION') {
      const roleIds = new Set(rolePerms.filter(rp => rp.permissionCode === step.approverValue).map(rp => rp.roleId));
      candidates = roles.filter(r => roleIds.has(r.id)).map(r => `${r.name} (${r.code})`);
    }
    return {
      ...step,
      candidateCount: candidates.length,
      candidates: candidates.slice(0, 10),
      resolvable: candidates.length > 0,
      activeUsersInOrg: users.length,
    };
  });

  return {
    processType,
    name: wf.name,
    leaveRoutingMode: wf.leaveRoutingMode,
    transferStrictSeparation: wf.transferStrictSeparation,
    steps: resolvedSteps,
  };
}

module.exports = {
  ApprovalWorkflowError,
  DEFAULT_WORKFLOWS,
  listWorkflows,
  upsertWorkflow,
  deleteWorkflow,
  getLeaveRoutingMode,
  isTransferStrictSeparation,
  auditLeaveRouting,
  simulateWorkflow,
};

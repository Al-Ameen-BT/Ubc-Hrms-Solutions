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
const { effectiveAccess, can } = require('./accessControl');
const { todayIST } = require('./orgAccess');

class ApprovalWorkflowError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const fail = (message, status = 400) => { throw new ApprovalWorkflowError(message, status); };

// Only settings that an engine actually reads are configurable. LEAVE chains are kept in
// the row's `steps` JSON column; min/max amount columns are unused.
const SETTINGS = Object.freeze({
  LEAVE: { name: 'Leave Approval Routing', fields: ['name', 'isActive', 'leaveRoutingMode', 'chains'] },
  TRANSFER: { name: 'Transfer Duty Separation', fields: ['name', 'isActive', 'transferStrictSeparation'] },
});
const PROCESS_TYPES = Object.keys(SETTINGS);
const NOT_ENFORCED = ['steps', 'minAmount', 'maxAmount'];
const LEAVE_LEVELS = ['BRANCH_MANAGER', 'SENIOR_MANAGER', 'GENERAL_MANAGER'];
const UNIT_TYPES = ['HEAD_OFFICE', 'BRANCH'];

// One chain per unit type (unitType null = default for every other branch), 1–2 ascending levels.
function normalizeChains(chains) {
  if (!Array.isArray(chains) || chains.length > UNIT_TYPES.length + 1) fail('chains must be a list with at most one entry per unit type plus a default.');
  const seen = new Set();
  return chains.map((chain, i) => {
    if (!chain || typeof chain !== 'object' || Array.isArray(chain)) fail(`Chain ${i + 1} is invalid.`);
    const unitType = chain.unitType ?? null;
    if (unitType !== null && !UNIT_TYPES.includes(unitType)) fail(`Chain ${i + 1} has an unknown unit type.`);
    if (seen.has(unitType)) fail(`Only one chain is allowed for ${unitType || 'the default'}.`);
    seen.add(unitType);
    const { levels } = chain;
    if (!Array.isArray(levels) || levels.length < 1 || levels.length > 2) fail(`Chain ${i + 1} needs 1 or 2 approval steps.`);
    if (levels.some(level => !LEAVE_LEVELS.includes(level))) fail(`Chain ${i + 1} has an unknown approver level.`);
    if (levels.length === 2 && LEAVE_LEVELS.indexOf(levels[1]) <= LEAVE_LEVELS.indexOf(levels[0])) fail(`Chain ${i + 1}: step 2 must be a higher level than step 1.`);
    return { unitType, levels: [...levels] };
  });
}
// The first release stored unenforced step objects in this column; only chain entries count.
const storedChains = row => (Array.isArray(row?.steps) ? row.steps.filter(c => c && Array.isArray(c.levels)) : []);

function present(processType, row) {
  return {
    processType,
    name: row?.name || SETTINGS[processType].name,
    isActive: row ? Boolean(row.isActive) : true,
    leaveRoutingMode: row?.leaveRoutingMode || 'STRICT_SINGLE_HOLDER',
    transferStrictSeparation: Boolean(row?.transferStrictSeparation),
    ...(processType === 'LEAVE' ? { chains: storedChains(row) } : {}),
    isCustom: Boolean(row),
    updatedAt: row?.updatedAt || null,
  };
}

async function listWorkflows(organizationId) {
  const saved = await OrgApprovalWorkflow.findAll({ where: { organizationId, processType: PROCESS_TYPES } });
  const byType = new Map(saved.map(row => [row.processType, row]));
  const workflows = PROCESS_TYPES.map(processType => present(processType, byType.get(processType)));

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
    catalog: { processTypes: PROCESS_TYPES, leaveRoutingModes: OrgApprovalWorkflow.LEAVE_ROUTING_MODES, leaveLevels: LEAVE_LEVELS, unitTypes: UNIT_TYPES },
  };
}

async function upsertWorkflow({ organizationId, processType, data, actor }) {
  const setting = SETTINGS[processType];
  if (!setting) fail('Only LEAVE and TRANSFER settings are configurable.');
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail('A settings object is required.');
  for (const key of Object.keys(data)) {
    if (NOT_ENFORCED.includes(key)) fail('Approval steps and amount limits are not enforced and cannot be saved.');
    if (!setting.fields.includes(key)) fail(`Unsupported field for ${processType}: ${key}.`);
  }

  // Partial update: fields not sent keep their saved value, so changing the routing mode never wipes chains.
  const existing = await OrgApprovalWorkflow.findOne({ where: { organizationId, processType } });
  const name = String(data.name ?? existing?.name ?? setting.name).trim();
  if (!name || name.length > 160) fail('Workflow name must be 1–160 characters.');
  const leaveRoutingMode = data.leaveRoutingMode ?? existing?.leaveRoutingMode ?? 'STRICT_SINGLE_HOLDER';
  if (!OrgApprovalWorkflow.LEAVE_ROUTING_MODES.includes(leaveRoutingMode)) fail('Invalid leaveRoutingMode.');
  if (data.transferStrictSeparation !== undefined && typeof data.transferStrictSeparation !== 'boolean') fail('transferStrictSeparation must be true or false.');
  if (data.isActive !== undefined && typeof data.isActive !== 'boolean') fail('isActive must be true or false.');

  const values = {
    name,
    isActive: data.isActive ?? existing?.isActive ?? true,
    leaveRoutingMode,
    transferStrictSeparation: data.transferStrictSeparation ?? existing?.transferStrictSeparation ?? false,
    steps: data.chains !== undefined ? normalizeChains(data.chains) : storedChains(existing),
    updatedBy: actor?.id || null,
  };
  const [row, created] = await OrgApprovalWorkflow.findOrCreate({
    where: { organizationId, processType },
    defaults: { organizationId, processType, ...values },
  });
  if (!created) await row.update(values);

  await AuditLog.create({
    organizationId,
    actorUserId: actor?.id || null,
    action: 'org.approval_workflow.upsert',
    targetType: 'org_approval_workflow',
    targetId: String(row.id),
    details: { processType, leaveRoutingMode, transferStrictSeparation: values.transferStrictSeparation, isActive: values.isActive, chains: values.steps },
  });

  return present(processType, row);
}

async function deleteWorkflow({ organizationId, processType, actor }) {
  if (!SETTINGS[processType]) fail('Only LEAVE and TRANSFER settings are configurable.');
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

async function getLeavePolicy(organizationId, transaction) {
  const row = await OrgApprovalWorkflow.findOne({
    where: { organizationId, processType: 'LEAVE', isActive: true },
    transaction,
  });
  return { leaveRoutingMode: row?.leaveRoutingMode || 'STRICT_SINGLE_HOLDER', chains: storedChains(row) };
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
  const gmHolders = orgWide.filter(r => r.responsibility === 'GENERAL_MANAGER');
  const holdersFor = (branch, responsibility) => responsibilities.filter(r => r.responsibility === responsibility
    && (r.scopeType === 'ORGANISATION' || (r.scopeType === 'BRANCH' && String(r.branchId) === String(branch.id))));

  // One query for every holder's user, then a sequential loop: a per-branch
  // Promise.all opened one lookup chain per branch at once and drained the pool.
  const bmEmployeeIds = [...new Set(responsibilities.filter(r => r.responsibility === 'BRANCH_MANAGER').map(r => r.employeeId))];
  const users = bmEmployeeIds.length
    ? await User.findAll({ where: { organizationId, status: 'ACTIVE', employeeId: bmEmployeeIds } })
    : [];
  const canApprove = new Map();

  const branchAudit = [];
  for (const branch of branches) {
    const bmHolders = holdersFor(branch, 'BRANCH_MANAGER');
    const smHolders = holdersFor(branch, 'SENIOR_MANAGER');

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
      const user = users.find(u => String(u.employeeId) === String(holder.employeeId)
        && (!holder.userId || String(u.id) === String(holder.userId)));
      if (!user) {
        status = 'NO_LINKED_USER';
        issue = 'Branch Manager has no active linked User account';
      } else {
        if (!canApprove.has(user.id)) {
          // eslint-disable-next-line no-await-in-loop
          canApprove.set(user.id, can(await effectiveAccess(user.id, date), 'leave.approve'));
        }
        if (!canApprove.get(user.id)) {
          status = 'NO_APPROVE_PERMISSION';
          issue = 'Branch Manager user lacks leave.approve permission';
        }
      }
    }

    branchAudit.push({
      branchId: branch.id,
      branchCode: branch.code,
      branchName: branch.name,
      unitType: branch.unitType,
      status,
      issue,
      branchManagers: bmHolders.map(h => ({ employeeId: h.employeeId, name: h.Employee?.name, empCode: h.Employee?.empCode })),
      seniorManagerCount: smHolders.length,
      generalManagerCount: gmHolders.length,
    });
  }

  return {
    leaveRoutingMode: mode,
    summary: {
      totalBranches: branchAudit.length,
      ready: branchAudit.filter(b => ['READY', 'ESCALATED', 'MULTI_HOLDER_FIRST'].includes(b.status)).length,
      vacant: branchAudit.filter(b => b.status === 'VACANT').length,
      ambiguous: branchAudit.filter(b => b.status === 'AMBIGUOUS').length,
      misconfigured: branchAudit.filter(b => ['NO_LINKED_USER', 'NO_APPROVE_PERMISSION'].includes(b.status)).length,
    },
    branches: branchAudit,
  };
}

module.exports = {
  ApprovalWorkflowError,
  listWorkflows,
  upsertWorkflow,
  deleteWorkflow,
  getLeaveRoutingMode,
  getLeavePolicy,
  isTransferStrictSeparation,
  auditLeaveRouting,
};

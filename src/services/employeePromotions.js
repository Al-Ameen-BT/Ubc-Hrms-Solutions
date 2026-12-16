'use strict';
const { Op, Transaction } = require('sequelize');
const {
  sequelize, Organization, PostCadre, PayScale, PayStage, Employee,
  EmployeePromotion: Promotion, EmployeeOrganizationAssignment: Assignment,
  OrganizationBranch: Branch, OrganizationDepartment: Department, OrganizationPosition: Position,
  User, OrganizationRole: Role, OrganizationRolePermission,
  UserRoleAssignment: RoleAssignment, UserRoleBranch, UserRoleDepartment,
  EmployeePayHistory, EmployeeServiceHistory, AuditLog,
} = require('../models');
const { cycleStatusByEmployee } = require('./promotionCycle');
const { calculatePayFixation, selectStage } = require('./payFixationEngine');
const { todayIST } = require('./orgAccess');
const { isDateOnly } = require('./dateUtils');
const { sameId } = require('./organizationAccessPolicy');
const { effectiveAccess, can } = require('./accessControl');
const { template, permission } = require('./permissionCatalog');
const { invalidateUserAccess } = require('./userAdmin');

class PromotionError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const fail = (message, status = 400) => { throw new PromotionError(message, status); };
const before = date => new Date(Date.parse(date) - 86400000).toISOString().slice(0, 10);
const activeAt = (row, at) => row.status === 'ACTIVE' && row.effectiveFrom <= at && (!row.effectiveTo || row.effectiveTo >= at);

function id(value) {
  if (!/^[1-9]\d*$/.test(String(value)) || !Number.isSafeInteger(Number(value))) fail('Invalid identifier');
  return Number(value);
}

function keys(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(k => !allowed.includes(k))) {
    fail('Unsupported promotion fields');
  }
}

const inTransaction = (transaction, work) => (
  transaction ? work(transaction) : sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, work)
);

async function owned(Model, value, organizationId, transaction, active = false) {
  const row = await Model.findOne({
    where: { id: id(value), organizationId },
    transaction,
    ...(transaction ? { lock: transaction.LOCK.UPDATE } : {}),
  });
  if (!row) fail(`${Model.name} not found in this organisation`, 404);
  if (active && row.status !== 'ACTIVE') fail(`${Model.name} must be active`, 409);
  return row;
}

async function organizationLock(organizationId, transaction) {
  if (!await Organization.findByPk(id(organizationId), { transaction, lock: transaction.LOCK.UPDATE })) {
    fail('Organisation not found', 404);
  }
}

async function authorize(actor, organizationId, code, transaction) {
  const user = actor && await User.findOne({ where: { id: id(actor.id), organizationId, status: 'ACTIVE' }, transaction });
  if (!user || !can(await effectiveAccess(user.id, todayIST(), transaction), code)) {
    fail(`Not authorized: ${code} permission required`, 403);
  }
  return user;
}

function rolePlan(value = {}) {
  keys(value, ['closeAssignmentIds', 'retainAssignmentIds', 'start']);
  const array = key => {
    if (value[key] != null && !Array.isArray(value[key])) fail('Invalid role-change plan');
    return value[key] || [];
  };
  const plan = {
    closeAssignmentIds: [...new Set(array('closeAssignmentIds').map(id))],
    retainAssignmentIds: [...new Set(array('retainAssignmentIds').map(id))],
    start: array('start'),
  };
  for (const start of plan.start) {
    keys(start, ['roleId', 'scopeType', 'branchIds', 'departmentIds']);
    start.roleId = id(start.roleId);
    for (const key of ['branchIds', 'departmentIds']) {
      if (start[key] != null && !Array.isArray(start[key])) fail('Invalid role scope identifiers');
      start[key] = [...new Set((start[key] || []).map(id))].sort((a, b) => a - b);
    }
  }
  if (plan.closeAssignmentIds.some(v => plan.retainAssignmentIds.includes(v))) {
    fail('Cannot both retain and close a role assignment');
  }
  return plan;
}

async function validateRole(start, organizationId, transaction) {
  const role = await owned(Role, start.roleId, organizationId, transaction, true);
  const definition = template(role.templateCode);
  if (!definition || !definition.allowedScopes.includes(start.scopeType)) {
    fail('Role template does not allow the selected scope');
  }
  const grants = await OrganizationRolePermission.findAll({ where: { organizationId, roleId: role.id }, transaction });
  if (grants.some(g => !definition.permissionCodes.includes(g.permissionCode) || !permission(g.permissionCode)?.allowedScopes.includes(start.scopeType))) {
    fail('Role permissions exceed the template or selected scope');
  }
  const scopeBad = start.scopeType === 'SELECTED_BRANCHES'
    ? !start.branchIds.length || start.departmentIds.length
    : start.scopeType === 'DEPARTMENT'
      ? !start.departmentIds.length || start.branchIds.length
      : start.branchIds.length || start.departmentIds.length;
  if (scopeBad) fail('Role scope requires exactly its selected branch or department identifiers');
  for (const value of start.branchIds) await owned(Branch, value, organizationId, transaction, true);
  for (const value of start.departmentIds) {
    const department = await owned(Department, value, organizationId, transaction, true);
    await owned(Branch, department.branchId, organizationId, transaction, true);
  }
  return role;
}

async function roleState(input, actor, transaction) {
  const users = await User.findAll({
    where: { organizationId: input.organizationId, employeeId: input.employeeId },
    order: [['id', 'ASC']],
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  if (users.length > 1) fail('Ambiguous employee user link', 409);
  const user = users[0];
  const plan = input.roleChanges || { closeAssignmentIds: [], retainAssignmentIds: [], start: [] };
  if (!user && (plan.start.length || plan.closeAssignmentIds.length || plan.retainAssignmentIds.length)) {
    fail('Role changes require a linked user');
  }
  const assignments = user ? await RoleAssignment.findAll({
    where: { organizationId: input.organizationId, userId: user.id, status: 'ACTIVE' },
    order: [['id', 'ASC']],
    transaction,
    lock: transaction.LOCK.UPDATE,
  }) : [];
  for (const value of [...plan.closeAssignmentIds, ...plan.retainAssignmentIds]) {
    if (!assignments.some(row => sameId(row.id, value) && activeAt(row, input.effectiveDate))) {
      fail('Role assignment is absent or not current for this employee');
    }
  }
  const closing = assignments.filter(row => (
    activeAt(row, input.effectiveDate)
    && (plan.closeAssignmentIds.includes(row.id) || (['SELECTED_BRANCHES', 'DEPARTMENT'].includes(row.scopeType) && !plan.retainAssignmentIds.includes(row.id)))
  ));
  if (closing.some(row => row.effectiveFrom >= input.effectiveDate)) fail('Role closure must follow its effective start');
  if (assignments.some(row => row.effectiveFrom > input.effectiveDate && (!row.effectiveTo || row.effectiveTo >= input.effectiveDate))) {
    fail('Future role assignments must be resolved before promotion', 409);
  }
  for (const row of assignments.filter(r => plan.retainAssignmentIds.includes(r.id))) {
    const branches = await UserRoleBranch.findAll({ where: { organizationId: input.organizationId, userRoleAssignmentId: row.id }, transaction });
    const departments = await UserRoleDepartment.findAll({ where: { organizationId: input.organizationId, userRoleAssignmentId: row.id }, transaction });
    await validateRole({ ...row.toJSON(), branchIds: branches.map(s => s.branchId), departmentIds: departments.map(s => s.departmentId) }, input.organizationId, transaction);
  }
  const newRoles = [];
  for (const start of plan.start) newRoles.push(await validateRole(start, input.organizationId, transaction));
  if (user && (sameId(user.id, input.preparedBy || actor?.id) || sameId(user.id, actor?.id)) && plan.start.length) {
    fail('Cannot grant yourself roles through a promotion', 403);
  }
  const closingRoles = closing.length
    ? await Role.findAll({ where: { organizationId: input.organizationId, id: closing.map(r => r.roleId), templateCode: 'ORGANISATION_ADMIN' }, transaction })
    : [];
  if (closingRoles.length && !newRoles.some(r => r.isProtected && r.code === 'ORGANISATION_ADMIN' && r.templateCode === 'ORGANISATION_ADMIN')) {
    const adminRoles = await Role.findAll({ where: { organizationId: input.organizationId, templateCode: 'ORGANISATION_ADMIN', code: 'ORGANISATION_ADMIN', isProtected: true, status: 'ACTIVE' }, transaction });
    const admins = await RoleAssignment.findAll({ where: { organizationId: input.organizationId, roleId: adminRoles.map(r => r.id), scopeType: 'ORGANISATION', status: 'ACTIVE' }, transaction });
    const others = admins.filter(r => !closing.some(c => sameId(c.id, r.id)) && activeAt(r, input.effectiveDate));
    if (!await User.count({ where: { organizationId: input.organizationId, id: others.map(r => r.userId), status: 'ACTIVE' }, transaction })) {
      fail('Cannot remove the last Organisation Admin', 409);
    }
  }
  return { user, closing };
}

async function checkPositionCapacity(organizationId, employeeId, position, effectiveDate, transaction) {
  const occupants = await Assignment.findAll({
    where: {
      organizationId,
      positionId: position.id,
      status: 'ACTIVE',
      employeeId: { [Op.ne]: employeeId },
      [Op.or]: [{ effectiveTo: null }, { effectiveTo: { [Op.gte]: effectiveDate } }],
    },
    order: [['id', 'ASC']],
    transaction,
    ...(transaction ? { lock: transaction.LOCK.UPDATE } : {}),
  });
  const events = [[effectiveDate, 1]];
  for (const occupant of occupants) {
    events.push([occupant.effectiveFrom < effectiveDate ? effectiveDate : occupant.effectiveFrom, 1]);
    if (occupant.effectiveTo) events.push([occupant.effectiveTo, -1]);
  }
  events.sort((a, b) => a[0].localeCompare(b[0]) || b[1] - a[1]);
  let count = 0;
  for (const [, delta] of events) {
    if ((count += delta) > position.capacity) fail('Target position capacity is full on this effective date', 409);
  }
}

function yearsBetween(fromDate, toDate) {
  if (!fromDate || !toDate) return 0;
  const ms = Date.parse(toDate) - Date.parse(fromDate);
  if (!Number.isFinite(ms) || ms < 0) return 0;
  return Math.round((ms / (365.25 * 86400000)) * 100) / 100;
}

function evaluateEligibility(employee, position, targetPostCadre, empPostCadre, asOfDate, cycle = null) {
  const serviceYears = yearsBetween(employee.doj, asOfDate);
  const unmetReasons = [];

  if (position.minServiceYears != null && serviceYears < Number(position.minServiceYears)) {
    unmetReasons.push(`Requires at least ${position.minServiceYears} years of service (current: ${serviceYears} yrs)`);
  }
  if (position.requiredQualification) {
    const reqQual = position.requiredQualification.trim().toLowerCase();
    const empQual = String(employee.educationalQualification || '').toLowerCase();
    if (!empQual.includes(reqQual)) {
      unmetReasons.push(`Requires qualification "${position.requiredQualification}"`);
    }
  }
  if (position.eligibleFromPostCadreId != null && !sameId(employee.postCadreId, position.eligibleFromPostCadreId)) {
    unmetReasons.push('Not in the eligible feeder post/cadre');
  }
  if (targetPostCadre?.cadreLevel != null && empPostCadre?.cadreLevel != null && Number(empPostCadre.cadreLevel) > Number(targetPostCadre.cadreLevel)) {
    unmetReasons.push('Current cadre level is higher than target post');
  }
  if (cycle?.next?.state === 'UPCOMING') {
    unmetReasons.push(`${cycle.postName} promotion cycle: next promotion is due at ${cycle.next.years} years of service (${cycle.next.date})`);
  }
  if (sameId(employee.positionId, position.id)) {
    unmetReasons.push('Employee already holds this position');
  }

  return {
    eligible: unmetReasons.length === 0,
    serviceYears,
    unmetReasons,
  };
}

async function cycleOf(employee, asOf, transaction) {
  const posts = await PostCadre.findAll({ where: { organizationId: employee.organizationId }, transaction });
  return (await cycleStatusByEmployee([employee], new Map(posts.map(row => [row.id, row])), asOf, transaction)).get(employee.id);
}

/**
 * Computes the promotion pay scale jump:
 * 1. Find employee's current stage in their old pay scale.
 * 2. Take the old scale's NEXT basic pay (1 notional increment).
 * 3. Select the stage in the new position's pay scale that is >= that notional basic pay.
 */
async function computePromotionPayJump({ organizationId, employee, targetPosition, targetPostCadre, explicitPayScaleId }, transaction) {
  const resolvedNewScaleId = explicitPayScaleId
    ? id(explicitPayScaleId)
    : (targetPosition.targetPayScaleId || targetPostCadre?.defaultPayScaleId || null);

  if (!resolvedNewScaleId) {
    fail('Target position or post/cadre does not have a pay scale configured', 409);
  }

  const newScale = await PayScale.findOne({
    where: { id: resolvedNewScaleId, organizationId },
    transaction,
  });
  if (!newScale) fail('Target pay scale not found in this organisation', 404);
  if (newScale.status !== 'ACTIVE') fail('Target pay scale must be active', 409);

  const newScaleStages = await PayStage.findAll({
    where: { payScaleId: newScale.id },
    order: [['stageNo', 'ASC']],
    transaction,
  });
  if (!newScaleStages.length) fail('Target pay scale has no stages configured', 409);

  let oldScale = null;
  let oldScaleStages = [];
  let currentStage = null;

  if (employee.currentPayScaleId) {
    oldScale = await PayScale.findOne({ where: { id: employee.currentPayScaleId, organizationId }, transaction });
    if (oldScale) {
      oldScaleStages = await PayStage.findAll({
        where: { payScaleId: oldScale.id },
        order: [['stageNo', 'ASC']],
        transaction,
      });
      currentStage = oldScaleStages.find(s => sameId(s.id, employee.currentStageId))
        || oldScaleStages.find(s => Number(s.amount) === Number(employee.currentBasicPay))
        || null;
    }
  }

  if (oldScaleStages.length && currentStage) {
    const policy = {
      policyId: employee.payFixationPolicyId || null,
      policyName: 'Promotion Scale Jump (Old Scale Next Basic Pay -> New Scale >=)',
      promotionMethod: 'NOTIONAL_INCREMENT_THEN_FIX',
      notionalIncrementEnabled: true,
      notionalIncrementCount: 1,
      stageSelectionMethod: 'NEXT_EQUAL_OR_HIGHER',
      roundingMethod: 'NONE',
    };
    const fixation = calculatePayFixation({
      policy,
      employee,
      currentStage,
      oldScaleStages,
      newScaleStages,
    });
    const newStage = newScaleStages.find(s => sameId(s.id, fixation.newStageId));
    return {
      previousPayScale: oldScale,
      previousStage: currentStage,
      previousBasicPay: Number(currentStage.amount),
      notionalBasicPay: Number(fixation.referencePay),
      newPayScale: newScale,
      newStage,
      newBasicPay: Number(fixation.newBasicPay),
      calculationTrace: fixation.trace,
    };
  }

  // Fallback when employee has no old scale/stage mapped yet (e.g. direct-pay or incomplete onboarding)
  const referencePay = Number(employee.currentBasicPay || 0);
  const selectedStage = selectStage(newScaleStages, referencePay, 'NEXT_EQUAL_OR_HIGHER');
  const trace = [
    `No active old scale stage found; using current basic pay ₹${referencePay} directly as reference.`,
    `Stage selection (NEXT_EQUAL_OR_HIGHER) against ₹${referencePay} -> new scale stage ${selectedStage.stageNo} (₹${selectedStage.amount}).`,
  ];
  return {
    previousPayScale: oldScale,
    previousStage: null,
    previousBasicPay: referencePay,
    notionalBasicPay: referencePay,
    newPayScale: newScale,
    newStage: selectedStage,
    newBasicPay: Number(selectedStage.amount),
    calculationTrace: trace,
  };
}

async function getEligibleEmployees({ organizationId, positionId, effectiveDate }) {
  const asOf = effectiveDate && isDateOnly(effectiveDate) ? effectiveDate : todayIST();
  const position = await Position.findOne({ where: { id: id(positionId), organizationId } });
  if (!position) fail('OrganizationPosition not found in this organisation', 404);
  if (position.status !== 'ACTIVE') fail('OrganizationPosition must be active', 409);
  if (!position.postCadreId) fail('Target position must be linked to a Post/Cadre before promoting employees', 409);

  const [targetPostCadre, branch, department, activeAssignments, employees, postCadres, payScales, payStages] = await Promise.all([
    PostCadre.findOne({ where: { id: position.postCadreId, organizationId } }),
    Branch.findOne({ where: { id: position.branchId, organizationId } }),
    position.departmentId ? Department.findOne({ where: { id: position.departmentId, organizationId } }) : null,
    Assignment.findAll({
      where: {
        organizationId,
        positionId: position.id,
        status: 'ACTIVE',
        effectiveFrom: { [Op.lte]: asOf },
        [Op.or]: [{ effectiveTo: null }, { effectiveTo: { [Op.gte]: asOf } }],
      },
    }),
    Employee.findAll({
      where: { organizationId, status: 'ACTIVE', employmentStatus: 'ACTIVE' },
      order: [['doj', 'ASC'], ['doa', 'ASC'], ['id', 'ASC']],
    }),
    PostCadre.findAll({ where: { organizationId } }),
    PayScale.findAll({ where: { organizationId } }),
    PayStage.findAll({ order: [['stageNo', 'ASC']] }),
  ]);

  const cadreById = new Map(postCadres.map(c => [Number(c.id), c]));
  const scaleById = new Map(payScales.map(s => [Number(s.id), s]));
  const stagesByScale = new Map();
  for (const st of payStages) {
    const k = Number(st.payScaleId);
    if (!stagesByScale.has(k)) stagesByScale.set(k, []);
    stagesByScale.get(k).push(st);
  }

  const resolvedNewScaleId = position.targetPayScaleId || targetPostCadre?.defaultPayScaleId || null;
  const newScale = resolvedNewScaleId ? scaleById.get(Number(resolvedNewScaleId)) : null;
  const newScaleStages = newScale ? (stagesByScale.get(Number(newScale.id)) || []) : [];

  const cycles = await cycleStatusByEmployee(employees, new Map(postCadres.map(c => [c.id, c])), asOf);

  const candidates = employees
    .filter(emp => !sameId(emp.positionId, position.id))
    .map((emp, idx) => {
      const empCadre = cadreById.get(Number(emp.postCadreId)) || null;
      const eligibility = evaluateEligibility(emp, position, targetPostCadre, empCadre, asOf, cycles.get(emp.id));
      let payPreview = null;

      if (newScale && newScale.status === 'ACTIVE' && newScaleStages.length) {
        const oldScale = emp.currentPayScaleId ? scaleById.get(Number(emp.currentPayScaleId)) : null;
        const oldStages = oldScale ? (stagesByScale.get(Number(oldScale.id)) || []) : [];
        const currStage = oldStages.find(s => sameId(s.id, emp.currentStageId))
          || oldStages.find(s => Number(s.amount) === Number(emp.currentBasicPay))
          || null;

        if (oldStages.length && currStage) {
          const fixation = calculatePayFixation({
            policy: {
              policyId: emp.payFixationPolicyId || null,
              policyName: 'Promotion Scale Jump (Old Scale Next Basic Pay -> New Scale >=)',
              promotionMethod: 'NOTIONAL_INCREMENT_THEN_FIX',
              notionalIncrementEnabled: true,
              notionalIncrementCount: 1,
              stageSelectionMethod: 'NEXT_EQUAL_OR_HIGHER',
              roundingMethod: 'NONE',
            },
            employee: emp,
            currentStage: currStage,
            oldScaleStages: oldStages,
            newScaleStages,
          });
          const newSt = newScaleStages.find(s => sameId(s.id, fixation.newStageId));
          payPreview = {
            previousPayScaleId: oldScale.id,
            previousPayScaleCode: oldScale.code,
            previousStageNo: currStage.stageNo,
            previousBasicPay: Number(currStage.amount),
            notionalBasicPay: Number(fixation.referencePay),
            newPayScaleId: newScale.id,
            newPayScaleCode: newScale.code,
            newStageId: newSt?.id || fixation.newStageId,
            newStageNo: newSt?.stageNo ?? null,
            newBasicPay: Number(fixation.newBasicPay),
            calculationTrace: fixation.trace,
          };
        } else {
          const refPay = Number(emp.currentBasicPay || 0);
          const selected = selectStage(newScaleStages, refPay, 'NEXT_EQUAL_OR_HIGHER');
          payPreview = {
            previousPayScaleId: oldScale?.id || null,
            previousPayScaleCode: oldScale?.code || null,
            previousStageNo: null,
            previousBasicPay: refPay,
            notionalBasicPay: refPay,
            newPayScaleId: newScale.id,
            newPayScaleCode: newScale.code,
            newStageId: selected.id,
            newStageNo: selected.stageNo,
            newBasicPay: Number(selected.amount),
            calculationTrace: [
              `No active old scale stage found; using current basic pay ₹${refPay} directly.`,
              `Selected stage ${selected.stageNo} (₹${selected.amount}) in ${newScale.code}.`,
            ],
          };
        }
      }

      return {
        seniorityRank: idx + 1,
        employeeId: emp.id,
        empCode: emp.empCode,
        name: emp.name,
        doj: emp.doj,
        doa: emp.doa,
        educationalQualification: emp.educationalQualification,
        educationVerified: emp.educationVerified,
        currentPositionId: emp.positionId,
        currentPostCadreId: emp.postCadreId,
        currentPostName: empCadre?.name || emp.designation || null,
        currentCadreLevel: empCadre?.cadreLevel ?? null,
        currentPayScaleId: emp.currentPayScaleId,
        currentBasicPay: emp.currentBasicPay != null ? Number(emp.currentBasicPay) : null,
        serviceYears: eligibility.serviceYears,
        eligible: eligibility.eligible,
        unmetReasons: eligibility.unmetReasons,
        payPreview,
      };
    });

  candidates.sort((a, b) => Number(b.eligible) - Number(a.eligible) || a.seniorityRank - b.seniorityRank);

  return {
    position: {
      id: position.id,
      code: position.code,
      name: position.name,
      branchId: position.branchId,
      branchName: branch?.name || null,
      departmentId: position.departmentId,
      departmentName: department?.name || null,
      postCadreId: position.postCadreId,
      postCadreName: targetPostCadre?.name || null,
      capacity: position.capacity,
      occupiedCount: activeAssignments.length,
      vacancies: Math.max(0, position.capacity - activeAssignments.length),
      minServiceYears: position.minServiceYears,
      requiredQualification: position.requiredQualification,
      eligibleFromPostCadreId: position.eligibleFromPostCadreId,
      eligibleFromPostCadreName: position.eligibleFromPostCadreId ? (cadreById.get(Number(position.eligibleFromPostCadreId))?.name || null) : null,
      targetPayScaleId: resolvedNewScaleId,
      targetPayScaleCode: newScale?.code || null,
      targetPayScaleName: newScale?.name || null,
    },
    candidates,
  };
}

async function previewPromotionFixation({ organizationId, employeeId, targetPositionId, newPayScaleId, effectiveDate }) {
  const asOf = effectiveDate && isDateOnly(effectiveDate) ? effectiveDate : todayIST();
  const employee = await Employee.findOne({ where: { id: id(employeeId), organizationId } });
  if (!employee) fail('Employee not found in this organisation', 404);
  const position = await Position.findOne({ where: { id: id(targetPositionId), organizationId } });
  if (!position) fail('Target position not found in this organisation', 404);
  if (!position.postCadreId) fail('Target position must have a Post/Cadre configured', 409);

  const [targetPostCadre, empPostCadre] = await Promise.all([
    PostCadre.findOne({ where: { id: position.postCadreId, organizationId } }),
    employee.postCadreId ? PostCadre.findOne({ where: { id: employee.postCadreId, organizationId } }) : null,
  ]);
  const eligibility = evaluateEligibility(employee, position, targetPostCadre, empPostCadre, asOf, await cycleOf(employee, asOf));
  const payJump = await computePromotionPayJump({
    organizationId,
    employee,
    targetPosition: position,
    targetPostCadre,
    explicitPayScaleId: newPayScaleId,
  });

  return {
    eligibility,
    previousPayScale: payJump.previousPayScale ? { id: payJump.previousPayScale.id, code: payJump.previousPayScale.code, name: payJump.previousPayScale.name } : null,
    previousStage: payJump.previousStage ? { id: payJump.previousStage.id, stageNo: payJump.previousStage.stageNo, amount: Number(payJump.previousStage.amount) } : null,
    previousBasicPay: payJump.previousBasicPay,
    notionalBasicPay: payJump.notionalBasicPay,
    newPayScale: { id: payJump.newPayScale.id, code: payJump.newPayScale.code, name: payJump.newPayScale.name },
    newStage: { id: payJump.newStage.id, stageNo: payJump.newStage.stageNo, amount: Number(payJump.newStage.amount) },
    newBasicPay: payJump.newBasicPay,
    calculationTrace: payJump.calculationTrace,
  };
}

async function audit(promotion, actor, action, transaction) {
  await AuditLog.create({
    organizationId: promotion.organizationId,
    actorUserId: actor?.id || null,
    action,
    targetType: 'EmployeePromotion',
    targetId: String(promotion.id),
    details: {
      employeeId: promotion.employeeId,
      targetPositionId: promotion.targetPositionId,
      effectiveDate: promotion.effectiveDate,
      newBasicPay: promotion.newBasicPay,
    },
  }, { transaction });
}

async function proposePromotion(input, actor) {
  keys(input, ['organizationId', 'employeeId', 'targetPositionId', 'newPayScaleId', 'effectiveDate', 'reason', 'boardResolutionRef', 'roleChanges']);
  if (!isDateOnly(input.effectiveDate)) fail('Valid effective date (YYYY-MM-DD) required');
  if (typeof input.reason !== 'string' || !input.reason.trim() || input.reason.trim().length > 500) {
    fail('A justification reason of at most 500 characters is required');
  }
  if (input.boardResolutionRef != null && String(input.boardResolutionRef).trim().length > 128) {
    fail('Board resolution reference must be at most 128 characters');
  }

  return inTransaction(null, async transaction => {
    await organizationLock(input.organizationId, transaction);
    const preparer = await authorize(actor, input.organizationId, 'promotions.propose', transaction);
    const data = {
      ...input,
      employeeId: id(input.employeeId),
      targetPositionId: id(input.targetPositionId),
      roleChanges: rolePlan(input.roleChanges),
      preparedBy: preparer.id,
    };

    const employee = await owned(Employee, data.employeeId, data.organizationId, transaction, true);
    if (employee.employmentStatus !== 'ACTIVE') fail('Only active employees can be promoted', 409);

    const pendingCount = await Promotion.count({
      where: { organizationId: data.organizationId, employeeId: employee.id, status: { [Op.in]: ['PENDING', 'APPROVED'] } },
      transaction,
    });
    if (pendingCount > 0) fail('Employee already has a pending or approved promotion in progress', 409);

    const targetPosition = await owned(Position, data.targetPositionId, data.organizationId, transaction, true);
    if (!targetPosition.postCadreId) fail('Target position must be linked to a Post/Cadre', 409);
    if (sameId(employee.positionId, targetPosition.id)) fail('Employee already holds this position', 409);

    const targetPostCadre = await owned(PostCadre, targetPosition.postCadreId, data.organizationId, transaction, true);
    const empPostCadre = employee.postCadreId ? await PostCadre.findOne({ where: { id: employee.postCadreId, organizationId: data.organizationId }, transaction }) : null;

    await checkPositionCapacity(data.organizationId, employee.id, targetPosition, data.effectiveDate, transaction);

    const roles = await roleState(data, preparer, transaction);
    if (roles.closing.length || data.roleChanges.start.length || data.roleChanges.closeAssignmentIds.length || data.roleChanges.retainAssignmentIds.length) {
      await authorize(preparer, data.organizationId, 'roles.manage', transaction);
    }

    const payJump = await computePromotionPayJump({
      organizationId: data.organizationId,
      employee,
      targetPosition,
      targetPostCadre,
      explicitPayScaleId: data.newPayScaleId,
    }, transaction);

    // Compute seniority rank among active employees
    const activeEmployees = await Employee.findAll({
      where: { organizationId: data.organizationId, status: 'ACTIVE', employmentStatus: 'ACTIVE' },
      attributes: ['id', 'doj', 'doa'],
      order: [['doj', 'ASC'], ['doa', 'ASC'], ['id', 'ASC']],
      transaction,
    });
    const seniorityRank = activeEmployees.findIndex(e => sameId(e.id, employee.id)) + 1;
    const eligibility = evaluateEligibility(employee, targetPosition, targetPostCadre, empPostCadre, data.effectiveDate, await cycleOf(employee, data.effectiveDate, transaction));

    const promotion = await Promotion.create({
      organizationId: data.organizationId,
      employeeId: employee.id,
      targetPositionId: targetPosition.id,
      targetBranchId: targetPosition.branchId,
      targetDepartmentId: targetPosition.departmentId || null,
      targetPostCadreId: targetPostCadre.id,
      previousPositionId: employee.positionId || null,
      previousPostCadreId: employee.postCadreId || null,
      previousPayScaleId: payJump.previousPayScale?.id || null,
      previousStageId: payJump.previousStage?.id || null,
      previousBasicPay: payJump.previousBasicPay,
      notionalBasicPay: payJump.notionalBasicPay,
      newPayScaleId: payJump.newPayScale.id,
      newStageId: payJump.newStage.id,
      newBasicPay: payJump.newBasicPay,
      calculationTrace: payJump.calculationTrace,
      seniorityRank: seniorityRank || null,
      serviceYearsAtProposal: eligibility.serviceYears,
      eligibilitySnapshot: eligibility,
      roleChanges: data.roleChanges,
      effectiveDate: data.effectiveDate,
      boardResolutionRef: input.boardResolutionRef ? String(input.boardResolutionRef).trim() : null,
      reason: input.reason.trim(),
      preparedBy: preparer.id,
    }, { transaction });

    await audit(promotion, preparer, 'org.promotion.propose', transaction);
    return promotion;
  });
}

async function activate(promotion, state, actor, at, transaction) {
  const { employee, targetPosition, targetBranch, targetDepartment, targetPostCadre } = state;
  const roles = state.roles || await roleState(promotion, actor, transaction);

  await checkPositionCapacity(promotion.organizationId, promotion.employeeId, targetPosition, promotion.effectiveDate, transaction);

  // Close current primary assignment and create new assignment
  const ledger = await Assignment.findAll({
    where: { organizationId: promotion.organizationId, employeeId: employee.id, status: 'ACTIVE' },
    order: [['id', 'ASC']],
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  const currentAssignments = ledger.filter(row => activeAt(row, promotion.effectiveDate));
  for (const old of currentAssignments) {
    if (old.effectiveFrom < promotion.effectiveDate) {
      await old.update({ effectiveTo: before(promotion.effectiveDate) }, { transaction });
    } else {
      await old.update({ status: 'INACTIVE' }, { transaction });
    }
  }
  await Assignment.create({
    organizationId: promotion.organizationId,
    employeeId: employee.id,
    branchId: promotion.targetBranchId,
    departmentId: promotion.targetDepartmentId,
    positionId: promotion.targetPositionId,
    effectiveFrom: promotion.effectiveDate,
    assignedBy: promotion.preparedBy,
  }, { transaction });

  // Apply RBAC role changes if any
  for (const row of roles.closing) {
    await row.update({ effectiveTo: before(promotion.effectiveDate) }, { transaction });
  }
  for (const start of (promotion.roleChanges?.start || [])) {
    const assignment = await RoleAssignment.create({
      organizationId: promotion.organizationId,
      userId: roles.user.id,
      roleId: start.roleId,
      scopeType: start.scopeType,
      effectiveFrom: promotion.effectiveDate,
      assignedBy: promotion.preparedBy,
    }, { transaction });
    for (const [Model, field, values] of [[UserRoleBranch, 'branchId', start.branchIds], [UserRoleDepartment, 'departmentId', start.departmentIds]]) {
      for (const value of values) {
        await Model.create({ organizationId: promotion.organizationId, userRoleAssignmentId: assignment.id, [field]: value }, { transaction });
      }
    }
  }

  // Update employee's post, position, branch, department, scale, stage, basic pay & promotion date
  await employee.update({
    branchId: promotion.targetBranchId,
    departmentId: promotion.targetDepartmentId,
    positionId: promotion.targetPositionId,
    postCadreId: promotion.targetPostCadreId,
    branchName: targetBranch.name,
    branchCode: targetBranch.code,
    department: targetDepartment?.name || null,
    designation: targetPosition.name,
    currentPayScaleId: promotion.newPayScaleId,
    currentStageId: promotion.newStageId,
    currentBasicPay: promotion.newBasicPay,
    lastPromotionDate: promotion.effectiveDate,
    stagnationStagesGranted: 0,
  }, { transaction });

  const payHistory = await EmployeePayHistory.create({
    employeeId: employee.id,
    eventType: 'PROMOTION',
    eventDate: promotion.effectiveDate,
    previousPayScaleId: promotion.previousPayScaleId,
    previousStageId: promotion.previousStageId,
    previousBasicPay: promotion.previousBasicPay,
    newPayScaleId: promotion.newPayScaleId,
    newStageId: promotion.newStageId,
    newBasicPay: promotion.newBasicPay,
    postCadreId: targetPostCadre.id,
    payFixationPolicyId: employee.payFixationPolicyId || null,
    orderRef: promotion.boardResolutionRef || `PROMO-${promotion.id}`,
    remarks: `Promoted to ${targetPosition.name} (${targetPostCadre.name}). ${promotion.reason}`,
    calculationTrace: promotion.calculationTrace,
    createdBy: String(actor?.id || promotion.decidedBy || promotion.preparedBy),
  }, { transaction });

  await EmployeeServiceHistory.create({
    employeeId: employee.id,
    eventType: 'PROMOTION',
    eventDate: promotion.effectiveDate,
    orderRef: promotion.boardResolutionRef || `PROMO-${promotion.id}`,
    payHistoryId: payHistory.id,
    remarks: `Board-approved promotion to ${targetPosition.name} (${targetPostCadre.name}). Basic pay revised from ₹${promotion.previousBasicPay ?? 0} to ₹${promotion.newBasicPay} (notional reference ₹${promotion.notionalBasicPay ?? 0}).`,
  }, { transaction });

  await promotion.update({ status: 'ACTIVATED', activatedAt: new Date() }, { transaction });
  if (roles.user) {
    await invalidateUserAccess([roles.user.id], { transaction, reason: 'organisation.promotion.activated', actor });
  }
  await audit(promotion, actor, 'org.promotion.activate', transaction);
  return promotion;
}

async function decide(idValue, actor, decision) {
  const snapshot = actor && await Promotion.findOne({ where: { id: id(idValue), organizationId: actor.organizationId } });
  if (!snapshot) fail('Promotion not found', 404);

  return inTransaction(null, async transaction => {
    await organizationLock(snapshot.organizationId, transaction);
    const promotion = await owned(Promotion, snapshot.id, snapshot.organizationId, transaction);
    if (promotion.status !== 'PENDING') fail('This promotion has already been decided', 409);

    const decider = await authorize(actor, promotion.organizationId, 'promotions.approve', transaction);
    if (sameId(promotion.preparedBy, decider.id)) {
      fail('A different board/approving authority must decide this promotion', 403);
    }

    const updateFields = {
      status: decision,
      decidedBy: decider.id,
      decidedAt: new Date(),
      decisionReason: actor.decisionReason ? String(actor.decisionReason).slice(0, 500) : null,
    };
    if (actor.boardResolutionRef !== undefined) {
      updateFields.boardResolutionRef = actor.boardResolutionRef ? String(actor.boardResolutionRef).trim().slice(0, 128) : null;
    }

    let state = null;
    if (decision === 'APPROVED') {
      const employee = await owned(Employee, promotion.employeeId, promotion.organizationId, transaction, true);
      const targetPosition = await owned(Position, promotion.targetPositionId, promotion.organizationId, transaction, true);
      const targetBranch = await owned(Branch, promotion.targetBranchId, promotion.organizationId, transaction, true);
      const targetDepartment = promotion.targetDepartmentId
        ? await owned(Department, promotion.targetDepartmentId, promotion.organizationId, transaction, true)
        : null;
      const targetPostCadre = await owned(PostCadre, promotion.targetPostCadreId, promotion.organizationId, transaction, true);
      await checkPositionCapacity(promotion.organizationId, employee.id, targetPosition, promotion.effectiveDate, transaction);
      const roles = await roleState(promotion, decider, transaction);
      state = { employee, targetPosition, targetBranch, targetDepartment, targetPostCadre, roles };
    }

    await promotion.update(updateFields, { transaction });
    await audit(promotion, decider, `org.promotion.${decision.toLowerCase()}`, transaction);

    if (decision === 'APPROVED' && promotion.effectiveDate <= todayIST()) {
      await activate(promotion, state, decider, todayIST(), transaction);
    }
    return promotion;
  });
}

const approvePromotion = (idValue, actor) => decide(idValue, actor, 'APPROVED');
const rejectPromotion = (idValue, actor) => decide(idValue, actor, 'REJECTED');

async function activateApprovedPromotions(at = todayIST(), transaction) {
  if (!isDateOnly(at)) fail('Valid activation date required');
  const due = await Promotion.findAll({
    where: { status: 'APPROVED', effectiveDate: { [Op.lte]: at } },
    order: [['organizationId', 'ASC'], ['employeeId', 'ASC'], ['effectiveDate', 'ASC'], ['id', 'ASC']],
    transaction,
  });
  return inTransaction(transaction, async tx => {
    const activated = [];
    for (const snapshot of due) {
      await organizationLock(snapshot.organizationId, tx);
      const promotion = await owned(Promotion, snapshot.id, snapshot.organizationId, tx);
      if (promotion.status !== 'APPROVED') continue;
      const employee = await owned(Employee, promotion.employeeId, promotion.organizationId, tx, true);
      const targetPosition = await owned(Position, promotion.targetPositionId, promotion.organizationId, tx, true);
      const targetBranch = await owned(Branch, promotion.targetBranchId, promotion.organizationId, tx, true);
      const targetDepartment = promotion.targetDepartmentId
        ? await owned(Department, promotion.targetDepartmentId, promotion.organizationId, tx, true)
        : null;
      const targetPostCadre = await owned(PostCadre, promotion.targetPostCadreId, promotion.organizationId, tx, true);
      const actor = await authorize({ id: promotion.decidedBy }, promotion.organizationId, 'promotions.approve', tx);
      if (sameId(promotion.preparedBy, actor.id)) fail('A different approving authority is required', 403);
      const roles = await roleState(promotion, actor, tx);
      activated.push(await activate(promotion, { employee, targetPosition, targetBranch, targetDepartment, targetPostCadre, roles }, actor, at, tx));
    }
    return activated;
  });
}

module.exports = {
  PromotionError,
  evaluateEligibility,
  getEligibleEmployees,
  previewPromotionFixation,
  proposePromotion,
  approvePromotion,
  rejectPromotion,
  activateApprovedPromotions,
  computePromotionPayJump,
};

'use strict';

const { Op } = require('sequelize');
const {
  Employee, OrganizationBranch, OrganizationDepartment, OrganizationPosition,
  PostCadre, EmployeeOrganizationAssignment,
} = require('../../../models');
const { assertCanAddEmployee } = require('../../../services/license');
const { createOrganizationAssignment } = require('../../../services/organizationStructure');
const { ImportError } = require('../errors');

const key = (value) => String(value == null ? '' : value).trim().toUpperCase();
const today = () => new Date().toISOString().slice(0, 10);
const yesterday = () => new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

function error(field, code, message) { return { field, code, message, severity: 'error' }; }

async function loadLookups(organizationId) {
  const [posts, branches, departments, positions, employees] = await Promise.all([
    PostCadre.findAll({ where: { organizationId, status: 'ACTIVE' } }),
    OrganizationBranch.findAll({ where: { organizationId, status: 'ACTIVE' } }),
    OrganizationDepartment.findAll({ where: { organizationId, status: 'ACTIVE' } }),
    OrganizationPosition.findAll({ where: { organizationId, status: 'ACTIVE' } }),
    Employee.findAll({ where: { organizationId }, attributes: ['id', 'empCode'] }),
  ]);
  return {
    posts: new Map(posts.map((row) => [key(row.code), row])),
    branches: new Map(branches.map((row) => [key(row.code), row])),
    branchNames: new Map(branches.map((row) => [key(row.name), row])),
    departments: departments.reduce((map, row) => {
      map.set(`${row.branchId}:${key(row.code)}`, row);
      return map;
    }, new Map()),
    positions: positions.reduce((map, row) => {
      map.set(`${row.branchId}:${row.departmentId}:${key(row.code)}`, row);
      return map;
    }, new Map()),
    employees: new Map(employees.map((row) => [key(row.empCode), row])),
  };
}

function resolveReferences(record, { organizationId, organization, lookups }) {
  const errors = [];
  const post = record.postCode ? lookups.posts.get(key(record.postCode)) : null;
  if (!post) errors.push(error('postCode', 'REFERENCE_NOT_FOUND', `Post "${record.postCode}" was not found in this organisation.`));
  let branch = null;
  if (record.branchCode) {
    branch = lookups.branches.get(key(record.branchCode)) || lookups.branchNames.get(key(record.branchCode)) || null;
    if (!branch) errors.push(error('branchCode', 'REFERENCE_NOT_FOUND', `Branch "${record.branchCode}" was not found in this organisation.`));
  }
  let department = null;
  if (record.departmentCode) {
    department = branch ? lookups.departments.get(`${branch.id}:${key(record.departmentCode)}`) || null : null;
    if (!department) errors.push(error('departmentCode', 'REFERENCE_NOT_FOUND', `Department "${record.departmentCode}" was not found in the selected branch.`));
  }
  let position = null;
  if (record.positionCode) {
    position = branch && department ? lookups.positions.get(`${branch.id}:${department.id}:${key(record.positionCode)}`) || null : null;
    if (!position) errors.push(error('positionCode', 'REFERENCE_NOT_FOUND', `Position "${record.positionCode}" was not found in the selected branch and department.`));
  }
  if (organization?.accessControlMode === 'PERMISSIONS') {
    if (!record.branchCode || !record.departmentCode || !record.positionCode) {
      errors.push(error('branchCode', 'REQUIRED_FIELD_MISSING', 'Branch, department and position are required in permission mode.'));
    }
  }
  if (position?.postCadreId && post && position.postCadreId !== post.id) {
    errors.push(error('postCode', 'REFERENCE_CONFLICT', 'Position and Post Code refer to different cadres.'));
  }
  const resolved = { ...record, postCadreId: post?.id || null };
  // Only carry reference ids when the source column was mapped. An update file
  // must not wipe a branch/department/position the user did not mention.
  if (record.branchCode !== undefined) {
    resolved.branchId = branch?.id || null;
    resolved.branchCode = branch?.code || record.branchCode || null;
  }
  if (record.departmentCode !== undefined) resolved.departmentId = department?.id || null;
  if (record.positionCode !== undefined) resolved.positionId = position?.id || null;
  return { record: resolved, errors };
}

function findExisting(record, { lookups }) {
  return record.employeeCode ? lookups.employees.get(key(record.employeeCode)) || null : null;
}

function snapshot(record) {
  return {
    empCode: record.empCode, name: record.name, doj: record.doj, postCadreId: record.postCadreId,
    branchId: record.branchId, departmentId: record.departmentId, positionId: record.positionId,
    officeEmail: record.officeEmail, personalEmail: record.personalEmail,
  };
}

const EMPLOYEE_SOURCES = {
  name: 'fullName', dob: 'dateOfBirth', doj: 'joiningDate', doa: 'dateOfAppointment',
  postCadreId: 'postCadreId', branchId: 'branchId', branchCode: 'branchCode',
  departmentId: 'departmentId', positionId: 'positionId', employmentType: 'employmentType',
  gender: 'gender', educationalQualification: 'educationalQualification',
  educationVerified: 'educationVerified', officeEmail: 'officeEmail', personalEmail: 'personalEmail',
  panNumber: 'panNumber', aadhaarNumber: 'aadhaarNumber', uanNumber: 'uanNumber', pfNumber: 'pfNumber',
  bankName: 'bankName', bankAccountNumber: 'bankAccountNumber', bankIfsc: 'bankIfsc',
};

function employeeValues(record, partial = false) {
  const values = {
    name: record.fullName,
    dob: record.dateOfBirth || null,
    doj: record.joiningDate,
    doa: record.dateOfAppointment || null,
    postCadreId: record.postCadreId,
    branchId: record.branchId,
    branchCode: record.branchCode || null,
    departmentId: record.departmentId,
    positionId: record.positionId,
    employmentType: record.employmentType || 'REGULAR',
    gender: record.gender || null,
    educationalQualification: record.educationalQualification || null,
    educationVerified: Boolean(record.educationVerified),
    officeEmail: record.officeEmail || null,
    personalEmail: record.personalEmail || null,
    panNumber: record.panNumber || null,
    aadhaarNumber: record.aadhaarNumber || null,
    uanNumber: record.uanNumber || null,
    pfNumber: record.pfNumber || null,
    bankName: record.bankName || null,
    bankAccountNumber: record.bankAccountNumber || null,
    bankIfsc: record.bankIfsc || null,
  };
  if (!partial) return values;
  return Object.fromEntries(Object.entries(values).filter(([column]) => record[EMPLOYEE_SOURCES[column]] !== undefined));
}

async function syncAssignment(employee, record, ctx) {
  const { organizationId, actor, transaction } = ctx;
  const active = await EmployeeOrganizationAssignment.findOne({
    where: {
      organizationId, employeeId: employee.id, status: 'ACTIVE',
      [Op.or]: [{ effectiveTo: null }, { effectiveTo: { [Op.gte]: today() } }],
    },
    order: [['effectiveFrom', 'DESC']], transaction,
  });
  const currentBranchId = active?.branchId ?? employee.branchId;
  const branchChanged = record.branchId !== undefined && record.branchId !== currentBranchId;
  const target = {
    branchId: record.branchId === undefined ? currentBranchId : record.branchId,
    departmentId: record.departmentId !== undefined ? record.departmentId : (branchChanged ? null : (active?.departmentId ?? employee.departmentId)),
    positionId: record.positionId !== undefined ? record.positionId : (branchChanged ? null : (active?.positionId ?? employee.positionId)),
  };
  if (!target.branchId) return;
  const same = active
    && active.branchId === target.branchId
    && (active.departmentId ?? null) === (target.departmentId ?? null)
    && (active.positionId ?? null) === (target.positionId ?? null);
  if (same) return;
  if (active) await active.update({ effectiveTo: yesterday(), status: 'INACTIVE' }, { transaction });
  await createOrganizationAssignment({
    organizationId, actor, transaction,
    data: {
      employeeId: employee.id, branchId: target.branchId,
      departmentId: target.departmentId || null, positionId: target.positionId || null,
      effectiveFrom: today(),
    },
  });
}

async function commit(record, ctx) {
  const { organizationId, actor, existing, mode, transaction } = ctx;
  const values = employeeValues(record, Boolean(existing));
  if (!values.postCadreId) throw new ImportError('Post code could not be resolved.', 400, 'REFERENCE_NOT_FOUND');
  if (mode === 'INSERT' && existing) throw new ImportError(`Employee ${record.employeeCode} already exists.`, 409, 'DUPLICATE_RECORD');
  if (mode === 'UPDATE' && !existing) throw new ImportError(`Employee ${record.employeeCode} was not found.`, 404, 'RECORD_NOT_FOUND');
  if (!existing) {
    await assertCanAddEmployee(organizationId);
    const employee = await Employee.create({
      organizationId,
      empCode: record.employeeCode,
      branchCode: record.branchCode || null,
      ...values,
    }, { transaction });
    if (record.branchId) {
      await createOrganizationAssignment({
        organizationId, actor, transaction,
        data: {
          employeeId: employee.id, branchId: record.branchId,
          departmentId: record.departmentId || null, positionId: record.positionId || null,
          effectiveFrom: record.joiningDate,
        },
      });
    }
    return { operation: 'INSERT', targetId: employee.id, before: null, after: snapshot(employee), targetEntity: 'employee' };
  }
  const before = snapshot(existing);
  await existing.update(values, { transaction });
  await syncAssignment(existing, record, ctx);
  return { operation: 'UPDATE', targetId: existing.id, before, after: snapshot(existing), targetEntity: 'employee' };
}

module.exports = {
  moduleKey: 'employees', targetEntity: 'employee',
  naturalKey: (record) => record.employeeCode || null,
  loadLookups, resolveReferences, findExisting, commit,
};

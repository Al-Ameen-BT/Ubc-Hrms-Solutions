'use strict';

const { OrganizationBranch, OrganizationDepartment } = require('../../../models');
const { ImportError } = require('../errors');

const key = (value) => String(value == null ? '' : value).trim().toUpperCase();

async function loadLookups(organizationId) {
  const [branches, departments] = await Promise.all([
    OrganizationBranch.findAll({ where: { organizationId, status: 'ACTIVE' } }),
    OrganizationDepartment.findAll({ where: { organizationId, status: 'ACTIVE' } }),
  ]);
  return {
    branches: new Map(branches.map((row) => [key(row.code), row])),
    branchNames: new Map(branches.map((row) => [key(row.name), row])),
    departments: new Map(departments.map((row) => [`${row.branchId}:${key(row.code)}`, row])),
    departmentNames: new Set(departments.map((row) => `${row.branchId}:${key(row.name)}`)),
  };
}

function resolveReferences(record, { lookups }) {
  const branch = record.branchCode
    ? lookups.branches.get(key(record.branchCode)) || lookups.branchNames.get(key(record.branchCode)) || null
    : null;
  const errors = branch ? [] : [{ field: 'branchCode', code: 'REFERENCE_NOT_FOUND', message: `Branch "${record.branchCode}" was not found in this organisation.`, severity: 'error' }];
  return { record: { ...record, branchId: branch?.id || null }, errors };
}

function findExisting(record, { lookups }) {
  if (!record.branchId || !record.code) return null;
  return lookups.departments.get(`${record.branchId}:${key(record.code)}`) || null;
}

function snapshot(record) {
  return { branchId: record.branchId, code: record.code, name: record.name, displayOrder: record.displayOrder };
}

async function commit(record, ctx) {
  const { organizationId, existing, mode, transaction } = ctx;
  if (mode === 'INSERT' && existing) throw new ImportError(`Department ${record.code} already exists in this branch.`, 409, 'DUPLICATE_RECORD');
  if (mode === 'UPDATE' && !existing) throw new ImportError(`Department ${record.code} was not found in this branch.`, 404, 'RECORD_NOT_FOUND');
  const values = { name: record.name, displayOrder: record.displayOrder == null ? 0 : Number(record.displayOrder) };
  if (existing) {
    for (const column of ['name', 'displayOrder']) if (record[column] === undefined) delete values[column];
    const before = snapshot(existing);
    await existing.update(values, { transaction });
    return { operation: 'UPDATE', targetId: existing.id, before, after: snapshot(existing), targetEntity: 'organization_department' };
  }
  const created = await OrganizationDepartment.create({
    organizationId, branchId: record.branchId, code: key(record.code), ...values,
  }, { transaction });
  return { operation: 'INSERT', targetId: created.id, before: null, after: snapshot(created), targetEntity: 'organization_department' };
}

module.exports = {
  moduleKey: 'departments', targetEntity: 'organization_department',
  naturalKey: (record) => `${record.branchId || ''}:${record.code || ''}`,
  loadLookups, resolveReferences, findExisting, commit,
};

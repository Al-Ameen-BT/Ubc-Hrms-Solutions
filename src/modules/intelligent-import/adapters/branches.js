'use strict';

const { Op } = require('sequelize');
const { OrganizationBranch } = require('../../../models');
const { ImportError } = require('../errors');

const key = (value) => String(value == null ? '' : value).trim().toUpperCase();

async function loadLookups(organizationId) {
  const branches = await OrganizationBranch.findAll({ where: { organizationId } });
  return {
    branches: new Map(branches.map((row) => [key(row.code), row])),
    numbers: new Set(branches.filter((row) => row.number).map((row) => `${key(row.number)}:${row.id}`)),
  };
}

function resolveReferences(record) {
  return { record, errors: [] };
}

function findExisting(record, { lookups }) {
  return record.code ? lookups.branches.get(key(record.code)) || null : null;
}

function snapshot(record) {
  return { code: record.code, name: record.name, number: record.number, unitType: record.unitType, isHeadOffice: record.isHeadOffice };
}

async function commit(record, ctx) {
  const { organizationId, existing, mode, transaction } = ctx;
  if (mode === 'INSERT' && existing) throw new ImportError(`Branch ${record.code} already exists.`, 409, 'DUPLICATE_RECORD');
  if (mode === 'UPDATE' && !existing) throw new ImportError(`Branch ${record.code} was not found.`, 404, 'RECORD_NOT_FOUND');
  const isHeadOffice = Boolean(record.isHeadOffice) || record.unitType === 'HEAD_OFFICE';
  if (existing) {
    const existingHeadOffice = existing.unitType === 'HEAD_OFFICE' || Boolean(existing.isHeadOffice);
    const conversion = (record.unitType !== undefined && record.unitType !== (existingHeadOffice ? 'HEAD_OFFICE' : 'BRANCH'))
      || (record.isHeadOffice !== undefined && Boolean(record.isHeadOffice) !== existingHeadOffice);
    if (conversion) throw new ImportError('Unit conversion between branch and Head Office is not allowed.', 409, 'HEAD_OFFICE_INVARIANT');
  } else if (isHeadOffice) {
    const active = await OrganizationBranch.findOne({
      where: { organizationId, status: 'ACTIVE', [Op.or]: [{ unitType: 'HEAD_OFFICE' }, { isHeadOffice: true }] },
      transaction,
    });
    if (active) throw new ImportError('An active Head Office is already configured.', 409, 'HEAD_OFFICE_INVARIANT');
  }
  const values = {
    name: record.name,
    number: record.number || null,
    unitType: isHeadOffice ? 'HEAD_OFFICE' : 'BRANCH',
    isHeadOffice,
    displayOrder: record.displayOrder == null ? 0 : Number(record.displayOrder),
    address: record.address || null,
    phone: record.phone || null,
    email: record.email || null,
  };
  if (existing) {
    for (const column of ['name', 'number', 'displayOrder', 'address', 'phone', 'email']) {
      if (record[column] === undefined) delete values[column];
    }
    if (record.unitType === undefined && record.isHeadOffice === undefined) {
      delete values.unitType;
      delete values.isHeadOffice;
    }
  }
  if (existing) {
    const before = snapshot(existing);
    await existing.update(values, { transaction });
    return { operation: 'UPDATE', targetId: existing.id, before, after: snapshot(existing), targetEntity: 'organization_branch' };
  }
  const created = await OrganizationBranch.create({ organizationId, code: key(record.code), ...values }, { transaction });
  return { operation: 'INSERT', targetId: created.id, before: null, after: snapshot(created), targetEntity: 'organization_branch' };
}

module.exports = {
  moduleKey: 'branches', targetEntity: 'organization_branch',
  naturalKey: (record) => record.code || null,
  loadLookups, resolveReferences, findExisting, commit,
};

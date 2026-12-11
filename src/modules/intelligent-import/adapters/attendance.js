'use strict';

const { Op } = require('sequelize');
const { Employee, EmployeeAttendance } = require('../../../models');
const { ImportError } = require('../errors');

const key = (value) => String(value == null ? '' : value).trim().toUpperCase();

function period(value) {
  const number = Number(value);
  return Number.isInteger(number) ? number : null;
}

function addPeriod(set, year, month) {
  const y = period(year), m = period(month);
  if (y != null && m != null) set.set(`${y}:${m}`, { year: y, month: m });
}

function filePeriods({ rows, mappings, records } = {}) {
  const set = new Map();
  if (records) {
    for (const record of records) {
      const data = record.normalizedData || record;
      addPeriod(set, data.year, data.month);
    }
    return [...set.values()];
  }
  const sourceOf = (destination) => mappings?.find((mapping) => mapping.destination === destination)?.source;
  const year = sourceOf('year'), month = sourceOf('month');
  for (const row of rows || []) addPeriod(set, row?.[year], row?.[month]);
  return [...set.values()];
}

async function loadLookups(organizationId, options = {}) {
  const periods = filePeriods(options);
  const [employees, attendance] = await Promise.all([
    Employee.findAll({ where: { organizationId }, attributes: ['id', 'empCode'] }),
    periods.length
      ? EmployeeAttendance.findAll({
        where: { [Op.or]: periods.map(({ year, month }) => ({ year, month })) },
        include: [{ model: Employee, where: { organizationId }, attributes: ['id', 'empCode'], required: true }],
      })
      : [],
  ]);
  return {
    employees: new Map(employees.map((row) => [key(row.empCode), row])),
    attendance: new Map(attendance.map((row) => [`${row.employeeId}:${row.year}:${row.month}`, row])),
  };
}

function resolveReferences(record, { lookups }) {
  const employee = record.employeeCode ? lookups.employees.get(key(record.employeeCode)) : null;
  const errors = employee ? [] : [{ field: 'employeeCode', code: 'REFERENCE_NOT_FOUND', message: `Employee "${record.employeeCode}" was not found in this organisation.`, severity: 'error' }];
  return { record: { ...record, employeeId: employee?.id || null }, errors };
}

function findExisting(record, { lookups }) {
  if (!record.employeeId || record.year == null || record.month == null) return null;
  return lookups.attendance.get(`${record.employeeId}:${record.year}:${record.month}`) || null;
}

function snapshot(record) {
  return { employeeId: record.employeeId, year: record.year, month: record.month, lopDays: record.lopDays, remarks: record.remarks };
}

async function commit(record, ctx) {
  const { actor, existing, mode, transaction } = ctx;
  if (mode === 'INSERT' && existing) throw new ImportError('Attendance for this employee and month already exists.', 409, 'DUPLICATE_RECORD');
  if (mode === 'UPDATE' && !existing) throw new ImportError('Attendance for this employee and month was not found.', 404, 'RECORD_NOT_FOUND');
  const values = { lopDays: record.lopDays, remarks: record.remarks || null, markedBy: actor.id };
  if (existing) {
    for (const column of ['lopDays', 'remarks']) if (record[column] === undefined) delete values[column];
    const before = snapshot(existing);
    await existing.update(values, { transaction });
    return { operation: 'UPDATE', targetId: existing.id, before, after: snapshot(existing), targetEntity: 'employee_attendance' };
  }
  const created = await EmployeeAttendance.create({
    employeeId: record.employeeId, year: record.year, month: record.month, ...values,
  }, { transaction });
  return { operation: 'INSERT', targetId: created.id, before: null, after: snapshot(created), targetEntity: 'employee_attendance' };
}

module.exports = {
  moduleKey: 'attendance', targetEntity: 'employee_attendance',
  naturalKey: (record) => `${record.employeeId || ''}:${record.year || ''}:${record.month || ''}`,
  loadLookups, resolveReferences, findExisting, commit,
};

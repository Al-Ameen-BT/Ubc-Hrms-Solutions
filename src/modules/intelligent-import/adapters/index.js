'use strict';

const employees = require('./employees');
const departments = require('./departments');
const branches = require('./branches');
const attendance = require('./attendance');

const ADAPTERS = {
  [employees.moduleKey]: employees,
  [departments.moduleKey]: departments,
  [branches.moduleKey]: branches,
  [attendance.moduleKey]: attendance,
};

function getAdapter(moduleKey) {
  return ADAPTERS[moduleKey] || null;
}

module.exports = { getAdapter, ADAPTERS };

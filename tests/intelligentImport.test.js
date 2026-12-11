'use strict';

process.env.DB_DIALECT = 'sqlite';
process.env.DB_STORAGE = ':memory:';
process.env.JWT_SECRET = 'intelligent-import-test-secret';
process.env.IMPORT_STORAGE_DIR = '/tmp/opencode/ucb-import-tests';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const Excel = require('exceljs');
const {
  sequelize, Organization, OrganizationBranch, OrganizationDepartment,
  OrganizationPosition, PostCadre, Employee, EmployeeAttendance, User,
  EmployeeOrganizationAssignment, OrganizationRole, OrganizationRolePermission,
} = require('../src/models');
const { grantImportPermissions } = require('../src/modules/intelligent-import/bootstrap');
const { parseFile } = require('../src/modules/intelligent-import/parser');
const { profileColumns } = require('../src/modules/intelligent-import/profiler');
const { suggestMappings, validateMappings, sourceSignature } = require('../src/modules/intelligent-import/mapping');
const { getSchema, listSchemas } = require('../src/modules/intelligent-import/schemas');
const transformValue = require('../src/modules/intelligent-import/transform');
const jobs = require('../src/modules/intelligent-import/jobs');
const runner = require('../src/modules/intelligent-import/runner');
const { getAdapter } = require('../src/modules/intelligent-import/adapters');

let organization;
let actor;
let branch, department, position, post;

function csv(text) {
  return Buffer.from(text, 'utf8');
}

async function xlsxBuffer(rows) {
  const book = new Excel.Workbook();
  const sheet = book.addWorksheet('Sheet1');
  rows.forEach((row) => sheet.addRow(row));
  return Buffer.from(await book.xlsx.writeBuffer());
}

async function waitFor(check, timeout = 5000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('Timed out waiting for condition');
}

before(async () => {
  await sequelize.sync({ force: true });
  organization = await Organization.create({ code: 'IMP', name: 'Import Bank' });
  branch = await OrganizationBranch.create({
    organizationId: organization.id, code: 'HO', number: '001', name: 'Head Office',
    unitType: 'HEAD_OFFICE', isHeadOffice: true,
  });
  department = await OrganizationDepartment.create({
    organizationId: organization.id, branchId: branch.id, code: 'OPS', name: 'Operations',
  });
  post = await PostCadre.create({ organizationId: organization.id, code: 'CLERK', name: 'Clerk' });
  position = await OrganizationPosition.create({
    organizationId: organization.id, branchId: branch.id, departmentId: department.id,
    code: 'CLK1', name: 'Clerk 1', postCadreId: post.id, capacity: 100,
  });
  actor = await User.create({
    organizationId: organization.id, email: 'admin@import.invalid', name: 'Import Admin',
    role: 'ORG_ADMIN', passwordHash: 'hash', mfaSecret: 'secret',
  });
});

after(async () => {
  await sequelize.close();
});

test('schema registry exposes employee aliases and rejects unknown modules', () => {
  const schema = getSchema('employees');
  assert.ok(schema.fields.find((field) => field.key === 'employeeCode').aliases.includes('emp id'));
  assert.ok(schema.fields.find((field) => field.key === 'fullName').aliases.includes('staff name'));
  assert.ok(schema.fields.find((field) => field.key === 'joiningDate').aliases.includes('doj'));
  assert.equal(getSchema('unknown'), null);
  assert.equal(listSchemas().length, 4);
});

test('parser reads csv and xlsx, rejects legacy xls and keeps formulas unevaluated', async () => {
  const parsed = await parseFile(csv('Emp ID,Staff Name\nEMP001,Alice\n'), { filename: 'a.csv' });
  assert.equal(parsed.format, 'csv');
  assert.deepEqual(parsed.sheets[0].headers, ['Emp ID', 'Staff Name']);
  assert.equal(parsed.sheets[0].rows[0]['Emp ID'], 'EMP001');
  assert.equal(parsed.sheets[0].rows[0].__row, 2);

  const book = new Excel.Workbook();
  const sheet = book.addWorksheet('Data');
  sheet.addRow([]);
  sheet.addRow(['Emp ID', 'Name']);
  sheet.addRow(['EMP002', { formula: '1+1', result: 2 }]);
  const buffer = Buffer.from(await book.xlsx.writeBuffer());
  const xlsx = await parseFile(buffer, { filename: 'a.xlsx', headerRow: 2 });
  assert.equal(xlsx.format, 'xlsx');
  assert.equal(xlsx.sheets[0].headerRow, 2);
  assert.equal(xlsx.sheets[0].rows[0].Name, 2);

  const xls = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0]);
  await assert.rejects(() => parseFile(xls, { filename: 'a.xls' }), (error) => error.code === 'IMPORT_FORMAT_UNSUPPORTED');
});

test('profiler detects identifiers, dates and phone numbers', () => {
  const columns = profileColumns(['Code', 'DOJ', 'Phone', 'Amount'], [
    { Code: 'EMP001', DOJ: '2022-05-12', Phone: '9876543210', Amount: '12.50' },
    { Code: 'EMP002', DOJ: '2022-05-13', Phone: '9876543211', Amount: '13.25' },
  ]);
  assert.equal(columns[0].detectedType, 'string');
  assert.equal(columns[1].detectedType, 'date');
  assert.equal(columns[2].detectedType, 'phone');
  assert.equal(columns[3].detectedType, 'decimal');
});

test('mapping suggests aliases, resolves conflicts and reports missing required fields', () => {
  const schema = getSchema('employees');
  const columns = profileColumns(
    ['Emp ID', 'Staff Name', 'DOJ', 'Post Code', 'Notes'],
    [{ 'Emp ID': 'E1', 'Staff Name': 'A', DOJ: '2022-01-01', 'Post Code': 'CLERK', Notes: 'x' }],
  );
  const result = suggestMappings(columns, schema);
  const bySource = Object.fromEntries(result.mappings.map((mapping) => [mapping.source, mapping.destination]));
  assert.equal(bySource['Emp ID'], 'employeeCode');
  assert.equal(bySource['Staff Name'], 'fullName');
  assert.equal(bySource.DOJ, 'joiningDate');
  assert.equal(bySource['Post Code'], 'postCode');
  assert.equal(bySource.Notes, undefined);
  assert.deepEqual(validateMappings(result.mappings, schema), []);

  const conflict = suggestMappings(profileColumns(['Emp ID', 'Employee Code'], [{ 'Emp ID': 'E1', 'Employee Code': 'E2' }]), schema);
  assert.equal(conflict.mappings.filter((mapping) => mapping.destination === 'employeeCode').length, 1);
  assert.equal(new Set(conflict.mappings.map((mapping) => mapping.destination)).size, conflict.mappings.length);

  const missing = validateMappings([{ source: 'Emp ID', destination: 'employeeCode' }], schema);
  assert.ok(missing.some((error) => error.field === 'fullName'));
  assert.equal(sourceSignature(['B', 'A']), sourceSignature(['a', ' b ']));
});

test('ambiguous dates are rejected unless a source format is chosen', () => {
  const field = { key: 'joiningDate', label: 'Date of Joining', type: 'date' };
  const ambiguous = transformValue('05/06/2022', field, {});
  assert.equal(ambiguous.errors[0].code, 'AMBIGUOUS_DATE');
  const resolved = transformValue('05/06/2022', field, { dateFormat: 'DD/MM/YYYY' });
  assert.equal(resolved.errors.length, 0);
  assert.equal(resolved.value, '2022-06-05');
  const dash = transformValue('05-06-2022', field, {});
  assert.equal(dash.errors[0].code, 'AMBIGUOUS_DATE');
  assert.equal(transformValue('05-06-2022', field, { dateFormat: 'DD-MM-YYYY' }).value, '2022-06-05');
});

async function employeeJob(mode = 'UPSERT', rows = null) {
  const job = await jobs.createJob(actor, { moduleKey: 'employees', importMode: mode });
  const data = rows || [
    'Emp ID,Staff Name,DOJ,Post Code,Branch Code,Department Code,Position Code',
    'EMP001,Alice,2022-05-12,CLERK,HO,OPS,CLK1',
    'EMP002,Bob,2022-06-01,CLERK,HO,OPS,CLK1',
  ].join('\n');
  await jobs.uploadFile(actor, job.jobUid, csv(data), { filename: 'employees.csv' });
  const suggestion = await jobs.suggestForJob(actor, job.jobUid);
  await jobs.saveMapping(actor, job.jobUid, { mappings: suggestion.mappings });
  return jobs.validateJob(actor, job.jobUid);
}

test('employee import validates, stages and commits records with ledger and audit rows', async () => {
  const job = await employeeJob();
  assert.equal(job.status, 'READY_TO_IMPORT');
  assert.equal(job.validRows, 2);
  const summary = await jobs.executeJob(job, actor, { organization });
  assert.equal(summary.inserted, 2);
  assert.equal(await Employee.count({ where: { organizationId: organization.id } }), 2);
  const reloaded = await jobs.getJob(actor, job.jobUid);
  assert.equal(reloaded.status, 'COMPLETED');
  const report = await jobs.getReport(actor, job.jobUid);
  assert.equal(report.ledger.length, 2);
  assert.equal(report.summary.inserted, 2);
});

test('strict policy blocks execution while rejected rows exist', async () => {
  const job = await employeeJob('INSERT', [
    'Emp ID,Staff Name,DOJ,Post Code',
    'EMP003,Carol,2022-07-01,CLERK',
    'EMP003,Duplicate,2022-07-02,CLERK',
  ].join('\n'));
  assert.equal(job.status, 'REVIEW_REQUIRED');
  await assert.rejects(() => jobs.executeJob(job, actor, { validationPolicy: 'strict', organization }), (error) => error.code === 'IMPORT_HAS_REJECTED_ROWS');
});

test('department and branch imports commit inside the tenant', async () => {
  const branchJob = await jobs.createJob(actor, { moduleKey: 'branches', importMode: 'UPSERT' });
  await jobs.uploadFile(actor, branchJob.jobUid, csv('Branch Code,Branch Name,Branch Number\nBR01,City Branch,010\n'), { filename: 'branches.csv' });
  const branchSuggestion = await jobs.suggestForJob(actor, branchJob.jobUid);
  await jobs.saveMapping(actor, branchJob.jobUid, { mappings: branchSuggestion.mappings });
  const validatedBranch = await jobs.validateJob(actor, branchJob.jobUid);
  await jobs.executeJob(validatedBranch, actor, { organization });
  assert.ok(await OrganizationBranch.findOne({ where: { organizationId: organization.id, code: 'BR01' } }));

  const departmentJob = await jobs.createJob(actor, { moduleKey: 'departments', importMode: 'UPSERT' });
  await jobs.uploadFile(actor, departmentJob.jobUid, csv('Branch Code,Department Code,Department Name\nBR01,HR,Human Resources\n'), { filename: 'departments.csv' });
  const departmentSuggestion = await jobs.suggestForJob(actor, departmentJob.jobUid);
  await jobs.saveMapping(actor, departmentJob.jobUid, { mappings: departmentSuggestion.mappings });
  const validatedDepartment = await jobs.validateJob(actor, departmentJob.jobUid);
  await jobs.executeJob(validatedDepartment, actor, { organization });
  assert.ok(await OrganizationDepartment.findOne({ where: { organizationId: organization.id, code: 'HR' } }));
});

test('attendance adapter resolves the employee and commits monthly LOP', async () => {
  const job = await jobs.createJob(actor, { moduleKey: 'attendance', importMode: 'INSERT' });
  await jobs.uploadFile(actor, job.jobUid, csv('Emp ID,Year,Month,LOP Days\nEMP001,2026,1,2.5\n'), { filename: 'attendance.csv' });
  const suggestion = await jobs.suggestForJob(actor, job.jobUid);
  await jobs.saveMapping(actor, job.jobUid, { mappings: suggestion.mappings });
  const validated = await jobs.validateJob(actor, job.jobUid);
  await jobs.executeJob(validated, actor, { organization });
  const attendance = await EmployeeAttendance.findOne({ where: { year: 2026, month: 1 } });
  assert.ok(attendance);
  assert.equal(Number(attendance.lopDays), 2.5);
});

test('cross-tenant access returns not found and profiles can be reused', async () => {
  const other = await Organization.create({ code: 'OTH', name: 'Other Bank' });
  const outsider = await User.create({
    organizationId: other.id, email: 'outsider@import.invalid', name: 'Outsider',
    role: 'ORG_ADMIN', passwordHash: 'hash', mfaSecret: 'secret',
  });
  const job = await employeeJob('UPSERT', 'Emp ID,Staff Name,DOJ,Post Code\nEMP010,Dan,2022-08-01,CLERK\n');
  await assert.rejects(() => jobs.getJob(outsider, job.jobUid), (error) => error.code === 'IMPORT_JOB_NOT_FOUND');
  await assert.rejects(() => jobs.getJob(outsider, job.jobUid, other.id), (error) => error.code === 'IMPORT_JOB_NOT_FOUND');

  const profile = await jobs.saveProfile(actor, {
    moduleKey: 'employees', profileName: 'Employee CSV',
    sourceHeaders: ['Emp ID', 'Staff Name', 'DOJ', 'Post Code'],
    mappingConfig: { mappings: job.mappingConfig.mappings },
  });
  const profiles = await jobs.listProfiles(actor, { moduleKey: 'employees' });
  assert.ok(profiles.some((entry) => entry.id === profile.id));

  const second = await jobs.createJob(actor, { moduleKey: 'employees', importMode: 'UPSERT' });
  await jobs.uploadFile(actor, second.jobUid, csv('Emp ID,Staff Name,DOJ,Post Code\nEMP011,Eve,2022-09-01,CLERK\n'), { filename: 'employees.csv' });
  const saved = await jobs.saveMapping(actor, second.jobUid, { profileId: profile.id });
  assert.equal(saved.mappingConfig.mappings.length, job.mappingConfig.mappings.length);
});

test('module adapters are registered for every schema', () => {
  for (const schema of listSchemas()) assert.ok(getAdapter(schema.moduleKey), schema.moduleKey);
});

test('employee schema has no unsupported mobile field and mappings reject duplicate sources', () => {
  const schema = getSchema('employees');
  assert.equal(schema.fields.find((field) => field.key === 'mobileNumber'), undefined);
  const errors = validateMappings([
    { source: 'Emp ID', destination: 'employeeCode' },
    { source: 'Emp ID', destination: 'fullName' },
  ], schema);
  assert.ok(errors.some((error) => error.reason === 'Source column is mapped more than once.'));
});

test('invalid slash calendar dates are rejected instead of becoming empty', () => {
  const field = { key: 'joiningDate', label: 'Date of Joining', type: 'date' };
  for (const text of ['31/02/2022', '02/30/2022']) {
    const result = transformValue(text, field, {});
    assert.equal(result.errors[0].code, 'INVALID_DATE');
    assert.match(result.errors[0].message, /not a real calendar date/);
  }
});

test('employee update preserves fields that were not in the file', async () => {
  const employee = await Employee.create({
    organizationId: organization.id, empCode: 'EMP100', name: 'Old Name', doj: '2020-01-01',
    postCadreId: post.id, branchId: branch.id, branchCode: 'HO',
    departmentId: department.id, positionId: position.id,
    officeEmail: 'old@import.invalid', panNumber: 'ABCDE1234F',
  });
  const job = await employeeJob('UPDATE', [
    'Emp ID,Staff Name,DOJ,Post Code',
    'EMP100,New Name,2020-01-01,CLERK',
  ].join('\n'));
  await jobs.executeJob(job, actor, { organization });
  const reloaded = await Employee.findByPk(employee.id);
  assert.equal(reloaded.name, 'New Name');
  assert.equal(reloaded.officeEmail, 'old@import.invalid');
  assert.equal(reloaded.panNumber, 'ABCDE1234F');
  assert.equal(reloaded.branchId, branch.id);
  await assert.rejects(() => jobs.saveMapping(actor, job.jobUid, { mappings: job.mappingConfig.mappings }), (error) => error.code === 'IMPORT_JOB_LOCKED');
  await assert.rejects(() => jobs.reprofile(actor, job.jobUid, {}), (error) => error.code === 'IMPORT_JOB_LOCKED');
});

test('employee branch change updates branch code and replaces the active assignment', async () => {
  const other = await OrganizationBranch.create({
    organizationId: organization.id, code: 'BR02', name: 'Second Branch', unitType: 'BRANCH',
  });
  const employee = await Employee.create({
    organizationId: organization.id, empCode: 'EMP101', name: 'Moved', doj: '2020-01-01',
    postCadreId: post.id, branchId: branch.id, branchCode: 'HO',
    departmentId: department.id, positionId: position.id,
  });
  const oldAssignment = await EmployeeOrganizationAssignment.create({
    organizationId: organization.id, employeeId: employee.id, branchId: branch.id,
    departmentId: department.id, positionId: position.id, effectiveFrom: '2020-01-01', assignedBy: actor.id,
  });
  const job = await employeeJob('UPDATE', [
    'Emp ID,Staff Name,DOJ,Post Code,Branch Code',
    'EMP101,Moved,2020-01-01,CLERK,BR02',
  ].join('\n'));
  await jobs.executeJob(job, actor, { organization });
  const reloaded = await Employee.findByPk(employee.id);
  assert.equal(reloaded.branchId, other.id);
  assert.equal(reloaded.branchCode, 'BR02');
  const closed = await EmployeeOrganizationAssignment.findByPk(oldAssignment.id);
  assert.equal(closed.status, 'INACTIVE');
  const active = await EmployeeOrganizationAssignment.findOne({ where: { employeeId: employee.id, status: 'ACTIVE' } });
  assert.equal(active.branchId, other.id);
});

test('cancel refuses while an import is running', async () => {
  const job = await jobs.createJob(actor, { moduleKey: 'employees', importMode: 'UPSERT' });
  await job.update({ status: 'IMPORTING' });
  let release;
  const blocker = new Promise((resolve) => { release = resolve; });
  assert.equal(runner.enqueue(`${job.jobUid}:execute`, () => blocker), true);
  try {
    await assert.rejects(
      () => jobs.cancelJob(actor, job.jobUid),
      (error) => error.code === 'IMPORT_RUNNING_CANNOT_CANCEL',
    );
  } finally {
    release();
  }
});

test('staged rows cannot be edited after the job is running or finished', async () => {
  const job = await employeeJob('INSERT', [
    'Emp ID,Staff Name,DOJ,Post Code',
    'EMP410,Locked,2022-01-01,CLERK',
  ].join('\n'));
  await jobs.executeJob(job, actor, { organization });
  const preview = await jobs.getPreview(actor, job.jobUid);
  await assert.rejects(
    () => jobs.editStagedRecord(actor, job.jobUid, preview.records[0].id, { normalizedData: { fullName: 'Changed' } }),
    (error) => error.code === 'IMPORT_JOB_LOCKED',
  );
});

test('upload and reprofile refuse while validation runs or after cancellation', async () => {
  const job = await jobs.createJob(actor, { moduleKey: 'employees', importMode: 'UPSERT' });
  await jobs.uploadFile(actor, job.jobUid, csv('Emp ID,Staff Name,DOJ,Post Code\nEMP420,Before,2022-01-01,CLERK\n'), { filename: 'a.csv' });
  for (const status of ['VALIDATING', 'CANCELLED']) {
    await job.update({ status });
    await assert.rejects(
      () => jobs.uploadFile(actor, job.jobUid, csv('Emp ID,Staff Name,DOJ,Post Code\nEMP421,After,2022-01-01,CLERK\n'), { filename: 'b.csv' }),
      (error) => error.code === 'IMPORT_JOB_LOCKED',
      status,
    );
    await assert.rejects(() => jobs.reprofile(actor, job.jobUid, {}), (error) => error.code === 'IMPORT_JOB_LOCKED', status);
  }
});

test('a job left validating or importing by a restart can be cancelled', async () => {
  for (const status of ['VALIDATING', 'IMPORTING']) {
    const job = await jobs.createJob(actor, { moduleKey: 'employees', importMode: 'UPSERT' });
    await job.update({ status });
    const cancelled = await jobs.cancelJob(actor, job.jobUid);
    assert.equal(cancelled.status, 'CANCELLED', status);
  }
});

test('a job left importing by a restart resumes execution', async () => {
  const job = await employeeJob('INSERT', [
    'Emp ID,Staff Name,DOJ,Post Code',
    'EMP430,Resumed,2022-01-01,CLERK',
  ].join('\n'));
  await job.update({ status: 'IMPORTING' });
  const started = await jobs.startExecution(actor, job.jobUid, { organization });
  assert.equal(started.status, 'READY_TO_IMPORT');
  await waitFor(async () => {
    const reloaded = await jobs.getJob(actor, job.jobUid);
    return ['COMPLETED', 'COMPLETED_WITH_ERRORS'].includes(reloaded.status);
  });
  assert.ok(await Employee.findOne({ where: { empCode: 'EMP430' } }));
});

test('employee import enforces position capacity', async () => {
  const capacityOne = await OrganizationPosition.create({
    organizationId: organization.id, branchId: branch.id, departmentId: department.id,
    code: 'CLK2', name: 'Clerk 2', postCadreId: post.id, capacity: 1,
  });
  const job = await employeeJob('INSERT', [
    'Emp ID,Staff Name,DOJ,Post Code,Branch Code,Department Code,Position Code',
    'EMP500,Capacity One,2022-01-01,CLERK,HO,OPS,CLK2',
    'EMP501,Capacity Two,2022-01-01,CLERK,HO,OPS,CLK2',
  ].join('\n'));
  const summary = await jobs.executeJob(job, actor, { organization });
  assert.equal(summary.inserted, 1);
  assert.equal(summary.failed, 1);
  assert.ok(await Employee.findOne({ where: { empCode: 'EMP500' } }));
  assert.equal(await Employee.findOne({ where: { empCode: 'EMP501' } }), null);
  assert.ok(capacityOne);
});

test('branch import refuses a second Head Office and unit conversion', async () => {
  const createJob = await jobs.createJob(actor, { moduleKey: 'branches', importMode: 'UPSERT' });
  await jobs.uploadFile(actor, createJob.jobUid, csv('Branch Code,Branch Name,Branch Number,Unit Type\nBR50,Second Head Office,050,HEAD_OFFICE\n'), { filename: 'branches.csv' });
  const createSuggestion = await jobs.suggestForJob(actor, createJob.jobUid);
  await jobs.saveMapping(actor, createJob.jobUid, { mappings: createSuggestion.mappings });
  const created = await jobs.executeJob(await jobs.validateJob(actor, createJob.jobUid), actor, { organization });
  assert.equal(created.failed, 1);
  assert.equal(await OrganizationBranch.findOne({ where: { organizationId: organization.id, code: 'BR50' } }), null);

  const normal = await OrganizationBranch.create({
    organizationId: organization.id, code: 'BR51', name: 'Normal Branch', number: '051', unitType: 'BRANCH',
  });
  const updateJob = await jobs.createJob(actor, { moduleKey: 'branches', importMode: 'UPDATE' });
  await jobs.uploadFile(actor, updateJob.jobUid, csv('Branch Code,Branch Name,Branch Number,Unit Type\nBR51,Promoted,051,HEAD_OFFICE\n'), { filename: 'branches.csv' });
  const updateSuggestion = await jobs.suggestForJob(actor, updateJob.jobUid);
  await jobs.saveMapping(actor, updateJob.jobUid, { mappings: updateSuggestion.mappings });
  const updated = await jobs.executeJob(await jobs.validateJob(actor, updateJob.jobUid), actor, { organization });
  assert.equal(updated.failed, 1);
  const reloaded = await OrganizationBranch.findByPk(normal.id);
  assert.equal(reloaded.unitType, 'BRANCH');
  assert.equal(Boolean(reloaded.isHeadOffice), false);
});

test('attendance lookups load only the periods present in the file', async () => {
  const employee = await Employee.create({
    organizationId: organization.id, empCode: 'EMP600', name: 'Lookup Bounds', doj: '2022-01-01', postCadreId: post.id,
  });
  await EmployeeAttendance.create({ employeeId: employee.id, year: 2024, month: 12, lopDays: 1, markedBy: actor.id });
  await EmployeeAttendance.create({ employeeId: employee.id, year: 2026, month: 2, lopDays: 1, markedBy: actor.id });
  const lookups = await getAdapter('attendance').loadLookups(organization.id, {
    rows: [{ Year: '2026', Month: '2' }],
    mappings: [{ source: 'Year', destination: 'year' }, { source: 'Month', destination: 'month' }],
  });
  assert.ok(lookups.attendance.has(`${employee.id}:2026:2`));
  assert.equal(lookups.attendance.has(`${employee.id}:2024:12`), false);
});

test('branch references resolve by name as well as code', async () => {
  const employeeJobResult = await employeeJob('INSERT', [
    'Emp ID,Staff Name,DOJ,Post Code,Branch Code,Department Code,Position Code',
    'EMP700,By Name,2022-01-01,CLERK,Head Office,OPS,CLK1',
  ].join('\n'));
  await jobs.executeJob(employeeJobResult, actor, { organization });
  const employee = await Employee.findOne({ where: { empCode: 'EMP700' } });
  assert.equal(employee.branchId, branch.id);

  const departmentJob = await jobs.createJob(actor, { moduleKey: 'departments', importMode: 'UPSERT' });
  await jobs.uploadFile(actor, departmentJob.jobUid, csv('Branch Code,Department Code,Department Name\nHead Office,SALES,Sales\n'), { filename: 'departments.csv' });
  const suggestion = await jobs.suggestForJob(actor, departmentJob.jobUid);
  await jobs.saveMapping(actor, departmentJob.jobUid, { mappings: suggestion.mappings });
  await jobs.executeJob(await jobs.validateJob(actor, departmentJob.jobUid), actor, { organization });
  const department = await OrganizationDepartment.findOne({ where: { organizationId: organization.id, code: 'SALES' } });
  assert.equal(department.branchId, branch.id);
});

test('editing a staged row re-runs enum validation', async () => {
  const job = await employeeJob('INSERT', [
    'Emp ID,Staff Name,DOJ,Post Code,Gender',
    'EMP200,Edit Me,2022-01-01,CLERK,MALE',
  ].join('\n'));
  const preview = await jobs.getPreview(actor, job.jobUid);
  const record = preview.records.find((entry) => entry.status === 'VALID');
  const edited = await jobs.editStagedRecord(actor, job.jobUid, record.id, { normalizedData: { gender: 'BANANA' } });
  assert.equal(edited.recordStatus, 'REJECTED');
  assert.ok(edited.validationSummary.errors.includes('INVALID_ENUM'));
});

test('failed partial imports resume from the remaining valid rows', async () => {
  const job = await employeeJob('INSERT', [
    'Emp ID,Staff Name,DOJ,Post Code',
    'EMP300,First,2022-01-01,CLERK',
    'EMP301,Second,2022-01-01,CLERK',
  ].join('\n'));
  const first = await require('../src/models').ImportStagingRecord.findOne({
    where: { importJobId: job.id, sourceRowNumber: 2 },
  });
  await first.update({ recordStatus: 'COMMITTED', operationType: 'INSERT' });
  await Employee.create({
    organizationId: organization.id, empCode: 'EMP300', name: 'First', doj: '2022-01-01',
    postCadreId: post.id, branchId: branch.id, branchCode: 'HO',
  });
  await job.update({ status: 'FAILED', processedRows: 1, insertedRows: 1, errorMessage: 'database dropped' });
  const summary = await jobs.executeJob(job, actor, { organization });
  assert.equal(summary.failed || 0, 0);
  assert.ok(await Employee.findOne({ where: { empCode: 'EMP301' } }));
  assert.equal((await jobs.getJob(actor, job.jobUid)).status, 'COMPLETED');
});

test('report labels errors with the sheet row, not the staging id', async () => {
  const job = await employeeJob('INSERT', [
    'Emp ID,Staff Name,DOJ,Post Code',
    'EMP400,One,2022-01-01,CLERK',
    'EMP400,Two,2022-01-01,CLERK',
  ].join('\n'));
  const report = await jobs.getReport(actor, job.jobUid);
  assert.equal(report.truncated.errors, false);
  assert.ok(report.errors.length > 0);
  assert.equal(report.errors[0].row, 3);
  assert.notEqual(report.errors[0].row, report.errors[0].stagingRecordId);
});

test('permission-mode organisations receive the import permissions on rollout', async () => {
  const permissionOrg = await Organization.create({ code: 'PMD', name: 'Permission Bank', accessControlMode: 'PERMISSIONS' });
  const orgAdmin = await OrganizationRole.create({
    organizationId: permissionOrg.id, code: 'ORGANISATION_ADMIN', name: 'Organisation Admin',
    templateCode: 'ORGANISATION_ADMIN', isProtected: true,
  });
  const hrAdmin = await OrganizationRole.create({
    organizationId: permissionOrg.id, code: 'HR_ADMIN', name: 'HR Admin',
    templateCode: 'HR_ADMIN', isProtected: true,
  });
  const first = await grantImportPermissions({ organizationId: permissionOrg.id });
  assert.ok(first.added >= 8);
  const codes = await OrganizationRolePermission.findAll({ where: { organizationId: permissionOrg.id } });
  for (const role of [orgAdmin, hrAdmin]) {
    for (const code of ['imports.view', 'imports.create', 'imports.execute', 'imports.profiles']) {
      assert.ok(codes.some((row) => row.roleId === role.id && row.permissionCode === code), `${role.code} ${code}`);
    }
  }
  assert.equal((await grantImportPermissions({ organizationId: permissionOrg.id })).added, 0);
});

test('router is mounted at /api/v1/imports and lists schemas for a tenant admin', async () => {
  const express = require('express');
  const { signToken } = require('../src/services/authService');
  const app = express();
  app.use(express.json());
  app.use('/api/v1', require('../src/routes'));
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  try {
    const base = `http://127.0.0.1:${server.address().port}/api/v1/imports`;
    const token = signToken(await User.findByPk(actor.id));
    const response = await fetch(`${base}/schemas`, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.data.modules.length, 4);
    const anonymous = await fetch(`${base}/schemas`);
    assert.equal(anonymous.status, 401);
    const superAdmin = await User.create({
      email: 'super@import.invalid', name: 'Super Admin', role: 'SUPER_ADMIN',
      passwordHash: 'hash', mfaSecret: 'secret',
    });
    const superResponse = await fetch(`${base}/schemas`, { headers: { authorization: `Bearer ${signToken(superAdmin)}` } });
    assert.equal(superResponse.status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

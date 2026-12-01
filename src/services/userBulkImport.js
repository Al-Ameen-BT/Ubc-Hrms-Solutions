'use strict';

const crypto = require('node:crypto');
const Excel = require('exceljs');
const { Op } = require('sequelize');
const { sequelize, Organization, Employee, User, OrganizationRole, AuditLog } = require('../models');
const { hashPassword, generateTempPassword } = require('./authService');
const { assertCanAddUser } = require('./license');
const { loadWorkbook } = require('./importWorkbooks');
const { signPreview, verifyPreview } = require('./importPreview');
const {
  UserAdminError,
  normEmail,
  createAccountInTransaction,
  deliverTempPasswordEmail,
} = require('./userAdmin');

const PREVIEW_PURPOSE = 'org-users-bulk-import';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function todayIst() {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function cellText(cell) {
  const value = cell?.value;
  if (value == null) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    if (value.text != null) return String(value.text).trim();
    if (value.richText) return value.richText.map(part => part.text || '').join('').trim();
    if (value.formula != null || value.sharedFormula != null) return '';
    if (value.result != null) return String(value.result).trim();
  }
  return String(value).trim();
}

function normalizeHeader(header) {
  return String(header || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function mapColumns(headerRow) {
  const map = {};
  headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
    const key = normalizeHeader(cellText(cell));
    if (['empcode', 'employeecode', 'code', 'empid'].includes(key) && !map.empCode) map.empCode = colNumber;
    else if (['name', 'fullname', 'employeename', 'username'].includes(key) && !map.name) map.name = colNumber;
    else if (['email', 'loginemail', 'officeemail', 'emailaddress'].includes(key) && !map.email) map.email = colNumber;
  });
  return map;
}

async function writeUsersTemplate(organizationId) {
  const book = new Excel.Workbook();
  const usersSheet = book.addWorksheet('Users');
  usersSheet.columns = [
    { header: 'Emp Code', key: 'empCode', width: 18 },
    { header: 'Name', key: 'name', width: 28 },
    { header: 'Email', key: 'email', width: 34 },
  ];
  usersSheet.getRow(1).font = { bold: true };
  usersSheet.views = [{ state: 'frozen', ySplit: 1 }];

  const [employees, activeUsers] = await Promise.all([
    Employee.findAll({
      where: { organizationId, status: 'ACTIVE' },
      attributes: ['id', 'empCode', 'name', 'officeEmail', 'personalEmail'],
      order: [['empCode', 'ASC']],
    }),
    User.findAll({
      where: { organizationId, status: 'ACTIVE', employeeId: { [Op.ne]: null } },
      attributes: ['employeeId'],
    }),
  ]);
  const linkedIds = new Set(activeUsers.map(u => String(u.employeeId)));
  const unlinked = employees.filter(e => !linkedIds.has(String(e.id)));

  const refSheet = book.addWorksheet('Unlinked Employees');
  refSheet.columns = [
    { header: 'Emp Code', key: 'empCode', width: 18 },
    { header: 'Name', key: 'name', width: 28 },
    { header: 'Office Email', key: 'officeEmail', width: 32 },
    { header: 'Personal Email', key: 'personalEmail', width: 32 },
  ];
  refSheet.getRow(1).font = { bold: true };
  refSheet.views = [{ state: 'frozen', ySplit: 1 }];
  for (const emp of unlinked) {
    refSheet.addRow({
      empCode: emp.empCode,
      name: emp.name,
      officeEmail: emp.officeEmail || '',
      personalEmail: emp.personalEmail || '',
    });
  }

  const infoSheet = book.addWorksheet('Instructions');
  infoSheet.columns = [
    { header: 'Field', key: 'field', width: 20 },
    { header: 'Requirement', key: 'requirement', width: 72 },
  ];
  infoSheet.getRow(1).font = { bold: true };
  infoSheet.addRows([
    { field: 'Emp Code', requirement: 'Required. Must match an active employee in your organisation without an active user account.' },
    { field: 'Name', requirement: 'Optional. Defaults to the employee record name if left blank.' },
    { field: 'Email', requirement: 'Required unless the employee record already has an office or personal email. Must be unique across the platform.' },
    { field: 'Access & Passwords', requirement: 'Each imported user is created with the baseline Employee (Own record) role and a generated temporary password.' },
  ]);

  return Buffer.from(await book.xlsx.writeBuffer());
}

async function previewUsersWorkbook(buffer, organizationId, actor, filename = 'users-bulk-upload.xlsx') {
  const book = await loadWorkbook(buffer);
  const sheet = book.getWorksheet('Users') || book.worksheets[0];
  if (!sheet || sheet.rowCount < 2) {
    throw new UserAdminError(400, 'Workbook must contain a header row and at least one user row.');
  }

  const colMap = mapColumns(sheet.getRow(1));
  if (!colMap.empCode) {
    throw new UserAdminError(400, 'Missing required "Emp Code" column in the first row.');
  }

  const rawRows = [];
  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return;
    const empCode = cellText(row.getCell(colMap.empCode));
    const name = colMap.name ? cellText(row.getCell(colMap.name)) : '';
    const email = colMap.email ? cellText(row.getCell(colMap.email)) : '';
    if (!empCode && !name && !email) return;
    rawRows.push({ rowNumber, empCode, name, email });
  });

  if (!rawRows.length) {
    throw new UserAdminError(400, 'No user rows found in the workbook.');
  }

  const [org, employees, orgUsers] = await Promise.all([
    Organization.findByPk(organizationId, { attributes: ['id', 'maxUsers', 'accessControlMode'] }),
    Employee.findAll({
      where: { organizationId },
      attributes: ['id', 'empCode', 'name', 'officeEmail', 'personalEmail', 'status'],
    }),
    User.findAll({
      where: { organizationId, status: 'ACTIVE' },
      attributes: ['id', 'employeeId', 'email'],
    }),
  ]);
  if (!org) throw new UserAdminError(404, 'Organisation not found.');

  const employeeByCode = new Map(employees.map(e => [String(e.empCode || '').trim().toUpperCase(), e]));
  const activeLinkedEmployeeIds = new Set(orgUsers.filter(u => u.employeeId != null).map(u => String(u.employeeId)));

  const candidateEmails = new Set();
  for (const r of rawRows) {
    const emp = employeeByCode.get(r.empCode.toUpperCase());
    const email = normEmail(r.email || emp?.officeEmail || emp?.personalEmail || '');
    if (email) candidateEmails.add(email);
  }
  const existingEmailRows = candidateEmails.size
    ? await User.findAll({ where: { email: { [Op.in]: [...candidateEmails] } }, attributes: ['email'] })
    : [];
  const existingEmails = new Set(existingEmailRows.map(u => normEmail(u.email)));

  const seenEmpCodes = new Set();
  const seenEmails = new Set();
  const previewRows = rawRows.map((entry) => {
    const rowErrors = [];
    const codeKey = entry.empCode.toUpperCase();
    const employee = codeKey ? employeeByCode.get(codeKey) : null;

    if (!entry.empCode) {
      rowErrors.push('Emp Code is required.');
    } else if (seenEmpCodes.has(codeKey)) {
      rowErrors.push(`Duplicate Emp Code "${entry.empCode}" in workbook.`);
    } else {
      seenEmpCodes.add(codeKey);
      if (!employee) rowErrors.push(`Employee "${entry.empCode}" was not found in this organisation.`);
      else if (employee.status !== 'ACTIVE') rowErrors.push(`Employee "${entry.empCode}" is ${employee.status} (must be ACTIVE).`);
      else if (activeLinkedEmployeeIds.has(String(employee.id))) rowErrors.push(`Employee "${entry.empCode}" already has an active user account.`);
    }

    const resolvedName = (entry.name || employee?.name || '').trim();
    if (!resolvedName) rowErrors.push('Name is required.');
    else if (resolvedName.length > 255) rowErrors.push('Name must be 255 characters or fewer.');

    const resolvedEmail = normEmail(entry.email || employee?.officeEmail || employee?.personalEmail || '');
    if (!resolvedEmail) {
      rowErrors.push('Email is required (not provided in sheet or employee record).');
    } else if (!EMAIL_RE.test(resolvedEmail)) {
      rowErrors.push(`"${resolvedEmail}" is not a valid email address.`);
    } else if (seenEmails.has(resolvedEmail)) {
      rowErrors.push(`Duplicate email "${resolvedEmail}" in workbook.`);
    } else {
      seenEmails.add(resolvedEmail);
      if (existingEmails.has(resolvedEmail)) rowErrors.push(`A user with email "${resolvedEmail}" already exists.`);
    }

    return {
      rowNumber: entry.rowNumber,
      empCode: entry.empCode,
      employeeId: employee ? employee.id : null,
      name: resolvedName,
      email: resolvedEmail,
      errors: rowErrors,
    };
  });

  const validCount = previewRows.filter(r => !r.errors.length).length;
  const invalidCount = previewRows.length - validCount;
  const activeCount = orgUsers.length;
  const remainingSeats = org.maxUsers != null ? Math.max(0, org.maxUsers - activeCount) : null;
  const topErrors = [];
  if (remainingSeats != null && validCount > remainingSeats) {
    topErrors.push(`Licence seat limit exceeded: ${validCount} valid rows, but only ${remainingSeats} of ${org.maxUsers} user seats remain.`);
  }

  const source = {
    filename: String(filename || 'users-bulk-upload.xlsx').slice(0, 180),
    sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
    byteLength: buffer.length,
  };

  return signPreview(PREVIEW_PURPOSE, actor, {
    organizationId: org.id,
    source,
    rows: previewRows,
    errors: topErrors,
    summary: {
      total: previewRows.length,
      valid: validCount,
      invalid: invalidCount,
      activeUsers: activeCount,
      maxUsers: org.maxUsers,
      remainingSeats,
    },
  });
}

async function applyUsersWorkbook(req, organizationId, signedPreview, { sendEmail = false } = {}) {
  const preview = verifyPreview(PREVIEW_PURPOSE, req.user, signedPreview);
  if (String(preview.organizationId) !== String(organizationId)) {
    throw new UserAdminError(403, 'Preview belongs to a different organisation.');
  }
  if ((preview.errors && preview.errors.length) || preview.rows.some(r => r.errors && r.errors.length)) {
    throw new UserAdminError(400, 'Resolve all validation errors before importing users.');
  }
  if (!preview.rows.length) {
    throw new UserAdminError(400, 'No user rows to import.');
  }

  await assertCanAddUser(organizationId);

  const prepared = await Promise.all(preview.rows.map(async (row) => {
    const tempPassword = generateTempPassword();
    const passwordHash = await hashPassword(tempPassword);
    return { ...row, tempPassword, passwordHash };
  }));

  const effectiveFrom = todayIst();
  const createdUsers = await sequelize.transaction(async (transaction) => {
    const org = await Organization.findByPk(organizationId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!org) throw new UserAdminError(404, 'Organisation not found.');
    if (org.accessControlMode === 'LEGACY') {
      await require('./accessBootstrap').bootstrapOrganizationAccess({ organizationId, transaction });
    }
    const baselineRole = await OrganizationRole.findOne({
      where: { organizationId, isProtected: true, templateCode: 'EMPLOYEE' },
      transaction,
    });
    if (!baselineRole && org.accessControlMode !== 'LEGACY') {
      throw new UserAdminError(409, 'Baseline Employee role template is missing for this organisation.');
    }

    const activeCount = await User.count({ where: { organizationId, status: 'ACTIVE' }, transaction });
    if (org.maxUsers != null && activeCount + prepared.length > org.maxUsers) {
      throw new UserAdminError(403, `User limit reached: ${Math.max(0, org.maxUsers - activeCount)} seats remaining.`, 'LICENSE_USER_LIMIT');
    }

    const results = [];
    for (const item of prepared) {
      const assignments = baselineRole
        ? [{ roleId: baselineRole.id, scopeType: 'OWN', effectiveFrom }]
        : undefined;
      const user = await createAccountInTransaction(
        req,
        {
          organizationId,
          email: item.email,
          name: item.name,
          role: 'EMPLOYEE',
          employeeId: item.employeeId,
          assignments,
          passwordHash: item.passwordHash,
        },
        transaction
      );
      results.push({ user, empCode: item.empCode, tempPassword: item.tempPassword });
    }

    await AuditLog.create({
      organizationId,
      actorUserId: req.user?.id || null,
      action: 'user.bulk_create',
      targetType: 'organization',
      targetId: String(organizationId),
      details: {
        count: results.length,
        filename: preview.source?.filename,
        sha256: preview.source?.sha256,
      },
    }, { transaction });

    return results;
  });

  const output = [];
  for (const entry of createdUsers) {
    const { emailResult, loginUrl } = await deliverTempPasswordEmail(
      req,
      entry.user,
      entry.tempPassword,
      Boolean(sendEmail),
      organizationId
    );
    output.push({
      userId: entry.user.id,
      empCode: entry.empCode,
      name: entry.user.name,
      email: entry.user.email,
      tempPassword: entry.tempPassword,
      emailDelivery: emailResult,
      loginUrl,
    });
  }

  return {
    createdCount: output.length,
    results: output,
  };
}

module.exports = {
  writeUsersTemplate,
  previewUsersWorkbook,
  applyUsersWorkbook,
};

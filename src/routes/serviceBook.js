'use strict';

const express = require('express');
const { requireFeaturePermission, requirePermission, resource } = require('../middleware/permissions');

const crudRouter = require('./crudFactory');
const { authenticate } = require('../middleware/auth');
const {
  Employee,
  Organization,
  EmployeeServiceHistory,
  EmployeePayHistory,
  RuleReference,
  GovernmentOrder,
  PostCadre,
  PayScale,
  PayStage,
  EmployeeFestivalAdvance,
  EmployeeOverdraft,
  OverdraftSlab,
  EmployeeRecurringDeposit,
  EmployeeLic,
  EmployeeHousingLoan,
  EmployeeVehicleLoan,
  EmployeeDocument,
  ServiceHistoryDocument,
  EmployeeBankAccount,
  EmployeeOfficeInformation,
  EmployeeServiceInformation,
  EmployeeContactAddress,
  PayrollRun,
  PayrollRunLine,
  AuditLog,
  sequelize,
} = require('../models');
const documents = require('../services/documents');
const attachments = require('../services/attachments');
const attendance = require('../services/attendance');
const compensation = require('../services/compensationResolver');
const { todayIST } = require('../services/orgAccess');
const { writeEmployeeBulkTemplate, parseEmployeeWorkbook, EMPLOYEE_FIELD_GROUPS } = require('../services/employeeWorkbook');

const router = express.Router();
router.get('/:id/photo', authenticate, requirePermission('chart.view'), require('../services/organizationChart').photoHandler('employee'));
const LOAN_WRITERS = ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER', 'PAYROLL_OFFICER', 'ACCOUNTS_OFFICER'];
const HR_RECORDERS = ['ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER'];

const { stageBelongsToOrg } = require('./payScales');
const { assertCanAddEmployee } = require('../services/license');
const { IncrementPolicy, PayFixationPolicy } = require('../models');
const loans = require('../services/loans');
const orgFields = require('../services/orgFields');
const { parseCsv, toCsv } = require('../services/csv');
const { maskEmployeeSensitive } = require('../services/dpdpSensitiveAccess');
const { normalizeEmployeeMasterData } = require('../services/employeeMasterData');

// ---------------------------------------------------------------------
// Bulk employee creation via CSV. Registered BEFORE the generic crudRouter
// below so these two fixed paths aren't swallowed by its GET/POST /:id
// routes. Posts and pay scales are referenced by CODE in the CSV (not
// database id), since that's what an admin preparing a spreadsheet outside
// the app can actually know.
// ---------------------------------------------------------------------
const BULK_COLUMNS = [
  { key: 'empCode', label: 'Employee Code *' },
  { key: 'name', label: 'Full Name *' },
  { key: 'dob', label: 'Date of Birth (YYYY-MM-DD)' },
  { key: 'doj', label: 'Date of Joining * (YYYY-MM-DD)' },
  { key: 'doa', label: 'Date of Appointment (YYYY-MM-DD)' },
  { key: 'employmentType', label: 'Employment Type (REGULAR/PART_TIME_CONTINGENT)' },
  { key: 'postCode', label: 'Post Code *' },
  { key: 'payScaleCode', label: 'Pay Scale Code' },
  { key: 'currentBasicPay', label: 'Current Basic Pay (₹)' },
  { key: 'employmentStatus', label: 'Employment Status (ACTIVE/INACTIVE)' },
  { key: 'riskAllowance', label: 'Risk Allowance (₹)' },
  { key: 'otherAllowance', label: 'Other Allowance (₹)' },
  { key: 'vpfPercent', label: 'VPF Percent (%)' },
  { key: 'welfareFundOptIn', label: 'Welfare Fund Opt-In (TRUE/FALSE)' },
  { key: 'welfareFundAmount', label: 'Welfare Fund Amount (₹)' },
  { key: 'gsliOptIn', label: 'GSLI Opt-In (TRUE/FALSE)' },
  { key: 'gsliAmount', label: 'GSLI Amount (₹)' },
  { key: 'ptAmount', label: 'Professional Tax PT (₹)' },
  { key: 'taxRegime', label: 'Tax Regime (NEW/OLD)' },
  { key: 'taxOtherDeductions', label: 'Tax Other Deductions 80C/80D (₹)' },
];

const BULK_EXAMPLES = [
  {
    empCode: 'E101',
    name: 'Jane Doe',
    dob: '1990-04-12',
    doj: '2015-06-01',
    doa: '2015-06-01',
    employmentType: 'REGULAR',
    postCode: 'SG_JR_CLERK',
    payScaleCode: 'SG_JR_CLERK-REV',
    currentBasicPay: '20000',
    employmentStatus: 'ACTIVE',
    riskAllowance: '0',
    otherAllowance: '0',
    vpfPercent: '0',
    welfareFundOptIn: 'FALSE',
    welfareFundAmount: '0',
    gsliOptIn: 'TRUE',
    gsliAmount: '150',
    ptAmount: '200',
    taxRegime: 'NEW',
    taxOtherDeductions: '0',
  },
  {
    empCode: 'E102',
    name: 'K. Ramanathan',
    dob: '1985-11-25',
    doj: '2012-08-10',
    doa: '2012-08-10',
    employmentType: 'REGULAR',
    postCode: 'BRANCH_MGR',
    payScaleCode: 'BRANCH_MGR-REV',
    currentBasicPay: '38500',
    employmentStatus: 'ACTIVE',
    riskAllowance: '500',
    otherAllowance: '250',
    vpfPercent: '5',
    welfareFundOptIn: 'TRUE',
    welfareFundAmount: '100',
    gsliOptIn: 'TRUE',
    gsliAmount: '200',
    ptAmount: '200',
    taxRegime: 'NEW',
    taxOtherDeductions: '0',
  },
];
const BULK_READERS = ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER', 'ACCOUNTS_OFFICER', 'PAYROLL_OFFICER', 'APPROVING_AUTHORITY', 'DEPARTMENT_HEAD'];
const BULK_WRITERS = ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER'];
const BOOL_TRUE = ['true', '1', 'yes', 'y'];
const BOOL_FALSE = ['false', '0', 'no', 'n', ''];

router.get('/bulk-template.xlsx', authenticate, requireFeaturePermission('people.export', BULK_READERS), async (req, res) => {
  try {
    const organizationId = req.user.role === 'SUPER_ADMIN' ? Number(req.query.organizationId || req.user.organizationId) : req.user.organizationId;
    const buffer = await writeEmployeeBulkTemplate({ organizationId });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="employee-bulk-upload-template.xlsx"');
    res.send(buffer);
  } catch (error) {
    res.status(500).json({ status: 'error', message: error.message });
  }
});

router.get('/bulk-references', authenticate, requireFeaturePermission('people.export', BULK_READERS), async (req, res) => {
  try {
    const organizationId = req.user.role === 'SUPER_ADMIN' ? Number(req.query.organizationId || req.user.organizationId) : req.user.organizationId;
    const [posts, scales] = await Promise.all([
      PostCadre.findAll({ where: { organizationId }, order: [['code', 'ASC']], attributes: ['id', 'code', 'name'] }),
      PayScale.findAll({ where: { organizationId }, order: [['code', 'ASC']], attributes: ['id', 'code', 'name', 'scaleExpression'] }),
    ]);
    res.json({
      data: {
        posts: posts.map((p) => ({ id: p.id, code: p.code, name: p.name })),
        scales: scales.map((s) => ({ id: s.id, code: s.code, name: s.name || s.scaleExpression || s.code })),
        fieldGroups: EMPLOYEE_FIELD_GROUPS,
      },
    });
  } catch (error) {
    res.status(500).json({ status: 'error', message: error.message });
  }
});

router.get('/bulk-template.csv', authenticate, requireFeaturePermission('people.export', BULK_READERS), async (req, res) => {
  const org = req.user.organizationId ? await Organization.findByPk(req.user.organizationId, { attributes: ['id', 'name', 'code'] }) : null;
  const csvContent = toCsv(BULK_EXAMPLES, BULK_COLUMNS, {
    title: (org && org.name) || 'Urban Co-operative Bank Ltd.',
    subtitle: 'EMPLOYEE MASTER BULK ONBOARDING CSV TEMPLATE',
    instructions: [
      'Fill one row per employee below the column headers. Mandatory columns are marked with an asterisk (*).',
      'Date format must be strictly YYYY-MM-DD (e.g. 1990-04-12).',
      'Employment Type must be REGULAR or PART_TIME_CONTINGENT. Tax Regime must be NEW or OLD.',
      'Post Code and Pay Scale Code must match existing codes already defined in your organisation.',
      'Lines starting with "#" are informational and will be automatically ignored during upload.',
      'Delete the sample rows above and replace with your bank\'s actual employee data before uploading.',
    ],
    includeBom: true,
  });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="employee-bulk-upload-template.csv"');
  res.send(csvContent);
});

function parseBoolCell(v, fieldName, rowErrors) {
  const s = String(v || '').trim().toLowerCase();
  if (BOOL_TRUE.includes(s)) return true;
  if (BOOL_FALSE.includes(s)) return false;
  rowErrors.push(`${fieldName}: "${v}" is not a recognised yes/no value`);
  return undefined;
}
function parseTriboolCell(v) {
  const s = String(v || '').trim().toLowerCase();
  if (BOOL_TRUE.includes(s)) return true;
  if (s === 'false' || s === '0' || s === 'no' || s === 'n') return false;
  return null; // blank/unrecognised = automatic
}

async function resolveImportRows(req) {
  if (Array.isArray(req.body?.rows) && req.body.rows.length) {
    return req.body.rows;
  }
  const dataUrl = req.body?.fileDataUrl || req.body?.fileBase64;
  if (dataUrl) {
    const base64Part = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
    const buffer = Buffer.from(base64Part, 'base64');
    return parseEmployeeWorkbook(buffer);
  }
  const csvText = (req.body || {}).csv;
  if (csvText && String(csvText).trim()) {
    return parseCsv(csvText);
  }
  return [];
}

router.post('/bulk-import/preview', authenticate, requireFeaturePermission('people.create', BULK_WRITERS), async (req, res) => {
  try {
    const organizationId = req.user.role === 'SUPER_ADMIN' ? Number(req.body.organizationId) : req.user.organizationId;
    if (!organizationId) return res.status(400).json({ status: 'error', message: 'organizationId is required.' });
    let rows;
    try {
      rows = await resolveImportRows(req);
    } catch (parseErr) {
      return res.status(400).json({ status: 'error', message: parseErr.message });
    }
    if (!rows.length) return res.status(400).json({ status: 'error', message: 'No valid data rows found in uploaded file or CSV.' });
    if (rows.length > 1000) return res.status(400).json({ status: 'error', message: 'At most 1000 rows per upload.' });

    const [posts, scales, existingEmps] = await Promise.all([
      PostCadre.findAll({ where: { organizationId }, attributes: ['id', 'code', 'name'] }),
      PayScale.findAll({ where: { organizationId }, attributes: ['id', 'code', 'name'] }),
      Employee.findAll({ where: { organizationId }, attributes: ['empCode'] }),
    ]);
    const postByCode = {}; posts.forEach((p) => { postByCode[p.code] = p; });
    const scaleByCode = {}; scales.forEach((s) => { scaleByCode[s.code] = s; });
    const existingEmpCodes = new Set(existingEmps.map((e) => e.empCode?.toUpperCase()));
    const batchEmpCodes = new Set();

    const results = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const rowNo = i + 2;
      const errors = [];
      const codeUpper = String(r.empCode || '').trim().toUpperCase();

      if (!r.empCode) errors.push('Employee Code is required');
      else if (existingEmpCodes.has(codeUpper)) errors.push(`Employee Code "${r.empCode}" already exists in the bank`);
      else if (batchEmpCodes.has(codeUpper)) errors.push(`Duplicate Employee Code "${r.empCode}" within upload`);
      else batchEmpCodes.add(codeUpper);

      if (!r.name) errors.push('Full Name is required');
      if (!r.doj) errors.push('Date of Joining is required');
      else if (!/^\d{4}-\d{2}-\d{2}$/.test(r.doj)) errors.push('doj must be YYYY-MM-DD');

      if (r.dob && !/^\d{4}-\d{2}-\d{2}$/.test(r.dob)) errors.push('dob must be YYYY-MM-DD');
      if (r.doa && !/^\d{4}-\d{2}-\d{2}$/.test(r.doa)) errors.push('doa must be YYYY-MM-DD');

      if (!r.postCode) errors.push('Post Code is required');
      else if (!postByCode[r.postCode]) errors.push(`Post Code "${r.postCode}" not found in this organisation`);

      if (r.payScaleCode && !scaleByCode[r.payScaleCode]) errors.push(`Pay Scale Code "${r.payScaleCode}" not found in this organisation`);

      results.push({
        row: rowNo,
        empCode: r.empCode || '',
        name: r.name || '',
        doj: r.doj || '',
        postCode: r.postCode || '',
        payScaleCode: r.payScaleCode || '',
        currentBasicPay: r.currentBasicPay || '',
        employmentType: r.employmentType || 'REGULAR',
        valid: errors.length === 0,
        errors,
        message: errors.join('; '),
      });
    }

    const validCount = results.filter((r) => r.valid).length;
    res.json({
      data: results,
      summary: { total: rows.length, valid: validCount, invalid: rows.length - validCount },
    });
  } catch (err) {
    res.status(400).json({ status: 'error', message: err.message });
  }
});

router.post('/bulk-import', authenticate, requireFeaturePermission('people.create', BULK_WRITERS), async (req, res) => {
  // shortcut: legacy CSV has no authoritative assignment contract; add atomic scoped import before enabling it in permission mode.
  if (req.access?.accessControlMode === 'PERMISSIONS') return res.status(409).json({ status: 'error', message: 'Scoped bulk onboarding is unavailable. Create employees with an organizationAssignment.' });
  try {
    const organizationId = req.user.role === 'SUPER_ADMIN' ? Number(req.body.organizationId) : req.user.organizationId;
    if (!organizationId) return res.status(400).json({ status: 'error', message: 'organizationId is required.' });
    let rows;
    try {
      rows = await resolveImportRows(req);
    } catch (parseErr) {
      return res.status(400).json({ status: 'error', message: parseErr.message });
    }
    if (!rows.length) return res.status(400).json({ status: 'error', message: 'No CSV or Excel content provided.' });
    if (rows.length > 1000) return res.status(400).json({ status: 'error', message: 'At most 1000 rows per upload.' });

    const [posts, scales] = await Promise.all([
      PostCadre.findAll({ where: { organizationId } }),
      PayScale.findAll({ where: { organizationId } }),
    ]);
    const importingOrg = await Organization.findByPk(organizationId);
    const postByCode = {}; posts.forEach((p) => { postByCode[p.code] = p; });
    const scaleByCode = {}; scales.forEach((s) => { scaleByCode[s.code] = s; });

    // Note: this CSV template intentionally doesn't collect PAN, Aadhaar,
    // personal email, Grade, Designation, Bank details, Stage or Gender, so
    // the organisation's mandatory-fields policy (services/orgFields.js) is
    // NOT enforced here — those details are added afterwards on each
    // employee's own record, where the policy does apply.
    const results = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]; const rowNo = i + 2; // account for the header line
      const rowErrors = [];
      if (!r.empCode) rowErrors.push('empCode is required');
      if (!r.name) rowErrors.push('name is required');
      if (!r.doj || !/^\d{4}-\d{2}-\d{2}$/.test(r.doj)) rowErrors.push('doj must be YYYY-MM-DD');
      const post = r.postCode ? postByCode[r.postCode] : null;
      if (!r.postCode) rowErrors.push('postCode is required'); else if (!post) rowErrors.push(`postCode "${r.postCode}" not found in this organisation`);
      let scale = null;
      if (r.payScaleCode) { scale = scaleByCode[r.payScaleCode]; if (!scale) rowErrors.push(`payScaleCode "${r.payScaleCode}" not found in this organisation`); }
      if (importingOrg?.requiresCatalogueAdoption && [r.payScaleCode, r.currentBasicPay, r.riskAllowance, r.otherAllowance, r.vpfPercent, r.welfareFundAmount, r.welfareFundOptIn, r.gsliOptIn, r.gsliAmount, r.ptAmount, r.taxOtherDeductions, r.taxRegime === 'OLD' ? r.taxRegime : ''].some(Boolean)) rowErrors.push('Salary and payroll inputs require separate approval in a catalogue bank');
      const welfareFundOptIn = r.welfareFundOptIn ? parseBoolCell(r.welfareFundOptIn, 'welfareFundOptIn', rowErrors) : false;

      if (rowErrors.length) { results.push({ row: rowNo, empCode: r.empCode, status: 'error', message: rowErrors.join('; ') }); continue; }

      const payload = {
        organizationId, empCode: r.empCode, name: r.name,
        dob: r.dob || null, doj: r.doj, doa: r.doa || null,
        employmentType: r.employmentType === 'PART_TIME_CONTINGENT' ? 'PART_TIME_CONTINGENT' : 'REGULAR',
        postCadreId: post.id, currentPayScaleId: scale ? scale.id : null,
        currentBasicPay: r.currentBasicPay || null,
        employmentStatus: r.employmentStatus || 'ACTIVE',
        riskAllowance: r.riskAllowance || null, otherAllowance: r.otherAllowance || null,
        vpfPercent: r.vpfPercent || null, welfareFundOptIn, welfareFundAmount: r.welfareFundAmount || null,
        gsliOptIn: parseTriboolCell(r.gsliOptIn), gsliAmount: r.gsliAmount || null, ptAmount: r.ptAmount || null,
        taxRegime: r.taxRegime === 'OLD' ? 'OLD' : 'NEW', taxOtherDeductions: r.taxOtherDeductions || null,
      };
      try {
        await assertCanAddEmployee(organizationId);
        const row = await Employee.create(payload);
        results.push({ row: rowNo, empCode: r.empCode, status: 'created', id: row.id });
      } catch (err) {
        results.push({ row: rowNo, empCode: r.empCode, status: 'error', message: err.message });
      }
    }
    const created = results.filter((r) => r.status === 'created').length;
    await require('../services/audit').audit(req, 'employee.bulk_import', { organizationId, details: { rows: rows.length, created, failed: rows.length - created } });
    res.json({ data: results, summary: { total: rows.length, created, failed: rows.length - created } });
  } catch (err) {
    res.status(400).json({ status: 'error', message: err.message });
  }
});

// Employee master. Creating (or reactivating) an employee record takes a
// licence seat (Organization.maxEmployees). Every referenced post / scale /
// stage / policy must belong to the same organisation.
const FINANCIAL_EMPLOYEE_FIELDS = ['pfApplicable', 'epsApplicable', 'currentPayScaleId', 'currentStageId', 'currentBasicPay', 'incrementPolicyId', 'payFixationPolicyId', 'riskAllowance', 'otherAllowance', 'vpfPercent', 'welfareFundOptIn', 'welfareFundAmount', 'gsliOptIn', 'gsliAmount', 'ptAmount', 'taxRegime', 'taxOtherDeductions', 'stagnationStagesGranted', 'daType', 'fixedDaAmount', 'hraType', 'fixedHraAmount', 'ccaOptIn', 'ccaAmount', 'conveyanceOptIn', 'conveyanceAmount', 'bankAccountNumber', 'bankIfsc', 'bankName'];
function requireFinancialFields(req, payload, existing) {
  if (req.access?.accessControlMode === 'PERMISSIONS' && FINANCIAL_EMPLOYEE_FIELDS.some(key => Object.hasOwn(payload, key) && (!existing || String(payload[key] ?? '') !== String(existing[key] ?? '')))) throw Object.assign(new Error('Use separately approved compensation and financial-change proposals for payroll fields.'), { status: 403 });
}
function validatePeopleFields(req, org, employee) {
  const policy = req.access?.accessControlMode === 'PERMISSIONS'
    ? { ...org.toJSON(), mandatoryEmployeeFields: { ...org.mandatoryEmployeeFields, currentPayScaleId: false, currentStageId: false, bankDetails: false } }
    : org;
  orgFields.validateEmployeeMandatoryFields(policy, employee);
}
const employeeCrud = crudRouter(Employee, {
    serialize: maskEmployeeSensitive,
    include: [
      { model: PostCadre },
      { model: PayScale, as: 'CurrentPayScale' },
      { model: PayStage, as: 'CurrentPayStage' },
    ],
    fields: [
      'organizationId', 'empCode', 'name', 'dob', 'doj', 'doa', 'postCadreId', 'grade', 'category',
      'currentPayScaleId', 'currentStageId', 'currentBasicPay', 'incrementPolicyId', 'payFixationPolicyId',
      'employeeSpecificIncrementDate', 'employmentStatus', 'employmentType', 'directPay', 'status',
      // Payroll: earnings, deductions, tax, stagnation tracking (see services/payslip.js)
      'riskAllowance', 'otherAllowance', 'pfApplicable', 'epsApplicable', 'vpfPercent', 'welfareFundOptIn', 'welfareFundAmount',
      'gsliOptIn', 'gsliAmount', 'ptAmount', 'taxRegime', 'taxOtherDeductions',
      'lastPromotionDate', 'stagnationStagesGranted',
      // Personal details / identity / contact / bank / posting / service milestones
      'fatherName', 'spouseName', 'gender', 'bloodGroup', 'educationalQualification', 'educationVerified', 'photoAssetId',
      'panNumber', 'aadhaarNumber', 'uanNumber', 'pfNumber',
      'officeEmail', 'personalEmail', 'residenceAddress',
      'emergencyContactName', 'emergencyContactNumber', 'emergencyContactRelation',
      'bankName', 'bankAccountNumber', 'bankIfsc',
      'branchName', 'branchCode', 'designation', 'department', 'gradeDetails',
      'dateOfConfirmation', 'dateOfRetirement',
      // DA fixed/variable (see services/payslip.js)
      'daType', 'fixedDaAmount',
      // HRA basis and fixed amount
      'hraType', 'fixedHraAmount',
      // City Compensatory Allowance / Conveyance Allowance overrides
      'ccaOptIn', 'ccaAmount', 'conveyanceOptIn', 'conveyanceAmount',
    ],
    softDeleteField: 'status',
    softDeleteValue: 'INACTIVE',
    deleteHandler: async (req, row) => {
      const result = await require('../services/organizationLifecycle').archiveEmployee({ organizationId: row.organizationId, actor: req.user, employeeId: row.id });
      await row.reload();
      return { row, meta: { archived: true, changed: result.changed, archivedUsers: result.archivedUsers }, message: result.changed ? 'Employee and linked access archived. Historical records were retained.' : 'Employee was already archived.' };
    },
    orgFilterField: 'organizationId',
    writeRoles: ['ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER'],
    refs: {
      postCadreId: PostCadre,
      currentPayScaleId: PayScale,
      currentStageId: stageBelongsToOrg,
      incrementPolicyId: IncrementPolicy,
      payFixationPolicyId: PayFixationPolicy,
    },
    beforeCreate: async (req, payload) => {
      requireFinancialFields(req, payload);
      if (payload.directPay !== undefined && typeof payload.directPay !== 'boolean') throw Object.assign(new Error('directPay must be true or false.'), { status: 400 });
      const org = await Organization.findByPk(payload.organizationId);
      if (org?.requiresCatalogueAdoption) {
        const disallowed = ['currentPayScaleId', 'currentStageId', 'currentBasicPay', 'riskAllowance', 'otherAllowance', 'vpfPercent', 'welfareFundAmount', 'gsliAmount', 'ptAmount', 'taxOtherDeductions', 'fixedDaAmount', 'fixedHraAmount', 'ccaAmount', 'conveyanceAmount'];
        if (disallowed.some(key => payload[key] !== undefined && payload[key] !== null && payload[key] !== '') || payload.welfareFundOptIn === true || payload.gsliOptIn != null || payload.pfApplicable != null || payload.epsApplicable != null || payload.taxRegime === 'OLD' || payload.daType === 'FIXED' || payload.daType === 'BOTH' || payload.hraType === 'FIXED' || payload.ccaOptIn === true || payload.conveyanceOptIn === true) throw Object.assign(new Error('Create the employee without pay, then propose a salary assignment for separate approval.'), { status: 409 });
      }
      if (payload.directPay) {
        if (payload.currentPayScaleId || payload.currentStageId) throw Object.assign(new Error('Direct-pay staff cannot be assigned a government pay scale or stage.'), { status: 400 });
        if (req.access?.accessControlMode !== 'PERMISSIONS' && !org?.requiresCatalogueAdoption && !(Number(payload.currentBasicPay) > 0)) throw Object.assign(new Error('A positive bank-set monthly gross salary is required.'), { status: 400 });
      }
      if (payload.status !== 'INACTIVE') await assertCanAddEmployee(payload.organizationId);
      // Permission-mode onboarding derives designation and post/cadre from its
      // selected authoritative position inside organizationStructure's transaction.
      if (req.access?.accessControlMode !== 'PERMISSIONS') validatePeopleFields(req, org, payload);
    },
    beforeUpdate: async (req, row, payload) => {
      requireFinancialFields(req, payload, row);
      const monetaryFields = ['pfApplicable', 'epsApplicable', 'currentPayScaleId', 'currentStageId', 'currentBasicPay', 'incrementPolicyId', 'payFixationPolicyId', 'riskAllowance', 'otherAllowance', 'vpfPercent', 'welfareFundOptIn', 'welfareFundAmount', 'gsliOptIn', 'gsliAmount', 'ptAmount', 'taxRegime', 'taxOtherDeductions', 'stagnationStagesGranted', 'daType', 'fixedDaAmount', 'hraType', 'fixedHraAmount', 'ccaOptIn', 'ccaAmount', 'conveyanceOptIn', 'conveyanceAmount'];
      const org = await Organization.findByPk(row.organizationId);
      if (monetaryFields.some(key => Object.hasOwn(payload, key) && String(payload[key] ?? '') !== String(row[key] ?? '')) &&
          (org?.requiresCatalogueAdoption || await require('../models').EmployeeCompensationAssignment.count({ where: { employeeId: row.id, status: 'APPROVED' } }))) {
        throw Object.assign(new Error('Salary and allowance changes for catalogue-linked staff require financial approval.'), { status: 409 });
      }
      if (payload.directPay !== undefined && typeof payload.directPay !== 'boolean') throw Object.assign(new Error('directPay must be true or false.'), { status: 400 });
      if (payload.directPay !== undefined && payload.directPay !== row.directPay) throw Object.assign(new Error('Payroll type cannot be changed after creation.'), { status: 400 });
      if (row.directPay && (payload.currentPayScaleId || payload.currentStageId)) throw Object.assign(new Error('Direct-pay staff cannot be assigned a government pay scale or stage.'), { status: 400 });
      if (row.directPay && payload.currentBasicPay !== undefined && !(Number(payload.currentBasicPay) > 0)) throw Object.assign(new Error('A positive bank-set monthly gross salary is required.'), { status: 400 });
      if (row.directPay && payload.currentBasicPay !== undefined && Number(payload.currentBasicPay) !== Number(row.currentBasicPay)) throw Object.assign(new Error('Use the direct-pay salary change action to record the Service Book entry.'), { status: 400 });
      if (payload.status === 'ACTIVE' && row.status !== 'ACTIVE') await assertCanAddEmployee(row.organizationId);
      const effective = Object.assign({}, row.toJSON(), payload);
      validatePeopleFields(req, org, effective);
    },
  });

const MASTER_READERS = ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER', 'EMPLOYEE'];
const MASTER_WRITERS = ['ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER'];
const MASTER_BANK_FIELDS = ['payMode', 'salaryBankName', 'cbsBranchCode', 'cbsAccountType', 'salaryAccountNumber'];
const maskTail = value => value ? `••••${String(value).slice(-4)}` : value;
function maskMasterInformation(office, service, contacts) {
  const maskedOffice = office?.toJSON ? office.toJSON() : { ...(office || {}) };
  for (const key of ['pensionNumber', 'ptNumber', 'esicNumber', 'lwfNumber', 'edliNumber', 'vcNumber', 'ppNumber', 'dlNumber', 'rcNumber', 'giNumber', 'salaryAccountNumber', 'pfApplicationNumber', 'ptApplicationNumber', 'esicApplicationNumber', 'lwfApplicationNumber', 'vpfApplicationNumber']) {
    if (maskedOffice[key]) maskedOffice[key] = maskTail(maskedOffice[key]);
  }
  for (const key of ['selfHandicap', 'familyHandicap', 'handicapRemark', 'vpfDeclaredAmount', 'vpfDeclaredPercent']) if (maskedOffice[key] !== null && maskedOffice[key] !== undefined) maskedOffice[key] = 'Masked';
  const maskedContacts = (contacts || []).map(row => {
    const value = row.toJSON ? row.toJSON() : { ...row };
    for (const key of ['address1', 'address2', 'address3', 'landmark', 'area', 'city', 'taluka', 'state', 'email', 'website', 'faxNumber', 'contactNumber']) if (value[key]) value[key] = 'Masked';
    return value;
  });
  return { office: maskedOffice, service: service?.toJSON ? service.toJSON() : service, contacts: maskedContacts };
}

router.get('/:id/master-information', authenticate, requireFeaturePermission(['hr.view', 'self.profile'], MASTER_READERS, resource('Employee')), async (req, res) => {
  try {
    const employee = await loadOwnEmployee(req, res); if (!employee) return;
    const [office, service, contacts] = await Promise.all([
      EmployeeOfficeInformation.findOne({ where: { employeeId: employee.id } }),
      EmployeeServiceInformation.findOne({ where: { employeeId: employee.id } }),
      EmployeeContactAddress.findAll({ where: { employeeId: employee.id }, order: [['addressType', 'ASC']] }),
    ]);
    res.json({ data: maskMasterInformation(office, service, contacts) });
  } catch (error) { res.status(500).json({ status: 'error', message: 'Could not load employee master information.' }); }
});

router.put('/:id/master-information', authenticate, requireFeaturePermission('people.edit', MASTER_WRITERS, resource('Employee')), async (req, res) => {
  try {
    const employee = await loadOwnEmployee(req, res); if (!employee) return;
    if (MASTER_BANK_FIELDS.some(key => Object.hasOwn(req.body || {}, key))) return res.status(409).json({ status: 'error', message: 'Use Bank Accounts to change payment mode or CBS account details.' });
    await sequelize.transaction(async transaction => {
      const existingService = await EmployeeServiceInformation.findOne({ where: { employeeId: employee.id }, transaction, lock: transaction.LOCK.UPDATE });
      const mergedInput = { ...(existingService?.toJSON() || {}), ...(req.body || {}) };
      const normalized = normalizeEmployeeMasterData(mergedInput, employee);
      if (normalized.errors.length) throw Object.assign(new Error('Employee master information validation failed.'), { status: 400, validationErrors: normalized.errors });
      const officeKeys = Object.keys(normalized.office).filter(key => Object.hasOwn(req.body || {}, key));
      const serviceKeys = Object.keys(normalized.service).filter(key => Object.hasOwn(req.body || {}, key));
      const contactPrefixes = { RESIDENTIAL: 'residential', PERMANENT: 'permanent', CORRESPONDENCE: 'correspondence' };
      if (officeKeys.length) {
        const [row] = await EmployeeOfficeInformation.findOrCreate({ where: { employeeId: employee.id }, defaults: { employeeId: employee.id }, transaction });
        await row.update(Object.fromEntries(officeKeys.map(key => [key, normalized.office[key]])), { transaction });
        if (officeKeys.includes('selfHandicap')) await employee.update({ physicallyHandicapped: normalized.office.selfHandicap }, { transaction });
      }
      if (serviceKeys.length) {
        const [row] = await EmployeeServiceInformation.findOrCreate({ where: { employeeId: employee.id }, defaults: { employeeId: employee.id }, transaction });
        await row.update(Object.fromEntries(serviceKeys.map(key => [key, normalized.service[key]])), { transaction });
        const canonical = {};
        if (serviceKeys.includes('confirmationDate')) canonical.dateOfConfirmation = normalized.service.confirmationDate;
        if (serviceKeys.includes('lastPromotionDate')) canonical.lastPromotionDate = normalized.service.lastPromotionDate;
        if (serviceKeys.includes('retirementDate')) canonical.dateOfRetirement = normalized.service.retirementDate;
        if (Object.keys(canonical).length) await employee.update(canonical, { transaction });
      }
      for (const contact of normalized.contacts) {
        const prefix = contactPrefixes[contact.addressType];
        if (!Object.keys(req.body || {}).some(key => key.startsWith(prefix))) continue;
        const [row] = await EmployeeContactAddress.findOrCreate({ where: { employeeId: employee.id, addressType: contact.addressType }, defaults: { employeeId: employee.id, addressType: contact.addressType }, transaction });
        const contactPatch = {};
        for (const [key, value] of Object.entries(contact)) {
          if (key === 'addressType') continue;
          const requestKey = `${prefix}${key[0].toUpperCase()}${key.slice(1)}`;
          if (Object.hasOwn(req.body || {}, requestKey)) contactPatch[key] = value;
        }
        if (Object.keys(contactPatch).length) await row.update(contactPatch, { transaction });
      }
      await AuditLog.create({
        organizationId: employee.organizationId, actorUserId: req.user.id, actorEmail: req.user.email,
        action: 'employee.master_information.update', targetType: 'employee', targetId: String(employee.id),
        details: { fields: Object.keys(req.body || {}).sort() }, ip: req.ip || null,
      }, { transaction });
    });
    res.json({ status: 'ok' });
  } catch (error) { res.status(error.status || 400).json({ status: 'error', message: error.message, ...(error.validationErrors ? { errors: error.validationErrors } : {}) }); }
});

router.put('/:id/direct-pay-salary', authenticate, requireFeaturePermission('hr.manage', HR_RECORDERS, resource('Employee')), async (req, res) => {
  if (req.access?.accessControlMode === 'PERMISSIONS') return res.status(409).json({ status: 'error', message: 'Propose a compensation assignment for separate approval.' });
  try {
    const bank = await Organization.findByPk(req.user.organizationId);
    if (bank?.requiresCatalogueAdoption) return res.status(409).json({ status: 'error', message: 'Propose a direct-pay salary assignment for separate approval.' });
    if (await require('../models').EmployeeCompensationAssignment.count({ where: { employeeId: req.params.id, organizationId: req.user.organizationId, status: 'APPROVED' } })) {
      return res.status(409).json({ status: 'error', message: 'Propose a direct-pay salary assignment for separate approval.' });
    }
    const inputAmount = Number(req.body?.amount);
    const amount = require('../utils/money').roundRupees(inputAmount);
    const reason = String(req.body?.reason || '').trim();
    if (!Number.isFinite(inputAmount) || !(amount > 0) || amount > 9999999999 || !reason || reason.length > 500) return res.status(400).json({ status: 'error', message: 'A positive monthly gross salary and reason of at most 500 characters are required.' });
    const changed = await sequelize.transaction(async (transaction) => {
      const employee = await Employee.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
      if (!employee || String(employee.organizationId) !== String(req.user.organizationId) || !employee.directPay) return null;
      const previous = Number(employee.currentBasicPay);
      if (previous === amount) return { employee, previous, unchanged: true };
      employee.currentBasicPay = amount;
      await employee.save({ transaction });
      await EmployeeServiceHistory.create({ employeeId: employee.id, eventType: 'OTHER', eventDate: new Date().toISOString().slice(0, 10), remarks: `Bank-set monthly gross salary changed from ₹${previous} to ₹${amount}. ${reason}` }, { transaction });
      return { employee, previous };
    });
    if (!changed) return res.status(404).json({ status: 'error', message: 'Direct-pay staff record not found.' });
    if (!changed.unchanged) await require('../services/audit').audit(req, 'employee.direct_pay_salary.change', { organizationId: changed.employee.organizationId, targetType: 'employee', targetId: changed.employee.id, details: { previous: changed.previous, amount, reason } });
    res.json({ data: changed.employee });
  } catch (err) { res.status(400).json({ status: 'error', message: err.message }); }
});

/**
 * GET /:id/service-book — the digital Service Book (architecture doc §6).
 * Assembles the chronological timeline from employee_service_history, with
 * each row's linked pay-ledger entry (if it affected pay) and its
 * rule/GO reference resolved, so the response is ready to render as a
 * timeline without further client-side joins.
 */
const SERVICE_BOOK_READERS = ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER', 'ACCOUNTS_OFFICER', 'PAYROLL_OFFICER', 'APPROVING_AUTHORITY', 'DEPARTMENT_HEAD', 'EMPLOYEE'];

router.get('/:id/service-book', authenticate, requireFeaturePermission(['hr.view', 'self.profile'], SERVICE_BOOK_READERS, resource('Employee')), async (req, res) => {
  try {
    const employee = await Employee.findByPk(req.params.id, {
      include: [
        { model: PostCadre },
        { model: PayScale, as: 'CurrentPayScale' },
        { model: PayStage, as: 'CurrentPayStage' },
      ],
    });
    if (!employee) return res.status(404).json({ status: 'error', message: 'Employee not found' });
    if (req.user.role !== 'SUPER_ADMIN' && String(employee.organizationId) !== String(req.user.organizationId)) {
      return res.status(404).json({ status: 'error', message: 'Employee not found' });
    }
    if (req.access?.accessControlMode !== 'PERMISSIONS' && req.user.role === 'EMPLOYEE' && String(employee.id) !== String(req.user.employeeId)) {
      return res.status(404).json({ status: 'error', message: 'Employee not found' });
    }

    const timeline = await EmployeeServiceHistory.findAll({
      where: { employeeId: employee.id },
      order: [['eventDate', 'ASC'], ['id', 'ASC']],
      include: [
        { model: EmployeePayHistory, as: 'PayHistoryEntry' },
        { model: RuleReference },
        { model: GovernmentOrder },
      ],
    });

    const docMap = await attachments.infoBatch(ServiceHistoryDocument, 'serviceHistoryId', timeline.map((t) => t.id));
    const timelineWithDocs = timeline.map((t) => Object.assign(t.toJSON(), { document: docMap[t.id] || null }));

    const finalizedLines = await PayrollRunLine.findAll({
      where: { employeeId: employee.id },
      include: [{ model: PayrollRun, where: { organizationId: employee.organizationId, status: ['APPROVED', 'PAID'] } }],
      order: [[PayrollRun, 'year', 'DESC'], [PayrollRun, 'month', 'DESC'], ['id', 'DESC']],
    });
    const payslips = finalizedLines.map((line) => ({
      id: line.id,
      year: line.PayrollRun.year,
      month: line.PayrollRun.month,
      status: line.PayrollRun.status,
      payslip: JSON.parse(line.payslipJson),
    }));

    // Auto-calculated from DOB + the organisation's standard retirement age
    // (OrgPayrollSetting.retirementAge) unless the employee has an explicit
    // dateOfRetirement override on file — see services/loans.js.
    const orgSettings = await require('../services/payrollSettings').getSettings(employee.organizationId);
    const retirementDateObj = loans.retirementDate(employee, orgSettings);
    const effectiveRetirementDate = retirementDateObj ? retirementDateObj.toISOString().slice(0, 10) : null;
    const effectiveCompensation = await compensation.resolveCompensation(employee, todayIST());

    res.json({
      data: {
        employee: maskEmployeeSensitive(employee),
        timeline: timelineWithDocs,
        timelineCount: timeline.length,
        payslips,
        effectiveRetirementDate,
        effectiveCompensation,
        career: await require('../services/careerPath').careerFor(employee, todayIST()),
      },
    });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});


/**
 * POST /:id/service-book/events — append an entry to the Service Book.
 *
 * Append-only: entries are never edited or deleted through the API (a
 * mistake is corrected by a further entry, as in a paper service book).
 * Pay-affecting events (increment, promotion, higher grade, pay revision)
 * are refused here: those must be posted through the pay engines so the
 * pay-ledger row and its calculation trace are created with them.
 */
const NON_PAY_EVENTS = ['APPOINTMENT', 'PROBATION', 'CONFIRMATION', 'TRANSFER', 'SUSPENSION', 'LWA', 'BREAK_IN_SERVICE', 'DISCIPLINARY', 'RETIREMENT', 'OTHER'];
const SERVICE_BOOK_WRITERS = ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER'];

router.post('/:id/service-book/events', authenticate, requireFeaturePermission('hr.manage', SERVICE_BOOK_WRITERS, resource('Employee')), async (req, res) => {
  try {
    const employee = await Employee.findByPk(req.params.id);
    if (!employee || (req.user.role !== 'SUPER_ADMIN' && String(employee.organizationId) !== String(req.user.organizationId))) {
      return res.status(404).json({ status: 'error', message: 'Employee not found' });
    }
    const b = req.body || {};
    if (!NON_PAY_EVENTS.includes(b.eventType)) {
      return res.status(400).json({
        status: 'error',
        message: `Event type must be one of: ${NON_PAY_EVENTS.join(', ')}. Increments, promotions, higher grade and pay revisions are recorded by the pay engines, not entered by hand.`,
      });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.eventDate || ''))) {
      return res.status(400).json({ status: 'error', message: 'Event date (YYYY-MM-DD) is required' });
    }
    if (b.governmentOrderId) {
      const go = await GovernmentOrder.findByPk(b.governmentOrderId);
      if (!go || String(go.organizationId) !== String(employee.organizationId)) {
        return res.status(400).json({ status: 'error', message: 'governmentOrderId: no such GO in this organisation.' });
      }
    }
    const row = await EmployeeServiceHistory.create({
      employeeId: employee.id,
      eventType: b.eventType,
      eventDate: b.eventDate,
      orderRef: b.orderRef ? String(b.orderRef).slice(0, 128) : null,
      governmentOrderId: b.governmentOrderId || null,
      remarks: b.remarks ? String(b.remarks).slice(0, 4000) : null,
    });
    var document = null;
    if (b.documentDataUrl) {
      document = await attachments.save(ServiceHistoryDocument, 'serviceHistoryId', row.id, { label: b.documentLabel, dataUrl: b.documentDataUrl }, req.user.id);
    }
    await require('../services/audit').audit(req, 'servicebook.event.add', {
      organizationId: employee.organizationId, targetType: 'employee', targetId: employee.id,
      details: { eventType: row.eventType, eventDate: row.eventDate, hasDocument: !!document },
    });
    res.status(201).json({ data: Object.assign(row.toJSON(), { document: document }) });
  } catch (err) {
    res.status(err.status || 500).json({ status: 'error', message: err.message });
  }
});

/**
 * GET /:id/service-book/events/:eventId/document/file — the scanned document
 * attached to one Service Book entry (see attachments.save above; entries
 * are append-only, so there is no separate upload/replace/delete route —
 * a mistake is corrected by adding a further entry, as with the entry text).
 */
router.get('/:id/service-book/events/:eventId/document/file', authenticate, requireFeaturePermission(['documents.view', 'self.documents'], SERVICE_BOOK_READERS, resource('Employee')), async (req, res) => {
  try {
    const employee = await Employee.findByPk(req.params.id);
    if (!employee || (req.user.role !== 'SUPER_ADMIN' && String(employee.organizationId) !== String(req.user.organizationId))) {
      return res.status(404).json({ status: 'error', message: 'Employee not found' });
    }
    if (req.user.role === 'EMPLOYEE' && req.access?.accessControlMode !== 'PERMISSIONS' && String(employee.id) !== String(req.user.employeeId)) return res.status(404).json({ status: 'error', message: 'Employee not found' });
    const event = await EmployeeServiceHistory.findOne({ where: { id: req.params.eventId, employeeId: employee.id } });
    if (!event) return res.status(404).json({ status: 'error', message: 'Service book entry not found' });
    const row = await attachments.get(ServiceHistoryDocument, 'serviceHistoryId', event.id);
    if (!row) return res.status(404).json({ status: 'error', message: 'No document attached to this entry' });
    attachments.send(res, row);
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

/**
 * GET /:id/payslip — an estimated payslip preview for one employee, computed
 * live from their salary fields + the organisation's payroll settings (see
 * services/payslip.js). Optional ?month=1-12 to preview a specific month's
 * Professional Tax timing; defaults to the current month.
 */
const PAYSLIP_READERS = ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER', 'ACCOUNTS_OFFICER', 'PAYROLL_OFFICER', 'APPROVING_AUTHORITY'];

async function livePayslipFor(employee, year, month) {
  const settings = await require('../services/payrollSettings').getSettings(employee.organizationId);
  const asOf = loans.asOfForMonth(month, year);
  const [activeLoans, attendanceRow, segments] = await Promise.all([
    loans.loadActiveLoans(employee.id, asOf),
    attendance.getForMonth(employee.id, month),
    require('../services/compensationResolver').segmentsForMonth(employee, year, month),
  ]);
  const currentSegment = segments.at(-1);
  const post = currentSegment?.source === 'CATALOGUE' ? await PostCadre.findOne({ where: { organizationId: employee.organizationId, code: currentSegment.postCode } }) : null;
  const catalogueSegments = segments.some(segment => segment.source === 'CATALOGUE' || segment.source === 'DIRECT_PAY') ? segments : null;
  const effectiveSettings = catalogueSegments ? currentSegment.settings : settings;
  const effectiveEmployee = catalogueSegments ? { ...employee.toJSON(), ...currentSegment.employeeFields, CurrentPayScale: employee.CurrentPayScale } : employee;
  const attendanceJson = (await require('../services/leave').payAttendance(employee.organizationId, [employee.id], year, month, settings))(employee.id, attendanceRow);
  const compute = require('../services/payslip').computePayslip;
  const base = compute(effectiveEmployee, effectiveSettings, month, activeLoans, attendanceJson, [], catalogueSegments, year, []);
  const context = { employee: effectiveEmployee, basicPaise: Number(base.earnings.basic || 0) * 100, daPaise: Number(base.earnings.da || 0) * 100, grossPaise: Number(base.earnings.grossEarnings || 0) * 100 };
  const customAllowances = await require('../services/allowances').applicableAllowancesFor(employee.organizationId, post?.id || employee.postCadreId, year, month, context);
  const withAllowances = compute(effectiveEmployee, effectiveSettings, month, activeLoans, attendanceJson, customAllowances, catalogueSegments, year, []);
  const customDeductions = await require('../services/deductions').applicableDeductionsFor(employee.organizationId, post?.id || employee.postCadreId, year, month, { ...context, grossPaise: Number(withAllowances.earnings.grossEarnings || 0) * 100 });
  return compute(effectiveEmployee, effectiveSettings, month, activeLoans, attendanceJson, customAllowances, catalogueSegments, year, customDeductions);
}

router.get('/:id/payslip', authenticate, requireFeaturePermission('payroll.view', PAYSLIP_READERS, resource('Employee')), async (req, res) => {
  try {
    const employee = await Employee.findByPk(req.params.id, { include: [{ model: PayScale, as: 'CurrentPayScale' }] });
    if (!employee) return res.status(404).json({ status: 'error', message: 'Employee not found' });
    if (req.user.role !== 'SUPER_ADMIN' && String(employee.organizationId) !== String(req.user.organizationId)) {
      return res.status(404).json({ status: 'error', message: 'Employee not found' });
    }
    const month = req.query.month ? Number(req.query.month) : undefined;
    const resolvedMonth = month || (new Date().getMonth() + 1);
    const resolvedYear = req.query.year ? Number(req.query.year) : new Date().getFullYear();
    const payslip = await livePayslipFor(employee, resolvedYear, resolvedMonth);
    res.json({ data: payslip });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

/**
 * GET /:id/payslip.pdf — the same live/estimated payslip preview above,
 * downloaded as a PDF (services/payslipPdf.js) rather than viewed on
 * screen — for an employee (or HR on their behalf) to keep a copy before
 * an actual payroll run exists for that month.
 */
router.get('/:id/payslip.pdf', authenticate, requireFeaturePermission('payroll.view', PAYSLIP_READERS, resource('Employee')), async (req, res) => {
  try {
    const employee = await Employee.findByPk(req.params.id, { include: [{ model: PayScale, as: 'CurrentPayScale' }, { model: PostCadre }] });
    if (!employee) return res.status(404).json({ status: 'error', message: 'Employee not found' });
    if (req.user.role !== 'SUPER_ADMIN' && String(employee.organizationId) !== String(req.user.organizationId)) {
      return res.status(404).json({ status: 'error', message: 'Employee not found' });
    }
    const month = req.query.month ? Number(req.query.month) : undefined;
    const resolvedMonth = month || (new Date().getMonth() + 1);
    const resolvedYear = req.query.year ? Number(req.query.year) : new Date().getFullYear();
    const payslip = await livePayslipFor(employee, resolvedYear, resolvedMonth);
    const org = await Organization.findByPk(employee.organizationId, { attributes: ['id', 'name', 'shortName'] });
    const { buildPayslipPdf } = require('../services/payslipPdf');
    const pdf = await buildPayslipPdf({
      organization: org,
      employee: { empCode: employee.empCode, name: employee.name, postName: employee.PostCadre ? employee.PostCadre.name : null },
      payslip,
      year: new Date().getUTCFullYear(),
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="payslip-${employee.empCode}-${MONTH_ABBR[payslip.forMonth]}.pdf"`);
    res.send(pdf);
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});
const MONTH_ABBR = ['', 'jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * Attendance / Loss of Pay (LOP) marking — one row per employee per
 * calendar month (see models/employeeAttendance.js). GET returns the whole
 * year at once (for the yearly grid); POST upserts one month.
 */
router.get('/:id/attendance', authenticate, requireFeaturePermission('attendance.view', PAYSLIP_READERS, resource('Employee')), async (req, res) => {
  try {
    const employee = await loadOwnEmployee(req, res); if (!employee) return;
    const year = req.query.year ? Number(req.query.year) : attendance.yearForMonth();
    const byMonth = await attendance.listForYear(employee.id, year);
    const months = [];
    for (let m = 1; m <= 12; m++) months.push(byMonth[m] ? byMonth[m].toJSON() : { employeeId: employee.id, year, month: m, lopDays: 0, remarks: null });
    res.json({ data: { year, months } });
  } catch (err) { res.status(500).json({ status: 'error', message: err.message }); }
});

router.post('/:id/attendance', authenticate, requireFeaturePermission('attendance.manage', LOAN_WRITERS, resource('Employee')), async (req, res) => {
  try {
    const employee = await loadOwnEmployee(req, res); if (!employee) return;
    const b = req.body || {};
    const year = Number(b.year); const month = Number(b.month);
    if (!(year >= 2000 && year <= 2100)) return res.status(400).json({ status: 'error', message: 'A valid year is required.' });
    if (!(month >= 1 && month <= 12)) return res.status(400).json({ status: 'error', message: 'Month must be 1-12.' });
    const lopDays = Number(b.lopDays);
    if (!(lopDays >= 0 && lopDays <= 31)) return res.status(400).json({ status: 'error', message: 'LOP days must be between 0 and 31.' });
    const row = await attendance.upsert(employee.id, year, month, { lopDays, remarks: b.remarks }, req.user.id);
    await require('../services/audit').audit(req, 'employee.attendance.mark', { organizationId: employee.organizationId, targetType: 'employee', targetId: employee.id, details: { year, month, lopDays } });
    res.status(200).json({ data: row });
  } catch (err) { res.status(err.status || 400).json({ status: 'error', message: err.message }); }
});

// ---------------------------------------------------------------------
// Festival Advance / Overdraft / Recurring Deposit — loan-style records.
// Each is a real record HR/Payroll creates once availed; the monthly
// instalment it contributes to the payslip is computed live (see
// services/loans.js), not posted month by month. Writers = same roles as
// the rest of the employee master; readers = same as the payslip itself.
// ---------------------------------------------------------------------

// Editing or deleting an existing loan-style record (as opposed to
// recording a new one) is restricted more tightly than LOAN_WRITERS above —
// only an Org Admin, HR Admin, or Super Admin may change or remove one once
// it exists.
const LOAN_EDIT_DELETE = ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN'];

async function loadOwnEmployee(req, res) {
  const employee = await Employee.findByPk(req.params.id);
  if (!employee) { res.status(404).json({ status: 'error', message: 'Employee not found' }); return null; }
  if (req.user.role !== 'SUPER_ADMIN' && String(employee.organizationId) !== String(req.user.organizationId)) {
    res.status(404).json({ status: 'error', message: 'Employee not found' }); return null;
  }
  return employee;
}

/**
 * Registers `DELETE /:id/<path>/:rowId` for a loan-style child resource —
 * restricted to LOAN_EDIT_DELETE (see above), scoped to the employee's own
 * organisation, audited. Shared by every loan resource below rather than
 * repeated six times.
 */
function registerDeleteRoute(path, Model, label, auditAction) {
  router.delete(`/:id/${path}/:rowId`, authenticate, requireFeaturePermission('compensation.prepare', LOAN_EDIT_DELETE, resource('Employee')), async (req, res) => {
    try {
      const employee = await loadOwnEmployee(req, res); if (!employee) return;
      const row = await Model.findOne({ where: { id: req.params.rowId, employeeId: employee.id } });
      if (!row) return res.status(404).json({ status: 'error', message: `${label} not found` });
      await row.destroy();
      await require('../services/audit').audit(req, auditAction, { organizationId: employee.organizationId, targetType: 'employee', targetId: employee.id, details: { deletedId: Number(req.params.rowId) } });
      res.json({ status: 'ok', deleted: true });
    } catch (err) { res.status(400).json({ status: 'error', message: err.message }); }
  });
}

// ---- Bank Accounts — an employee may hold several (SB/OD/RD/OTHER); see
// models/employeeBankAccount.js. Employee.bankName/bankAccountNumber/
// bankIfsc (the original single-account fields, edited via the employee
// master form itself) remain the fallback salary account; setting
// Employee.salaryCreditAccountId (below) routes net pay to one of these
// instead — e.g. straight into the employee's Overdraft account. ----
router.get('/:id/bank-accounts', authenticate, requireFeaturePermission('compensation.view', PAYSLIP_READERS, resource('Employee')), async (req, res) => {
  try {
    const employee = await loadOwnEmployee(req, res); if (!employee) return;
    const rows = await EmployeeBankAccount.findAll({ where: { employeeId: employee.id }, order: [['id', 'ASC']] });
    res.json({ data: rows, salaryCreditAccountId: employee.salaryCreditAccountId });
  } catch (err) { res.status(500).json({ status: 'error', message: err.message }); }
});

router.post('/:id/bank-accounts', authenticate, requireFeaturePermission('compensation.prepare', LOAN_WRITERS, resource('Employee')), async (req, res) => {
  try {
    const employee = await loadOwnEmployee(req, res); if (!employee) return;
    const b = req.body || {};
    if (!['SB', 'OD', 'RD', 'OTHER'].includes(b.accountType)) return res.status(400).json({ status: 'error', message: 'accountType must be SB, OD, RD or OTHER.' });
    if (!b.accountNumber || !String(b.accountNumber).trim()) return res.status(400).json({ status: 'error', message: 'accountNumber is required.' });
    const row = await EmployeeBankAccount.create({
      employeeId: employee.id, accountType: b.accountType, accountNumber: String(b.accountNumber).trim(),
      bankName: b.bankName || null, ifsc: b.ifsc || null, branchName: b.branchName || null,
      cbsBranchCode: b.cbsBranchCode || null, cbsAccountType: b.cbsAccountType || null, payMode: b.payMode || null,
      remarks: b.remarks ? String(b.remarks).slice(0, 500) : null,
    });
    await require('../services/audit').audit(req, 'employee.bank_account.add', { organizationId: employee.organizationId, targetType: 'employee', targetId: employee.id, details: { accountType: b.accountType } });
    res.status(201).json({ data: row });
  } catch (err) {
    if (err.name === 'SequelizeUniqueConstraintError') return res.status(400).json({ status: 'error', message: 'This employee already has an account with that number on file.' });
    res.status(400).json({ status: 'error', message: err.message });
  }
});

router.put('/:id/bank-accounts/:accountId', authenticate, requireFeaturePermission('compensation.prepare', LOAN_EDIT_DELETE, resource('Employee')), async (req, res) => {
  try {
    const employee = await loadOwnEmployee(req, res); if (!employee) return;
    const row = await EmployeeBankAccount.findOne({ where: { id: req.params.accountId, employeeId: employee.id } });
    if (!row) return res.status(404).json({ status: 'error', message: 'Bank account not found' });
    const b = req.body || {};
    if (b.bankName !== undefined) row.bankName = b.bankName || null;
    if (b.ifsc !== undefined) row.ifsc = b.ifsc || null;
    if (b.branchName !== undefined) row.branchName = b.branchName || null;
    if (b.cbsBranchCode !== undefined) row.cbsBranchCode = b.cbsBranchCode || null;
    if (b.cbsAccountType !== undefined) row.cbsAccountType = b.cbsAccountType || null;
    if (b.payMode !== undefined) row.payMode = b.payMode || null;
    if (b.remarks !== undefined) row.remarks = b.remarks ? String(b.remarks).slice(0, 500) : null;
    if (b.status && ['ACTIVE', 'INACTIVE'].includes(b.status)) row.status = b.status;
    await row.save();
    await require('../services/audit').audit(req, 'employee.bank_account.update', { organizationId: employee.organizationId, targetType: 'employee', targetId: employee.id });
    res.json({ data: row });
  } catch (err) { res.status(400).json({ status: 'error', message: err.message }); }
});

// Which account net pay is credited to — one of this employee's own
// EmployeeBankAccount rows, or null to fall back to the legacy
// bankAccountNumber/bankIfsc fields on the employee record itself.
router.put('/:id/salary-credit-account', authenticate, requireFeaturePermission('compensation.prepare', LOAN_EDIT_DELETE, resource('Employee')), async (req, res) => {
  try {
    const employee = await loadOwnEmployee(req, res); if (!employee) return;
    const accountId = req.body && req.body.accountId;
    const previousAccountId = employee.salaryCreditAccountId;
    if (accountId) {
      const acct = await EmployeeBankAccount.findOne({ where: { id: accountId, employeeId: employee.id } });
      if (!acct) return res.status(400).json({ status: 'error', message: 'accountId: no such account for this employee.' });
    }
    employee.salaryCreditAccountId = accountId || null;
    await employee.save();
    await require('../services/audit').audit(req, 'employee.salary_credit_account.update', {
      organizationId: employee.organizationId,
      targetType: 'employee',
      targetId: employee.id,
      details: {
        previousAccountId,
        newAccountId: accountId || null,
        securityAlert: 'CRITICAL_PAYROLL_DISBURSEMENT_ACCOUNT_CHANGE',
      },
    });
    res.json({ data: employee });
  } catch (err) { res.status(400).json({ status: 'error', message: err.message }); }
});

registerDeleteRoute('bank-accounts', EmployeeBankAccount, 'Bank account', 'employee.bank_account.delete');

// ---- Festival Advance ----
router.get('/:id/festival-advances', authenticate, requireFeaturePermission('compensation.view', PAYSLIP_READERS, resource('Employee')), async (req, res) => {
  try {
    const employee = await loadOwnEmployee(req, res); if (!employee) return;
    const rows = await EmployeeFestivalAdvance.findAll({ where: { employeeId: employee.id }, order: [['availedDate', 'DESC']] });
    const today = new Date();
    res.json({ data: rows.map((r) => ({ ...r.toJSON(), ...loans.scheduleStatus(r, today) })) });
  } catch (err) { res.status(500).json({ status: 'error', message: err.message }); }
});

router.post('/:id/festival-advances', authenticate, requireFeaturePermission('compensation.prepare', LOAN_WRITERS, resource('Employee')), async (req, res) => {
  try {
    const employee = await loadOwnEmployee(req, res); if (!employee) return;
    const b = req.body || {};
    const existing = await EmployeeFestivalAdvance.findAll({ where: { employeeId: employee.id } });
    const today = new Date();
    if (existing.some((r) => !loans.scheduleStatus(r, today).fullyRepaid)) {
      return res.status(400).json({ status: 'error', message: 'This employee already has an unrepaid Festival Advance. A new one is only allowed once the current one is fully repaid.' });
    }
    const bankSettings = await require('../services/payrollSettings').getSettings(employee.organizationId);
    const salary = await compensation.resolveCompensation(employee, b.availedDate || todayIST());
    const settings = await compensation.effectiveSettingsForDate(employee, b.availedDate || todayIST(), bankSettings, salary);
    const basic = salary.basicPay;
    const da = loans.round2(basic * (Number(settings.daPercent) || 0) / 100);
    const maxAmount = loans.round2(basic + da);
    const amount = Number(b.amount);
    if (!(amount > 0) || amount > maxAmount) {
      return res.status(400).json({ status: 'error', message: `Amount must be positive and at most one month's Basic+DA (₹${maxAmount}).` });
    }
    const orgStandardMonths = Number(settings.festivalAdvanceRepayMonths) || 10;
    const repayMonths = Number(b.repayMonths) || orgStandardMonths;
    if (!(repayMonths >= 1) || repayMonths > orgStandardMonths) {
      return res.status(400).json({ status: 'error', message: `Repayment period must be between 1 and the organisation's standard ${orgStandardMonths} months (an employee may repay faster, never slower).` });
    }
    if (!b.availedDate) return res.status(400).json({ status: 'error', message: 'availedDate is required.' });
    const row = await EmployeeFestivalAdvance.create({
      employeeId: employee.id, amount, availedDate: b.availedDate, repayMonths,
      remarks: b.remarks ? String(b.remarks).slice(0, 500) : null,
    });
    await require('../services/audit').audit(req, 'employee.festival_advance.add', { organizationId: employee.organizationId, targetType: 'employee', targetId: employee.id, details: { amount, repayMonths } });
    res.status(201).json({ data: { ...row.toJSON(), ...loans.scheduleStatus(row, today) } });
  } catch (err) { res.status(400).json({ status: 'error', message: err.message }); }
});

router.put('/:id/festival-advances/:advId', authenticate, requireFeaturePermission('compensation.prepare', LOAN_EDIT_DELETE, resource('Employee')), async (req, res) => {
  try {
    const employee = await loadOwnEmployee(req, res); if (!employee) return;
    const row = await EmployeeFestivalAdvance.findOne({ where: { id: req.params.advId, employeeId: employee.id } });
    if (!row) return res.status(404).json({ status: 'error', message: 'Festival Advance not found' });
    const repayMonths = Number((req.body || {}).repayMonths);
    if (!(repayMonths >= 1) || repayMonths > row.repayMonths) {
      return res.status(400).json({ status: 'error', message: `The repayment period can only be shortened (currently ${row.repayMonths} months), not extended.` });
    }
    row.repayMonths = repayMonths;
    await row.save();
    res.json({ data: { ...row.toJSON(), ...loans.scheduleStatus(row, new Date()) } });
  } catch (err) { res.status(400).json({ status: 'error', message: err.message }); }
});

// ---- Employee Overdraft ----
router.get('/:id/overdrafts', authenticate, requireFeaturePermission('compensation.view', PAYSLIP_READERS, resource('Employee')), async (req, res) => {
  try {
    const employee = await loadOwnEmployee(req, res); if (!employee) return;
    const rows = await EmployeeOverdraft.findAll({ where: { employeeId: employee.id }, order: [['availedDate', 'DESC']] });
    const bankSettings = await require('../services/payrollSettings').getSettings(employee.organizationId);
    const salary = await compensation.resolveCompensation(employee, todayIST());
    const settings = await compensation.effectiveSettingsForDate(employee, todayIST(), bankSettings, salary);
    const slabs = await OverdraftSlab.findAll({ where: { organizationId: employee.organizationId, status: 'ACTIVE' }, order: [['fromSalary', 'ASC']] });
    const eligibility = loans.overdraftEligibility({ ...employee.toJSON(), currentBasicPay: salary.basicPay }, settings, slabs);
    const today = new Date();
    res.json({
      data: rows.map((r) => ({ ...r.toJSON(), ...loans.scheduleStatus(r, today) })),
      eligibility,
      maxRepayMonths: loans.overdraftMaxRepayMonths(employee, settings, today, eligibility.slab),
      retirementDate: loans.retirementDate(employee, settings),
    });
  } catch (err) { res.status(500).json({ status: 'error', message: err.message }); }
});

router.post('/:id/overdrafts', authenticate, requireFeaturePermission('hr.manage', HR_RECORDERS, resource('Employee')), async (req, res) => {
  try {
    const employee = await loadOwnEmployee(req, res); if (!employee) return;
    const b = req.body || {};
    const existing = await EmployeeOverdraft.findAll({ where: { employeeId: employee.id } });
    const today = new Date();
    if (existing.some((r) => !loans.scheduleStatus(r, today).fullyRepaid)) {
      return res.status(400).json({ status: 'error', message: 'This employee already has an unrepaid Overdraft.' });
    }
    const bankSettings = await require('../services/payrollSettings').getSettings(employee.organizationId);
    const salary = await compensation.resolveCompensation(employee, todayIST());
    const settings = await compensation.effectiveSettingsForDate(employee, todayIST(), bankSettings, salary);
    const slabs = await OverdraftSlab.findAll({ where: { organizationId: employee.organizationId, status: 'ACTIVE' }, order: [['fromSalary', 'ASC']] });
    const eligibility = loans.overdraftEligibility({ ...employee.toJSON(), currentBasicPay: salary.basicPay }, settings, slabs);

    const amount = Number(b.amount);
    if (!(amount > 0)) return res.status(400).json({ status: 'error', message: 'Amount must be positive.' });

    if (eligibility.eligibleLimit && amount > eligibility.eligibleLimit) {
      return res.status(400).json({
        status: 'error',
        message: `Amount ₹${amount} exceeds the overdraft eligibility limit of ₹${eligibility.eligibleLimit}${eligibility.slab ? ` for slab "${eligibility.slab.name}"` : ''}.`,
      });
    }

    const maxMonths = loans.overdraftMaxRepayMonths(employee, settings, today, eligibility.slab);
    if (maxMonths < 1) {
      return res.status(400).json({ status: 'error', message: 'This employee is at or past standard retirement age — no repayment period remains.' });
    }
    const repayMonths = Number(b.repayMonths) || maxMonths;
    if (!Number.isInteger(repayMonths) || repayMonths < 1 || repayMonths > maxMonths) {
      return res.status(400).json({ status: 'error', message: `Repayment period must be between 1 and ${maxMonths} months (the organisation's standard, or less if this employee is retiring sooner).` });
    }
    if (!b.availedDate) return res.status(400).json({ status: 'error', message: 'availedDate is required.' });
    if (b.interestRatePercent != null && b.interestRatePercent !== '') return res.status(400).json({ status: 'error', message: 'Interest is not calculated by this application.' });
    const totalRepaymentAmount = Number(b.totalRepaymentAmount);
    const monthlyPayment = Number(b.monthlyPayment);
    loans.validateRepaymentTerms(amount, totalRepaymentAmount, monthlyPayment, repayMonths);
    // Optional: which of the employee's own bank accounts (accountType OD)
    // this Overdraft is availed against — purely a record-keeping/
    // reconciliation link, doesn't change the deduction math itself.
    let accountId = null;
    if (b.accountId) {
      const acct = await EmployeeBankAccount.findOne({ where: { id: b.accountId, employeeId: employee.id } });
      if (!acct) return res.status(400).json({ status: 'error', message: 'accountId: no such bank account for this employee.' });
      if (acct.accountType !== 'OD') return res.status(400).json({ status: 'error', message: 'accountId must reference an account of type OD.' });
      accountId = acct.id;
    }
    const row = await EmployeeOverdraft.create({
      employeeId: employee.id, amount, availedDate: b.availedDate, repayMonths, interestRatePercent: 0, totalRepaymentAmount, monthlyPayment, accountId,
      remarks: b.remarks ? String(b.remarks).slice(0, 500) : null,
    });
    await require('../services/audit').audit(req, 'employee.overdraft.add', { organizationId: employee.organizationId, targetType: 'employee', targetId: employee.id, details: { amount, repayMonths, totalRepaymentAmount, monthlyPayment } });
    res.status(201).json({ data: { ...row.toJSON(), ...loans.scheduleStatus(row, today) } });
  } catch (err) { res.status(400).json({ status: 'error', message: err.message }); }
});

// ---- Recurring Deposit (optional; usually linked to an Overdraft) ----
router.get('/:id/recurring-deposits', authenticate, requireFeaturePermission('compensation.view', PAYSLIP_READERS, resource('Employee')), async (req, res) => {
  try {
    const employee = await loadOwnEmployee(req, res); if (!employee) return;
    const rows = await EmployeeRecurringDeposit.findAll({ where: { employeeId: employee.id }, order: [['id', 'DESC']] });
    res.json({ data: rows });
  } catch (err) { res.status(500).json({ status: 'error', message: err.message }); }
});

router.post('/:id/recurring-deposits', authenticate, requireFeaturePermission('hr.manage', HR_RECORDERS, resource('Employee')), async (req, res) => {
  try {
    const employee = await loadOwnEmployee(req, res); if (!employee) return;
    const b = req.body || {};
    // A Recurring Deposit is opened as security against an Employee
    // Overdraft, not as a standalone savings instrument — it must be linked
    // to one of this employee's Overdrafts (an explicit overdraftId, or the
    // employee's single currently-open Overdraft when there is one).
    let overdraftRow = null;
    if (b.overdraftId) {
      overdraftRow = await EmployeeOverdraft.findOne({ where: { id: b.overdraftId, employeeId: employee.id } });
      if (!overdraftRow) return res.status(400).json({ status: 'error', message: 'overdraftId: no such Overdraft for this employee.' });
    } else {
      const odRows = await EmployeeOverdraft.findAll({ where: { employeeId: employee.id }, order: [['id', 'DESC']] });
      const today = new Date();
      overdraftRow = odRows.find((r) => !loans.scheduleStatus(r, today).fullyRepaid) || null;
    }
    if (!overdraftRow) return res.status(400).json({ status: 'error', message: 'A Recurring Deposit requires an active Overdraft for this employee — record the Overdraft first.' });
    const monthlyAmount = loans.scheduleStatus(overdraftRow, new Date()).monthlyInstallment;
    if (b.monthlyAmount != null && b.monthlyAmount !== '' && Number(b.monthlyAmount) !== monthlyAmount) return res.status(400).json({ status: 'error', message: 'RD monthly amount must match the Overdraft repayment schedule.' });
    if (!b.startDate) return res.status(400).json({ status: 'error', message: 'startDate is required.' });
    // Optional: which of the employee's own bank accounts (accountType RD)
    // this instalment is credited into.
    let accountId = null;
    if (b.accountId) {
      const acct = await EmployeeBankAccount.findOne({ where: { id: b.accountId, employeeId: employee.id } });
      if (!acct) return res.status(400).json({ status: 'error', message: 'accountId: no such bank account for this employee.' });
      if (acct.accountType !== 'RD') return res.status(400).json({ status: 'error', message: 'accountId must reference an account of type RD.' });
      accountId = acct.id;
    }
    const row = await EmployeeRecurringDeposit.create({
      employeeId: employee.id, overdraftId: overdraftRow ? overdraftRow.id : null, monthlyAmount, startDate: b.startDate, accountId,
      remarks: b.remarks ? String(b.remarks).slice(0, 500) : null,
    });
    await require('../services/audit').audit(req, 'employee.recurring_deposit.add', { organizationId: employee.organizationId, targetType: 'employee', targetId: employee.id, details: { monthlyAmount } });
    res.status(201).json({ data: row });
  } catch (err) { res.status(400).json({ status: 'error', message: err.message }); }
});

router.put('/:id/recurring-deposits/:rdId', authenticate, requireFeaturePermission('compensation.prepare', LOAN_EDIT_DELETE, resource('Employee')), async (req, res) => {
  try {
    const employee = await loadOwnEmployee(req, res); if (!employee) return;
    const row = await EmployeeRecurringDeposit.findOne({ where: { id: req.params.rdId, employeeId: employee.id } });
    if (!row) return res.status(404).json({ status: 'error', message: 'Recurring Deposit not found' });
    const b = req.body || {};
    if (b.monthlyAmount !== undefined && Number(b.monthlyAmount) !== Number(row.monthlyAmount)) return res.status(400).json({ status: 'error', message: 'Change the Overdraft repayment terms rather than the linked RD amount.' });
    if (b.status && ['ACTIVE', 'CLOSED'].includes(b.status)) row.status = b.status;
    await row.save();
    res.json({ data: row });
  } catch (err) { res.status(400).json({ status: 'error', message: err.message }); }
});

// ---------------------------------------------------------------------
// LIC / Housing Loan / Vehicle Loan — unlike Festival Advance/Overdraft, an
// employee may hold SEVERAL of each at once, so these are plain multi-row
// lists (no "only one unrepaid at a time" guard) and every row is shown
// separately, never merged.
// ---------------------------------------------------------------------

// ---- LIC policies ----
router.get('/:id/lic-policies', authenticate, requireFeaturePermission('compensation.view', PAYSLIP_READERS, resource('Employee')), async (req, res) => {
  try {
    const employee = await loadOwnEmployee(req, res); if (!employee) return;
    const rows = await EmployeeLic.findAll({ where: { employeeId: employee.id }, order: [['openingDate', 'DESC']] });
    const today = new Date();
    res.json({ data: rows.map((r) => ({ ...r.toJSON(), ...loans.licStatus(r, today) })) });
  } catch (err) { res.status(500).json({ status: 'error', message: err.message }); }
});

router.post('/:id/lic-policies', authenticate, requireFeaturePermission('compensation.prepare', LOAN_WRITERS, resource('Employee')), async (req, res) => {
  try {
    const employee = await loadOwnEmployee(req, res); if (!employee) return;
    const b = req.body || {};
    if (!b.openingDate) return res.status(400).json({ status: 'error', message: 'openingDate is required.' });
    if (!b.startedDate) return res.status(400).json({ status: 'error', message: 'startedDate is required.' });
    const deductionAmount = Number(b.deductionAmount);
    if (!(deductionAmount > 0)) return res.status(400).json({ status: 'error', message: 'deductionAmount must be positive.' });
    const sumAssuredAmount = Number(b.sumAssuredAmount);
    if (!(sumAssuredAmount > 0)) return res.status(400).json({ status: 'error', message: 'sumAssuredAmount must be positive.' });
    const row = await EmployeeLic.create({
      employeeId: employee.id,
      policyNumber: b.policyNumber ? String(b.policyNumber).slice(0, 100) : null,
      openingDate: b.openingDate, startedDate: b.startedDate, deductionAmount, sumAssuredAmount,
      maturityDate: b.maturityDate || null, closureDate: b.closureDate || null,
      remarks: b.remarks ? String(b.remarks).slice(0, 500) : null,
    });
    await require('../services/audit').audit(req, 'employee.lic.add', { organizationId: employee.organizationId, targetType: 'employee', targetId: employee.id, details: { deductionAmount, sumAssuredAmount } });
    res.status(201).json({ data: { ...row.toJSON(), ...loans.licStatus(row, new Date()) } });
  } catch (err) { res.status(400).json({ status: 'error', message: err.message }); }
});

router.put('/:id/lic-policies/:licId', authenticate, requireFeaturePermission('compensation.prepare', LOAN_EDIT_DELETE, resource('Employee')), async (req, res) => {
  try {
    const employee = await loadOwnEmployee(req, res); if (!employee) return;
    const row = await EmployeeLic.findOne({ where: { id: req.params.licId, employeeId: employee.id } });
    if (!row) return res.status(404).json({ status: 'error', message: 'LIC policy not found' });
    const b = req.body || {};
    if (b.deductionAmount !== undefined) row.deductionAmount = Number(b.deductionAmount);
    if (b.maturityDate !== undefined) row.maturityDate = b.maturityDate || null;
    if (b.closureDate !== undefined) row.closureDate = b.closureDate || null;
    if (b.remarks !== undefined) row.remarks = b.remarks ? String(b.remarks).slice(0, 500) : null;
    await row.save();
    res.json({ data: { ...row.toJSON(), ...loans.licStatus(row, new Date()) } });
  } catch (err) { res.status(400).json({ status: 'error', message: err.message }); }
});

// ---- Housing Loans ----
router.get('/:id/housing-loans', authenticate, requireFeaturePermission('compensation.view', PAYSLIP_READERS, resource('Employee')), async (req, res) => {
  try {
    const employee = await loadOwnEmployee(req, res); if (!employee) return;
    const rows = await EmployeeHousingLoan.findAll({ where: { employeeId: employee.id }, order: [['emiStartDate', 'DESC']] });
    const today = new Date();
    res.json({ data: rows.map((r) => ({ ...r.toJSON(), ...loans.housingLoanStatus(r, today) })) });
  } catch (err) { res.status(500).json({ status: 'error', message: err.message }); }
});

router.post('/:id/housing-loans', authenticate, requireFeaturePermission('hr.manage', HR_RECORDERS, resource('Employee')), async (req, res) => {
  try {
    const employee = await loadOwnEmployee(req, res); if (!employee) return;
    const b = req.body || {};
    const totalLoanAmount = Number(b.totalLoanAmount);
    if (!(totalLoanAmount > 0)) return res.status(400).json({ status: 'error', message: 'totalLoanAmount must be positive.' });
    if (b.interestRatePercent != null && b.interestRatePercent !== '') return res.status(400).json({ status: 'error', message: 'Interest is not calculated by this application.' });
    if (!b.emiStartDate) return res.status(400).json({ status: 'error', message: 'emiStartDate is required.' });
    if (!b.emiEndDate) return res.status(400).json({ status: 'error', message: 'emiEndDate is required.' });
    const start = new Date(b.emiStartDate + 'T00:00:00Z');
    const end = new Date(b.emiEndDate + 'T00:00:00Z');
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
      return res.status(400).json({ status: 'error', message: 'emiEndDate must be after emiStartDate.' });
    }
    const periodMonths = Math.max(1, loans.monthsBetween(start, end));
    const totalRepaymentAmount = Number(b.totalRepaymentAmount);
    const monthlyPayment = Number(b.monthlyPayment);
    loans.validateRepaymentTerms(totalLoanAmount, totalRepaymentAmount, monthlyPayment, periodMonths);
    const row = await EmployeeHousingLoan.create({
      employeeId: employee.id, totalLoanAmount, interestRatePercent: 0, totalRepaymentAmount, monthlyPayment,
      emiStartDate: b.emiStartDate, emiEndDate: b.emiEndDate, periodMonths,
      remarks: b.remarks ? String(b.remarks).slice(0, 500) : null,
    });
    await require('../services/audit').audit(req, 'employee.housing_loan.add', { organizationId: employee.organizationId, targetType: 'employee', targetId: employee.id, details: { totalLoanAmount, totalRepaymentAmount, monthlyPayment, periodMonths } });
    res.status(201).json({ data: { ...row.toJSON(), ...loans.housingLoanStatus(row, new Date()) } });
  } catch (err) { res.status(400).json({ status: 'error', message: err.message }); }
});

router.put('/:id/housing-loans/:loanId', authenticate, requireFeaturePermission('compensation.prepare', LOAN_EDIT_DELETE, resource('Employee')), async (req, res) => {
  try {
    const employee = await loadOwnEmployee(req, res); if (!employee) return;
    const row = await EmployeeHousingLoan.findOne({ where: { id: req.params.loanId, employeeId: employee.id } });
    if (!row) return res.status(404).json({ status: 'error', message: 'Housing Loan not found' });
    const b = req.body || {};
    if (b.closureDate !== undefined) row.closureDate = b.closureDate || null;
    if (b.remarks !== undefined) row.remarks = b.remarks ? String(b.remarks).slice(0, 500) : null;
    await row.save();
    res.json({ data: { ...row.toJSON(), ...loans.housingLoanStatus(row, new Date()) } });
  } catch (err) { res.status(400).json({ status: 'error', message: err.message }); }
});

// ---- Vehicle Loans ----
router.get('/:id/vehicle-loans', authenticate, requireFeaturePermission('compensation.view', PAYSLIP_READERS, resource('Employee')), async (req, res) => {
  try {
    const employee = await loadOwnEmployee(req, res); if (!employee) return;
    const rows = await EmployeeVehicleLoan.findAll({ where: { employeeId: employee.id }, order: [['startDate', 'DESC']] });
    const settings = await require('../services/payrollSettings').getSettings(employee.organizationId);
    const today = new Date();
    res.json({
      data: rows.map((r) => ({ ...r.toJSON(), ...loans.vehicleLoanStatus(r, today) })),
      allowMultiple: !!settings.vehicleLoanAllowMultiple,
    });
  } catch (err) { res.status(500).json({ status: 'error', message: err.message }); }
});

router.post('/:id/vehicle-loans', authenticate, requireFeaturePermission('hr.manage', HR_RECORDERS, resource('Employee')), async (req, res) => {
  try {
    const employee = await loadOwnEmployee(req, res); if (!employee) return;
    const b = req.body || {};
    const settings = await require('../services/payrollSettings').getSettings(employee.organizationId);

    // Off by default (org toggle) — an employee may only hold one
    // open (unclosed, not yet ended) Vehicle Loan at a time unless the
    // organisation has explicitly turned multiple loans on.
    if (!settings.vehicleLoanAllowMultiple) {
      const existing = await EmployeeVehicleLoan.findAll({ where: { employeeId: employee.id } });
      const today = new Date();
      if (existing.some((r) => loans.vehicleLoanStatus(r, today).active)) {
        return res.status(400).json({ status: 'error', message: 'This employee already has an active Vehicle Loan. The organisation has not enabled multiple Vehicle Loans (see Payroll Settings).' });
      }
    }

    const totalAmount = Number(b.totalAmount);
    if (!(totalAmount > 0)) return res.status(400).json({ status: 'error', message: 'totalAmount must be positive.' });
    if (!b.startDate) return res.status(400).json({ status: 'error', message: 'startDate is required.' });
    if (!b.endDate) return res.status(400).json({ status: 'error', message: 'endDate is required.' });
    const start = new Date(b.startDate + 'T00:00:00Z');
    const end = new Date(b.endDate + 'T00:00:00Z');
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
      return res.status(400).json({ status: 'error', message: 'endDate must be after startDate.' });
    }
    const periodMonths = Math.max(1, loans.monthsBetween(start, end));

    if (b.interestRatePercent != null && b.interestRatePercent !== '') return res.status(400).json({ status: 'error', message: 'Interest is not calculated by this application.' });
    const totalRepaymentAmount = Number(b.totalRepaymentAmount);
    const monthlyPayment = Number(b.monthlyPayment);
    loans.validateRepaymentTerms(totalAmount, totalRepaymentAmount, monthlyPayment, periodMonths);

    const row = await EmployeeVehicleLoan.create({
      employeeId: employee.id, totalAmount, vehicleType: b.vehicleType ? String(b.vehicleType).slice(0, 100) : null,
      startDate: b.startDate, endDate: b.endDate, periodMonths, interestRatePercent: null, emiAmount: monthlyPayment, totalRepaymentAmount, monthlyPayment,
      remarks: b.remarks ? String(b.remarks).slice(0, 500) : null,
    });
    await require('../services/audit').audit(req, 'employee.vehicle_loan.add', { organizationId: employee.organizationId, targetType: 'employee', targetId: employee.id, details: { totalAmount, totalRepaymentAmount, monthlyPayment, periodMonths } });
    res.status(201).json({ data: { ...row.toJSON(), ...loans.vehicleLoanStatus(row, new Date()) } });
  } catch (err) { res.status(400).json({ status: 'error', message: err.message }); }
});

router.put('/:id/vehicle-loans/:loanId', authenticate, requireFeaturePermission('compensation.prepare', LOAN_EDIT_DELETE, resource('Employee')), async (req, res) => {
  try {
    const employee = await loadOwnEmployee(req, res); if (!employee) return;
    const row = await EmployeeVehicleLoan.findOne({ where: { id: req.params.loanId, employeeId: employee.id } });
    if (!row) return res.status(404).json({ status: 'error', message: 'Vehicle Loan not found' });
    const b = req.body || {};
    if (b.closureDate !== undefined) row.closureDate = b.closureDate || null;
    if (b.remarks !== undefined) row.remarks = b.remarks ? String(b.remarks).slice(0, 500) : null;
    await row.save();
    res.json({ data: { ...row.toJSON(), ...loans.vehicleLoanStatus(row, new Date()) } });
  } catch (err) { res.status(400).json({ status: 'error', message: err.message }); }
});

// ---------------------------------------------------------------------
// Employee documents (PAN, Aadhar, Education Certificate, Photo, Others).
// Stored as bytes in the DB — see services/documents.js. Upload/delete use
// the same broad/narrow role split as the loan resources above: anyone in
// LOAN_WRITERS can add a document, only LOAN_EDIT_DELETE can remove one.
// ---------------------------------------------------------------------
router.get('/:id/documents', authenticate, requireFeaturePermission(['documents.view', 'self.documents'], PAYSLIP_READERS, resource('Employee')), async (req, res) => {
  try {
    const employee = await loadOwnEmployee(req, res); if (!employee) return;
    const rows = await documents.list(employee.id);
    res.json({ data: rows });
  } catch (err) { res.status(500).json({ status: 'error', message: err.message }); }
});

router.post('/:id/documents', authenticate, requireFeaturePermission('documents.manage', LOAN_WRITERS, resource('Employee')), async (req, res) => {
  try {
    const employee = await loadOwnEmployee(req, res); if (!employee) return;
    const b = req.body || {};
    const row = await documents.upload(employee.id, b, req.user.id);
    if (b.docType === 'PHOTO') { employee.photoAssetId = row.id; await employee.save(); }
    await require('../services/audit').audit(req, 'employee.document.upload', { organizationId: employee.organizationId, targetType: 'employee', targetId: employee.id, details: { docType: row.docType, sizeBytes: row.sizeBytes } });
    res.status(201).json({ data: { id: row.id, employeeId: row.employeeId, docType: row.docType, label: row.label, mimeType: row.mimeType, sizeBytes: row.sizeBytes, sha256: row.sha256, createdAt: row.createdAt } });
  } catch (err) { res.status(err.status || 400).json({ status: 'error', message: err.message }); }
});

router.get('/:id/documents/:docId/file', authenticate, requireFeaturePermission(['documents.view', 'self.documents'], PAYSLIP_READERS, resource('Employee')), async (req, res) => {
  try {
    const employee = await loadOwnEmployee(req, res); if (!employee) return;
    const row = await documents.get(employee.id, req.params.docId);
    if (!row) return res.status(404).json({ status: 'error', message: 'Document not found' });
    documents.send(res, row);
  } catch (err) { res.status(500).json({ status: 'error', message: err.message }); }
});

router.delete('/:id/documents/:docId', authenticate, requireFeaturePermission('documents.manage', LOAN_EDIT_DELETE, resource('Employee')), async (req, res) => {
  try {
    const employee = await loadOwnEmployee(req, res); if (!employee) return;
    const row = await documents.get(employee.id, req.params.docId);
    if (!row) return res.status(404).json({ status: 'error', message: 'Document not found' });
    await row.destroy();
    if (employee.photoAssetId === row.id) { employee.photoAssetId = null; await employee.save(); }
    await require('../services/audit').audit(req, 'employee.document.delete', { organizationId: employee.organizationId, targetType: 'employee', targetId: employee.id, details: { deletedId: row.id } });
    res.json({ status: 'ok', deleted: true });
  } catch (err) { res.status(400).json({ status: 'error', message: err.message }); }
});

// ---- Delete routes for every loan-style resource above (see registerDeleteRoute) ----
registerDeleteRoute('festival-advances', EmployeeFestivalAdvance, 'Festival Advance', 'employee.festival_advance.delete');
registerDeleteRoute('overdrafts', EmployeeOverdraft, 'Overdraft', 'employee.overdraft.delete');
registerDeleteRoute('recurring-deposits', EmployeeRecurringDeposit, 'Recurring Deposit', 'employee.recurring_deposit.delete');
registerDeleteRoute('lic-policies', EmployeeLic, 'LIC policy', 'employee.lic.delete');
registerDeleteRoute('housing-loans', EmployeeHousingLoan, 'Housing Loan', 'employee.housing_loan.delete');
registerDeleteRoute('vehicle-loans', EmployeeVehicleLoan, 'Vehicle Loan', 'employee.vehicle_loan.delete');

router.NON_PAY_EVENTS = NON_PAY_EVENTS;
router.employeeCrud = employeeCrud;

module.exports = router;

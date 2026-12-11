'use strict';

/**
 * Schema registry for importable modules.
 *
 * A schema is the only place that knows a module's destination field names.
 * The engine, mapping algorithm and validation are module-agnostic; adapters
 * in ./adapters turn a normalized record into business records.
 */

const field = (definition) => ({
  type: 'string',
  required: false,
  unique: false,
  aliases: [],
  normalization: [],
  constraints: {},
  ...definition,
});

const SCHEMAS = {
  employees: {
    moduleKey: 'employees',
    version: 1,
    displayName: 'Employee Import',
    primaryIdentifier: 'employeeCode',
    description: 'Create or update employee master records.',
    fields: [
      field({
        key: 'employeeCode', label: 'Employee Code', type: 'string', required: true, unique: true,
        aliases: ['emp id', 'staff id', 'employee no', 'employee number', 'emp code', 'employee id', 'code'],
        description: 'Stable employee identifier. Must be unique in the organisation.',
        normalization: ['trim', 'uppercase'], constraints: { maxLength: 32 },
      }),
      field({
        key: 'fullName', label: 'Full Name', type: 'string', required: true,
        aliases: ['name', 'staff name', 'employee name', 'emp name'],
        description: 'Employee full name.', constraints: { maxLength: 255 },
      }),
      field({
        key: 'joiningDate', label: 'Date of Joining', type: 'date', required: true,
        aliases: ['doj', 'date joined', 'joining date', 'date of joining'],
        description: 'Date on which service began.',
      }),
      field({
        key: 'postCode', label: 'Post Code', type: 'reference', required: true,
        aliases: ['post', 'post code', 'designation code', 'cadre code', 'post cadre'],
        reference: { entity: 'post', matchFields: ['code'] },
      }),
      field({
        key: 'branchCode', label: 'Branch Code', type: 'reference',
        aliases: ['branch', 'branch code', 'br code', 'unit code'],
        reference: { entity: 'branch', matchFields: ['code', 'name'] },
      }),
      field({
        key: 'departmentCode', label: 'Department Code', type: 'reference',
        aliases: ['department', 'dept', 'department code', 'dept code'],
        reference: { entity: 'department', matchFields: ['code'] },
      }),
      field({
        key: 'positionCode', label: 'Position Code', type: 'reference',
        aliases: ['position', 'designation', 'position code', 'designation'],
        reference: { entity: 'position', matchFields: ['code'] },
      }),
      field({ key: 'dateOfBirth', label: 'Date of Birth', type: 'date', aliases: ['dob', 'birth date', 'birthdate'] }),
      field({ key: 'dateOfAppointment', label: 'Date of Appointment', type: 'date', aliases: ['doa', 'appointment date'] }),
      field({
        key: 'gender', label: 'Gender', type: 'enum', aliases: ['sex'],
        constraints: { values: ['MALE', 'FEMALE', 'OTHER'] },
      }),
      field({
        key: 'employmentType', label: 'Employment Type', type: 'enum',
        aliases: ['employment type', 'employee type'],
        constraints: { values: ['REGULAR', 'PART_TIME_CONTINGENT'] },
      }),
      field({ key: 'educationalQualification', label: 'Educational Qualification', type: 'string', aliases: ['qualification', 'education'], constraints: { maxLength: 255 } }),
      field({ key: 'officeEmail', label: 'Office Email', type: 'email', aliases: ['official email', 'office mail'] }),
      field({ key: 'personalEmail', label: 'Personal Email', type: 'email', aliases: ['email', 'personal mail'] }),
      field({ key: 'panNumber', label: 'PAN Number', type: 'string', aliases: ['pan', 'pan no'], normalization: ['trim', 'uppercase'], constraints: { maxLength: 10, pattern: '^[A-Z]{5}[0-9]{4}[A-Z]$', patternMessage: 'PAN must use the format AAAAA0000A.' } }),
      field({ key: 'aadhaarNumber', label: 'Aadhaar Number', type: 'string', aliases: ['aadhaar', 'adhar', 'aadhaar no'], constraints: { maxLength: 12, pattern: '^[0-9]{12}$', patternMessage: 'Aadhaar must contain exactly 12 digits.' } }),
      field({ key: 'uanNumber', label: 'UAN Number', type: 'string', aliases: ['uan', 'uan no'], constraints: { maxLength: 12, pattern: '^[0-9]{12}$', patternMessage: 'UAN must contain exactly 12 digits.' } }),
      field({ key: 'pfNumber', label: 'PF Number', type: 'string', aliases: ['pf', 'pf no'], constraints: { maxLength: 64 } }),
      field({ key: 'bankName', label: 'Bank Name', type: 'string', aliases: ['bank', 'salary bank'], constraints: { maxLength: 255 } }),
      field({ key: 'bankAccountNumber', label: 'Bank Account Number', type: 'string', aliases: ['account number', 'account no', 'salary account number'], constraints: { maxLength: 64 } }),
      field({ key: 'bankIfsc', label: 'Bank IFSC', type: 'string', aliases: ['ifsc', 'ifsc code'], normalization: ['trim', 'uppercase'], constraints: { maxLength: 11, pattern: '^[A-Z]{4}0[A-Z0-9]{6}$', patternMessage: 'IFSC must use the format AAAA0XXXXXX.' } }),
    ],
  },

  departments: {
    moduleKey: 'departments',
    version: 1,
    displayName: 'Department Import',
    primaryIdentifier: 'code',
    description: 'Create departments inside an existing branch.',
    fields: [
      field({
        key: 'branchCode', label: 'Branch Code', type: 'reference', required: true,
        aliases: ['branch', 'branch code', 'unit code'],
        reference: { entity: 'branch', matchFields: ['code', 'name'] },
      }),
      field({
        key: 'code', label: 'Department Code', type: 'string', required: true, unique: true,
        aliases: ['dept code', 'department id'], normalization: ['trim', 'uppercase'], constraints: { maxLength: 32 },
      }),
      field({
        key: 'name', label: 'Department Name', type: 'string', required: true,
        aliases: ['department', 'dept name', 'department name'], constraints: { maxLength: 255 },
      }),
      field({ key: 'displayOrder', label: 'Display Order', type: 'integer', aliases: ['order', 'sort order'], constraints: { min: 0 } }),
    ],
  },

  branches: {
    moduleKey: 'branches',
    version: 1,
    displayName: 'Branch Import',
    primaryIdentifier: 'code',
    description: 'Create organisation branches and head-office units.',
    fields: [
      field({
        key: 'code', label: 'Branch Code', type: 'string', required: true, unique: true,
        aliases: ['branch code', 'unit code', 'code'], normalization: ['trim', 'uppercase'], constraints: { maxLength: 32 },
      }),
      field({ key: 'name', label: 'Branch Name', type: 'string', required: true, aliases: ['branch', 'branch name', 'unit name'], constraints: { maxLength: 255 } }),
      field({ key: 'number', label: 'Branch Number', type: 'string', aliases: ['branch no', 'unit number'], constraints: { maxLength: 32 } }),
      field({
        key: 'unitType', label: 'Unit Type', type: 'enum', aliases: ['type', 'branch type'],
        constraints: { values: ['HEAD_OFFICE', 'BRANCH'] },
      }),
      field({ key: 'isHeadOffice', label: 'Is Head Office', type: 'boolean', aliases: ['head office', 'is ho'] }),
      field({ key: 'displayOrder', label: 'Display Order', type: 'integer', aliases: ['order', 'sort order'], constraints: { min: 0 } }),
      field({ key: 'address', label: 'Address', type: 'string', aliases: ['branch address'], constraints: { maxLength: 2000 } }),
      field({ key: 'phone', label: 'Phone', type: 'phone', aliases: ['telephone', 'contact number'] }),
      field({ key: 'email', label: 'Email', type: 'email', aliases: ['branch email', 'mail'] }),
    ],
  },

  attendance: {
    moduleKey: 'attendance',
    version: 1,
    displayName: 'Attendance Import',
    primaryIdentifier: 'employeeCode',
    description: 'Monthly loss-of-pay attendance for payroll.',
    fields: [
      field({
        key: 'employeeCode', label: 'Employee Code', type: 'reference', required: true,
        aliases: ['emp id', 'staff id', 'employee no', 'emp code'],
        reference: { entity: 'employee', matchFields: ['empCode'] },
      }),
      field({ key: 'year', label: 'Year', type: 'integer', required: true, aliases: ['pay year', 'calendar year'], constraints: { min: 2000, max: 2100 } }),
      field({ key: 'month', label: 'Month', type: 'integer', required: true, aliases: ['pay month', 'month number'], constraints: { min: 1, max: 12 } }),
      field({ key: 'lopDays', label: 'LOP Days', type: 'decimal', required: true, aliases: ['loss of pay days', 'lop', 'absent days'], constraints: { min: 0, max: 31 } }),
      field({ key: 'remarks', label: 'Remarks', type: 'string', aliases: ['notes', 'comment'], constraints: { maxLength: 500 } }),
    ],
  },
};

function getSchema(moduleKey, version = 1) {
  const schema = SCHEMAS[moduleKey];
  if (!schema || Number(version) !== schema.version) return null;
  return schema;
}

function listSchemas() {
  return Object.values(SCHEMAS).map((schema) => ({
    moduleKey: schema.moduleKey,
    displayName: schema.displayName,
    version: schema.version,
    primaryIdentifier: schema.primaryIdentifier,
    description: schema.description,
    fieldCount: schema.fields.length,
  }));
}

module.exports = { SCHEMAS, getSchema, listSchemas };

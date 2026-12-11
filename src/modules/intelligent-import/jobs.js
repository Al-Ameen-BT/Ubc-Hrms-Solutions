'use strict';

const crypto = require('node:crypto');
const { Op } = require('sequelize');
const {
  sequelize, Organization, ImportJob, ImportMappingProfile,
  ImportStagingRecord, ImportValidationError, ImportExecutionLedger,
} = require('../../models');
const { parseFile } = require('./parser');
const { profileColumns } = require('./profiler');
const { getSchema, listSchemas } = require('./schemas');
const { getAdapter } = require('./adapters');
const { suggestMappings, validateMappings, sourceSignature } = require('./mapping');
const { saveFile, readFile } = require('./storage');
const { stageJob, updateStagedRecord } = require('./staging');
const { executeJob, audit } = require('./executor');
const runner = require('./runner');
const { ImportError } = require('./errors');

const IMPORT_MODES = ['INSERT', 'UPDATE', 'UPSERT'];

function scopeOrganization(actor, requested) {
  if (actor?.role === 'SUPER_ADMIN') {
    const organizationId = Number(requested);
    if (!organizationId) throw new ImportError('organizationId is required for a Super Admin import.', 400, 'IMPORT_ORGANISATION_REQUIRED');
    return organizationId;
  }
  if (!actor?.organizationId) throw new ImportError('Organisation context is required.', 403, 'IMPORT_ORGANISATION_REQUIRED');
  return actor.organizationId;
}

async function organizationFor(organizationId) {
  const organization = await Organization.findByPk(organizationId);
  if (!organization) throw new ImportError('Organisation not found.', 404, 'IMPORT_ORGANISATION_NOT_FOUND');
  return organization;
}

async function findJob(actor, jobUid, requestedOrganizationId) {
  const organizationId = scopeOrganization(actor, requestedOrganizationId);
  const job = await ImportJob.findOne({ where: { jobUid, organizationId } });
  if (!job) throw new ImportError('Import job not found.', 404, 'IMPORT_JOB_NOT_FOUND');
  return job;
}

function jobSummary(job) {
  return {
    jobUid: job.jobUid, moduleKey: job.moduleKey, schemaVersion: job.schemaVersion,
    importMode: job.importMode, status: job.status, originalFilename: job.originalFilename,
    totalRows: job.totalRows, processedRows: job.processedRows, validRows: job.validRows,
    warningRows: job.warningRows, rejectedRows: job.rejectedRows, insertedRows: job.insertedRows,
    updatedRows: job.updatedRows, skippedRows: job.skippedRows, createdAt: job.createdAt,
    startedAt: job.startedAt, completedAt: job.completedAt, errorMessage: job.errorMessage,
  };
}

async function createJob(actor, body = {}, requestedOrganizationId) {
  const organizationId = scopeOrganization(actor, requestedOrganizationId || body.organizationId);
  const schema = getSchema(body.moduleKey, body.schemaVersion || 1);
  if (!schema) throw new ImportError('Unknown import module or schema version.', 400, 'IMPORT_MODULE_UNKNOWN');
  const importMode = String(body.importMode || 'UPSERT').toUpperCase();
  if (!IMPORT_MODES.includes(importMode)) throw new ImportError('Import mode must be INSERT, UPDATE or UPSERT.', 400, 'IMPORT_MODE_UNSUPPORTED');
  const job = await ImportJob.create({
    jobUid: crypto.randomUUID(),
    organizationId,
    moduleKey: schema.moduleKey,
    schemaVersion: schema.version,
    uploadedBy: actor.id,
    importMode,
    status: 'CREATED',
    options: {
      skipEmptyRows: true, unknownColumns: 'ignore', duplicatePolicy: 'reject',
      validationPolicy: 'partial', ...(body.options || {}),
    },
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
  });
  await audit(job, actor, 'job.create', { moduleKey: schema.moduleKey, importMode });
  return job;
}

async function profileFor(parsed, rows, selectedSheet) {
  const sheet = parsed.sheets.find((item) => item.name === selectedSheet) || parsed.sheets[0];
  return {
    format: parsed.format,
    sheets: parsed.sheets.map((item) => ({ name: item.name, headerRow: item.headerRow, headers: item.headers, rowCount: item.rows.length })),
    columns: profileColumns(sheet.headers, sheet.rows),
    sampleRows: sheet.rows.slice(0, 20),
  };
}

async function uploadFile(actor, jobUid, buffer, { filename, sheetName, headerRow, organizationId } = {}) {
  const job = await findJob(actor, jobUid, organizationId);
  assertMutable(job);
  const parsed = await parseFile(buffer, { filename, sheetName, headerRow });
  const selected = parsed.sheets[0];
  const storageKey = await saveFile(job.jobUid, buffer, filename);
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  await ImportValidationError.destroy({ where: { importJobId: job.id } });
  await ImportStagingRecord.destroy({ where: { importJobId: job.id } });
  await job.update({
    originalFilename: String(filename || 'import').slice(0, 255),
    fileStorageKey: storageKey,
    fileSha256: sha256,
    fileFormat: parsed.format,
    selectedSheet: selected.name,
    headerRowIndex: selected.headerRow,
    profileData: await profileFor(parsed, selected.rows, selected.name),
    status: 'MAPPING_REQUIRED',
    mappingConfig: null,
    transformationConfig: null,
    totalRows: selected.rows.length,
    processedRows: 0, validRows: 0, warningRows: 0, rejectedRows: 0,
    insertedRows: 0, updatedRows: 0, skippedRows: 0, errorMessage: null,
  });
  await audit(job, actor, 'job.upload', { filename: job.originalFilename, rows: selected.rows.length, sha256 });
  return job;
}

function assertMutable(job) {
  if (['IMPORTING', 'VALIDATING', 'COMPLETED', 'COMPLETED_WITH_ERRORS', 'CANCELLED'].includes(job.status)) {
    throw new ImportError('This import job can no longer be changed.', 409, 'IMPORT_JOB_LOCKED');
  }
}

async function reparse(job) {
  const buffer = await readFile(job.fileStorageKey);
  const parsed = await parseFile(buffer, { filename: job.originalFilename, sheetName: job.selectedSheet, headerRow: job.headerRowIndex });
  return parsed.sheets[0];
}

async function reprofile(actor, jobUid, { sheetName, headerRow, organizationId } = {}) {
  const job = await findJob(actor, jobUid, organizationId);
  assertMutable(job);
  const parsed = await parseFile(await readFile(job.fileStorageKey), {
    filename: job.originalFilename,
    sheetName: sheetName || job.selectedSheet,
    headerRow: headerRow || job.headerRowIndex,
  });
  const selected = parsed.sheets[0];
  await job.update({
    selectedSheet: selected.name,
    headerRowIndex: selected.headerRow,
    profileData: await profileFor(parsed, selected.rows, selected.name),
    status: 'MAPPING_REQUIRED',
    mappingConfig: null,
    transformationConfig: null,
  });
  return job;
}

async function suggestForJob(actor, jobUid, requestedOrganizationId) {
  const job = await findJob(actor, jobUid, requestedOrganizationId);
  const schema = getSchema(job.moduleKey, job.schemaVersion);
  if (!schema) throw new ImportError('Unknown import module.', 400, 'IMPORT_MODULE_UNKNOWN');
  if (!job.profileData?.columns) throw new ImportError('Upload a file before requesting mappings.', 409, 'IMPORT_FILE_MISSING');
  const suggestion = suggestMappings(job.profileData.columns, schema);
  const signature = sourceSignature(job.profileData.columns.map((column) => column.source));
  const profiles = await ImportMappingProfile.findAll({
    where: { organizationId: job.organizationId, moduleKey: job.moduleKey, isActive: true, sourceSignature: signature },
    order: [['updatedAt', 'DESC']], limit: 10,
  });
  return {
    ...suggestion,
    sourceSignature: signature,
    profiles: profiles.map((profile) => ({ id: profile.id, profileName: profile.profileName, scope: profile.scope, updatedAt: profile.updatedAt })),
  };
}

async function saveMapping(actor, jobUid, body = {}, requestedOrganizationId) {
  const job = await findJob(actor, jobUid, requestedOrganizationId);
  assertMutable(job);
  const schema = getSchema(job.moduleKey, job.schemaVersion);
  if (!schema) throw new ImportError('Unknown import module.', 400, 'IMPORT_MODULE_UNKNOWN');
  let config = { mappings: body.mappings || [], ignoredColumns: body.ignoredColumns || [], transformations: body.transformations || {} };
  let dateFormat = body.dateFormat || null;
  let enumMap = body.enumMap || {};
  if (body.profileId) {
    const profile = await ImportMappingProfile.findOne({ where: { id: body.profileId, organizationId: job.organizationId, moduleKey: job.moduleKey, isActive: true } });
    if (!profile) throw new ImportError('Mapping profile not found.', 404, 'IMPORT_PROFILE_NOT_FOUND');
    // A profile fills the gaps; an explicitly supplied mapping always wins.
    config = {
      mappings: body.mappings || profile.mappingConfig?.mappings || [],
      ignoredColumns: body.ignoredColumns || profile.mappingConfig?.ignoredColumns || [],
      transformations: body.transformations || profile.mappingConfig?.transformations || {},
    };
    dateFormat = dateFormat || profile.transformationConfig?.dateFormat || null;
    enumMap = { ...(profile.transformationConfig?.enumMap || {}), ...enumMap };
  }
  const errors = validateMappings(config.mappings, schema);
  if (errors.length) throw new ImportError('Required fields are not mapped.', 400, 'IMPORT_MAPPING_REQUIRED', errors);
  await job.update({
    mappingConfig: config,
    transformationConfig: { transformations: config.transformations || {}, dateFormat, enumMap },
    status: 'READY_FOR_VALIDATION',
  });
  await audit(job, actor, 'job.mapping.save', { mappings: config.mappings.length, dateFormat });
  return job;
}

async function assertMapped(job) {
  const schema = getSchema(job.moduleKey, job.schemaVersion);
  const mappings = job.mappingConfig?.mappings || [];
  const errors = validateMappings(mappings, schema);
  if (errors.length) throw new ImportError('Required fields are not mapped.', 409, 'IMPORT_MAPPING_REQUIRED', errors);
  return { schema, mappings };
}

async function validateJob(actor, jobUid, { organizationId, access, dateFormat, enumMap } = {}) {
  const job = await findJob(actor, jobUid, organizationId);
  try {
    const { schema, mappings } = await assertMapped(job);
    const adapter = getAdapter(job.moduleKey);
    if (!adapter) throw new ImportError('Import module is not registered.', 400, 'IMPORT_MODULE_UNKNOWN');
    const organization = await organizationFor(job.organizationId);
    const selected = await reparse(job);
    const transformation = job.transformationConfig || {};
    const counts = await stageJob(job, schema, adapter, selected.rows, {
      mappings,
      transformations: transformation.transformations || {},
      dateFormat: dateFormat || transformation.dateFormat || null,
      enumMap: { ...(transformation.enumMap || {}), ...(enumMap || {}) },
      organization, actor, access,
    });
    const status = counts.rejected ? 'REVIEW_REQUIRED' : 'READY_TO_IMPORT';
    await job.update({ totalRows: counts.total, processedRows: 0, status, errorMessage: null });
    await audit(job, actor, 'job.validate.complete', counts);
    return job;
  } catch (error) {
    await job.update({ status: 'FAILED', errorMessage: String(error.message || 'Validation failed.').slice(0, 2000) });
    await audit(job, actor, 'job.validate.failed', { message: error.message });
    throw error;
  }
}

async function startValidation(actor, jobUid, options = {}) {
  const job = await findJob(actor, jobUid, options.organizationId);
  if (!['READY_FOR_VALIDATION', 'REVIEW_REQUIRED', 'READY_TO_IMPORT', 'FAILED', 'VALIDATING'].includes(job.status)) {
    throw new ImportError('Save a mapping before validating.', 409, 'IMPORT_MAPPING_REQUIRED');
  }
  if (job.status === 'VALIDATING' && !runner.isRunning(`${job.jobUid}:validate`)) {
    await job.update({ status: 'READY_FOR_VALIDATION' });
  }
  if (runner.isRunning(`${job.jobUid}:validate`)) throw new ImportError('Validation is already running.', 409, 'IMPORT_ALREADY_RUNNING');
  await job.update({ status: 'VALIDATING' });
  runner.enqueue(`${job.jobUid}:validate`, () => validateJob(actor, job.jobUid, options));
  return job;
}

async function startExecution(actor, jobUid, options = {}) {
  const job = await findJob(actor, jobUid, options.organizationId);
  if (job.status === 'COMPLETED' || job.status === 'COMPLETED_WITH_ERRORS') return job;
  if (runner.isRunning(`${job.jobUid}:execute`)) throw new ImportError('Import is already running.', 409, 'IMPORT_ALREADY_RUNNING');
  if (job.status === 'IMPORTING') await job.update({ status: 'READY_TO_IMPORT' });
  const resumable = job.status === 'FAILED' && job.processedRows > 0;
  if (!['READY_TO_IMPORT', 'REVIEW_REQUIRED'].includes(job.status) && !resumable) throw new ImportError('Validate the import before executing it.', 409, 'IMPORT_NOT_READY');
  if (options.validationPolicy === 'strict' && job.rejectedRows > 0) throw new ImportError('Strict validation blocks execution while rejected rows exist.', 409, 'IMPORT_HAS_REJECTED_ROWS');
  const organization = await organizationFor(job.organizationId);
  runner.enqueue(`${job.jobUid}:execute`, () => executeJob(job, actor, { ...options, organization }));
  return job;
}

async function getPreview(actor, jobUid, { organizationId, status, limit = 50, offset = 0 } = {}) {
  const job = await findJob(actor, jobUid, organizationId);
  const where = { importJobId: job.id };
  if (status) where.recordStatus = String(status).toUpperCase();
  const records = await ImportStagingRecord.findAll({ where, order: [['id', 'ASC']], limit: Math.min(Number(limit) || 50, 200), offset: Number(offset) || 0 });
  const errors = records.length ? await ImportValidationError.findAll({ where: { importJobId: job.id, stagingRecordId: { [Op.in]: records.map((record) => record.id) } } }) : [];
  const byRecord = new Map();
  for (const error of errors) {
    if (!byRecord.has(error.stagingRecordId)) byRecord.set(error.stagingRecordId, []);
    byRecord.get(error.stagingRecordId).push({ field: error.fieldKey, code: error.errorCode, severity: error.severity, message: error.message });
  }
  return {
    job: jobSummary(job),
    records: records.map((record) => ({
      id: record.id, sourceRow: record.sourceRowNumber, status: record.recordStatus,
      sourceData: record.sourceData, normalizedData: record.normalizedData,
      errors: byRecord.get(record.id) || [],
    })),
    total: await ImportStagingRecord.count({ where }),
  };
}

async function editStagedRecord(actor, jobUid, recordId, body = {}, requestedOrganizationId) {
  const job = await findJob(actor, jobUid, requestedOrganizationId);
  assertMutable(job);
  const schema = getSchema(job.moduleKey, job.schemaVersion);
  const adapter = getAdapter(job.moduleKey);
  const record = await updateStagedRecord(job, Number(recordId), body, {
    schema, adapter, organization: await organizationFor(job.organizationId), actor, access: body.access,
  });
  await audit(job, actor, 'job.record.edit', { recordId: record.id, status: record.recordStatus });
  return record;
}

async function revalidate(actor, jobUid, options = {}) {
  return startValidation(actor, jobUid, options);
}

async function listJobs(actor, { organizationId, limit = 25, offset = 0, status } = {}) {
  const orgId = scopeOrganization(actor, organizationId);
  const where = { organizationId: orgId };
  if (status) where.status = String(status).toUpperCase();
  const result = await ImportJob.findAndCountAll({ where, order: [['createdAt', 'DESC']], limit: Math.min(Number(limit) || 25, 100), offset: Number(offset) || 0 });
  return { jobs: result.rows.map(jobSummary), total: result.count };
}

async function getJob(actor, jobUid, requestedOrganizationId) {
  const job = await findJob(actor, jobUid, requestedOrganizationId);
  return jobSummary(job);
}

async function getReport(actor, jobUid, requestedOrganizationId) {
  const job = await findJob(actor, jobUid, requestedOrganizationId);
  const ERROR_LIMIT = 2000;
  const LEDGER_LIMIT = 50;
  const [errors, ledger, errorSummary] = await Promise.all([
    ImportValidationError.findAll({ where: { importJobId: job.id }, order: [['id', 'ASC']], limit: ERROR_LIMIT + 1 }),
    ImportExecutionLedger.findAll({ where: { importJobId: job.id }, order: [['id', 'ASC']], limit: LEDGER_LIMIT + 1 }),
    ImportValidationError.findAll({ where: { importJobId: job.id }, attributes: ['errorCode', [sequelize.fn('COUNT', sequelize.col('id')), 'count']], group: ['errorCode'] }),
  ]);
  const truncatedErrors = errors.length > ERROR_LIMIT;
  const truncatedLedger = ledger.length > LEDGER_LIMIT;
  const pageErrors = truncatedErrors ? errors.slice(0, ERROR_LIMIT) : errors;
  const pageLedger = truncatedLedger ? ledger.slice(0, LEDGER_LIMIT) : ledger;
  const stagingIds = [...new Set(pageErrors.map((error) => error.stagingRecordId).filter(Boolean))];
  const staged = stagingIds.length
    ? await ImportStagingRecord.findAll({ where: { id: { [Op.in]: stagingIds } }, attributes: ['id', 'sourceRowNumber'] })
    : [];
  const rowById = new Map(staged.map((record) => [record.id, record.sourceRowNumber]));
  return {
    job: jobSummary(job),
    summary: { total: job.totalRows, inserted: job.insertedRows, updated: job.updatedRows, skipped: job.skippedRows, rejected: job.rejectedRows },
    errorSummary: errorSummary.map((row) => ({ code: row.errorCode, count: Number(row.get('count')) })),
    truncated: { errors: truncatedErrors, ledger: truncatedLedger },
    errors: pageErrors.map((error) => ({
      row: rowById.get(error.stagingRecordId) ?? null,
      stagingRecordId: error.stagingRecordId,
      field: error.fieldKey, code: error.errorCode, severity: error.severity, message: error.message,
    })),
    ledger: pageLedger.map((entry) => ({ targetEntity: entry.targetEntity, targetRecordId: entry.targetRecordId, operation: entry.operationType })),
  };
}

async function cancelJob(actor, jobUid, requestedOrganizationId) {
  const job = await findJob(actor, jobUid, requestedOrganizationId);
  const running = runner.isRunning(`${job.jobUid}:validate`) || runner.isRunning(`${job.jobUid}:execute`);
  if (running && ['IMPORTING', 'VALIDATING'].includes(job.status)) {
    throw new ImportError('An import that is running cannot be cancelled.', 409, 'IMPORT_RUNNING_CANNOT_CANCEL');
  }
  if (!['CREATED', 'UPLOADED', 'MAPPING_REQUIRED', 'READY_FOR_VALIDATION', 'REVIEW_REQUIRED', 'READY_TO_IMPORT', 'FAILED', 'VALIDATING', 'IMPORTING'].includes(job.status)) {
    throw new ImportError('This import can no longer be cancelled.', 409, 'IMPORT_NOT_CANCELLABLE');
  }
  await job.update({ status: 'CANCELLED', completedAt: new Date(), errorMessage: 'Cancelled by user.' });
  await audit(job, actor, 'job.cancel', {});
  return job;
}

async function saveProfile(actor, body = {}, requestedOrganizationId) {
  const organizationId = scopeOrganization(actor, requestedOrganizationId || body.organizationId);
  const schema = getSchema(body.moduleKey, body.schemaVersion || 1);
  if (!schema) throw new ImportError('Unknown import module.', 400, 'IMPORT_MODULE_UNKNOWN');
  const sourceHeaders = Array.isArray(body.sourceHeaders) ? body.sourceHeaders.map(String) : [];
  if (!sourceHeaders.length) throw new ImportError('sourceHeaders is required.', 400, 'IMPORT_PROFILE_INVALID');
  const mappingConfig = body.mappingConfig || {};
  const errors = validateMappings(mappingConfig.mappings, schema);
  if (errors.length) throw new ImportError('Mapping profile is incomplete.', 400, 'IMPORT_MAPPING_REQUIRED', errors);
  const values = {
    organizationId, moduleKey: schema.moduleKey, schemaVersion: schema.version,
    profileName: String(body.profileName || 'Untitled profile').slice(0, 150),
    scope: ['PERSONAL', 'ORGANISATION', 'GLOBAL'].includes(body.scope) ? body.scope : 'ORGANISATION',
    sourceSignature: sourceSignature(sourceHeaders), sourceHeaders,
    mappingConfig, transformationConfig: body.transformationConfig || {},
    createdBy: actor.id, isActive: true,
  };
  if (body.id) {
    const profile = await ImportMappingProfile.findOne({ where: { id: body.id, organizationId } });
    if (!profile) throw new ImportError('Mapping profile not found.', 404, 'IMPORT_PROFILE_NOT_FOUND');
    await profile.update(values);
    return profile;
  }
  return ImportMappingProfile.create(values);
}

async function listProfiles(actor, { organizationId, moduleKey } = {}) {
  const orgId = scopeOrganization(actor, organizationId);
  const where = { organizationId: orgId, isActive: true };
  if (moduleKey) where.moduleKey = moduleKey;
  return ImportMappingProfile.findAll({ where, order: [['updatedAt', 'DESC']], limit: 100 });
}

async function deleteProfile(actor, profileId, requestedOrganizationId) {
  const organizationId = scopeOrganization(actor, requestedOrganizationId);
  const profile = await ImportMappingProfile.findOne({ where: { id: Number(profileId), organizationId } });
  if (!profile) throw new ImportError('Mapping profile not found.', 404, 'IMPORT_PROFILE_NOT_FOUND');
  await profile.update({ isActive: false });
  return profile;
}

module.exports = {
  listSchemas,
  createJob, uploadFile, reprofile, suggestForJob, saveMapping,
  validateJob, startValidation, startExecution, getPreview, editStagedRecord, revalidate,
  executeJob,
  listJobs, getJob, getReport, cancelJob,
  saveProfile, listProfiles, deleteProfile,
  findJob, scopeOrganization,
};

'use strict';

const { Op } = require('sequelize');
const { ImportStagingRecord, ImportValidationError } = require('../../models');
const { transformRecord, validateConstraints } = require('./validate');
const { ImportError } = require('./errors');

const CHUNK = 250;

async function deleteValidationErrors(jobId, transaction) {
  await ImportValidationError.destroy({ where: { importJobId: jobId }, transaction });
}

async function recount(job) {
  const [valid, warning, rejected, skipped] = await Promise.all([
    ImportStagingRecord.count({ where: { importJobId: job.id, recordStatus: 'VALID' } }),
    ImportStagingRecord.count({ where: { importJobId: job.id, recordStatus: 'WARNING' } }),
    ImportStagingRecord.count({ where: { importJobId: job.id, recordStatus: 'REJECTED' } }),
    ImportStagingRecord.count({ where: { importJobId: job.id, recordStatus: 'SKIPPED' } }),
  ]);
  await job.update({ validRows: valid, warningRows: warning, rejectedRows: rejected, skippedRows: skipped });
  return { valid, warning, rejected, skipped };
}

function evaluate(row, schema, adapter, ctx, state) {
  const { record, errors } = transformRecord(row, ctx.mappings, schema, ctx);
  const resolved = adapter.resolveReferences(record, { ...ctx, lookups: state.lookups });
  const allErrors = [...errors, ...resolved.errors, ...validateConstraints(resolved.record, schema)];
  const naturalKey = adapter.naturalKey(resolved.record);
  if (naturalKey) {
    if (state.seen.has(naturalKey)) {
      allErrors.push({ field: null, code: 'DUPLICATE_IN_FILE', message: `Duplicate record in this file: ${naturalKey}`, severity: 'error' });
    }
    state.seen.add(naturalKey);
  }
  const existing = adapter.findExisting(resolved.record, { ...ctx, lookups: state.lookups });
  if (ctx.mode === 'INSERT' && existing) {
    allErrors.push({ field: null, code: 'DUPLICATE_RECORD', message: `Record already exists: ${naturalKey}`, severity: 'error' });
  }
  if (ctx.mode === 'UPDATE' && !existing) {
    allErrors.push({ field: null, code: 'RECORD_NOT_FOUND', message: `Record was not found: ${naturalKey}`, severity: 'error' });
  }
  const recordStatus = allErrors.length ? 'REJECTED' : 'VALID';
  return {
    sourceRowNumber: row.__row,
    sourceData: row,
    normalizedData: resolved.record,
    recordStatus,
    validationSummary: allErrors.length ? { errors: allErrors.map((error) => error.code) } : {},
    errors: allErrors,
    naturalKey,
  };
}

async function stageJob(job, schema, adapter, rows, options) {
  if (!rows.length) throw new ImportError('File contains no data rows.', 400, 'IMPORT_EMPTY');
  const lookups = await adapter.loadLookups(job.organizationId, { rows, mappings: options.mappings });
  const ctx = {
    ...options,
    organizationId: job.organizationId,
    organization: options.organization,
    mode: job.importMode,
    lookups,
  };
  const state = { lookups, seen: new Set() };
  const staged = [];
  for (let index = 0; index < rows.length; index += CHUNK) {
    for (const row of rows.slice(index, index + CHUNK)) staged.push(evaluate(row, schema, adapter, ctx, state));
    if (index + CHUNK < rows.length) await new Promise((resolve) => setImmediate(resolve));
  }

  await ImportValidationError.destroy({ where: { importJobId: job.id } });
  await ImportStagingRecord.destroy({ where: { importJobId: job.id } });

  const created = [];
  for (let index = 0; index < staged.length; index += CHUNK) {
    const batch = await ImportStagingRecord.bulkCreate(staged.slice(index, index + CHUNK).map((item) => ({
      importJobId: job.id,
      organizationId: job.organizationId,
      sourceSheet: job.selectedSheet || 'Sheet1',
      sourceRowNumber: item.sourceRowNumber,
      sourceData: item.sourceData,
      normalizedData: item.normalizedData,
      recordStatus: item.recordStatus,
      validationSummary: item.validationSummary,
    })));
    created.push(...batch);
  }
  const stored = await ImportStagingRecord.findAll({
    where: { importJobId: job.id },
    attributes: ['id', 'sourceRowNumber'],
  });
  const idByRow = new Map(stored.map((row) => [row.sourceRowNumber, row.id]));
  const errors = [];
  staged.forEach((item) => {
    const stagingRecordId = idByRow.get(item.sourceRowNumber);
    for (const error of item.errors) {
      errors.push({
        importJobId: job.id,
        stagingRecordId,
        fieldKey: error.field || null,
        errorCode: error.code,
        severity: error.severity || 'error',
        message: error.message,
        originalValue: error.originalValue == null ? null : String(error.originalValue).slice(0, 2000),
      });
    }
  });
  for (let index = 0; index < errors.length; index += CHUNK) {
    await ImportValidationError.bulkCreate(errors.slice(index, index + CHUNK));
  }
  const counts = await recount(job);
  return { total: staged.length, ...counts };
}

async function updateStagedRecord(job, recordId, payload, options) {
  const record = await ImportStagingRecord.findOne({ where: { id: recordId, importJobId: job.id, organizationId: job.organizationId } });
  if (!record) throw new ImportError('Staged record not found.', 404, 'STAGING_RECORD_NOT_FOUND');
  if (['COMMITTED'].includes(record.recordStatus)) throw new ImportError('Committed records cannot be edited.', 409, 'RECORD_COMMITTED');
  const edits = payload.normalizedData || {};
  const mappings = job.mappingConfig?.mappings || [];
  const schema = options.schema;
  const adapter = options.adapter;
  const raw = { ...record.sourceData };
  for (const mapping of mappings) {
    if (Object.hasOwn(edits, mapping.destination)) raw[mapping.source] = edits[mapping.destination];
  }
  const transformation = job.transformationConfig || {};
  const transformed = transformRecord(raw, mappings, schema, {
    transformations: transformation.transformations || {},
    dateFormat: transformation.dateFormat || null,
    enumMap: transformation.enumMap || {},
    row: raw,
  });
  const lookups = await adapter.loadLookups(job.organizationId, { rows: [raw], mappings });
  const resolved = adapter.resolveReferences(transformed.record, { ...options, organizationId: job.organizationId, lookups });
  const errors = [...transformed.errors, ...resolved.errors, ...validateConstraints(resolved.record, schema)];
  const naturalKey = adapter.naturalKey(resolved.record);
  if (naturalKey) {
    const others = await ImportStagingRecord.findAll({
      where: {
        importJobId: job.id, id: { [Op.ne]: record.id },
        recordStatus: { [Op.in]: ['VALID', 'WARNING', 'REJECTED'] },
      },
      attributes: ['id', 'normalizedData'],
    });
    if (others.some((other) => adapter.naturalKey(other.normalizedData) === naturalKey)) {
      errors.push({ field: null, code: 'DUPLICATE_IN_FILE', message: `Duplicate record in this file: ${naturalKey}`, severity: 'error' });
    }
  }
  const existing = adapter.findExisting(resolved.record, { lookups });
  if (job.importMode === 'INSERT' && existing) errors.push({ field: null, code: 'DUPLICATE_RECORD', message: 'Record already exists.', severity: 'error' });
  if (job.importMode === 'UPDATE' && !existing) errors.push({ field: null, code: 'RECORD_NOT_FOUND', message: 'Record was not found.', severity: 'error' });
  const recordStatus = payload.recordStatus === 'SKIPPED' ? 'SKIPPED' : errors.length ? 'REJECTED' : 'VALID';
  await ImportValidationError.destroy({ where: { importJobId: job.id, stagingRecordId: record.id } });
  if (errors.length) {
    await ImportValidationError.bulkCreate(errors.map((error) => ({
      importJobId: job.id, stagingRecordId: record.id, fieldKey: error.field || null,
      errorCode: error.code, severity: 'error', message: error.message,
    })));
  }
  await record.update({
    sourceData: raw,
    normalizedData: resolved.record,
    recordStatus,
    validationSummary: errors.length ? { errors: errors.map((error) => error.code) } : {},
  });
  await recount(job);
  return record;
}

module.exports = { stageJob, updateStagedRecord, recount, deleteValidationErrors };

'use strict';

const { Op } = require('sequelize');
const {
  sequelize, ImportJob, ImportStagingRecord, ImportValidationError,
  ImportExecutionLedger, ImportAuditLog,
} = require('../../models');
const { getSchema } = require('./schemas');
const { getAdapter } = require('./adapters');
const { ImportError } = require('./errors');

const BATCH_SIZE = 500;

async function audit(job, actor, action, details = {}) {
  await ImportAuditLog.create({
    importJobId: job.id, organizationId: job.organizationId,
    actorUserId: actor.id, action, details,
  });
}

function summaryFrom(job) {
  return {
    total: job.totalRows, processed: job.processedRows, inserted: job.insertedRows,
    updated: job.updatedRows, skipped: job.skippedRows, rejected: job.rejectedRows,
  };
}

async function executeJob(job, actor, options = {}) {
  if (['COMPLETED', 'COMPLETED_WITH_ERRORS'].includes(job.status)) return summaryFrom(job);
  if (['IMPORTING', 'VALIDATING'].includes(job.status)) throw new ImportError('Import is already running.', 409, 'IMPORT_ALREADY_RUNNING');
  const resumable = job.status === 'FAILED' && job.processedRows > 0;
  if (!['READY_TO_IMPORT', 'REVIEW_REQUIRED'].includes(job.status) && !resumable) throw new ImportError('Validate the import before executing it.', 409, 'IMPORT_NOT_READY');
  if (options.validationPolicy === 'strict' && job.rejectedRows > 0) {
    throw new ImportError('Strict validation blocks execution while rejected rows exist.', 409, 'IMPORT_HAS_REJECTED_ROWS');
  }
  const schema = getSchema(job.moduleKey, job.schemaVersion);
  const adapter = getAdapter(job.moduleKey);
  if (!schema || !adapter) throw new ImportError('Import module is not registered.', 400, 'IMPORT_MODULE_UNKNOWN');

  await job.update({ status: 'IMPORTING', startedAt: new Date(), completedAt: null, errorMessage: null, idempotencyKey: options.idempotencyKey || job.idempotencyKey });
  await audit(job, actor, 'job.execute.start', { mode: job.importMode, policy: options.validationPolicy || 'partial' });

  let inserted = job.insertedRows || 0;
  let updated = job.updatedRows || 0;
  let skipped = job.skippedRows || 0;
  let processed = job.processedRows || 0;
  let batchNumber = 0;
  const failures = [];
  // Reference data is static for the life of one run; loading it per batch made
  // attendance import rescan the whole history table 100 times.
  const staged = await ImportStagingRecord.findAll({
    where: { importJobId: job.id, recordStatus: { [Op.in]: ['VALID', 'WARNING'] } },
    attributes: ['normalizedData'],
  });
  const lookups = await adapter.loadLookups(job.organizationId, { records: staged });

  try {
    while (true) {
      const records = await ImportStagingRecord.findAll({
        where: { importJobId: job.id, recordStatus: { [Op.in]: ['VALID', 'WARNING'] } },
        order: [['id', 'ASC']], limit: BATCH_SIZE,
      });
      if (!records.length) break;
      batchNumber += 1;
      for (const record of records) {
        let operation = null;
        try {
          await sequelize.transaction(async (transaction) => {
            const fresh = await ImportStagingRecord.findByPk(record.id, { transaction, lock: transaction.LOCK.UPDATE });
            const resolved = adapter.resolveReferences(fresh.normalizedData, {
              organizationId: job.organizationId, organization: options.organization,
              actor, access: options.access, lookups,
            });
            if (resolved.errors.length) throw new ImportError(resolved.errors[0].message, 400, resolved.errors[0].code);
            const existing = adapter.findExisting(resolved.record, { lookups });
            if (job.importMode === 'INSERT' && existing) throw new ImportError('Record already exists.', 409, 'DUPLICATE_RECORD');
            if (job.importMode === 'UPDATE' && !existing) throw new ImportError('Record was not found.', 404, 'RECORD_NOT_FOUND');
            const result = await adapter.commit(resolved.record, {
              organizationId: job.organizationId, organization: options.organization,
              actor, access: options.access, existing, mode: job.importMode, transaction,
            });
            await ImportExecutionLedger.create({
              importJobId: job.id, organizationId: job.organizationId, batchNumber,
              stagingRecordId: fresh.id, targetEntity: result.targetEntity,
              targetRecordId: result.targetId, operationType: result.operation,
              beforeState: result.before, afterState: result.after,
            }, { transaction });
            await fresh.update({ recordStatus: 'COMMITTED', operationType: result.operation, matchedRecordId: result.targetId }, { transaction });
            operation = result.operation;
          });
          if (operation === 'UPDATE') updated += 1; else inserted += 1;
        } catch (error) {
          const message = error.status ? error.message : 'Execution failed.';
          failures.push({ recordId: record.id, message });
          await ImportStagingRecord.update({ recordStatus: 'FAILED', validationSummary: { errors: [error.code || 'EXECUTION_FAILED'] } }, { where: { id: record.id } });
          await ImportValidationError.create({
            importJobId: job.id, stagingRecordId: record.id, fieldKey: null,
            errorCode: error.code || 'EXECUTION_FAILED', severity: 'error',
            message: message.slice(0, 2000),
          });
        }
        processed += 1;
      }
      await job.update({ processedRows: processed, insertedRows: inserted, updatedRows: updated, skippedRows: skipped });
      await audit(job, actor, 'job.execute.batch', { batchNumber, processed, inserted, updated, failed: failures.length });
      await new Promise((resolve) => setImmediate(resolve));
    }

    const finalStatus = failures.length ? 'COMPLETED_WITH_ERRORS' : 'COMPLETED';
    await job.update({
      status: finalStatus, completedAt: new Date(), processedRows: processed,
      insertedRows: inserted, updatedRows: updated, skippedRows: skipped,
      options: { ...(job.options || {}), executionFailures: failures.length },
    });
    await audit(job, actor, 'job.execute.complete', { status: finalStatus, inserted, updated, failed: failures.length });
    return { ...summaryFrom(job), failed: failures.length };
  } catch (error) {
    await job.update({
      status: 'FAILED', completedAt: new Date(), errorMessage: String(error.message || 'Import execution failed.').slice(0, 2000),
      processedRows: processed, insertedRows: inserted, updatedRows: updated,
    });
    await audit(job, actor, 'job.execute.failed', { message: error.message });
    throw error;
  }
}

module.exports = { executeJob, audit, BATCH_SIZE };

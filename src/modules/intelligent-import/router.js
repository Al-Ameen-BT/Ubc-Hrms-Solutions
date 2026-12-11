'use strict';

const express = require('express');
const { authenticate } = require('../../middleware/auth');
const { requireFeaturePermission } = require('../../middleware/permissions');
const jobs = require('./jobs');
const { ImportError } = require('./errors');

const router = express.Router();
const VIEWERS = ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN'];
const WRITERS = ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN'];

const view = requireFeaturePermission('imports.view', VIEWERS);
const create = requireFeaturePermission('imports.create', WRITERS);
const execute = requireFeaturePermission('imports.execute', WRITERS);
const profiles = requireFeaturePermission('imports.profiles', WRITERS);

router.use(authenticate);

function requestOrganization(req) {
  return req.body?.organizationId ?? req.query.organizationId;
}

function asyncRoute(handler) {
  return async (req, res) => {
    try {
      res.json({ data: await handler(req) });
    } catch (error) {
      if (!(error instanceof ImportError)) console.error('[intelligent-import]', error);
      res.status(error.status || 500).json({
        status: 'error',
        message: error.status ? error.message : 'Could not complete the import request.',
        code: error.code || 'IMPORT_ERROR',
        details: error.details || undefined,
      });
    }
  };
}

router.get('/schemas', view, asyncRoute(() => ({ modules: jobs.listSchemas() })));

router.post('/jobs', create, asyncRoute((req) => jobs.createJob(req.user, req.body, requestOrganization(req))));
router.get('/jobs', view, asyncRoute((req) => jobs.listJobs(req.user, {
  organizationId: req.query.organizationId,
  status: req.query.status,
  limit: req.query.limit,
  offset: req.query.offset,
})));
router.get('/jobs/:jobUid', view, asyncRoute((req) => jobs.getJob(req.user, req.params.jobUid, req.query.organizationId)));
router.get('/jobs/:jobUid/report', view, asyncRoute((req) => jobs.getReport(req.user, req.params.jobUid, req.query.organizationId)));
router.get('/jobs/:jobUid/preview', view, asyncRoute((req) => jobs.getPreview(req.user, req.params.jobUid, {
  organizationId: req.query.organizationId,
  status: req.query.status,
  limit: req.query.limit,
  offset: req.query.offset,
})));

router.post('/jobs/:jobUid/upload',
  create,
  express.raw({ type: () => true, limit: '25mb' }),
  asyncRoute((req) => jobs.uploadFile(req.user, req.params.jobUid, req.body, {
    filename: req.get('x-import-filename') || req.query.filename,
    sheetName: req.query.sheet,
    headerRow: req.query.headerRow,
    organizationId: req.query.organizationId,
  })));

router.post('/jobs/:jobUid/reprofile', create, asyncRoute((req) => jobs.reprofile(req.user, req.params.jobUid, {
  ...req.body, organizationId: requestOrganization(req),
})));
router.get('/jobs/:jobUid/mappings/suggest', create, asyncRoute((req) => jobs.suggestForJob(req.user, req.params.jobUid, req.query.organizationId)));
router.put('/jobs/:jobUid/mappings', create, asyncRoute((req) => jobs.saveMapping(req.user, req.params.jobUid, req.body, requestOrganization(req))));
router.post('/jobs/:jobUid/validate', execute, asyncRoute((req) => jobs.startValidation(req.user, req.params.jobUid, {
  ...req.body, organizationId: requestOrganization(req),
})));
router.post('/jobs/:jobUid/revalidate', execute, asyncRoute((req) => jobs.revalidate(req.user, req.params.jobUid, {
  ...req.body, organizationId: requestOrganization(req),
})));
router.put('/jobs/:jobUid/records/:recordId', create, asyncRoute((req) => jobs.editStagedRecord(req.user, req.params.jobUid, req.params.recordId, req.body, requestOrganization(req))));
router.post('/jobs/:jobUid/execute', execute, asyncRoute((req) => jobs.startExecution(req.user, req.params.jobUid, {
  ...req.body, organizationId: requestOrganization(req),
})));
router.post('/jobs/:jobUid/cancel', execute, asyncRoute((req) => jobs.cancelJob(req.user, req.params.jobUid, requestOrganization(req))));
router.delete('/jobs/:jobUid', execute, asyncRoute((req) => jobs.cancelJob(req.user, req.params.jobUid, requestOrganization(req))));

router.get('/profiles', profiles, asyncRoute(async (req) => ({ profiles: await jobs.listProfiles(req.user, {
  organizationId: req.query.organizationId, moduleKey: req.query.moduleKey,
}) })));
router.post('/profiles', profiles, asyncRoute((req) => jobs.saveProfile(req.user, req.body, requestOrganization(req))));
router.delete('/profiles/:profileId', profiles, asyncRoute((req) => jobs.deleteProfile(req.user, req.params.profileId, requestOrganization(req))));

module.exports = router;
module.exports.requestOrganization = requestOrganization;

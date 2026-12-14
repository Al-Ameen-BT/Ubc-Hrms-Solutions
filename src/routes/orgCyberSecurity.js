'use strict';

const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requireFeaturePermission } = require('../middleware/permissions');
const cyberSecurity = require('../services/cyberSecurity');

const router = express.Router();
router.use(authenticate);

function fail(res, err) {
  return res.status(err.status || 500).json({ status: 'error', message: err.message });
}

router.get(
  '/compliance',
  requireFeaturePermission(['hr.view', 'settings.view'], ['ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER']),
  async (req, res) => {
    try {
      const data = await cyberSecurity.getOrgCompliance({
        organizationId: req.user.organizationId,
        access: req.access,
        permissionCode: req.permissionCode,
      });
      res.json({ data });
    } catch (err) { fail(res, err); }
  }
);

router.put(
  '/settings',
  requireFeaturePermission(['hr.manage', 'settings.configure'], ['ORG_ADMIN', 'HR_ADMIN']),
  async (req, res) => {
    try {
      const data = await cyberSecurity.updateSettings({
        req,
        organizationId: req.user.organizationId,
        data: req.body,
      });
      res.json({ data });
    } catch (err) { fail(res, err); }
  }
);

module.exports = router;

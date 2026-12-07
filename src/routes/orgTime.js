'use strict';
const express = require('express');
const { requireFeaturePermission, resource } = require('../middleware/permissions');

const { Op } = require('sequelize');
const { scopedWhere } = require('../services/accessControl');
const { sequelize, EmployeeTimeEntry, Employee, AuditLog, OrganizationBranch } = require('../models');
const { authenticate } = require('../middleware/auth');
const biometric = require('../services/biometric');
const router = express.Router();
router.use(authenticate);

function getBranchScope(req, action) {
  const grant = req.access?.grants?.find(g => g.action === action && g.scope === 'SELECTED_BRANCHES');
  return grant ? grant.branchIds : null;
}

router.get('/', requireFeaturePermission('attendance.view', ['ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER']), async (req, res) => {
  try {
    const year = Number(req.query.year || new Date().getUTCFullYear());
    const month = Number(req.query.month || new Date().getUTCMonth() + 1);
    if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) return res.status(400).json({ status: 'error', message: 'Invalid year or month.' });
    const start = `${year}-${String(month).padStart(2, '0')}-01`;
    const end = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
    const rows = await EmployeeTimeEntry.findAll({ where: { ...scopedWhere(req.access, 'attendance.view', 'EmployeeTimeEntry'), localDate: { [Op.between]: [start, end] } }, include: [{ model: Employee, attributes: ['id', 'empCode', 'name'] }], order: [['localDate', 'DESC'], ['id', 'DESC']] });
    res.json({ data: rows });
  } catch (err) { res.status(500).json({ status: 'error', message: err.message }); }
});

router.get('/biometric-branches', requireFeaturePermission('attendance.view', ['ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER']), async (req, res) => {
  try {
    const branchIds = getBranchScope(req, 'attendance.view');
    const where = { organizationId: req.user.organizationId, status: 'ACTIVE' };
    if (Array.isArray(branchIds)) where.id = { [Op.in]: branchIds };
    const rows = await OrganizationBranch.findAll({ where, attributes: ['id', 'name', 'code'], order: [['name', 'ASC']] });
    res.json({ data: rows });
  } catch (err) { res.status(500).json({ status: 'error', message: err.message }); }
});

router.get('/biometric-devices', requireFeaturePermission('attendance.view', ['ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER']), async (req, res) => {
  try {
    const data = await biometric.listDevices({
      organizationId: req.user.organizationId,
      branchIds: getBranchScope(req, 'attendance.view'),
    });
    res.json({ data });
  } catch (err) { res.status(err.status || 500).json({ status: 'error', message: err.message }); }
});

router.post('/biometric-devices', requireFeaturePermission('attendance.manage', ['ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER']), async (req, res) => {
  try {
    const data = await biometric.registerDevice({
      organizationId: req.user.organizationId,
      branchId: req.body?.branchId,
      deviceName: req.body?.deviceName,
      serialNumber: req.body?.serialNumber,
      vendor: req.body?.vendor,
      ipAddress: req.body?.ipAddress,
      locationLabel: req.body?.locationLabel,
      branchIds: getBranchScope(req, 'attendance.manage'),
      actor: req.user,
    });
    res.status(201).json({ data });
  } catch (err) { res.status(err.status || 500).json({ status: 'error', message: err.message }); }
});

router.post('/biometric-devices/:id/rotate-key', requireFeaturePermission('attendance.manage', ['ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER']), async (req, res) => {
  try {
    const data = await biometric.rotateDeviceKey({
      organizationId: req.user.organizationId,
      deviceId: req.params.id,
      branchIds: getBranchScope(req, 'attendance.manage'),
      actor: req.user,
    });
    res.json({ data });
  } catch (err) { res.status(err.status || 500).json({ status: 'error', message: err.message }); }
});

router.put('/biometric-devices/:id/status', requireFeaturePermission('attendance.manage', ['ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER']), async (req, res) => {
  try {
    const data = await biometric.setDeviceStatus({
      organizationId: req.user.organizationId,
      deviceId: req.params.id,
      status: req.body?.status,
      branchIds: getBranchScope(req, 'attendance.manage'),
      actor: req.user,
    });
    res.json({ data });
  } catch (err) { res.status(err.status || 500).json({ status: 'error', message: err.message }); }
});

router.get('/biometric-punches', requireFeaturePermission('attendance.view', ['ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER']), async (req, res) => {
  try {
    const data = await biometric.listBranchPunches({
      organizationId: req.user.organizationId,
      branchIds: getBranchScope(req, 'attendance.view'),
      branchId: req.query.branchId || null,
      deviceId: req.query.deviceId || null,
      date: req.query.date || null,
      syncStatus: req.query.syncStatus || null,
      limit: req.query.limit || 100,
    });
    res.json({ data });
  } catch (err) { res.status(err.status || 500).json({ status: 'error', message: err.message }); }
});

router.put('/:id/correct', requireFeaturePermission('attendance.manage', ['ORG_ADMIN', 'HR_ADMIN', 'HR_OFFICER'], resource('EmployeeTimeEntry')), async (req, res) => {
  try {
    const row = await EmployeeTimeEntry.findOne({ where: { id: req.params.id, organizationId: req.user.organizationId } });
    if (!row) return res.status(404).json({ status: 'error', message: 'Time entry not found.' });
    const reason = String(req.body?.reason || '').trim();
    if (!reason || reason.length > 500) return res.status(400).json({ status: 'error', message: 'Correction reason is required.' });
    const checkInAt = req.body.checkInAt === undefined ? row.checkInAt : new Date(req.body.checkInAt);
    const checkOutAt = req.body.checkOutAt === undefined ? row.checkOutAt : (req.body.checkOutAt ? new Date(req.body.checkOutAt) : null);
    if (Number.isNaN(checkInAt?.getTime()) || (checkOutAt && (Number.isNaN(checkOutAt.getTime()) || checkOutAt < checkInAt))) return res.status(400).json({ status: 'error', message: 'Invalid check-in/out timestamps.' });
    const previous = { checkInAt: row.checkInAt, checkOutAt: row.checkOutAt };
    const changed = await sequelize.transaction(async transaction => {
      const [count] = await EmployeeTimeEntry.update({ checkInAt, checkOutAt, correctedBy: req.user.id, correctionReason: reason }, {
        where: { id: row.id, organizationId: req.user.organizationId, checkInAt: row.checkInAt, checkOutAt: row.checkOutAt }, transaction,
      });
      if (!count) return false;
      await AuditLog.create({ organizationId: req.user.organizationId, actorUserId: req.user.id, actorEmail: req.user.email,
        action: 'employee_time.correct', targetType: 'employee_time_entry', targetId: String(row.id),
        details: { previous, current: { checkInAt, checkOutAt }, reason }, ip: req.ip }, { transaction });
      return true;
    });
    if (!changed) return res.status(409).json({ status: 'error', message: 'This time entry has already changed. Reload before correcting it.' });
    await row.reload();
    res.json({ data: row });
  } catch (err) { res.status(500).json({ status: 'error', message: err.message }); }
});
module.exports = router;

'use strict';

const crypto = require('crypto');
const { Op } = require('sequelize');
const {
  sequelize,
  BiometricDevice,
  BiometricPunchLog,
  OrganizationBranch,
  Employee,
  EmployeeTimeEntry,
  AuditLog,
} = require('../models');

const VENDORS = new Set(['ZKTECO', 'ESSL', 'MANTRA', 'HIKVISION', 'MATRIX', 'GENERIC_PUSH']);
const VERIFY_MODES = new Set(['FINGERPRINT', 'FACE', 'CARD', 'PIN', 'UNKNOWN']);
const PUNCH_TYPES = new Set(['IN', 'OUT', 'AUTO']);

function hashKey(rawKey) {
  return crypto.createHash('sha256').update(String(rawKey || '')).digest('hex');
}

function generateDeviceKey() {
  const raw = `bio_${crypto.randomBytes(24).toString('hex')}`;
  return { raw, hash: hashKey(raw), prefix: raw.slice(0, 12) };
}

function toISTDate(dateObj) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(dateObj);
}

function fail(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  throw err;
}

async function authenticateDevice(rawKey) {
  const key = String(rawKey || '').trim();
  if (!key.startsWith('bio_') || key.length < 20) return null;
  const device = await BiometricDevice.findOne({
    where: { apiKeyHash: hashKey(key), status: 'ACTIVE' },
    include: [{ model: OrganizationBranch, attributes: ['id', 'name', 'code'] }],
  });
  return device || null;
}

async function listDevices({ organizationId, branchIds = null }) {
  const where = { organizationId: Number(organizationId) };
  if (Array.isArray(branchIds) && branchIds.length) {
    where.branchId = { [Op.in]: branchIds };
  }
  const rows = await BiometricDevice.findAll({
    where,
    attributes: { exclude: ['apiKeyHash'] },
    include: [{ model: OrganizationBranch, attributes: ['id', 'name', 'code'] }],
    order: [['id', 'DESC']],
  });
  const now = Date.now();
  return rows.map(r => {
    const json = r.toJSON();
    const hb = json.lastHeartbeatAt ? new Date(json.lastHeartbeatAt).getTime() : 0;
    const lp = json.lastPunchAt ? new Date(json.lastPunchAt).getTime() : 0;
    const recent = Math.max(hb, lp);
    json.online = json.status === 'ACTIVE' && recent > 0 && (now - recent) <= 15 * 60 * 1000;
    return json;
  });
}

async function registerDevice({ organizationId, branchId, deviceName, serialNumber, vendor = 'GENERIC_PUSH', ipAddress = null, locationLabel = null, branchIds = null, actor }) {
  const bId = Number(branchId);
  if (!bId) fail('branchId is required');
  if (Array.isArray(branchIds) && branchIds.length && !branchIds.includes(bId)) {
    fail('You do not have access to register a device for this branch', 403);
  }
  const branch = await OrganizationBranch.findOne({ where: { id: bId, organizationId: Number(organizationId), status: 'ACTIVE' } });
  if (!branch) fail('Active organisation branch not found', 404);

  const name = String(deviceName || '').trim().slice(0, 120);
  const serial = String(serialNumber || '').trim().slice(0, 100);
  if (!name || !serial) fail('deviceName and serialNumber are required');

  const cleanVendor = VENDORS.has(String(vendor).toUpperCase()) ? String(vendor).toUpperCase() : 'GENERIC_PUSH';
  const existing = await BiometricDevice.findOne({ where: { organizationId: Number(organizationId), serialNumber: serial } });
  if (existing) fail(`A biometric machine with serial "${serial}" is already registered`, 409);

  const key = generateDeviceKey();
  const device = await sequelize.transaction(async transaction => {
    const created = await BiometricDevice.create({
      organizationId: Number(organizationId),
      branchId: branch.id,
      deviceName: name,
      serialNumber: serial,
      vendor: cleanVendor,
      ipAddress: ipAddress ? String(ipAddress).trim().slice(0, 64) : null,
      locationLabel: locationLabel ? String(locationLabel).trim().slice(0, 160) : null,
      apiKeyHash: key.hash,
      apiKeyPrefix: key.prefix,
      status: 'ACTIVE',
      createdBy: actor?.id || null,
    }, { transaction });

    await AuditLog.create({
      organizationId: Number(organizationId),
      actorUserId: actor?.id || null,
      actorEmail: actor?.email || null,
      action: 'biometric_device.register',
      targetType: 'biometric_device',
      targetId: String(created.id),
      details: { branchId: branch.id, serialNumber: serial, vendor: cleanVendor },
    }, { transaction });

    return created;
  });

  const safe = device.toJSON();
  delete safe.apiKeyHash;
  return { device: safe, branchName: branch.name, deviceApiKey: key.raw };
}

async function rotateDeviceKey({ organizationId, deviceId, branchIds = null, actor }) {
  const where = { id: Number(deviceId), organizationId: Number(organizationId) };
  if (Array.isArray(branchIds) && branchIds.length) where.branchId = { [Op.in]: branchIds };
  const device = await BiometricDevice.findOne({ where });
  if (!device) fail('Biometric device not found', 404);

  const key = generateDeviceKey();
  await device.update({ apiKeyHash: key.hash, apiKeyPrefix: key.prefix });
  await AuditLog.create({
    organizationId: Number(organizationId),
    actorUserId: actor?.id || null,
    actorEmail: actor?.email || null,
    action: 'biometric_device.rotate_key',
    targetType: 'biometric_device',
    targetId: String(device.id),
    details: { serialNumber: device.serialNumber },
  });
  return { id: device.id, apiKeyPrefix: key.prefix, deviceApiKey: key.raw };
}

async function setDeviceStatus({ organizationId, deviceId, status, branchIds = null, actor }) {
  if (!['ACTIVE', 'DISABLED'].includes(status)) fail('status must be ACTIVE or DISABLED');
  const where = { id: Number(deviceId), organizationId: Number(organizationId) };
  if (Array.isArray(branchIds) && branchIds.length) where.branchId = { [Op.in]: branchIds };
  const device = await BiometricDevice.findOne({ where });
  if (!device) fail('Biometric device not found', 404);

  await device.update({ status });
  await AuditLog.create({
    organizationId: Number(organizationId),
    actorUserId: actor?.id || null,
    actorEmail: actor?.email || null,
    action: 'biometric_device.status',
    targetType: 'biometric_device',
    targetId: String(device.id),
    details: { status },
  });
  const safe = device.toJSON();
  delete safe.apiKeyHash;
  return safe;
}

async function recordHeartbeat(device) {
  const now = new Date();
  await device.update({ lastHeartbeatAt: now });
  return {
    ok: true,
    serverTime: now.toISOString(),
    deviceId: device.id,
    deviceName: device.deviceName,
    branchId: device.branchId,
    branchName: device.OrganizationBranch?.name || null,
  };
}

async function ingestPunches(device, input) {
  const rawList = Array.isArray(input?.punches) ? input.punches : (Array.isArray(input) ? input : [input]);
  if (!rawList.length || rawList.length > 500) {
    fail('Provide between 1 and 500 punch records per request');
  }

  let recorded = 0;
  let duplicates = 0;
  let unmatched = 0;
  let latestPunchAt = device.lastPunchAt ? new Date(device.lastPunchAt) : null;

  for (const item of rawList) {
    const code = String(item?.empCode ?? item?.employeeCode ?? item?.userId ?? item?.biometricUserCode ?? '').trim().slice(0, 64);
    const tsRaw = item?.punchAt ?? item?.timestamp ?? item?.punchTime;
    const punchAt = tsRaw ? new Date(tsRaw) : new Date();
    if (!code || Number.isNaN(punchAt.getTime())) continue;

    const localDate = toISTDate(punchAt);
    const rawType = String(item?.punchType ?? item?.status ?? 'AUTO').toUpperCase();
    const punchType = PUNCH_TYPES.has(rawType) ? rawType : (rawType === '0' ? 'IN' : rawType === '1' ? 'OUT' : 'AUTO');
    const rawMode = String(item?.verifyMode ?? 'FINGERPRINT').toUpperCase();
    const verifyMode = VERIFY_MODES.has(rawMode) ? rawMode : 'UNKNOWN';

    const existing = await BiometricPunchLog.findOne({
      where: { deviceId: device.id, biometricUserCode: code, punchAt },
    });
    if (existing) {
      duplicates += 1;
      continue;
    }

    const employee = await Employee.findOne({
      where: { organizationId: device.organizationId, empCode: code, status: 'ACTIVE' },
      attributes: ['id', 'empCode', 'name', 'branchId'],
    });

    const syncStatus = employee ? 'RECORDED' : 'UNMATCHED_EMPLOYEE';
    await sequelize.transaction(async transaction => {
      await BiometricPunchLog.create({
        organizationId: device.organizationId,
        branchId: device.branchId,
        deviceId: device.id,
        employeeId: employee ? employee.id : null,
        biometricUserCode: code,
        punchAt,
        localDate,
        punchType,
        verifyMode,
        syncStatus,
        rawPayload: item,
      }, { transaction });

      if (employee) {
        const entry = await EmployeeTimeEntry.findOne({
          where: { employeeId: employee.id, localDate },
          transaction,
        });
        if (!entry) {
          await EmployeeTimeEntry.create({
            organizationId: device.organizationId,
            employeeId: employee.id,
            localDate,
            checkInAt: punchAt,
            checkOutAt: punchType === 'OUT' ? punchAt : null,
          }, { transaction });
        } else {
          const updates = {};
          if (punchAt < new Date(entry.checkInAt)) {
            updates.checkInAt = punchAt;
          } else if (punchAt > new Date(entry.checkInAt) && (!entry.checkOutAt || punchAt > new Date(entry.checkOutAt))) {
            updates.checkOutAt = punchAt;
          }
          if (Object.keys(updates).length) {
            await entry.update(updates, { transaction });
          }
        }
      }
    });

    if (employee) recorded += 1;
    else unmatched += 1;

    if (!latestPunchAt || punchAt > latestPunchAt) latestPunchAt = punchAt;
  }

  await device.update({
    lastHeartbeatAt: new Date(),
    lastPunchAt: latestPunchAt,
    lastSyncCount: recorded + unmatched,
  });

  return { recorded, duplicates, unmatched, totalProcessed: rawList.length };
}

async function listBranchPunches({ organizationId, branchIds = null, branchId = null, deviceId = null, date = null, syncStatus = null, limit = 100 }) {
  const where = { organizationId: Number(organizationId) };
  if (Array.isArray(branchIds) && branchIds.length) {
    where.branchId = { [Op.in]: branchIds };
  }
  if (branchId) {
    const b = Number(branchId);
    if (Array.isArray(branchIds) && branchIds.length && !branchIds.includes(b)) {
      fail('You do not have access to this branch', 403);
    }
    where.branchId = b;
  }
  if (deviceId) where.deviceId = Number(deviceId);
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) where.localDate = date;
  if (syncStatus) where.syncStatus = syncStatus;

  return BiometricPunchLog.findAll({
    where,
    include: [
      { model: Employee, attributes: ['id', 'empCode', 'name', 'designation'] },
      { model: OrganizationBranch, attributes: ['id', 'name', 'code'] },
      { model: BiometricDevice, attributes: ['id', 'deviceName', 'serialNumber', 'vendor'] },
    ],
    order: [['punchAt', 'DESC'], ['id', 'DESC']],
    limit: Math.min(Math.max(Number(limit) || 100, 1), 250),
  });
}

module.exports = {
  authenticateDevice,
  listDevices,
  registerDevice,
  rotateDeviceKey,
  setDeviceStatus,
  recordHeartbeat,
  ingestPunches,
  listBranchPunches,
};

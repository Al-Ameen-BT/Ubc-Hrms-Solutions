'use strict';

const express = require('express');
const biometric = require('../services/biometric');

const router = express.Router();

async function requireBiometricDevice(req, res, next) {
  try {
    const bearer = req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7).trim() : '';
    const key = req.headers['x-device-key'] || bearer;
    const device = await biometric.authenticateDevice(key);
    if (!device) {
      return res.status(401).json({ status: 'error', message: 'Invalid or disabled biometric device key.' });
    }
    req.biometricDevice = device;
    return next();
  } catch (err) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
}

router.use(requireBiometricDevice);

router.post('/heartbeat', async (req, res) => {
  try {
    const data = await biometric.recordHeartbeat(req.biometricDevice);
    res.json({ data });
  } catch (err) {
    res.status(err.status || 500).json({ status: 'error', message: err.message });
  }
});

router.post('/punch', async (req, res) => {
  try {
    const data = await biometric.ingestPunches(req.biometricDevice, req.body || {});
    res.status(201).json({ data });
  } catch (err) {
    res.status(err.status || 500).json({ status: 'error', message: err.message });
  }
});

module.exports = router;

'use strict';

const express = require('express');
const { authenticate, requireRole } = require('../middleware/auth');
const cyberSecurity = require('../services/cyberSecurity');
const { sendError } = require('../services/userAdmin');

const router = express.Router();
router.use(authenticate, requireRole('SUPER_ADMIN'));

const handle = (work, status = 200) => async (req, res) => {
  try {
    res.status(status).json({ data: await work(req) });
  } catch (error) {
    sendError(res, error);
  }
};

router.get('/content', handle(() => cyberSecurity.listPlatformContent()));

router.post('/modules', handle(req => cyberSecurity.createPlatformModule(req.body, req.user), 201));
router.put('/modules/:id', handle(req => cyberSecurity.updatePlatformModule(req.params.id, req.body, req.user)));
router.delete('/modules/:id', handle(req => cyberSecurity.deletePlatformModule(req.params.id, req.user)));

router.post('/questions', handle(req => cyberSecurity.createPlatformQuestion(req.body, req.user), 201));
router.put('/questions/:id', handle(req => cyberSecurity.updatePlatformQuestion(req.params.id, req.body, req.user)));
router.delete('/questions/:id', handle(req => cyberSecurity.deletePlatformQuestion(req.params.id, req.user)));

module.exports = router;

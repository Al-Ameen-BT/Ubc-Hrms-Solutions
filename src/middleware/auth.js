'use strict';

const { verifyToken, hasActiveEmployeeLink } = require('../services/authService');
const { checkOrgAccess } = require('../services/orgAccess');
const { User, Organization, EmployeeMobileDevice } = require('../models');
const dpdpAcknowledgements = require('../services/dpdpAcknowledgements');

/**
 * Verifies the Bearer token and attaches req.user = { id, role, organizationId }.
 * Re-loads the user row (rather than trusting the token's claims blindly) so
 * a deactivated user is rejected immediately rather than at next token expiry.
 *
 * Also re-checks the user's organization on every request (not just at
 * login): if a Super Admin suspends a bank or its license lapses mid-
 * session, existing tokens stop working on the very next call instead of
 * staying valid until they expire. verifyToken() itself rejects an MFA
 * challenge token here (wrong `typ`), so a leaked mid-login token can't be
 * replayed as a Bearer token.
 */
async function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({ status: 'error', message: 'Missing or malformed Authorization header (expected: Bearer <token>)' });
  }
  try {
    const payload = verifyToken(token);
    const user = await User.findByPk(payload.sub);
    if (!user) {
      return res.status(401).json({ status: 'error', message: 'User not found or inactive' });
    }
    if (!Number.isInteger(payload.av) || payload.av !== user.accessVersion) {
      return res.status(401).json({ status: 'error', code: 'ACCESS_CHANGED', message: 'Your access has changed. Sign in again; mobile devices must scan a new portal QR code.' });
    }
    if (user.status !== 'ACTIVE') return res.status(401).json({ status: 'error', message: 'User not found or inactive' });
    if (payload.deviceId) {
      const device = await EmployeeMobileDevice.findOne({ where: { id: payload.deviceId, userId: user.id, organizationId: user.organizationId, revokedAt: null } });
      const linked = await hasActiveEmployeeLink(user);
      if (!device || !linked) return res.status(401).json({ status: 'error', code: 'DEVICE_REVOKED', message: 'This device is no longer linked. Scan a new QR code from your portal.' });
    }
    let accessControlMode = null;
    if (user.organizationId) {
      const org = await Organization.findByPk(user.organizationId);
      const access = checkOrgAccess(org);
      accessControlMode = org?.accessControlMode || null;
      if (!access.ok) {
        return res.status(403).json({ status: 'error', code: access.code, message: access.message });
      }
    }
    req.user = {
      id: user.id,
      role: user.role,
      organizationId: user.organizationId,
      employeeId: user.employeeId,
      email: user.email,
      name: user.name,
      deviceId: payload.deviceId || null,
      dpdpPending: Boolean(payload.dpdpPending),
      accessControlMode,
      accessVersion: user.accessVersion,
    };
    if (user.organizationId && user.employeeId) {
      const channel = payload.deviceId ? 'MOBILE' : 'WEB';
      const status = await dpdpAcknowledgements.acknowledgementStatus({ user, channel });
      req.user.dpdpPending = !status.isCurrent;
    }
    if (req.user.dpdpPending) {
      const route = `${req.baseUrl}${req.path}`;
      const allowedRoutes = new Set([
        'GET /api/v1/me/dpdp',
        'GET /api/v1/me/dpdp/notices',
        'POST /api/v1/me/dpdp/acknowledge',
        'POST /api/v1/auth/change-password',
        'GET /api/v1/auth/me',
      ]);
      const isAllowed = req._allowDpdpPending || allowedRoutes.has(`${req.method} ${route}`);
      if (!isAllowed) {
        return res.status(403).json({
          status: 'error',
          code: 'DPDP_ACKNOWLEDGEMENT_REQUIRED',
          message: 'DPDP compliance acknowledgement is required before proceeding.',
        });
      }
    }
    next();
  } catch (err) {
    return res.status(401).json({ status: 'error', message: 'Invalid or expired token' });
  }
}

/** Restricts a route to one or more roles. Use after `authenticate`. */
const roleGuards = new WeakSet();
const isRoleGuard = handler => roleGuards.has(handler);

function requireRole(...roles) {
  const middleware = (req, res, next) => {
    if (!req.user) return res.status(401).json({ status: 'error', message: 'Not authenticated' });
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ status: 'error', message: `Requires role: ${roles.join(' or ')}` });
    }
    next();
  };
  Object.defineProperty(middleware, 'authorization', { value: Object.freeze({ kind: 'role', roles: Object.freeze([...roles]) }) });
  roleGuards.add(middleware);
  return middleware;
}

/**
 * Enforces tenant isolation on an org-scoped route. SUPER_ADMIN may act on
 * any organization (and must specify which one via the resolver). Every
 * other role is pinned to their own organizationId regardless of what the
 * request claims — this is what makes the org-scoping real rather than
 * advisory.
 *
 * @param {(req) => number|string|undefined} resolveRequestedOrgId - pulls the
 *   organization id the request is asking about, from params/query/body.
 */
function requireOwnOrg(resolveRequestedOrgId) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ status: 'error', message: 'Not authenticated' });
    const requested = resolveRequestedOrgId(req);
    if (req.user.role === 'SUPER_ADMIN') {
      if (!requested) {
        return res.status(400).json({ status: 'error', message: 'SUPER_ADMIN must specify which organization (organizationId) this request is for' });
      }
      return next();
    }
    if (requested && String(requested) !== String(req.user.organizationId)) {
      return res.status(403).json({ status: 'error', message: 'Cannot access another organization\'s data' });
    }
    next();
  };
}

module.exports = { authenticate, requireRole, requireOwnOrg, isRoleGuard };

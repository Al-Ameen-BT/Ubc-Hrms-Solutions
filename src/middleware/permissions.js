'use strict';
const { Op } = require('sequelize');
const { effectiveAccess, can, resourceModel, scopedWhere, tenantWhere } = require('../services/accessControl');
const permissionGuards = new WeakSet();
const isPermissionMiddleware = handler => permissionGuards.has(handler);
const sameId = (a, b) => a != null && b != null && String(a) === String(b);
const resource = (resourceType, key = 'id', source = 'params') => req => ({ resourceType, id: req[source]?.[key] });

function permissionMiddleware(codes, resolveResource, legacyRoles) {
  const middleware = async (req, res, next) => {
    if (!req.user) return res.status(401).json({ status: 'error', message: 'Not authenticated' });
    try {
      // Platform access remains explicit; platform identities never gain tenant grants.
      const platform = req.user.role === 'SUPER_ADMIN' && legacyRoles?.includes('SUPER_ADMIN');
      const access = platform ? null : await effectiveAccess(req.user.id, undefined, undefined, req.user.accessVersion);
      const allowed = platform
        ? true
        : sameId(access?.organizationId, req.user.organizationId) && codes.some(code => can(access, code));
      if (!allowed) return res.status(403).json({ status: 'error', message: 'Permission denied' });
      if (!platform && req.params.orgId != null && !sameId(req.params.orgId, access.organizationId)) return res.status(403).json({ status: 'error', message: 'Permission denied' });
      req.access = access;
      req.permissionCode = codes.find(code => platform || can(access, code));
      if (resolveResource) {
        const target = await resolveResource(req);
        const model = target && resourceModel(target.resourceType);
        const row = model && target.id != null && await model.findOne({ where: { id: target.id, ...(platform ? {} : tenantWhere(access, target.resourceType)) } });
        if (!row) return res.status(404).json({ status: 'error', message: 'Resource not found' });
        if (!platform) {
          let permitted = false;
          for (const code of codes) if (can(access, code) && await model.count({ where: { [Op.and]: [{ id: row.id }, scopedWhere(access, code, target.resourceType)] } })) { permitted = true; req.permissionCode = code; break; }
          if (!permitted) return res.status(403).json({ status: 'error', message: 'Permission denied' });
        }
        req.permissionResource = row;
      }
      next();
    } catch (error) { next(error); }
  };
  Object.defineProperty(middleware, 'authorization', { value: Object.freeze({ kind: 'permission', codes: Object.freeze([...codes]), resource: resolveResource || 'TENANT' }) });
  permissionGuards.add(middleware);
  return middleware;
}
function requirePermission(code, resolveResource) { return permissionMiddleware([code], resolveResource); }
function requireAnyPermission(...codes) { return permissionMiddleware(codes); }
// Only 'SUPER_ADMIN' in legacyRoles has an effect (platform bypass); tenant users always need a grant.
function requireFeaturePermission(codes, legacyRoles, resolveResource) {
  return permissionMiddleware(Array.isArray(codes) ? codes : [codes], resolveResource, legacyRoles);
}
module.exports = { isPermissionMiddleware, requirePermission, requireAnyPermission, requireFeaturePermission, resource };

'use strict';

const {
  sequelize, Organization, OrganizationRole, OrganizationRolePermission,
} = require('../../models');
const { template } = require('../../services/permissionCatalog');

/**
 * Existing PERMISSIONS-mode organisations already have protected role copies
 * created from an older template. Add the import permissions those copies are
 * missing; never remove or re-scope anything an administrator changed.
 */
async function grantImportPermissions({ organizationId, transaction } = {}) {
  const run = async (tx) => {
    const organization = await Organization.findByPk(organizationId, { transaction: tx });
    if (!organization) throw new Error('Organisation not found');
    let added = 0;
    for (const code of ['ORGANISATION_ADMIN', 'HR_ADMIN']) {
      const role = await OrganizationRole.findOne({
        where: { organizationId, code, isProtected: true }, transaction: tx,
      });
      if (!role) continue;
      const importCodes = template(code).permissionCodes.filter((permissionCode) => permissionCode.startsWith('imports.'));
      for (const permissionCode of importCodes) {
        const [, created] = await OrganizationRolePermission.findOrCreate({
          where: { organizationId, roleId: role.id, permissionCode }, transaction: tx,
        });
        added += Number(created);
      }
    }
    return { added };
  };
  return transaction ? run(transaction) : sequelize.transaction(run);
}

module.exports = { grantImportPermissions };

'use strict';
const { DataTypes } = require('sequelize');
const sequelize = require('../config/sequelize');

const PostCadre = sequelize.define('PostCadre', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  organizationId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'organization_id' },
  code: { type: DataTypes.STRING(32), allowNull: false },
  name: { type: DataTypes.STRING(128), allowNull: false },
  cadre: { type: DataTypes.STRING(64) },
  cadreLevel: { type: DataTypes.INTEGER, field: 'cadre_level' },
  parentPostId: { type: DataTypes.INTEGER.UNSIGNED, field: 'parent_post_id' },
  defaultPayScaleId: { type: DataTypes.INTEGER.UNSIGNED, field: 'default_pay_scale_id' },
  // Total years of service at which each promotion falls due, e.g. [8, 16, 23, 28]. NULL = standard cycle for the post, [] = none.
  promotionCycleYears: {
    type: DataTypes.JSON, allowNull: true, field: 'promotion_cycle_years',
    validate: {
      ascendingYears(value) {
        if (value != null && (!Array.isArray(value) || value.length > 10 || value.some((n, i) => !Number.isInteger(n) || n < 1 || n > 50 || (i && n <= value[i - 1])))) {
          throw new Error('Promotion cycle must be up to 10 increasing whole numbers of years, each from 1 to 50.');
        }
      },
    },
  },
  status: { type: DataTypes.ENUM('ACTIVE', 'INACTIVE'), allowNull: false, defaultValue: 'ACTIVE' },
}, {
  tableName: 'post_cadre',
  indexes: [{ unique: true, fields: ['organization_id', 'code'] }],
});

module.exports = PostCadre;

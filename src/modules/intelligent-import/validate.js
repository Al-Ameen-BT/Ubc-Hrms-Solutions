'use strict';

const transformValue = require('./transform');

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function addError(errors, field, code, message, value) {
  errors.push({ field, code, message, severity: 'error', originalValue: value == null ? null : String(value) });
}

function validateConstraints(record, schema) {
  const errors = [];
  for (const field of schema.fields) {
    const value = record[field.key];
    const empty = value == null || value === '';
    if (field.required && empty) {
      addError(errors, field.key, 'REQUIRED_FIELD_MISSING', `${field.label} is required.`, value);
      continue;
    }
    if (empty) continue;
    const constraints = field.constraints || {};
    if (constraints.maxLength && String(value).length > constraints.maxLength) {
      addError(errors, field.key, 'OUT_OF_RANGE', `${field.label} must not exceed ${constraints.maxLength} characters.`, value);
    }
    if (field.type === 'email' && !EMAIL.test(String(value))) {
      addError(errors, field.key, 'INVALID_FORMAT', `${field.label} must be a valid email address.`, value);
    }
    if (constraints.pattern && !new RegExp(constraints.pattern).test(String(value))) {
      addError(errors, field.key, 'INVALID_FORMAT', constraints.patternMessage || `${field.label} has an invalid format.`, value);
    }
    if (constraints.min != null && Number(value) < constraints.min) {
      addError(errors, field.key, 'OUT_OF_RANGE', `${field.label} must be at least ${constraints.min}.`, value);
    }
    if (constraints.max != null && Number(value) > constraints.max) {
      addError(errors, field.key, 'OUT_OF_RANGE', `${field.label} must be at most ${constraints.max}.`, value);
    }
  }
  return errors;
}

function transformRecord(raw, mappings, schema, options = {}) {
  const record = {};
  const errors = [];
  const byKey = new Map(schema.fields.map((field) => [field.key, field]));
  for (const mapping of mappings) {
    const field = byKey.get(mapping.destination);
    if (!field) continue;
    const transformations = options.transformations?.[field.key] || [];
    const result = transformValue(raw[mapping.source], field, {
      transformations,
      dateFormat: options.dateFormat,
      enumMap: options.enumMap,
      row: raw,
      defaultValue: field.default,
    });
    record[field.key] = result.value;
    for (const error of result.errors) addError(errors, field.key, error.code, error.message, raw[mapping.source]);
  }
  return { record, errors };
}

module.exports = { transformRecord, validateConstraints };

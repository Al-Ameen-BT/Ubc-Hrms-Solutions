'use strict';

const DATE_PATTERNS = {
  'YYYY-MM-DD': /^(\d{4})-(\d{1,2})-(\d{1,2})$/,
  'YYYY/MM/DD': /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/,
  'DD/MM/YYYY': /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/,
  'DD-MM-YYYY': /^(\d{1,2})-(\d{1,2})-(\d{4})$/,
  'DD.MM.YYYY': /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/,
  'MM/DD/YYYY': /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/,
};

const AMBIGUOUS = ['DD/MM/YYYY', 'MM/DD/YYYY'];

function isoDate(year, month, day) {
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (Number.isNaN(date.getTime()) || date.getUTCFullYear() !== Number(year) || date.getUTCMonth() + 1 !== Number(month) || date.getUTCDate() !== Number(day)) return null;
  return date.toISOString().slice(0, 10);
}

function parseDate(value, format) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? { error: 'Date value is invalid.' } : { value: value.toISOString().slice(0, 10) };
  const text = String(value == null ? '' : value).trim();
  if (!text) return { value: null };
  if (format) {
    const pattern = DATE_PATTERNS[String(format).toUpperCase()];
    if (!pattern) return { error: `Unsupported date format "${format}".` };
    const match = pattern.exec(text);
    if (!match) return { error: `Date must match ${format}.` };
    const parts = String(format).toUpperCase().startsWith('YYYY')
      ? { year: match[1], month: match[2], day: match[3] }
      : String(format).toUpperCase().startsWith('MM')
        ? { year: match[3], month: match[1], day: match[2] }
        : { year: match[3], month: match[2], day: match[1] };
    const parsed = isoDate(parts.year, parts.month, parts.day);
    return parsed ? { value: parsed } : { error: `Date "${text}" is not a real calendar date.` };
  }
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (iso) {
    const parsed = isoDate(iso[1], iso[2], iso[3]);
    return parsed ? { value: parsed } : { error: `Date "${text}" is not a real calendar date.` };
  }
  const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  if (slash) {
    const first = Number(slash[1]);
    const second = Number(slash[2]);
    if (first <= 12 && second <= 12 && first !== second) {
      return { error: `Date "${text}" is ambiguous. Choose a source date format (DD/MM/YYYY or MM/DD/YYYY).`, code: 'AMBIGUOUS_DATE' };
    }
    const asDayFirst = first > 12;
    const parsed = isoDate(slash[3], asDayFirst ? second : first, asDayFirst ? first : second);
    return parsed ? { value: parsed, ambiguous: false } : { error: `Date "${text}" is not a real calendar date.` };
  }
  const dash = /^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec(text);
  if (dash) {
    const first = Number(dash[1]);
    const second = Number(dash[2]);
    if (first <= 12 && second <= 12 && first !== second) {
      return { error: `Date "${text}" is ambiguous. Choose a source date format (DD-MM-YYYY or MM-DD-YYYY).`, code: 'AMBIGUOUS_DATE' };
    }
    const parsed = isoDate(dash[3], first > 12 ? second : first, first > 12 ? first : second);
    return parsed ? { value: parsed } : { error: `Date "${text}" is not a real calendar date.` };
  }
  const dot = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(text);
  if (dot) {
    const first = Number(dot[1]);
    const second = Number(dot[2]);
    if (first <= 12 && second <= 12 && first !== second) {
      return { error: `Date "${text}" is ambiguous. Choose a source date format (DD.MM.YYYY or MM.DD.YYYY).`, code: 'AMBIGUOUS_DATE' };
    }
    const parsed = isoDate(dot[3], first > 12 ? second : first, first > 12 ? first : second);
    return parsed ? { value: parsed } : { error: `Date "${text}" is not a real calendar date.` };
  }
  return { error: `Date "${text}" is not a recognised date. Use ISO YYYY-MM-DD or set a source date format.` };
}

function toNumber(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const text = String(value == null ? '' : value).replace(/[₹,%\s]/g, '').replace(/,/g, '');
  if (!text) return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : undefined;
}

function toBoolean(value) {
  if (typeof value === 'boolean') return value;
  const text = String(value == null ? '' : value).trim().toUpperCase();
  if (['TRUE', 'YES', 'Y', '1'].includes(text)) return true;
  if (['FALSE', 'NO', 'N', '0'].includes(text)) return false;
  return undefined;
}

function toEnum(value, field, enumMap) {
  const text = String(value == null ? '' : value).trim();
  if (!text) return null;
  if (enumMap && Object.hasOwn(enumMap, text)) return enumMap[text];
  const direct = text.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const values = field.constraints?.values || [];
  return values.find((item) => item === direct) || values.find((item) => item.replace(/_/g, ' ') === text.toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim()) || undefined;
}

function toPhone(value) {
  const text = String(value == null ? '' : value).trim();
  if (!text) return null;
  const plus = text.startsWith('+') ? '+' : '';
  const digits = text.replace(/\D/g, '');
  return digits ? `${plus}${digits}` : null;
}

function transformValue(value, field, options = {}) {
  const errors = [];
  const warnings = [];
  const operations = [...(field.normalization || []), ...(options.transformations || [])];
  let result = value;

  if (result == null || (typeof result === 'string' && result.trim() === '')) {
    if (options.defaultValue != null) result = options.defaultValue;
    else return { value: null, errors, warnings };
  }

  for (const operation of operations) {
    if (result == null) break;
    const name = typeof operation === 'string' ? operation : operation.op;
    const config = typeof operation === 'string' ? {} : operation;
    if (name === 'trim') result = String(result).trim();
    else if (name === 'uppercase') result = String(result).toUpperCase();
    else if (name === 'lowercase') result = String(result).toLowerCase();
    else if (name === 'default') { if (result == null || String(result).trim() === '') result = config.value; }
    else if (name === 'concat') {
      const parts = (config.sources || []).map((key) => options.row?.[key]).filter((part) => part != null && part !== '');
      result = parts.join(config.separator ?? ' ');
    } else if (name === 'split') {
      result = String(result).split(config.separator ?? ',').map((part) => part.trim())[config.index || 0] ?? '';
    }
  }

  if (['date'].includes(field.type)) {
    const parsed = parseDate(result, options.dateFormat);
    if (parsed.error) errors.push({ code: parsed.code || 'INVALID_DATE', message: parsed.error });
    else result = parsed.value;
  } else if (field.type === 'integer') {
    const number = toNumber(result);
    if (number === undefined || !Number.isInteger(number)) errors.push({ code: 'INVALID_TYPE', message: `${field.label} must be a whole number.` });
    else result = number;
  } else if (field.type === 'decimal') {
    const number = toNumber(result);
    if (number === undefined) errors.push({ code: 'INVALID_TYPE', message: `${field.label} must be a number.` });
    else result = number;
  } else if (field.type === 'boolean') {
    const boolean = toBoolean(result);
    if (boolean === undefined) errors.push({ code: 'INVALID_TYPE', message: `${field.label} must be YES/NO.` });
    else result = boolean;
  } else if (field.type === 'enum') {
    const enumValue = toEnum(result, field, options.enumMap?.[field.key]);
    if (enumValue === undefined) errors.push({ code: 'INVALID_ENUM', message: `${field.label} must be one of: ${(field.constraints?.values || []).join(', ')}.` });
    else result = enumValue;
  } else if (field.type === 'phone') {
    result = toPhone(result);
  } else if (field.type === 'email') {
    result = String(result).trim();
  } else {
    result = String(result).trim();
  }
  return { value: result, errors, warnings };
}

module.exports = transformValue;
module.exports.transformValue = transformValue;
module.exports.parseDate = parseDate;
module.exports.toPhone = toPhone;

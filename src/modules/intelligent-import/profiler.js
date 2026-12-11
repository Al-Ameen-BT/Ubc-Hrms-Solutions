'use strict';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/;
const PHONE = /^\+?[0-9][0-9\s().-]{6,19}$/;
const INTEGER = /^-?\d+$/;
const DECIMAL = /^-?\d+\.\d+$/;

function isDate(value) {
  if (value instanceof Date) return !Number.isNaN(value.getTime());
  const text = String(value).trim();
  if (!DATE.test(text)) return false;
  const parsed = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === text;
}

function detectType(value) {
  if (value instanceof Date) return 'date';
  if (typeof value === 'boolean') return 'boolean';
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'decimal';
  const text = String(value ?? '').trim();
  if (!text) return null;
  if (EMAIL.test(text)) return 'email';
  if (isDate(text)) return 'date';
  if (DATETIME.test(text)) return 'datetime';
  if (/^(true|false|yes|no|y|n)$/i.test(text)) return 'boolean';
  if (PHONE.test(text) && text.replace(/\D/g, '').length >= 7) return 'phone';
  if (INTEGER.test(text)) {
    // Leading zeroes are identifiers, not numbers.
    return /^-?0\d/.test(text) ? 'string' : 'integer';
  }
  if (DECIMAL.test(text)) return 'decimal';
  return 'string';
}

function profileColumns(headers, rows) {
  return headers.map((source, index) => {
    const counts = new Map();
    const samples = [];
    let nullCount = 0;
    for (const row of rows) {
      const value = row[source];
      if (value == null || String(value).trim() === '') { nullCount += 1; continue; }
      const type = detectType(value);
      if (!type) { nullCount += 1; continue; }
      counts.set(type, (counts.get(type) || 0) + 1);
      if (samples.length < 3) samples.push(typeof value === 'string' ? value : String(value));
    }
    const detectedType = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 'string';
    return { source, index, detectedType, nullCount, sampleCount: rows.length - nullCount, samples };
  });
}

module.exports = { profileColumns, detectType };

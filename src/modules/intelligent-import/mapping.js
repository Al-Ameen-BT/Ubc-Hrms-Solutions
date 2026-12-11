'use strict';

const crypto = require('node:crypto');

const W_EXACT = 0.30;
const W_ALIAS = 0.30;
const W_TOKEN = 0.20;
const W_TYPE = 0.20;
const REVIEW_THRESHOLD = 65;
const SUGGEST_THRESHOLD = 85;
const AUTO_THRESHOLD = 95;

function normalizeHeader(value) {
  return String(value == null ? '' : value)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function tokens(value) {
  const normalized = normalizeHeader(value);
  return normalized ? new Set(normalized.split(' ')) : new Set();
}

function dice(a, b) {
  if (!a.size || !b.size) return 0;
  let overlap = 0;
  for (const token of a) if (b.has(token)) overlap += 1;
  return (2 * overlap) / (a.size + b.size);
}

function nameSimilarity(source, field) {
  const normalized = normalizeHeader(source);
  const key = normalizeHeader(field.key);
  const label = normalizeHeader(field.label);
  if (normalized === key || normalized === label) return 1;
  return Math.max(dice(tokens(source), tokens(field.key)), dice(tokens(source), tokens(field.label)));
}

function aliasSimilarity(source, field) {
  const normalized = normalizeHeader(source);
  let best = 0;
  for (const alias of field.aliases || []) {
    const candidate = normalizeHeader(alias);
    if (normalized === candidate) return 1;
    best = Math.max(best, dice(tokens(source), tokens(alias)));
  }
  return best;
}

function typeCompatibility(detectedType, field) {
  const type = field.type;
  if (type === detectedType) return 1;
  if (type === 'reference') return ['string', 'integer', 'phone', 'email'].includes(detectedType) ? 1 : 0.6;
  if (type === 'string') return ['phone', 'email', 'date', 'datetime', 'boolean'].includes(detectedType) ? 0.8 : 0.7;
  if (type === 'integer') return detectedType === 'decimal' ? 0.7 : 0.4;
  if (type === 'decimal') return detectedType === 'integer' ? 1 : 0.4;
  if (type === 'date') return detectedType === 'datetime' ? 1 : 0.4;
  if (type === 'boolean') return 0.4;
  if (type === 'email') return detectedType === 'string' ? 0.4 : 0.2;
  if (type === 'phone') return ['string', 'integer'].includes(detectedType) ? 0.7 : 0.4;
  if (type === 'enum') return 0.8;
  return 0.5;
}

function exactMatch(source, field) {
  const normalized = normalizeHeader(source);
  if (normalized === normalizeHeader(field.key) || normalized === normalizeHeader(field.label)) return 'exact';
  if ((field.aliases || []).some((alias) => normalized === normalizeHeader(alias))) return 'alias';
  return null;
}

function scoreColumn(column, field) {
  const exactMatchType = exactMatch(column.source, field);
  if (exactMatchType) {
    return { destination: field.key, confidence: 100, matchType: exactMatchType };
  }
  const exact = nameSimilarity(column.source, field);
  const alias = aliasSimilarity(column.source, field);
  const token = dice(tokens(column.source), tokens(`${field.key} ${field.label}`));
  const type = typeCompatibility(column.detectedType, field);
  const confidence = Math.round((exact * W_EXACT + alias * W_ALIAS + token * W_TOKEN + type * W_TYPE) * 100);
  const matchType = confidence >= REVIEW_THRESHOLD ? 'token' : 'none';
  return { destination: field.key, confidence, matchType };
}

function suggestionState(confidence) {
  if (confidence >= AUTO_THRESHOLD) return { requiresReview: false, tier: 'auto' };
  if (confidence >= SUGGEST_THRESHOLD) return { requiresReview: false, tier: 'suggested' };
  if (confidence >= REVIEW_THRESHOLD) return { requiresReview: true, tier: 'review' };
  return { requiresReview: true, tier: 'unmapped' };
}

function suggestMappings(columns, schema) {
  const candidates = columns.map((column) => {
    const ranked = schema.fields
      .map((field) => scoreColumn(column, field))
      .sort((a, b) => b.confidence - a.confidence);
    return { source: column.source, best: ranked[0], ranked };
  });

  const usedDestinations = new Set();
  const assigned = [];
  for (const candidate of candidates.sort((a, b) => b.best.confidence - a.best.confidence)) {
    if (!candidate.best || candidate.best.confidence < REVIEW_THRESHOLD) continue;
    const choice = candidate.ranked.find((item) => item.confidence >= REVIEW_THRESHOLD && !usedDestinations.has(item.destination));
    if (!choice) continue;
    usedDestinations.add(choice.destination);
    assigned.push({ source: candidate.source, ...choice, ...suggestionState(choice.confidence) });
  }

  const mappedSources = new Set(assigned.map((item) => item.source));
  const unmappedDestinations = schema.fields.filter((field) => !usedDestinations.has(field.key)).map((field) => field.key);
  return {
    mappings: assigned.sort((a, b) => columns.findIndex((c) => c.source === a.source) - columns.findIndex((c) => c.source === b.source)),
    unmappedSources: columns.filter((column) => !mappedSources.has(column.source)).map((column) => column.source),
    unmappedDestinations,
    ignoredColumns: [],
  };
}

function validateMappings(mappings, schema) {
  const errors = [];
  if (!Array.isArray(mappings)) return [{ field: null, reason: 'Mappings must be an array.' }];
  const destinations = new Set();
  const sources = new Set();
  for (const mapping of mappings) {
    if (!mapping || !mapping.source) errors.push({ field: null, reason: 'Every mapping needs a source column.' });
    else if (sources.has(mapping.source)) errors.push({ field: mapping.destination, reason: 'Source column is mapped more than once.' });
    else sources.add(mapping.source);
    const field = schema.fields.find((item) => item.key === mapping?.destination);
    if (!field) errors.push({ field: mapping?.destination, reason: 'Unknown destination field.' });
    else if (destinations.has(field.key)) errors.push({ field: field.key, reason: 'Destination field is mapped more than once.' });
    else destinations.add(field.key);
  }
  for (const field of schema.fields) {
    if (field.required && !destinations.has(field.key)) errors.push({ field: field.key, reason: `${field.label} is required and must be mapped.` });
  }
  return errors;
}

function sourceSignature(headers) {
  const normalized = (headers || []).map(normalizeHeader).filter(Boolean).sort();
  return crypto.createHash('sha256').update(normalized.join('|')).digest('hex');
}

module.exports = {
  normalizeHeader, suggestMappings, validateMappings, sourceSignature,
  REVIEW_THRESHOLD, SUGGEST_THRESHOLD, AUTO_THRESHOLD,
};

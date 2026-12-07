'use strict';

/**
 * Application-layer Web Application Firewall (WAF) for UCB-HRMS.
 *
 * Modes (process.env.WAF_MODE):
 *   - 'block'   (default): Reject matching requests with HTTP 403
 *   - 'monitor': Log violations without blocking
 *   - 'off':     Disable WAF inspection
 */

const SAFE_HEALTH_PATHS = new Set(['/health', '/healthz', '/ready']);
const ALLOWED_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);

// Fields that carry opaque secrets, passwords, or base64 data URLs and should
// not be scanned by text-based SQLi/XSS regexes (size & type are validated downstream).
const SKIP_BODY_KEYS = new Set([
  'password',
  'currentPassword',
  'newPassword',
  'confirmPassword',
  'tempPassword',
  'token',
  'refreshToken',
  'accessToken',
  'dataUrl',
  'receiptDataUrl',
  'fileDataUrl',
  'logoDataUrl',
  'faviconDataUrl',
]);

const SCANNER_UA_RE = /\b(sqlmap|nikto|nmap|masscan|zgrab|gobuster|dirbuster|wfuzz|nuclei|acunetix|nessus|havij|hydra)\b/i;

const PATH_TRAVERSAL_RE = /(\.\.[/\\]|%2e%2e[%2f%5c/]|\0|%00)/i;
const SENSITIVE_PATH_RE = /^\/(\.env|\.git|\.svn|\.htaccess|wp-admin|wp-login\.php|phpmyadmin|pma|xmlrpc\.php|server-status|actuator)/i;

const RULES = [
  {
    id: 'WAF-SQLI-01',
    category: 'SQL_INJECTION',
    re: /(\bunion\s+(all\s+)?select\b|\bselect\b.{1,40}\bfrom\b.{1,40}\b(information_schema|mysql\.user|pg_catalog)\b|;\s*(drop|truncate|alter)\s+table\b|\b(sleep|benchmark)\s*\(\s*\d+\s*\)|\bwaitfor\s+delay\b|\binto\s+(outfile|dumpfile)\b|\bload_file\s*\(|'\s+or\s+'?1'?\s*=\s*'?1)/i,
  },
  {
    id: 'WAF-XSS-01',
    category: 'XSS',
    re: /(<\s*script\b[^>]*>|<\s*\/\s*script\s*>|\bjavascript\s*:|\bon(error|load|mouseover|focus|click)\s*=|<\s*iframe\b[^>]*>|\bdocument\s*\.\s*cookie\b)/i,
  },
  {
    id: 'WAF-XXE-01',
    category: 'XXE_INJECTION',
    re: /(<!ENTITY\b|<!DOCTYPE\b[^>]*\[)/i,
  },
  {
    id: 'WAF-CMDI-01',
    category: 'COMMAND_INJECTION',
    re: /(;\s*(cat|ls|id|whoami|uname|wget|curl|nc|bash|sh)\s+[/a-z0-9-]|\$\([^)]*(cat|wget|curl|bash|sh|nc)[^)]*\))/i,
  },
];

function inspectValue(val, keyName = '', depth = 0) {
  if (val == null || depth > 8) return null;
  if (typeof val === 'string') {
    if (SKIP_BODY_KEYS.has(keyName) || val.startsWith('data:image/') || val.startsWith('data:application/pdf')) {
      return null;
    }
    if (val.includes('\0')) {
      return { id: 'WAF-NULL-01', category: 'NULL_BYTE', sample: keyName || 'string' };
    }
    for (const rule of RULES) {
      if (rule.re.test(val)) {
        return { id: rule.id, category: rule.category, sample: keyName || 'value' };
      }
    }
    return null;
  }
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i += 1) {
      const hit = inspectValue(val[i], `${keyName}[${i}]`, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  if (typeof val === 'object') {
    for (const [k, v] of Object.entries(val)) {
      const hit = inspectValue(v, k, depth + 1);
      if (hit) return hit;
    }
  }
  return null;
}

function detectViolation(req) {
  const pathOnly = String(req.originalUrl || req.url || '').split('?')[0];
  if (SAFE_HEALTH_PATHS.has(pathOnly)) return null;

  if (!ALLOWED_METHODS.has(req.method)) {
    return { id: 'WAF-HTTP-METHOD', category: 'PROTOCOL_VIOLATION', detail: `Method ${req.method}` };
  }

  const rawUrl = String(req.originalUrl || req.url || '');
  if (rawUrl.length > 4096) {
    return { id: 'WAF-HTTP-LEN', category: 'PROTOCOL_VIOLATION', detail: 'URL exceeds 4096 bytes' };
  }

  let decodedUrl = rawUrl;
  try { decodedUrl = decodeURIComponent(rawUrl); } catch { /* keep rawUrl */ }

  if (PATH_TRAVERSAL_RE.test(rawUrl) || PATH_TRAVERSAL_RE.test(decodedUrl)) {
    return { id: 'WAF-PATH-01', category: 'PATH_TRAVERSAL', detail: pathOnly };
  }

  if (SENSITIVE_PATH_RE.test(pathOnly)) {
    return { id: 'WAF-PROBE-01', category: 'SENSITIVE_PROBE', detail: pathOnly };
  }

  const ua = String(req.headers['user-agent'] || '');
  if (SCANNER_UA_RE.test(ua)) {
    return { id: 'WAF-SCANNER-01', category: 'AUTOMATED_SCANNER', detail: ua.slice(0, 80) };
  }

  return (
    inspectValue(req.query, 'query') ||
    inspectValue(req.params, 'params') ||
    inspectValue(req.body, 'body')
  );
}

function wafMiddleware(options = {}) {
  return (req, res, next) => {
    const mode = (options.mode || process.env.WAF_MODE || 'block').toLowerCase();
    if (mode === 'off') return next();

    const hit = detectViolation(req);
    if (!hit) return next();

    const event = {
      waf: true,
      mode,
      ruleId: hit.id,
      category: hit.category,
      method: req.method,
      path: String(req.originalUrl || req.url || '').split('?')[0],
      ip: req.ip,
      requestId: req.id || null,
    };

    if (typeof options.onEvent === 'function') {
      options.onEvent(event);
    } else if (process.env.NODE_ENV !== 'test') {
      console.warn(JSON.stringify(event));
    }

    if (mode === 'monitor') return next();

    res.setHeader('X-WAF-Blocked', hit.id);
    return res.status(403).json({
      status: 'error',
      code: 'WAF_BLOCKED',
      message: 'Request rejected by Web Application Firewall.',
      requestId: req.id || undefined,
    });
  };
}

module.exports = { wafMiddleware, detectViolation };

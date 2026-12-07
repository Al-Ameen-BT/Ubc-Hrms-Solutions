'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { wafMiddleware } = require('../src/middleware/waf');

function runWaf(reqOverrides = {}, options = {}) {
  return new Promise((resolve) => {
    const headers = {};
    const req = {
      method: 'GET',
      originalUrl: '/api/v1/me/exams',
      headers: { 'user-agent': 'Mozilla/5.0' },
      query: {},
      params: {},
      body: {},
      ip: '127.0.0.1',
      id: 'req-test-1',
      ...reqOverrides,
    };
    const res = {
      statusCode: 200,
      setHeader(k, v) { headers[k] = v; },
      status(code) { this.statusCode = code; return this; },
      json(payload) { resolve({ blocked: true, status: this.statusCode, headers, payload }); },
    };
    const mw = wafMiddleware(options);
    mw(req, res, () => resolve({ blocked: false, status: 200, headers }));
  });
}

test('WAF allows legitimate Malayalam content, base64 receipts, and health probes', async () => {
  const mlRes = await runWaf({
    method: 'POST',
    originalUrl: '/api/v1/admin/exams/questions',
    body: {
      questionEn: 'Should you ever share an OTP?',
      questionMl: 'ഒരു ഒടിപി ഒരിക്കലും പങ്കിടാമോ?',
      optionsMl: ['ഒരിക്കലുമില്ല', 'മാനേജരുമായി', 'ഐടിയുമായി', 'എപ്പോഴും'],
    },
  });
  assert.equal(mlRes.blocked, false);

  const uploadRes = await runWaf({
    method: 'POST',
    originalUrl: '/api/v1/me/expenses',
    body: {
      category: 'Travel',
      receiptDataUrl: 'data:application/pdf;base64,JVBERi0xLjQK<script>not-executed',
    },
  });
  assert.equal(uploadRes.blocked, false);

  const healthRes = await runWaf({ originalUrl: '/healthz' });
  assert.equal(healthRes.blocked, false);
});

test('WAF blocks path traversal, sensitive probes, SQLi, XSS, XXE, and scanners', async () => {
  const traversal = await runWaf({ originalUrl: '/api/v1/files/../../.env' });
  assert.equal(traversal.blocked, true);
  assert.equal(traversal.status, 403);
  assert.equal(traversal.headers['X-WAF-Blocked'], 'WAF-PATH-01');

  const probe = await runWaf({ originalUrl: '/.env' });
  assert.equal(probe.blocked, true);
  assert.equal(probe.headers['X-WAF-Blocked'], 'WAF-PROBE-01');

  const sqli = await runWaf({
    method: 'GET',
    originalUrl: '/api/v1/people?search=test',
    query: { search: "' UNION SELECT username, password FROM information_schema.tables--" },
  });
  assert.equal(sqli.blocked, true);
  assert.equal(sqli.headers['X-WAF-Blocked'], 'WAF-SQLI-01');

  const xss = await runWaf({
    method: 'POST',
    originalUrl: '/api/v1/notifications/broadcast',
    body: { title: 'Notice', message: '<script>alert(1)</script>' },
  });
  assert.equal(xss.blocked, true);
  assert.equal(xss.headers['X-WAF-Blocked'], 'WAF-XSS-01');

  const xxe = await runWaf({
    method: 'POST',
    originalUrl: '/api/v1/org/settings',
    body: { xml: '<!ENTITY xxe SYSTEM "file:///etc/passwd">' },
  });
  assert.equal(xxe.blocked, true);
  assert.equal(xxe.headers['X-WAF-Blocked'], 'WAF-XXE-01');

  const scanner = await runWaf({
    headers: { 'user-agent': 'sqlmap/1.7.2#stable' },
  });
  assert.equal(scanner.blocked, true);
  assert.equal(scanner.headers['X-WAF-Blocked'], 'WAF-SCANNER-01');
});

test('WAF monitor mode logs violation without blocking', async () => {
  const events = [];
  const res = await runWaf(
    { originalUrl: '/.git/config' },
    { mode: 'monitor', onEvent: e => events.push(e) },
  );
  assert.equal(res.blocked, false);
  assert.equal(events.length, 1);
  assert.equal(events[0].ruleId, 'WAF-PROBE-01');
});

/* API client — replicates the incumbent H.api wrapper exactly.
   Same error shape, same 401 session-expiry and 403 org-licence/suspension handling. */

const BASE = '/api/v1';
const ACCESS_CHANGED_MESSAGE = 'Your access has changed. Please sign in again. Relink your phone from My Account → Linked devices if you use the QR-only mobile app.';

export class ApiError extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

export const isSessionEndingError = error =>
  error?.body?.code === 'ACCESS_CHANGED' || error?.status === 401 || error?.status === 403 && /^ORG_(SUSPENDED|LICENSE_EXPIRED|LICENSE_NOT_STARTED)$/.test(error?.body?.code || '');

/** Clears the session and asks the React layer to sign out with a notice. */
function forceLogout(message, kind = 'warn') {
  sessionStorage.removeItem('token');
  try {
    window.dispatchEvent(new CustomEvent('ucb:logout', { detail: { message, kind } }));
  } catch { /* CustomEvent unavailable — the route guard still redirects. */ }
}

async function request(method, path, body, { raw = false } = {}) {
  const url = `${BASE}${path}`;
  const opts = {
    method,
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
  };

  const token = sessionStorage.getItem('token');
  if (token) {
    opts.headers['Authorization'] = `Bearer ${token}`;
  }

  if (body !== undefined) {
    opts.body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(url, opts);
  } catch {
    throw new ApiError('Network error — is the server reachable?', 0, null);
  }

  let data = null;
  const text = await res.text();
  if (text) {
    try { data = JSON.parse(text); } catch { data = { message: text }; }
  }

  // Credential-checking auth endpoints answer 401/403 for a wrong password or
  // code. Those must surface inline (the caller renders them), NOT be treated
  // as an expired session — otherwise a typo would clear the token and eject
  // the user. Mirrors the incumbent's isAuthCall check (core.js:147).
  const isAuthCall = /^\/auth\/(login|mfa\/verify-login|forgot-password|reset-password|change-password|mfa\/disable)/.test(path);

  if (data?.code === 'ACCESS_CHANGED') {
    const msg = ACCESS_CHANGED_MESSAGE;
    forceLogout(msg, 'warn');
    throw new ApiError(msg, res.status, data);
  }

  if (res.status === 401 && !isAuthCall && data?.code !== 'INVALID_CURRENT_PASSWORD') {
    const msg = 'Your session has ended. Please sign in again.';
    forceLogout(msg, 'warn');
    throw new ApiError(msg, 401, data);
  }

  if (res.status === 403 && !isAuthCall && data && /^ORG_(SUSPENDED|LICENSE_EXPIRED|LICENSE_NOT_STARTED)$/.test(data.code || '')) {
    // The bank was suspended or its licence lapsed mid-session — nothing else
    // on this session will work, so sign out with the reason.
    const msg = data.message || 'Access to this organisation is no longer available.';
    forceLogout(msg, 'error');
    throw new ApiError(msg, 403, data);
  }

  if (!res.ok) {
    throw new ApiError(data?.message || `Request failed (${res.status})`, res.status, data);
  }

  if (raw) return data;

  // The API wraps payloads as { data: <payload> }. Unwrap it, and normalise a
  // bare array into a { rows, total } list shape the UI expects.
  let payload = data;
  if (payload && typeof payload === 'object' && !Array.isArray(payload) && 'data' in payload) {
    payload = payload.data;
  }
  if (Array.isArray(payload)) {
    payload = { rows: payload, total: payload.length };
  }
  return payload;
}

export const api = {
  get: (path) => request('GET', path),
  post: (path, body) => request('POST', path, body),
  put: (path, body) => request('PUT', path, body),
  patch: (path, body) => request('PATCH', path, body),
  delete: (path) => request('DELETE', path),
  /* Returns the response body untouched — for endpoints whose shape collides
     with the { data } unwrap (the audit list is { data, page, pageSize,
     total, totalPages, auditRetentionDays }). */
  getRaw: (path) => request('GET', path, undefined, { raw: true }),
  /* POST that returns the whole body (for endpoints whose payload has
     sibling keys alongside { data }, e.g. bulk-import's summary). */
  postRaw: (path, body) => request('POST', path, body, { raw: true }),
};

export async function uploadWorkbook(path, file) {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${sessionStorage.getItem('token')}`,
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'X-Import-Filename': file.name,
    },
    credentials: 'same-origin',
    body: file,
  });
  let body = null;
  try { body = await res.json(); } catch { body = null; }
  if (res.status === 401) {
    const message = body?.code === 'ACCESS_CHANGED' ? ACCESS_CHANGED_MESSAGE : 'Your session has ended. Please sign in again.';
    forceLogout(message, 'warn');
    throw new ApiError(message, 401, body);
  }
  if (!res.ok) throw new ApiError(body?.message || `Workbook upload failed (${res.status})`, res.status, body);
  return body?.data ?? body;
}

export const bankRulesApi = {
  metadata: () => api.get('/admin/bank-rule-catalogue/metadata'),
  list: (bankClass = '', status = '') => api.get(`/admin/bank-rule-catalogue?${new URLSearchParams({ ...(bankClass ? { bankClass } : {}), ...(status ? { status } : {}) })}`),
  get: (id) => api.get(`/admin/bank-rule-catalogue/${id}`),
  reference: (bankClass) => api.get(`/admin/bank-rule-catalogue/reference/${encodeURIComponent(bankClass)}`),
  preview: (body) => api.post('/admin/bank-rule-catalogue/preview', body),
  create: (body) => api.post('/admin/bank-rule-catalogue', body),
  update: (id, body) => api.put(`/admin/bank-rule-catalogue/${id}`, body),
  publish: (id, body) => api.post(`/admin/bank-rule-catalogue/${id}/publish`, body),
  delete: (id, version) => request('DELETE', `/admin/bank-rule-catalogue/${id}`, { version }),
  importPreview: (file) => uploadWorkbook('/admin/bank-rule-catalogue/import/preview', file),
  importDraft: (preview, catalogue) => api.post('/admin/bank-rule-catalogue/import', { preview, catalogue }),
  syncBanks: (id, body = {}) => api.post(`/admin/bank-rule-catalogue/${id}/sync-organizations`, body),
};

/* Authenticated binary downloads (CSV exports, payslip/register PDFs). The
   shared client is JSON-only, so these bypass it but keep the same session
   handling: a 401 signs the user out rather than silently failing. */
export async function downloadFile(path, filename) {
  const res = await fetch(`${BASE}${path}`, {
    headers: { Authorization: `Bearer ${sessionStorage.getItem('token')}` },
    credentials: 'same-origin',
  });
  if (res.status === 401) {
    let body = null;
    try { body = await res.json(); } catch { /* Response may be non-JSON. */ }
    const msg = body?.code === 'ACCESS_CHANGED' ? ACCESS_CHANGED_MESSAGE : 'Your session has ended. Please sign in again.';
    forceLogout(msg, 'warn');
    throw new ApiError(msg, 401, body);
  }
  if (!res.ok) {
    let msg = `Download failed (${res.status})`;
    try { const b = await res.json(); if (b && b.message) msg = b.message; } catch { /* not JSON */ }
    throw new ApiError(msg, res.status, null);
  }
  const cd = res.headers.get('Content-Disposition') || '';
  const m = /filename="?([^";]+)"?/.exec(cd);
  const name = filename || (m ? m[1] : 'download');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/* Opens an authenticated binary resource (a stored scan or PDF) in a new tab. */
export async function openFile(path) {
  const res = await fetch(`${BASE}${path}`, {
    headers: { Authorization: `Bearer ${sessionStorage.getItem('token')}` },
    credentials: 'same-origin',
  });
  if (res.status === 401) {
    let body = null;
    try { body = await res.json(); } catch { /* Response may be non-JSON. */ }
    const msg = body?.code === 'ACCESS_CHANGED' ? ACCESS_CHANGED_MESSAGE : 'Your session has ended. Please sign in again.';
    forceLogout(msg, 'warn');
    throw new ApiError(msg, 401, body);
  }
  if (!res.ok) throw new ApiError(`Could not open file (${res.status})`, res.status, null);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const w = window.open(url, '_blank', 'noopener');
  if (!w) {
    const a = document.createElement('a'); a.href = url; a.download = 'document';
    document.body.appendChild(a); a.click(); a.remove();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/* Auth API */
export const authApi = {
  login: (email, password, orgCode) =>
    api.post('/auth/login', { email, password, orgCode }),
  verifyMfa: (challengeToken, code, method) =>
    api.post('/auth/mfa/verify-login', { mfaToken: challengeToken, code, method }),
  sendMfaEmailCode: (challengeToken) =>
    api.post('/auth/mfa/send-email-code', { mfaToken: challengeToken }),
  mfaSetupChallenge: (challengeToken) =>
    api.post('/auth/mfa/setup-challenge', { mfaToken: challengeToken }),
  mfaConfirmChallenge: (challengeToken, secret, code) =>
    api.post('/auth/mfa/confirm-challenge', { mfaToken: challengeToken, secret, code }),
  setMfaMethod: (method) =>
    api.post('/auth/mfa/method', { method }),
  me: () => api.get('/auth/me'),
  updateThemePreference: (preference) => api.put('/auth/me/theme', { preference }),
  changePassword: (currentPassword, newPassword) =>
    api.post('/auth/change-password', { currentPassword, newPassword }),
  forgotPassword: (email, orgCode) =>
    api.post('/auth/forgot-password', { email, orgCode }),
  resetPassword: (token, newPassword) =>
    api.post('/auth/reset-password', { token, newPassword }),
  mfaSetup: () => api.get('/auth/mfa/setup'),
  mfaConfirm: (secret, code) => api.post('/auth/mfa/confirm', { secret, code }),
  mfaDisable: (password) => api.post('/auth/mfa/disable', { password }),
};

/* Platform API (Super Admin) */
export const platformApi = {
  dashboard: () => api.get('/admin/dashboard'),
  organizations: (params) => api.get(`/admin/organizations?${new URLSearchParams(params)}`),
  organization: (id) => api.get(`/admin/organizations/${id}`).then((d) => d.organization),
  organizationDomain: (id) => api.get(`/admin/organizations/${id}/domain`),
  verifyOrganizationDomain: (id) => api.post(`/admin/organizations/${id}/verify-domain`),
  createOrganization: (data) => api.post('/admin/organizations', data),
  updateOrganization: (id, data) => api.put(`/admin/organizations/${id}`, data),
  orgAdminUsers: (orgId) => api.get(`/admin/organizations/${orgId}/admin-users`),
  createOrgAdmin: (orgId, data) => api.postRaw(`/admin/organizations/${orgId}/admin-users`, data),
  organizationFeatures: (orgId) => api.get(`/admin/organizations/${orgId}/features`),
  updateOrganizationFeature: (orgId, featureCode, data) => api.put(`/admin/organizations/${orgId}/features/${featureCode}`, data),
  organizationPayScales: (orgId) => api.get(`/admin/organizations/${orgId}/pay-scales`),
  createOrganizationPayScale: (orgId, data) => api.post(`/admin/organizations/${orgId}/pay-scales`, data),
  syncOrganizationCatalogue: (orgId, data = {}) => api.post(`/admin/organizations/${orgId}/sync-catalogue`, data),
  organizationRoles: (orgId) => api.get(`/admin/organizations/${orgId}/roles`),
  permissionCatalogue: () => api.get('/admin/permission-catalogue'),
  updateOrgRolePermissions: (orgId, roleId, permissionCodes) => api.put(`/admin/organizations/${orgId}/roles/${roleId}/permissions`, { permissionCodes }),
  resetOrgUserPassword: (orgId, userId, data = {}) => api.postRaw(`/organizations/${orgId}/users/${userId}/reset-password`, data),
  resetOrgUserMfa: (orgId, userId) => api.post(`/organizations/${orgId}/users/${userId}/reset-mfa`),
  updateOrgUserStatus: (orgId, userId, status) => api.put(`/organizations/${orgId}/users/${userId}`, { status }),
  uploadOrgLogo: (orgId, formData) => {
    return fetch(`${BASE}/admin/organizations/${orgId}/logo`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${sessionStorage.getItem('token')}` },
      body: formData,
    }).then(r => r.json());
  },
  platformUsers: (params) => api.get(`/admin/platform-users?${new URLSearchParams(params)}`),
  createPlatformUser: (data) => api.postRaw('/admin/platform-users', data),
  updatePlatformUser: (id, data) => api.put(`/admin/platform-users/${id}`, data),
  settings: () => api.get('/admin/settings'),
  updateSettings: (data) => api.put('/admin/settings', data),
  uploadBrandAsset: (kind, dataUrl) => api.put(`/admin/settings/${kind}`, { dataUrl }),
  deleteBrandAsset: (kind) => api.delete(`/admin/settings/${kind}`),
  smtp: () => api.get('/admin/settings/smtp'),
  updateSmtp: (data) => api.put('/admin/settings/smtp', data),
  uploadPlatformLogo: (type, formData) => {
    return fetch(`${BASE}/admin/settings/${type}`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${sessionStorage.getItem('token')}` },
      body: formData,
    }).then(r => r.json());
  },
  testSmtp: (data) => api.post('/admin/settings/smtp/test', data),
  audit: (params) => api.getRaw(`/admin/audit?${new URLSearchParams(params)}`),
  auditRetention: () => api.get('/admin/audit/retention'),
  purgeAudit: () => api.post('/admin/audit/purge-now', {}),
};

/* Org API */
export const orgApi = {
  settings: () => api.get('/org/settings'),
  dashboardAnalytics: (params = {}) => api.get(`/org/dashboard-analytics?${new URLSearchParams(Object.entries(params).filter(([, value]) => value !== '' && value != null))}`),
  branchDashboard: (branchId, params = {}) => {
    const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value !== '' && value != null));
    return api.get(`/org/dashboard-analytics/branches/${encodeURIComponent(branchId)}${query.size ? `?${query}` : ''}`);
  },
  updateSettings: (data) => api.put('/org/settings', data),
  updateBrandPalette: (palette) => api.put('/org/settings/brand-palette', { palette }),
  smtp: () => api.get('/org/settings/smtp'),
  updateSmtp: (data) => api.put('/org/settings/smtp', data),
  payrollSettings: () => api.get('/org/settings/payroll'),
  updatePayrollSettings: (data) => api.put('/org/settings/payroll', data),
  uploadLogo: (dataUrl) => api.put('/org/settings/logo', { dataUrl }),
  deleteLogo: () => api.delete('/org/settings/logo'),
  uploadFavicon: (dataUrl) => api.put('/org/settings/favicon', { dataUrl }),
  deleteFavicon: () => api.delete('/org/settings/favicon'),
  testSmtp: (data) => api.post('/org/settings/smtp/test', data),
  audit: (params) => api.getRaw(`/org/audit?${new URLSearchParams(params)}`),

  /* Mandatory-field policy for the employee master form. */
  mandatoryFields: () => api.get('/org/mandatory-fields'),
  updateMandatoryFields: (data) => api.put('/org/mandatory-fields', data),

  /* Bank's own statutory documents (registration certificate, RBI licence…). */
  documents: () => api.get('/org/profile/documents'),
  createDocument: (data) => api.post('/org/profile/documents', data),
  deleteDocument: (id) => api.delete(`/org/profile/documents/${id}`),
  documentFileUrl: (id) => `/org/profile/documents/${id}/file`,
};

/* Users API */
export const usersApi = {
  list: (orgId, params) => api.get(`/organizations/${orgId}/users?${new URLSearchParams(params)}`),
  smtpStatus: (orgId) => api.get(`/organizations/${orgId}/users/smtp-status`),
  get: (orgId, id) => api.get(`/organizations/${orgId}/users/${id}`),
  create: (orgId, data) => api.postRaw(`/organizations/${orgId}/users`, data),
  update: (orgId, id, data) => api.put(`/organizations/${orgId}/users/${id}`, data),
  remove: (orgId, id) => api.delete(`/organizations/${orgId}/users/${id}`),
  resetPassword: (orgId, id, data) => api.postRaw(`/organizations/${orgId}/users/${id}/reset-password`, data),
  resetMfa: (orgId, id) => api.post(`/organizations/${orgId}/users/${id}/reset-mfa`),
  downloadBulkTemplate: (orgId) => downloadFile(`/organizations/${orgId}/users/bulk-template.xlsx`, 'users-bulk-upload.xlsx'),
  previewBulkImport: async (orgId, file) => {
    if (!file || !/\.xlsx$/i.test(file.name || '') || file.size > 2 * 1024 * 1024) {
      throw new ApiError('Choose an .xlsx workbook of at most 2 MiB.', 400, null);
    }
    const res = await fetch(`${BASE}/organizations/${orgId}/users/bulk-import/preview`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${sessionStorage.getItem('token')}`,
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'X-Import-Filename': file.name || 'users-bulk-upload.xlsx',
      },
      credentials: 'same-origin',
      body: file,
    });
    const payload = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(payload?.message || `Request failed (${res.status})`, res.status, payload);
    return payload?.data ?? payload;
  },
  applyBulkImport: (orgId, body) => api.post(`/organizations/${orgId}/users/bulk-import/apply`, body),
};

/* Master data API */
export const masterDataApi = {
  postCadres: (params) => api.get(`/post-cadres?${new URLSearchParams(params)}`),
  createPostCadre: (data) => api.post('/post-cadres', data),
  updatePostCadre: (id, data) => api.put(`/post-cadres/${id}`, data),
  deletePostCadre: (id) => api.delete(`/post-cadres/${id}`),

  governmentOrders: (params) => api.get(`/government-orders?${new URLSearchParams(params)}`),
  governmentOrder: (id) => api.get(`/government-orders/${id}`),
  createGovernmentOrder: (data) => api.post('/government-orders', data),
  updateGovernmentOrder: (id, data) => api.put(`/government-orders/${id}`, data),
  deleteGovernmentOrder: (id) => api.delete(`/government-orders/${id}`),
  goDocument: (id) => api.get(`/government-orders/${id}/document`),
  uploadGoDocument: (id, data) => api.post(`/government-orders/${id}/document`, data),
  deleteGoDocument: (id) => api.delete(`/government-orders/${id}/document`),
  goDocumentFileUrl: (id) => `/government-orders/${id}/document/file`,

  ksrRules: (params) => api.get(`/ksr-rules?${new URLSearchParams(params)}`),
  createKsrRule: (data) => api.post('/ksr-rules', data),
  updateKsrRule: (id, data) => api.put(`/ksr-rules/${id}`, data),
  deleteKsrRule: (id) => api.delete(`/ksr-rules/${id}`),

  payRevisions: (params) => api.get(`/pay-revisions?${new URLSearchParams(params)}`),
  createPayRevision: (data) => api.post('/pay-revisions', data),
  updatePayRevision: (id, data) => api.put(`/pay-revisions/${id}`, data),

  payScales: (params) => api.get(`/pay-scales?${new URLSearchParams(params)}`),
  createPayScale: (data) => api.post('/pay-scales', data),
  updatePayScale: (id, data) => api.put(`/pay-scales/${id}`, data),
  deletePayScale: (id) => api.delete(`/pay-scales/${id}`),
  payScaleStages: (scaleId) => api.get(`/pay-scales/${scaleId}/stages`),
  updatePayScaleStages: (scaleId, stages) => api.put(`/pay-scales/${scaleId}/stages`, { stages }),

  employees: (params) => api.get(`/employees?${new URLSearchParams(params)}`),
  employee: (id) => api.get(`/employees/${id}`),
  createEmployee: (data) => api.post('/employees', data),
  updateEmployee: (id, data) => api.put(`/employees/${id}`, data),
  archiveEmployee: id => api.delete(`/employees/${id}`),
  updateDirectPaySalary: (id, data) => api.put(`/employees/${id}/direct-pay-salary`, data),
  serviceBook: (id) => api.get(`/employees/${id}/service-book`),
  addServiceBookEvent: (id, data) => api.post(`/employees/${id}/service-book/events`, data),
  employeeMasterInformation: (id) => api.get(`/employees/${id}/master-information`),
  updateEmployeeMasterInformation: (id, data) => api.put(`/employees/${id}/master-information`, data),

  /* Bulk employee creation from CSV or Excel (see routes/serviceBook.js). */
  bulkImport: (data) => api.postRaw('/employees/bulk-import', data),
  bulkImportPreview: (data) => api.postRaw('/employees/bulk-import/preview', data),
  bulkTemplateUrl: '/employees/bulk-template.csv',
  bulkTemplateXlsxUrl: '/employees/bulk-template.xlsx',
  bulkReferences: (orgId) => api.get(`/employees/bulk-references${orgId ? `?organizationId=${encodeURIComponent(orgId)}` : ''}`),
  onboardingImportPreview: (file) => uploadWorkbook('/org/imports/employee-onboarding/preview', file),
  onboardingImportApply: (preview) => api.post('/org/imports/employee-onboarding/apply', { preview }),
  financialImportPreview: (file, payYear, payMonth) => uploadWorkbook(`/org/imports/employee-financial/preview?${new URLSearchParams({ payYear, payMonth })}`, file),
  financialImportApply: (preview) => api.post('/org/imports/employee-financial/apply', { preview }),
};

/* Payroll API */
export const payrollApi = {
  runs: (orgId, params) => api.get(`/organizations/${orgId}/payroll-runs${params ? `?${new URLSearchParams(params)}` : ''}`),
  run: (orgId, id) => api.get(`/organizations/${orgId}/payroll-runs/${id}`),
  createRun: (orgId, data) => api.post(`/organizations/${orgId}/payroll-runs`, data),
  updateRun: (orgId, id, data) => api.put(`/organizations/${orgId}/payroll-runs/${id}`, data),
  lines: (orgId, id) => api.get(`/organizations/${orgId}/payroll-runs/${id}/lines`),
  approve: (orgId, id) => api.post(`/organizations/${orgId}/payroll-runs/${id}/approve`, {}),
  reject: (orgId, id, reason) => api.post(`/organizations/${orgId}/payroll-runs/${id}/reject`, { reason }),
  markPaid: (orgId, id) => api.post(`/organizations/${orgId}/payroll-runs/${id}/mark-paid`, {}),
  remove: (orgId, id) => api.delete(`/organizations/${orgId}/payroll-runs/${id}`),
  line: (orgId, id, empId) => api.get(`/organizations/${orgId}/payroll-runs/${id}/lines/${empId}`),
  sendPayslips: (orgId, id, employeeIds) =>
    api.post(`/organizations/${orgId}/payroll-runs/${id}/send-payslips`, employeeIds ? { employeeIds } : {}),

  /* Binary exports — paths resolved by the download helpers above. */
  registerCsvUrl: (orgId, id) => `/organizations/${orgId}/payroll-runs/${id}/register.csv`,
  bankTransferCsvUrl: (orgId, id) => `/organizations/${orgId}/payroll-runs/${id}/bank-transfer.csv`,
  payslipPdfUrl: (orgId, id, empId) => `/organizations/${orgId}/payroll-runs/${id}/lines/${empId}/payslip.pdf`,
};

/* Branding API */
export const brandingApi = {
  platform: () => api.get('/public/branding'),
  org: (code) => api.get(`/public/org/${code}`),
};

/* DPDP Compliance API */
export const dpdpApi = {
  publicBundle: (organizationId) => api.get(`/public/dpdp${organizationId ? `?organizationId=${encodeURIComponent(organizationId)}` : ''}`),
  adminDocuments: (type) => api.get(`/admin/dpdp/documents${type ? `?type=${encodeURIComponent(type)}` : ''}`),
  adminPublishDocument: (data) => api.post('/admin/dpdp/documents/publish', data),
  orgDocuments: (type) => api.get(`/org/dpdp/documents${type ? `?type=${encodeURIComponent(type)}` : ''}`),
  orgPublishDocument: (data) => api.post('/org/dpdp/documents/publish', data),
  myStatus: () => api.get('/me/dpdp'),
  acknowledge: (documentIds) => api.postRaw('/me/dpdp/acknowledge', { documentIds }),
  myRequests: () => api.get('/me/dpdp/requests'),
  createMyRequest: (data) => api.post('/me/dpdp/requests', data),
  orgRequests: (params) => api.get(`/org/dpdp/requests${params ? `?${new URLSearchParams(params)}` : ''}`),
  decideOrgRequest: (id, data) => api.post(`/org/dpdp/requests/${id}/decide`, data),
  orgIncidents: (params) => api.get(`/org/dpdp/incidents${params ? `?${new URLSearchParams(params)}` : ''}`),
  createOrgIncident: (data) => api.post('/org/dpdp/incidents', data),
  updateOrgIncident: (id, data) => api.put(`/org/dpdp/incidents/${id}`, data),
  orgRetention: () => api.get('/org/dpdp/retention'),
  updateOrgRetention: (data) => api.put('/org/dpdp/retention', data),
  orgConsentPurposes: (params) => api.get(`/org/dpdp/consent-purposes${params ? `?${new URLSearchParams(params)}` : ''}`),
  createOrgConsentPurpose: (data) => api.post('/org/dpdp/consent-purposes', data),
  updateOrgConsentPurpose: (id, data) => api.put(`/org/dpdp/consent-purposes/${id}`, data),
  myNotices: () => api.get('/me/dpdp/notices'),
  myDpdpProfile: () => api.get('/me/dpdp/profile'),
  myConsents: () => api.get('/me/dpdp/consents'),
  grantConsent: (purposeCode, language = 'EN') => api.post(`/me/dpdp/consents/${encodeURIComponent(purposeCode)}/grant`, { language }),
  withdrawConsent: (purposeCode, language = 'EN') => api.post(`/me/dpdp/consents/${encodeURIComponent(purposeCode)}/withdraw`, { language }),
  myPrivacySummary: () => api.get('/me/dpdp/summary'),
  mySharingHistory: () => api.get('/me/dpdp/sharing'),
  myNomination: () => api.get('/me/dpdp/nomination'),
  submitNomination: (data) => api.post('/me/dpdp/nomination', data),
  createAssistedRequest: (data) => api.post('/org/dpdp/requests/assisted', data),
  verifyOrgRequest: (id, method) => api.post(`/org/dpdp/requests/${id}/verify`, { method }),
  advanceOrgRequest: (id, data) => api.post(`/org/dpdp/requests/${id}/advance`, data),
  revealSensitiveEmployeeData: (data) => api.post('/org/dpdp/sensitive-access', data),
  orgDashboard: () => api.get('/org/dpdp/dashboard'),
  orgProcessingActivities: (params) => api.get(`/org/dpdp/processing-activities${params ? `?${new URLSearchParams(params)}` : ''}`),
  createProcessingActivity: (data) => api.post('/org/dpdp/processing-activities', data),
  updateProcessingActivity: (id, data) => api.put(`/org/dpdp/processing-activities/${id}`, data),
  orgProcessors: (params) => api.get(`/org/dpdp/processors${params ? `?${new URLSearchParams(params)}` : ''}`),
  createProcessor: (data) => api.post('/org/dpdp/processors', data),
  updateProcessor: (id, data) => api.put(`/org/dpdp/processors/${id}`, data),
  orgSharingEvents: (params) => api.get(`/org/dpdp/sharing-events${params ? `?${new URLSearchParams(params)}` : ''}`),
  createSharingEvent: (data) => api.post('/org/dpdp/sharing-events', data),
  orgControls: () => api.get('/org/dpdp/controls'),
  updateControl: (data) => api.put('/org/dpdp/controls', data),
  orgRetentionProposals: (params) => api.get(`/org/dpdp/retention/proposals${params ? `?${new URLSearchParams(params)}` : ''}`),
  createRetentionProposal: (data) => api.post('/org/dpdp/retention/proposals', data),
  decideRetentionProposal: (id, data) => api.post(`/org/dpdp/retention/proposals/${id}/decide`, data),
  executeRetentionProposal: (id) => api.post(`/org/dpdp/retention/proposals/${id}/execute`, {}),
};

/* Formatting helpers */
export const fmt = {
  money(amount) {
    if (amount == null || isNaN(Number(amount))) return '—';
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(Number(amount));
  },
  date(dateStr) {
    if (!dateStr) return '—';
    const d = new Date(dateStr);
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  },
  dateTime(dateStr) {
    if (!dateStr) return '—';
    const d = new Date(dateStr);
    return d.toLocaleDateString('en-IN', {
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    });
  },
};

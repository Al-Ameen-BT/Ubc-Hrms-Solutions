import { api, downloadFile, openFile } from './client.js';

export const employeeApi = {
  context: () => api.get('/me/context'),
  payslips: () => api.get('/me/payslips'),
  downloadPayslip: (id) => downloadFile(`/me/payslips/${id}/pdf`),
  leaveTypes: () => api.get('/me/leave/types'),
  leaveBalances: (year) => api.get(`/me/leave/balances${year ? `?year=${year}` : ''}`),
  leaveApplications: () => api.get('/me/leave/applications'),
  applyLeave: (data) => api.post('/me/leave/applications', data),
  cancelLeave: (id) => api.post(`/me/leave/applications/${id}/cancel`, {}),
  policy: () => api.get('/me/policy'),
  acknowledgePolicy: (version) => api.post('/me/policy/acknowledge', { version }),
  calendar: (year, month) => api.get(`/me/calendar?${new URLSearchParams({ year, month })}`),
  chart: () => api.get('/me/chart'),
  workplace: () => api.get('/me/workplace'),
  time: (year, month) => api.get(`/me/time?${new URLSearchParams({ year, month })}`),
  checkIn: () => api.post('/me/time/check-in', {}),
  checkOut: () => api.post('/me/time/check-out', {}),
  expenses: () => api.get('/me/expenses'),
  submitExpense: (data) => api.post('/me/expenses', data),
  withdrawExpense: (id) => api.post(`/me/expenses/${id}/withdraw`, {}),
  openExpenseReceipt: (id) => openFile(`/me/expenses/${id}/receipt`),
  devices: () => api.get('/me/devices'),
  startDeviceLink: (currentPassword) => api.post('/me/devices/link', { currentPassword }),
  deviceLink: (id) => api.get(`/me/devices/link/${id}`),
  approveDeviceLink: (id, verificationCode) => api.post(`/me/devices/link/${id}/approve`, { verificationCode }),
  denyDeviceLink: (id) => api.post(`/me/devices/link/${id}/deny`, {}),
  cancelDeviceLink: (id) => api.post(`/me/devices/link/${id}/cancel`, {}),
  revokeDevice: (id) => api.post(`/me/devices/${id}/revoke`, {}),
  cyberSecurity: () => api.get('/me/cyber-security'),
  completeCyberModule: (moduleId) => api.post(`/me/cyber-security/modules/${encodeURIComponent(moduleId)}/complete`, {}),
  submitCyberExam: (answers) => api.post('/me/cyber-security/exam', { answers }),
};

export const employeeAdminApi = {
  policy: () => api.get('/org/employee-policy'),
  publishPolicy: (data) => api.post('/org/employee-policy', data),
  holidays: () => api.get('/org/holidays'),
  createHoliday: (data) => api.post('/org/holidays', data),
  updateHoliday: (id, data) => api.put(`/org/holidays/${id}`, data),
  time: (year, month) => api.get(`/org/time?${new URLSearchParams({ year, month })}`),
  correctTime: (id, data) => api.put(`/org/time/${id}/correct`, data),
  biometricBranches: () => api.get('/org/time/biometric-branches'),
  biometricDevices: () => api.get('/org/time/biometric-devices'),
  registerBiometricDevice: (data) => api.post('/org/time/biometric-devices', data),
  rotateBiometricKey: (id) => api.post(`/org/time/biometric-devices/${id}/rotate-key`, {}),
  setBiometricStatus: (id, status) => api.put(`/org/time/biometric-devices/${id}/status`, { status }),
  biometricPunches: (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.set(k, v);
    });
    const q = qs.toString();
    return api.get(`/org/time/biometric-punches${q ? `?${q}` : ''}`);
  },
  expenses: () => api.get('/org/expenses'),
  prepareExpense: (id) => api.post(`/org/expenses/${id}/prepare`, {}),
  decideExpense: (id, decision, reason) => api.post(`/org/expenses/${id}/decide`, { decision, reason }),
  payExpense: (id, paymentReference, paidAt) => api.post(`/org/expenses/${id}/pay`, { paymentReference, paidAt }),
  openExpenseReceipt: (id) => openFile(`/org/expenses/${id}/receipt`),
  cyberSecurityCompliance: () => api.get('/org/cyber-security/compliance'),
  updateCyberSecuritySettings: (data) => api.put('/org/cyber-security/settings', data),
};

// The server closes undecided leave after 3 days as REJECTED with no decider and a "Timed out" reason.
export const leaveTimedOut = row => row.status === 'REJECTED' && !row.decidedBy && /^Timed out/.test(row.decisionReason || '');

import { api, downloadFile } from './client.js';

export const adminExamsApi = {
  courses: params => {
    const q = new URLSearchParams(Object.entries(params || {}).filter(([, v]) => v != null && v !== ''));
    return api.get(`/admin/exams/courses${q.size ? `?${q}` : ''}`);
  },
  createCourse: body => api.post('/admin/exams/courses', body),
  addCourseModule: (courseId, body) => api.post(`/admin/exams/courses/${courseId}/modules`, body),
  publishCourse: courseId => api.post(`/admin/exams/courses/${courseId}/publish`, {}),

  questions: params => {
    const q = new URLSearchParams(Object.entries(params || {}).filter(([, v]) => v != null && v !== ''));
    return api.get(`/admin/exams/questions${q.size ? `?${q}` : ''}`);
  },
  createQuestion: body => api.post('/admin/exams/questions', body),
  updateTranslation: (id, body) => api.put(`/admin/exams/questions/${id}/translation`, body),
  reviewQuestion: (id, body) => api.post(`/admin/exams/questions/${id}/review`, body),
  publishQuestion: id => api.post(`/admin/exams/questions/${id}/publish`, {}),

  templates: () => api.get('/admin/exams/templates'),
  createTemplate: body => api.post('/admin/exams/templates', body),
  publishTemplate: id => api.post(`/admin/exams/templates/${id}/publish`, {}),

  policies: organizationId => api.get(`/admin/exams/policies${organizationId ? `?organizationId=${organizationId}` : ''}`),
  upsertPolicy: body => api.put('/admin/exams/policies', body),

  assign: body => api.post('/admin/exams/assign', body),
  compliance: () => api.get('/admin/exams/compliance'),
  orgCompliance: orgId => api.get(`/admin/exams/compliance/${orgId}`),
  organizations: () => api.get('/admin/exams/organizations'),
};

export const orgExamsApi = {
  policies: () => api.get('/org/exams/policies'),
  compliance: templateId => api.get(`/org/exams/compliance${templateId ? `?templateId=${templateId}` : ''}`),
  downloadCertificatePdf: (assignmentId, certNumber) =>
    downloadFile(`/org/exams/assignments/${assignmentId}/certificate.pdf`, `certificate-${certNumber || assignmentId}.pdf`),
};

export const meExamsApi = {
  list: () => api.get('/me/exams'),
  start: (assignmentId, language) => api.post(`/me/exams/${assignmentId}/start`, { language }),
  submit: (attemptId, answers) => api.post(`/me/exams/attempts/${attemptId}/submit`, { answers }),
  certificate: assignmentId => api.get(`/me/exams/${assignmentId}/certificate`),
  downloadCertificatePdf: (assignmentId, certNumber) =>
    downloadFile(`/me/exams/${assignmentId}/certificate.pdf`, `certificate-${certNumber || assignmentId}.pdf`),
};

export const adminCyberSecurityApi = {
  content: () => api.get('/admin/cyber-security/content'),
  createModule: body => api.post('/admin/cyber-security/modules', body),
  updateModule: (id, body) => api.put(`/admin/cyber-security/modules/${id}`, body),
  createQuestion: body => api.post('/admin/cyber-security/questions', body),
  updateQuestion: (id, body) => api.put(`/admin/cyber-security/questions/${id}`, body),
};

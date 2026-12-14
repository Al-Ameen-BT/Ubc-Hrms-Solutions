'use strict';

const { sequelize, Organization, Employee, CyberSecuritySetting, CyberSecurityTrainingRecord, CyberSecurityModule, CyberSecurityQuestion, AuditLog } = require('../models');
const { audit } = require('./audit');
const { todayIST } = require('./orgAccess');
const { scopedWhere } = require('./accessControl');

class CyberSecurityError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const MODULES = Object.freeze([
  {
    id: 'phishing-defence',
    title: '1. Phishing, Vishing & Social Engineering Defence',
    durationMinutes: 5,
    summary: 'Recognising fraudulent emails, SMS links, spoofed caller IDs, and urgent impersonation requests targeting bank staff.',
    keyPoints: [
      'Never click unverified links or open unexpected attachments claiming to be RBI, NPCI, CBS support, or senior management.',
      'Verify urgent fund-transfer, password-reset, or customer-data requests via an independent out-of-band channel (official directory extension).',
      'Report suspicious emails or calls immediately to the Branch Manager and IT/Information Security desk without forwarding attachments.',
    ],
  },
  {
    id: 'password-mfa',
    title: '2. Password Hygiene, MFA & Credential Security',
    durationMinutes: 4,
    summary: 'Protecting HRMS, Core Banking (CBS), email, and mobile accounts with strong unique passwords and Multi-Factor Authentication.',
    keyPoints: [
      'Use a unique passphrase of at least 12 characters for every system; never reuse personal passwords on bank applications.',
      'Never share your password, OTP, PIN, or Authenticator MFA code with colleagues, supervisors, or IT support.',
      'Enable and protect Two-Factor Authentication (2FA) on your HRMS account and immediately reset credentials if compromise is suspected.',
    ],
  },
  {
    id: 'device-cbs',
    title: '3. Workstation, CBS Terminal & Removable Media Security',
    durationMinutes: 5,
    summary: 'Physical and endpoint controls for branch workstations, maker-checker terminals, and USB/removable storage.',
    keyPoints: [
      'Always lock your workstation (Win+L / Ctrl+Cmd+Q) whenever stepping away, even for a few seconds.',
      'Do not insert personal USB drives, mobile phones for charging/data, or unauthorised software into bank workstations.',
      'Never leave signed-in CBS or HRMS sessions unattended; maker and checker credentials must remain strictly separate.',
    ],
  },
  {
    id: 'data-dpdp',
    title: '4. Customer Data Protection & DPDP Compliance',
    durationMinutes: 4,
    summary: 'Handling Aadhaar, PAN, salary, account numbers, and employee PII in compliance with banking secrecy and DPDP Act rules.',
    keyPoints: [
      'Access and export customer or employee personal data strictly on a need-to-know basis for authorised official duties.',
      'Never send unencrypted Aadhaar, PAN, payslips, or bank account lists over personal WhatsApp, personal email, or public cloud drives.',
      'Store physical KYC and payroll printouts in locked cabinets and shred obsolete documents containing personal data.',
    ],
  },
  {
    id: 'incident-reporting',
    title: '5. Cyber Incident Reporting & Fraud Escalation',
    durationMinutes: 4,
    summary: 'Immediate containment and escalation steps when malware, unauthorised access, or data exposure is suspected.',
    keyPoints: [
      'Time is critical: report suspected ransomware, phishing clicks, lost bank devices, or unauthorised logins within 15 minutes.',
      'Do not attempt to hide a mistake or delete logs; disconnect an infected machine from the network (unplug LAN / disable Wi-Fi) and notify IT/DPO.',
      'Preserve evidence (screenshots, sender address, timestamps) for CERT-In / RBI cyber incident reporting.',
    ],
  },
]);

const EXAM_QUESTIONS = Object.freeze([
  {
    id: 'q1',
    question: 'You receive an urgent email appearing to be from the General Manager asking you to bypass normal approval and transfer funds or share employee PANs. What should you do first?',
    options: [
      'Reply to the email asking if it is genuine.',
      'Verify the request independently using an official internal phone number or in person before taking any action.',
      'Complete the request quickly so management is not delayed.',
      'Forward the email to your personal email to review later.',
    ],
    correctIndex: 1,
    explanation: 'Always verify urgent or unusual requests out-of-band via a trusted directory number, never by replying to the suspicious message.',
  },
  {
    id: 'q2',
    question: 'A caller claiming to be from CBS/IT support asks for your HRMS password and current 2FA OTP to fix an urgent login issue. What is the correct response?',
    options: [
      'Share the OTP only, since it expires in 30 seconds.',
      'Share both password and OTP because they are from IT.',
      'Refuse to share passwords or OTPs and report the call to your official IT/Security desk.',
      'Write the password on a sticky note for them to collect.',
    ],
    correctIndex: 2,
    explanation: 'Legitimate IT and security teams never ask for your password, PIN, or 2FA OTP.',
  },
  {
    id: 'q3',
    question: 'When stepping away from your branch desk for a short tea break, what must you do with your workstation?',
    options: [
      'Minimise the browser window.',
      'Turn off only the monitor.',
      'Lock the workstation screen immediately (e.g., Win+L).',
      'Ask the colleague at the next desk to watch it.',
    ],
    correctIndex: 2,
    explanation: 'Locking the screen prevents unauthorised actions under your user ID and protects maker-checker integrity.',
  },
  {
    id: 'q4',
    question: 'Which practice is safest when choosing and managing passwords for bank applications?',
    options: [
      'Use the same strong password across HRMS, email, and personal banking.',
      'Use a unique passphrase of 12+ characters per system and enable 2FA.',
      'Use your employee code and date of birth so it is easy to remember.',
      'Save passwords in a shared Excel sheet on the branch desktop.',
    ],
    correctIndex: 1,
    explanation: 'Unique long passphrases combined with 2FA prevent credential-stuffing and single-password compromise.',
  },
  {
    id: 'q5',
    question: 'An employee finds an unlabelled USB flash drive in the bank parking area. What should they do?',
    options: [
      'Plug it into a branch PC to see who owns it.',
      'Plug it into an offline printer to check its files.',
      'Do not plug it into any bank computer; hand it over to IT/Security.',
      'Take it home and format it on a personal laptop.',
    ],
    correctIndex: 2,
    explanation: 'Unknown USB drives are a common malware delivery vector and must never be connected to bank endpoints.',
  },
  {
    id: 'q6',
    question: 'How should sensitive employee or customer documents (e.g., Aadhaar, PAN, payroll registers) be shared?',
    options: [
      'Via personal WhatsApp groups for faster branch coordination.',
      'Via personal Gmail if the bank email is slow.',
      'Only through approved, access-controlled bank systems on a need-to-know basis.',
      'Printed and left on the shared counter.',
    ],
    correctIndex: 2,
    explanation: 'DPDP and banking secrecy rules prohibit sharing PII over unapproved personal messaging or email channels.',
  },
  {
    id: 'q7',
    question: 'Under maker-checker controls in the bank, what is strictly prohibited?',
    options: [
      'Reviewing a batch prepared by another officer.',
      'Sharing your login credentials with the approving authority or using both maker and checker IDs.',
      'Rejecting an incomplete financial proposal with a reason.',
      'Logging out after completing your work.',
    ],
    correctIndex: 1,
    explanation: 'Sharing credentials defeats maker-checker accountability and audit trails.',
  },
  {
    id: 'q8',
    question: 'You accidentally clicked a suspicious link in an email and a strange prompt appeared. What should you do immediately?',
    options: [
      'Ignore it and restart the PC silently.',
      'Delete the email so nobody finds out.',
      'Disconnect the PC from the network and report the incident immediately to IT/Security and your manager.',
      'Run a personal antivirus downloaded from the internet.',
    ],
    correctIndex: 2,
    explanation: 'Immediate network isolation and prompt reporting limit lateral movement and support regulatory incident timelines.',
  },
  {
    id: 'q9',
    question: 'What should be done with printed KYC forms or salary statements that are no longer required?',
    options: [
      'Use the blank reverse side as rough scribble paper at the counter.',
      'Throw them directly into the general waste bin.',
      'Shred or securely dispose of them according to the bank retention/DPDP policy.',
      'Take them home for disposal.',
    ],
    correctIndex: 2,
    explanation: 'Physical PII must be shredded or securely destroyed to prevent data leakage.',
  },
  {
    id: 'q10',
    question: 'Why must employees complete and pass the mandatory Cyber Security training and exam?',
    options: [
      'It is only required for IT staff.',
      'Every employee handles bank systems or data and is the first line of defence against cyber fraud and data breaches.',
      'It replaces the need for technical security controls like 2FA.',
      'It is optional after probation.',
    ],
    correctIndex: 1,
    explanation: 'Human vigilance across all staff roles is mandatory under co-operative banking cyber security governance.',
  },
]);

function addDays(dateStr, days) {
  const dt = new Date(`${dateStr}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + Number(days));
  return dt.toISOString().slice(0, 10);
}

async function getSettings(organizationId, transaction) {
  const row = await CyberSecuritySetting.findOne({ where: { organizationId }, transaction });
  return {
    passPercent: row ? Number(row.passPercent) : 80,
    validityDays: row ? Number(row.validityDays) : 365,
    mandatory: row ? Boolean(row.mandatory) : true,
  };
}

async function updateSettings({ req, organizationId, data }) {
  const payload = data || {};
  const passPercent = payload.passPercent !== undefined ? Number(payload.passPercent) : 80;
  const validityDays = payload.validityDays !== undefined ? Number(payload.validityDays) : 365;
  const mandatory = payload.mandatory !== undefined ? Boolean(payload.mandatory) : true;

  if (!Number.isInteger(passPercent) || passPercent < 50 || passPercent > 100) {
    throw new CyberSecurityError('Pass percentage must be an integer between 50 and 100.');
  }
  if (!Number.isInteger(validityDays) || validityDays < 30 || validityDays > 1095) {
    throw new CyberSecurityError('Validity period must be between 30 and 1095 days.');
  }

  const [row] = await CyberSecuritySetting.findOrCreate({
    where: { organizationId },
    defaults: { organizationId, passPercent, validityDays, mandatory, updatedBy: req.user?.id || null },
  });
  await row.update({ passPercent, validityDays, mandatory, updatedBy: req.user?.id || null });
  await audit(req, 'cyber_security.settings_update', {
    organizationId,
    targetType: 'cyber_security_setting',
    targetId: row.id,
    details: { passPercent, validityDays, mandatory },
  });
  return { passPercent: row.passPercent, validityDays: row.validityDays, mandatory: row.mandatory };
}

async function ensureDefaultContentSeeded() {
  const [modCount, qCount] = await Promise.all([
    CyberSecurityModule.count(),
    CyberSecurityQuestion.count(),
  ]);
  if (modCount === 0) {
    for (let i = 0; i < MODULES.length; i += 1) {
      const m = MODULES[i];
      await CyberSecurityModule.create({
        slug: m.id,
        sortOrder: i + 1,
        title: m.title,
        durationMinutes: m.durationMinutes,
        summary: m.summary,
        keyPoints: m.keyPoints,
        status: 'ACTIVE',
      });
    }
  }
  if (qCount === 0) {
    for (let i = 0; i < EXAM_QUESTIONS.length; i += 1) {
      const q = EXAM_QUESTIONS[i];
      await CyberSecurityQuestion.create({
        slug: q.id,
        sortOrder: i + 1,
        question: q.question,
        options: q.options,
        correctIndex: q.correctIndex,
        explanation: q.explanation,
        status: 'ACTIVE',
      });
    }
  }
}

async function getActiveModules() {
  const rows = await CyberSecurityModule.findAll({
    where: { status: 'ACTIVE' },
    order: [['sortOrder', 'ASC'], ['id', 'ASC']],
  });
  if (!rows.length) return MODULES;
  return rows.map(r => ({
    id: r.slug,
    dbId: r.id,
    title: r.title,
    durationMinutes: r.durationMinutes,
    summary: r.summary,
    keyPoints: Array.isArray(r.keyPoints) ? r.keyPoints : [],
  }));
}

async function getActiveQuestions() {
  const rows = await CyberSecurityQuestion.findAll({
    where: { status: 'ACTIVE' },
    order: [['sortOrder', 'ASC'], ['id', 'ASC']],
  });
  if (!rows.length) return EXAM_QUESTIONS;
  return rows.map(r => ({
    id: r.slug,
    dbId: r.id,
    question: r.question,
    options: Array.isArray(r.options) ? r.options : [],
    correctIndex: Number(r.correctIndex),
    explanation: r.explanation,
  }));
}

function isRecordCurrent(record, today = todayIST()) {
  if (!record || !record.passed) return false;
  if (!record.expiresAt) return true;
  return record.expiresAt >= today;
}

async function getEmployeeStatus({ organizationId, employeeId }) {
  const [settings, modules, questions, record] = await Promise.all([
    getSettings(organizationId),
    getActiveModules(),
    getActiveQuestions(),
    employeeId ? CyberSecurityTrainingRecord.findOne({ where: { organizationId, employeeId } }) : null,
  ]);
  const today = todayIST();
  const completedModules = Array.isArray(record?.completedModules) ? record.completedModules : [];
  const allModulesCompleted = modules.every(m => completedModules.includes(m.id));
  const isCurrent = isRecordCurrent(record, today);

  return {
    settings,
    modules,
    examQuestions: questions.map(q => ({
      id: q.id,
      question: q.question,
      options: q.options,
    })),
    progress: {
      completedModules,
      allModulesCompleted,
      attemptsCount: record?.attemptsCount || 0,
      lastScorePercent: record?.lastScorePercent ?? null,
      passed: Boolean(record?.passed),
      isCurrent,
      isExpired: Boolean(record?.passed && record?.expiresAt && record.expiresAt < today),
      passedAt: record?.passedAt || null,
      expiresAt: record?.expiresAt || null,
      certificateNumber: record?.certificateNumber || null,
      lastAttemptDetails: record?.lastAttemptDetails || null,
    },
  };
}

async function completeModule({ req, organizationId, employeeId, userId, moduleId }) {
  if (!employeeId) throw new CyberSecurityError('An active employee link is required to attend the class.');
  const modules = await getActiveModules();
  if (!modules.some(m => m.id === moduleId)) throw new CyberSecurityError('Unknown security training module.', 404);

  const record = await sequelize.transaction(async (transaction) => {
    const [row] = await CyberSecurityTrainingRecord.findOrCreate({
      where: { organizationId, employeeId },
      defaults: { organizationId, employeeId, userId: userId || null, completedModules: [] },
      transaction,
    });
    const current = Array.isArray(row.completedModules) ? row.completedModules : [];
    const next = current.includes(moduleId) ? current : [...current, moduleId];
    await row.update({ completedModules: next, userId: userId || row.userId }, { transaction });
    return row;
  });

  await audit(req, 'cyber_security.module_complete', {
    organizationId,
    targetType: 'employee',
    targetId: employeeId,
    details: { moduleId, completedCount: record.completedModules.length },
  });

  return getEmployeeStatus({ organizationId, employeeId });
}

async function submitExam({ req, organizationId, employeeId, userId, answers }) {
  if (!employeeId) throw new CyberSecurityError('An active employee link is required to take the exam.');
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) {
    throw new CyberSecurityError('Answers object is required.');
  }

  const [org, settings, modules, questions, existing] = await Promise.all([
    Organization.findByPk(organizationId, { attributes: ['id', 'code'] }),
    getSettings(organizationId),
    getActiveModules(),
    getActiveQuestions(),
    CyberSecurityTrainingRecord.findOne({ where: { organizationId, employeeId } }),
  ]);

  const completedModules = Array.isArray(existing?.completedModules) ? existing.completedModules : [];
  if (!modules.every(m => completedModules.includes(m.id))) {
    throw new CyberSecurityError('Complete all mandatory Security Training modules before taking the exam.');
  }

  let correctCount = 0;
  const results = questions.map((q) => {
    const selected = answers[q.id];
    if (selected === undefined || selected === null || selected === '') {
      throw new CyberSecurityError(`Please answer all ${questions.length} questions before submitting.`);
    }
    const selectedIndex = Number(selected);
    const isCorrect = Number.isInteger(selectedIndex) && selectedIndex === q.correctIndex;
    if (isCorrect) correctCount += 1;
    return {
      questionId: q.id,
      selectedIndex,
      correctIndex: q.correctIndex,
      isCorrect,
      explanation: q.explanation,
    };
  });

  const scorePercent = Math.round((correctCount / (questions.length || 1)) * 100);
  const passed = scorePercent >= settings.passPercent;
  const today = todayIST();
  const expiresAt = passed ? addDays(today, settings.validityDays) : (existing?.expiresAt || null);
  const orgCode = String(org?.code || organizationId).replace(/[^A-Z0-9]/gi, '').toUpperCase();
  const certificateNumber = passed
    ? (existing?.certificateNumber || `CYB-${orgCode}-${today.slice(0, 4)}-${employeeId}`)
    : (existing?.certificateNumber || null);

  const nextAttempts = (existing?.attemptsCount || 0) + 1;

  await sequelize.transaction(async (transaction) => {
    const [row] = await CyberSecurityTrainingRecord.findOrCreate({
      where: { organizationId, employeeId },
      defaults: { organizationId, employeeId, userId: userId || null, completedModules },
      transaction,
    });
    await row.update({
      userId: userId || row.userId,
      attemptsCount: nextAttempts,
      lastScorePercent: scorePercent,
      passed: passed ? true : row.passed,
      passedAt: passed ? today : row.passedAt,
      expiresAt: passed ? expiresAt : row.expiresAt,
      certificateNumber,
      lastAttemptDetails: {
        submittedAt: new Date().toISOString(),
        scorePercent,
        passed,
        correctCount,
        totalQuestions: EXAM_QUESTIONS.length,
      },
    }, { transaction });
  });

  await audit(req, 'cyber_security.exam_submit', {
    organizationId,
    targetType: 'employee',
    targetId: employeeId,
    details: { scorePercent, passed, passPercent: settings.passPercent, attempt: nextAttempts },
  });

  return {
    scorePercent,
    passed,
    passPercent: settings.passPercent,
    correctCount,
    totalQuestions: EXAM_QUESTIONS.length,
    certificateNumber,
    passedAt: passed ? today : (existing?.passedAt || null),
    expiresAt,
    results,
  };
}

async function getOrgCompliance({ organizationId, access, permissionCode = 'hr.view' }) {
  const today = todayIST();
  const where = access
    ? { status: 'ACTIVE', ...scopedWhere(access, permissionCode, 'Employee') }
    : { organizationId, status: 'ACTIVE' };

  const [settings, employees, records] = await Promise.all([
    getSettings(organizationId),
    Employee.findAll({
      where,
      attributes: ['id', 'empCode', 'name', 'department', 'branchName', 'officeEmail'],
      order: [['empCode', 'ASC']],
    }),
    CyberSecurityTrainingRecord.findAll({ where: { organizationId } }),
  ]);

  const recordByEmp = new Map(records.map(r => [String(r.employeeId), r]));
  const rows = employees.map((emp) => {
    const rec = recordByEmp.get(String(emp.id));
    const completedCount = Array.isArray(rec?.completedModules) ? rec.completedModules.length : 0;
    const isCurrent = isRecordCurrent(rec, today);
    const isExpired = Boolean(rec?.passed && rec?.expiresAt && rec.expiresAt < today);
    const status = isCurrent ? 'PASSED' : isExpired ? 'EXPIRED' : completedCount > 0 ? 'IN_PROGRESS' : 'PENDING';
    return {
      employeeId: emp.id,
      empCode: emp.empCode,
      name: emp.name,
      department: emp.department || '—',
      branchName: emp.branchName || '—',
      completedModulesCount: completedCount,
      totalModulesCount: MODULES.length,
      attemptsCount: rec?.attemptsCount || 0,
      lastScorePercent: rec?.lastScorePercent ?? null,
      passed: Boolean(rec?.passed),
      isCurrent,
      isExpired,
      status,
      passedAt: rec?.passedAt || null,
      expiresAt: rec?.expiresAt || null,
      certificateNumber: rec?.certificateNumber || null,
    };
  });

  const totalEmployees = rows.length;
  const passedCurrent = rows.filter(r => r.isCurrent).length;
  const pendingOrExpired = totalEmployees - passedCurrent;
  const compliancePercent = totalEmployees ? Math.round((passedCurrent / totalEmployees) * 100) : 100;

  return {
    settings,
    summary: {
      totalEmployees,
      passedCurrent,
      pendingOrExpired,
      compliancePercent,
    },
    rows,
  };
}

// ---------------------------------------------------------------------------
// Platform Admin (SUPER_ADMIN) Content Management
// ---------------------------------------------------------------------------

async function listPlatformContent() {
  await ensureDefaultContentSeeded();
  const [modules, questions] = await Promise.all([
    CyberSecurityModule.findAll({ order: [['sortOrder', 'ASC'], ['id', 'ASC']] }),
    CyberSecurityQuestion.findAll({ order: [['sortOrder', 'ASC'], ['id', 'ASC']] }),
  ]);
  return { modules, questions };
}

async function createPlatformModule(data, actor) {
  await ensureDefaultContentSeeded();
  const { slug, title, durationMinutes = 5, summary = '', keyPoints = [], sortOrder } = data || {};
  if (!title || !String(title).trim()) throw new CyberSecurityError('Module title is required.');
  const cleanSlug = (slug && String(slug).trim()) || `mod-${Date.now()}`;
  const count = await CyberSecurityModule.count();
  const mod = await CyberSecurityModule.create({
    slug: cleanSlug,
    sortOrder: sortOrder != null ? Number(sortOrder) : count + 1,
    title: String(title).trim(),
    durationMinutes: Number(durationMinutes) || 5,
    summary: summary ? String(summary).trim() : '',
    keyPoints: Array.isArray(keyPoints) ? keyPoints.map(k => String(k).trim()).filter(Boolean) : [],
    status: 'ACTIVE',
    updatedBy: actor?.id || null,
  });
  await AuditLog.create({
    organizationId: null,
    actorUserId: actor?.id || null,
    actorEmail: actor?.email || null,
    action: 'cyber_security.module.create',
    targetType: 'CyberSecurityModule',
    targetId: String(mod.id),
    details: { slug: mod.slug, title: mod.title },
  });
  return mod;
}

async function updatePlatformModule(id, data, actor) {
  const mod = await CyberSecurityModule.findByPk(id);
  if (!mod) throw new CyberSecurityError('Security training module not found.', 404);
  const updates = { updatedBy: actor?.id || null };
  if (data.title !== undefined) updates.title = String(data.title).trim();
  if (data.durationMinutes !== undefined) updates.durationMinutes = Number(data.durationMinutes) || 5;
  if (data.summary !== undefined) updates.summary = String(data.summary);
  if (data.sortOrder !== undefined) updates.sortOrder = Number(data.sortOrder);
  if (data.keyPoints !== undefined) {
    updates.keyPoints = Array.isArray(data.keyPoints) ? data.keyPoints.map(k => String(k).trim()).filter(Boolean) : [];
  }
  if (data.status !== undefined && ['ACTIVE', 'INACTIVE'].includes(data.status)) updates.status = data.status;
  await mod.update(updates);
  return mod;
}

async function deletePlatformModule(id, actor) {
  return updatePlatformModule(id, { status: 'INACTIVE' }, actor);
}

async function createPlatformQuestion(data, actor) {
  await ensureDefaultContentSeeded();
  const { slug, question, options, correctIndex, explanation = '', sortOrder } = data || {};
  if (!question || !String(question).trim()) throw new CyberSecurityError('Question text is required.');
  if (!Array.isArray(options) || options.length !== 4 || options.some(o => !String(o || '').trim())) {
    throw new CyberSecurityError('Exactly 4 non-empty options are required.');
  }
  const idx = Number(correctIndex);
  if (!Number.isInteger(idx) || idx < 0 || idx > 3) throw new CyberSecurityError('correctIndex must be 0..3.');
  const cleanSlug = (slug && String(slug).trim()) || `q-${Date.now()}`;
  const count = await CyberSecurityQuestion.count();
  const q = await CyberSecurityQuestion.create({
    slug: cleanSlug,
    sortOrder: sortOrder != null ? Number(sortOrder) : count + 1,
    question: String(question).trim(),
    options: options.map(o => String(o).trim()),
    correctIndex: idx,
    explanation: explanation ? String(explanation).trim() : '',
    status: 'ACTIVE',
    updatedBy: actor?.id || null,
  });
  await AuditLog.create({
    organizationId: null,
    actorUserId: actor?.id || null,
    actorEmail: actor?.email || null,
    action: 'cyber_security.question.create',
    targetType: 'CyberSecurityQuestion',
    targetId: String(q.id),
    details: { slug: q.slug },
  });
  return q;
}

async function updatePlatformQuestion(id, data, actor) {
  const q = await CyberSecurityQuestion.findByPk(id);
  if (!q) throw new CyberSecurityError('Security training question not found.', 404);
  const updates = { updatedBy: actor?.id || null };
  if (data.question !== undefined) updates.question = String(data.question).trim();
  if (data.options !== undefined) {
    if (!Array.isArray(data.options) || data.options.length !== 4 || data.options.some(o => !String(o || '').trim())) {
      throw new CyberSecurityError('Exactly 4 non-empty options are required.');
    }
    updates.options = data.options.map(o => String(o).trim());
  }
  if (data.correctIndex !== undefined) {
    const idx = Number(data.correctIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx > 3) throw new CyberSecurityError('correctIndex must be 0..3.');
    updates.correctIndex = idx;
  }
  if (data.explanation !== undefined) updates.explanation = String(data.explanation);
  if (data.sortOrder !== undefined) updates.sortOrder = Number(data.sortOrder);
  if (data.status !== undefined && ['ACTIVE', 'INACTIVE'].includes(data.status)) updates.status = data.status;
  await q.update(updates);
  return q;
}

async function deletePlatformQuestion(id, actor) {
  return updatePlatformQuestion(id, { status: 'INACTIVE' }, actor);
}

module.exports = {
  CyberSecurityError,
  MODULES,
  EXAM_QUESTIONS,
  getSettings,
  updateSettings,
  getEmployeeStatus,
  completeModule,
  submitExam,
  getOrgCompliance,
  listPlatformContent,
  createPlatformModule,
  updatePlatformModule,
  deletePlatformModule,
  createPlatformQuestion,
  updatePlatformQuestion,
  deletePlatformQuestion,
};

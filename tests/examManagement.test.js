'use strict';
process.env.DB_DIALECT = 'sqlite';
process.env.DB_STORAGE = ':memory:';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const models = require('../src/models');
const {
  sequelize, Organization, OrganizationBranch, PostCadre, Employee, User, AuditLog,
} = models;
const exams = require('../src/services/examManagement');

let serial = 0;
before(() => sequelize.sync());
after(() => sequelize.close());

async function setupEnv() {
  const superAdmin = await User.create({
    organizationId: null,
    email: `sa${++serial}@banihal.invalid`,
    name: 'Banihal Super Admin',
    role: 'SUPER_ADMIN',
    passwordHash: 'unused',
    status: 'ACTIVE',
  });

  const orgA = await Organization.create({ code: `EXA${++serial}`, name: 'Bank Alpha' });
  const orgB = await Organization.create({ code: `EXB${++serial}`, name: 'Bank Beta' });

  const branchA = await OrganizationBranch.create({ organizationId: orgA.id, code: 'HO', name: 'Head Office', isHeadOffice: true });
  const branchB = await OrganizationBranch.create({ organizationId: orgB.id, code: 'BR1', name: 'Main Branch', isHeadOffice: true });

  const postA = await PostCadre.create({ organizationId: orgA.id, code: `CLK${serial}`, name: 'Clerk' });
  const postB = await PostCadre.create({ organizationId: orgB.id, code: `CLK${serial}`, name: 'Clerk' });

  const empA = await Employee.create({
    organizationId: orgA.id, empCode: `EA${++serial}`, name: 'Alice Alpha',
    doj: '2020-01-01', postCadreId: postA.id, branchId: branchA.id, branchName: 'Head Office',
    employmentStatus: 'ACTIVE', status: 'ACTIVE',
  });
  const empB = await Employee.create({
    organizationId: orgB.id, empCode: `EB${++serial}`, name: 'Bob Beta',
    doj: '2021-01-01', postCadreId: postB.id, branchId: branchB.id, branchName: 'Main Branch',
    employmentStatus: 'ACTIVE', status: 'ACTIVE',
  });

  const translator = await User.create({
    organizationId: orgA.id,
    email: `trans${++serial}@banihal.invalid`,
    name: 'Malayalam Translator',
    role: 'HR_OFFICER',
    platformCapabilities: ['exam.translate'],
    passwordHash: 'unused',
    status: 'ACTIVE',
  });

  return { superAdmin, orgA, orgB, branchA, branchB, empA, empB, translator };
}

test('bilingual approval gate blocks publishing until both EN and ML are approved and enforces delegation', async () => {
  const env = await setupEnv();

  const course = await exams.createCourse({
    code: `COURSE_${++serial}`,
    titleEn: 'Banking Security',
    titleMl: 'ബാങ്കിംഗ് സുരക്ഷ',
    scope: 'GLOBAL',
  }, env.superAdmin);
  await exams.publishCourse(course.id, env.superAdmin);

  const q = await exams.createQuestion({
    courseId: course.id,
    topic: 'OTP',
    questionEn: 'Should you ever share an OTP?',
    optionsEn: ['Never', 'With manager', 'With IT', 'Always'],
    correctIndex: 0,
  }, env.superAdmin);

  // Cannot publish without ML translation & approvals
  await assert.rejects(() => exams.publishQuestion(q.id, env.superAdmin), err => err.status === 409);

  // Delegated translator updates ML translation
  const translated = await exams.updateQuestionTranslation(q.id, {
    questionMl: 'ഒരു ഒടിപി ഒരിക്കലും പങ്കിടാമോ?',
    optionsMl: ['ഒരിക്കലുമില്ല', 'മാനേജരുമായി', 'ഐടിയുമായി', 'എപ്പോഴും'],
  }, env.translator);
  assert.equal(translated.mlStatus, 'TRANSLATED');

  // Delegated translator cannot approve
  await assert.rejects(
    () => exams.reviewQuestion(q.id, { language: 'ml', status: 'APPROVED' }, env.translator),
    err => err.status === 403,
  );

  // Super Admin approves EN and ML, then publishes
  await exams.reviewQuestion(q.id, { language: 'en', status: 'APPROVED' }, env.superAdmin);
  await exams.reviewQuestion(q.id, { language: 'ml', status: 'APPROVED' }, env.superAdmin);
  const published = await exams.publishQuestion(q.id, env.superAdmin);
  assert.equal(published.published, true);
});

test('end-to-end exam flow: template, org policy, tenant isolation, bilingual exam, scoring, certificate & compliance', async () => {
  const env = await setupEnv();

  const course = await exams.createCourse({
    code: `KYC_${++serial}`,
    titleEn: 'KYC & AML Compliance',
    titleMl: 'കെവൈസി & എഎംഎൽ പാലിക്കൽ',
    scope: 'GLOBAL',
  }, env.superAdmin);
  await exams.publishCourse(course.id, env.superAdmin);

  // Create 2 GLOBAL published questions
  for (let i = 1; i <= 2; i += 1) {
    const q = await exams.createQuestion({
      courseId: course.id,
      topic: i === 1 ? 'KYC' : 'AML',
      questionEn: `Global Q${i}?`,
      optionsEn: ['Correct', 'Wrong 1', 'Wrong 2', 'Wrong 3'],
      questionMl: `ഗ്ലോബൽ ചോദ്യം ${i}?`,
      optionsMl: ['ശരി', 'തെറ്റ് 1', 'തെറ്റ് 2', 'തെറ്റ് 3'],
      correctIndex: 0,
    }, env.superAdmin);
    await exams.reviewQuestion(q.id, { language: 'en', status: 'APPROVED' }, env.superAdmin);
    await exams.reviewQuestion(q.id, { language: 'ml', status: 'APPROVED' }, env.superAdmin);
    await exams.publishQuestion(q.id, env.superAdmin);
  }

  // Create ORG_SPECIFIC question for Org A only (should never leak to Org B)
  const orgAQ = await exams.createQuestion({
    courseId: course.id,
    scope: 'ORG_SPECIFIC',
    organizationId: env.orgA.id,
    topic: 'OrgPolicy',
    questionEn: 'Alpha Bank Secret Policy?',
    optionsEn: ['AlphaOnly', 'No', 'Maybe', 'None'],
    questionMl: 'ആൽഫ ബാങ്ക് നയം?',
    optionsMl: ['ആൽഫ മാത്രം', 'അല്ല', 'ഒരുപക്ഷേ', 'ഒന്നുമില്ല'],
    correctIndex: 0,
  }, env.superAdmin);
  await exams.reviewQuestion(orgAQ.id, { language: 'en', status: 'APPROVED' }, env.superAdmin);
  await exams.reviewQuestion(orgAQ.id, { language: 'ml', status: 'APPROVED' }, env.superAdmin);
  await exams.publishQuestion(orgAQ.id, env.superAdmin);

  const tpl = await exams.createTemplate({
    code: `TPL_${++serial}`,
    name: 'Annual Compliance Exam',
    courseId: course.id,
    questionCount: 2,
    timeLimitMinutes: 15,
    passPercent: 50,
    shuffleOptions: false,
  }, env.superAdmin);
  await exams.publishTemplate(tpl.id, env.superAdmin);

  // Configure policies for Org A and Org B
  await exams.upsertOrgPolicy({
    organizationId: env.orgA.id,
    templateId: tpl.id,
    enabled: true,
    enforcementMode: 'ENFORCED',
    passPercentOverride: 100,
    maxAttempts: 2,
    validityDays: 365,
    allowedLanguages: ['en', 'ml'],
    showBothLanguages: true,
  }, env.superAdmin);

  await exams.upsertOrgPolicy({
    organizationId: env.orgB.id,
    templateId: tpl.id,
    enabled: true,
    enforcementMode: 'PILOT',
    maxAttempts: 3,
  }, env.superAdmin);

  // Assign to both orgs
  await exams.assignExam({ organizationId: env.orgA.id, templateId: tpl.id, assignedScope: 'ORGANISATION' }, env.superAdmin);
  await exams.assignExam({ organizationId: env.orgB.id, templateId: tpl.id, assignedScope: 'ORGANISATION' }, env.superAdmin);

  // Verify Org B never sees Org A's ORG_SPECIFIC question
  const orgBExams = await exams.listMyExams(env.empB.id, env.orgB.id);
  const startB = await exams.startExamAttempt({
    assignmentId: orgBExams[0].id,
    employeeId: env.empB.id,
    organizationId: env.orgB.id,
    language: 'ml',
  }, env.superAdmin);
  assert.equal(startB.questions.every(q => q.questionId !== orgAQ.id), true);

  // Employee A takes exam in bilingual ('both') mode and passes 100%
  const orgAExams = await exams.listMyExams(env.empA.id, env.orgA.id);
  const startA = await exams.startExamAttempt({
    assignmentId: orgAExams[0].id,
    employeeId: env.empA.id,
    organizationId: env.orgA.id,
    language: 'both',
  }, env.superAdmin);
  assert.equal(startA.questions.length, 2);

  const resultA = await exams.submitExamAttempt({
    attemptId: startA.attemptId,
    employeeId: env.empA.id,
    organizationId: env.orgA.id,
    answers: startA.questions.map(q => ({ questionId: q.questionId, selectedIndex: 0 })),
  }, env.superAdmin);

  assert.equal(resultA.passed, true);
  assert.equal(resultA.scorePercent, 100);
  assert.ok(resultA.certificateNumber);

  // Certificate retrieval works
  const cert = await exams.getCertificate({
    assignmentId: orgAExams[0].id,
    employeeId: env.empA.id,
    organizationId: env.orgA.id,
  });
  assert.equal(cert.employeeName, 'Alice Alpha');
  assert.equal(cert.courseTitleMl, 'കെവൈസി & എഎംഎൽ പാലിക്കൽ');

  // Org Compliance & Cross-Org League Table
  const orgACompliance = await exams.getOrgComplianceReport({ organizationId: env.orgA.id });
  assert.equal(orgACompliance.summary.passed, 1);
  assert.equal(orgACompliance.summary.compliancePercent, 100);

  const crossOrg = await exams.getCrossOrgComplianceSummary();
  assert.ok(crossOrg.some(r => r.organizationId === env.orgA.id && r.compliancePercent === 100));

  // Audit log recorded Super Admin actions
  const auditCount = await AuditLog.count({ where: { action: 'exam.policy.upsert' } });
  assert.ok(auditCount >= 2);
});

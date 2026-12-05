import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminCyberSecurityApi, adminExamsApi } from '../../api/exams';
import { Badge, Button, Card, EmptyState, Input, Modal, StatLedger, useToast } from '../../components/ui';

const STATUS_TONE = {
  DRAFT: 'default',
  TRANSLATED: 'warning',
  REVIEWED: 'info',
  APPROVED: 'success',
  PUBLISHED: 'success',
  ACTIVE: 'success',
  INACTIVE: 'default',
  PILOT: 'default',
  WARNING: 'warning',
  ENFORCED: 'danger',
};

export function PlatformExamManagementPage() {
  const toast = useToast();
  const qc = useQueryClient();
  const [tab, setTab] = useState('content');

  // Security Training Content form
  const [secModForm, setSecModForm] = useState({ title: '', durationMinutes: '5', summary: '', keyPointsText: '' });
  const [secQForm, setSecQForm] = useState({ question: '', opt0: '', opt1: '', opt2: '', opt3: '', correctIndex: '0', explanation: '' });

  // Course form
  const [courseForm, setCourseForm] = useState({ code: '', titleEn: '', titleMl: '', scope: 'GLOBAL', organizationId: '' });
  // Question form
  const [qForm, setQForm] = useState({
    courseId: '', topic: 'Cyber Security', difficulty: 'MEDIUM', scope: 'GLOBAL', organizationId: '',
    questionEn: '', optEn0: '', optEn1: '', optEn2: '', optEn3: '',
    questionMl: '', optMl0: '', optMl1: '', optMl2: '', optMl3: '',
    correctIndex: '0',
  });
  // Side-by-side translation modal
  const [editQ, setEditQ] = useState(null);
  const [transForm, setTransForm] = useState({ questionEn: '', optionsEn: ['', '', '', ''], questionMl: '', optionsMl: ['', '', '', ''] });

  // Template form
  const [tplForm, setTplForm] = useState({ code: '', name: '', courseId: '', questionCount: '5', timeLimitMinutes: '20', passPercent: '80' });

  // Policy & Assignment form
  const [policyForm, setPolicyForm] = useState({
    organizationId: '', templateId: '', enabled: true, enforcementMode: 'PILOT',
    passPercentOverride: '', maxAttempts: '3', validityDays: '365', showBothLanguages: true, resultVisibility: 'SCORE_AND_ANSWERS',
  });
  const [assignForm, setAssignForm] = useState({ organizationId: '', templateId: '', dueDate: '' });

  const coursesQ = useQuery({ queryKey: ['admin', 'exams', 'courses'], queryFn: () => adminExamsApi.courses() });
  const questionsQ = useQuery({ queryKey: ['admin', 'exams', 'questions'], queryFn: () => adminExamsApi.questions() });
  const templatesQ = useQuery({ queryKey: ['admin', 'exams', 'templates'], queryFn: () => adminExamsApi.templates() });
  const policiesQ = useQuery({ queryKey: ['admin', 'exams', 'policies'], queryFn: () => adminExamsApi.policies() });
  const orgsQ = useQuery({ queryKey: ['admin', 'exams', 'orgs'], queryFn: () => adminExamsApi.organizations() });
  const complianceQ = useQuery({ queryKey: ['admin', 'exams', 'compliance'], queryFn: () => adminExamsApi.compliance() });
  const secContentQ = useQuery({ queryKey: ['admin', 'cyber-security', 'content'], queryFn: () => adminCyberSecurityApi.content() });

  const courses = coursesQ.data?.rows || coursesQ.data || [];
  const questions = questionsQ.data?.rows || questionsQ.data || [];
  const templates = templatesQ.data?.rows || templatesQ.data || [];
  const policies = policiesQ.data?.rows || policiesQ.data || [];
  const orgs = orgsQ.data?.rows || orgsQ.data || [];
  const compliance = complianceQ.data?.rows || complianceQ.data || [];
  const secModules = secContentQ.data?.modules || [];
  const secQuestions = secContentQ.data?.questions || [];

  const stats = useMemo(() => ({
    courses: courses.length,
    publishedQ: questions.filter(q => q.published).length,
    totalQ: questions.length,
    templates: templates.length,
    policies: policies.length,
  }), [courses, questions, templates, policies]);

  const inv = (...keys) => keys.forEach(k => qc.invalidateQueries({ queryKey: ['admin', 'exams', k] }));

  const createCourseMut = useMutation({
    mutationFn: body => adminExamsApi.createCourse(body),
    onSuccess: () => { toast.success('Course created.'); inv('courses'); setCourseForm({ code: '', titleEn: '', titleMl: '', scope: 'GLOBAL', organizationId: '' }); },
    onError: e => toast.error(e.message),
  });
  const publishCourseMut = useMutation({
    mutationFn: id => adminExamsApi.publishCourse(id),
    onSuccess: () => { toast.success('Course published.'); inv('courses'); },
    onError: e => toast.error(e.message),
  });

  const createQMut = useMutation({
    mutationFn: body => adminExamsApi.createQuestion(body),
    onSuccess: () => {
      toast.success('Question added to bank.');
      inv('questions');
      setQForm({ ...qForm, questionEn: '', optEn0: '', optEn1: '', optEn2: '', optEn3: '', questionMl: '', optMl0: '', optMl1: '', optMl2: '', optMl3: '' });
    },
    onError: e => toast.error(e.message),
  });
  const transQMut = useMutation({
    mutationFn: ({ id, body }) => adminExamsApi.updateTranslation(id, body),
    onSuccess: () => { toast.success('Translations saved.'); inv('questions'); setEditQ(null); },
    onError: e => toast.error(e.message),
  });
  const reviewQMut = useMutation({
    mutationFn: ({ id, body }) => adminExamsApi.reviewQuestion(id, body),
    onSuccess: () => { toast.success('Translation status updated.'); inv('questions'); },
    onError: e => toast.error(e.message),
  });
  const publishQMut = useMutation({
    mutationFn: id => adminExamsApi.publishQuestion(id),
    onSuccess: () => { toast.success('Question published.'); inv('questions'); },
    onError: e => toast.error(e.message),
  });

  const createTplMut = useMutation({
    mutationFn: body => adminExamsApi.createTemplate(body),
    onSuccess: () => { toast.success('Exam template created.'); inv('templates'); setTplForm({ code: '', name: '', courseId: '', questionCount: '5', timeLimitMinutes: '20', passPercent: '80' }); },
    onError: e => toast.error(e.message),
  });
  const publishTplMut = useMutation({
    mutationFn: id => adminExamsApi.publishTemplate(id),
    onSuccess: () => { toast.success('Exam template published.'); inv('templates'); },
    onError: e => toast.error(e.message),
  });

  const policyMut = useMutation({
    mutationFn: body => adminExamsApi.upsertPolicy(body),
    onSuccess: () => { toast.success('Organisation exam policy saved.'); inv('policies'); },
    onError: e => toast.error(e.message),
  });
  const assignMut = useMutation({
    mutationFn: body => adminExamsApi.assign(body),
    onSuccess: data => { toast.success(`Assigned exam to ${data?.totalTargeted || 0} employees.`); inv('compliance'); },
    onError: e => toast.error(e.message),
  });

  const secModMut = useMutation({
    mutationFn: ({ id, body }) => (id ? adminCyberSecurityApi.updateModule(id, body) : adminCyberSecurityApi.createModule(body)),
    onSuccess: () => {
      toast.success('Security training module saved.');
      qc.invalidateQueries({ queryKey: ['admin', 'cyber-security', 'content'] });
      setSecModForm({ title: '', durationMinutes: '5', summary: '', keyPointsText: '' });
    },
    onError: e => toast.error(e.message),
  });

  const secQMut = useMutation({
    mutationFn: ({ id, body }) => (id ? adminCyberSecurityApi.updateQuestion(id, body) : adminCyberSecurityApi.createQuestion(body)),
    onSuccess: () => {
      toast.success('Security training question saved.');
      qc.invalidateQueries({ queryKey: ['admin', 'cyber-security', 'content'] });
      setSecQForm({ question: '', opt0: '', opt1: '', opt2: '', opt3: '', correctIndex: '0', explanation: '' });
    },
    onError: e => toast.error(e.message),
  });

  return (
    <div className="page-container" style={{ display: 'grid', gap: 'var(--space-4, 16px)' }}>
      <header className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 className="page-title">Exam Management (Platform Control)</h1>
          <p className="page-subtitle">
            Manage bilingual (EN / ML) content library, Security Training content, exam templates, per-organisation policies, and compliance.
          </p>
        </div>
        <div className="row-actions">
          {[
            ['content', 'Content & Questions (EN/ML)'],
            ['templates', 'Exam Templates'],
            ['policies', 'Org Policies & Assign'],
            ['compliance', 'Cross-Org Compliance'],
            ['sec-training', 'Security Training Content'],
          ].map(([k, label]) => (
            <Button key={k} variant={tab === k ? 'primary' : 'secondary'} onClick={() => setTab(k)}>{label}</Button>
          ))}
        </div>
      </header>

      <StatLedger
        items={[
          { label: 'Courses', value: stats.courses },
          { label: 'Published Questions (EN+ML)', value: `${stats.publishedQ} / ${stats.totalQ}`, tone: stats.publishedQ > 0 ? 'success' : 'warning' },
          { label: 'Exam Templates', value: stats.templates },
          { label: 'Org Policies', value: stats.policies },
        ]}
      />

      {tab === 'content' && (
        <div style={{ display: 'grid', gap: 'var(--space-4, 16px)' }}>
          <Card title="Courses">
            <form
              onSubmit={e => {
                e.preventDefault();
                createCourseMut.mutate({
                  ...courseForm,
                  organizationId: courseForm.scope === 'ORG_SPECIFIC' ? Number(courseForm.organizationId) : null,
                });
              }}
              className="form-grid"
            >
              <Input id="ex-c-code" label="Course code" required value={courseForm.code} onChange={e => setCourseForm({ ...courseForm, code: e.target.value })} placeholder="e.g. KYC_AML_2026" />
              <Input id="ex-c-en" label="Title (English)" required value={courseForm.titleEn} onChange={e => setCourseForm({ ...courseForm, titleEn: e.target.value })} />
              <Input id="ex-c-ml" label="Title (Malayalam)" value={courseForm.titleMl} onChange={e => setCourseForm({ ...courseForm, titleMl: e.target.value })} />
              <div className="field">
                <label className="field-label" htmlFor="ex-c-scope">Scope</label>
                <select id="ex-c-scope" className="input" value={courseForm.scope} onChange={e => setCourseForm({ ...courseForm, scope: e.target.value })}>
                  <option value="GLOBAL">Global (All Banks)</option>
                  <option value="ORG_SPECIFIC">Organisation-Specific</option>
                </select>
              </div>
              {courseForm.scope === 'ORG_SPECIFIC' && (
                <div className="field">
                  <label className="field-label" htmlFor="ex-c-org">Organisation</label>
                  <select id="ex-c-org" className="input" required value={courseForm.organizationId} onChange={e => setCourseForm({ ...courseForm, organizationId: e.target.value })}>
                    <option value="">Select bank…</option>
                    {orgs.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
                  </select>
                </div>
              )}
              <div className="row-actions" style={{ alignItems: 'end' }}>
                <Button type="submit" loading={createCourseMut.isPending}>Create Course</Button>
              </div>
            </form>

            {courses.length > 0 && (
              <div className="org-table-scroll" style={{ marginTop: '14px' }}>
                <table className="table">
                  <thead><tr><th>Code</th><th>Title (EN / ML)</th><th>Scope</th><th>Version</th><th>Status</th><th>Action</th></tr></thead>
                  <tbody>
                    {courses.map(c => (
                      <tr key={c.id}>
                        <td className="mono">{c.code}</td>
                        <td><div><strong>{c.titleEn}</strong></div><div style={{ fontSize: '0.8rem', opacity: 0.75 }}>{c.titleMl || '—'}</div></td>
                        <td>{c.scope}</td>
                        <td className="mono">v{c.version}</td>
                        <td><Badge variant={STATUS_TONE[c.status] || 'default'}>{c.status}</Badge></td>
                        <td>{c.status === 'DRAFT' && <Button size="sm" onClick={() => publishCourseMut.mutate(c.id)}>Publish</Button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card title="Add Bilingual Question (EN & ML)">
            <form
              onSubmit={e => {
                e.preventDefault();
                createQMut.mutate({
                  courseId: qForm.courseId ? Number(qForm.courseId) : null,
                  topic: qForm.topic,
                  difficulty: qForm.difficulty,
                  scope: qForm.scope,
                  organizationId: qForm.scope === 'ORG_SPECIFIC' ? Number(qForm.organizationId) : null,
                  questionEn: qForm.questionEn,
                  optionsEn: [qForm.optEn0, qForm.optEn1, qForm.optEn2, qForm.optEn3],
                  questionMl: qForm.questionMl || null,
                  optionsMl: qForm.optMl0 ? [qForm.optMl0, qForm.optMl1, qForm.optMl2, qForm.optMl3] : null,
                  correctIndex: Number(qForm.correctIndex),
                });
              }}
              style={{ display: 'grid', gap: '12px' }}
            >
              <div className="form-grid">
                <div className="field">
                  <label className="field-label" htmlFor="q-course">Course (optional)</label>
                  <select id="q-course" className="input" value={qForm.courseId} onChange={e => setQForm({ ...qForm, courseId: e.target.value })}>
                    <option value="">General Pool</option>
                    {courses.map(c => <option key={c.id} value={c.id}>{c.titleEn}</option>)}
                  </select>
                </div>
                <Input id="q-topic" label="Topic" required value={qForm.topic} onChange={e => setQForm({ ...qForm, topic: e.target.value })} />
                <div className="field">
                  <label className="field-label" htmlFor="q-diff">Difficulty</label>
                  <select id="q-diff" className="input" value={qForm.difficulty} onChange={e => setQForm({ ...qForm, difficulty: e.target.value })}>
                    <option value="EASY">Easy</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="HARD">Hard</option>
                  </select>
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="q-correct">Correct Option</label>
                  <select id="q-correct" className="input" value={qForm.correctIndex} onChange={e => setQForm({ ...qForm, correctIndex: e.target.value })}>
                    <option value="0">Option 1</option>
                    <option value="1">Option 2</option>
                    <option value="2">Option 3</option>
                    <option value="3">Option 4</option>
                  </select>
                </div>
              </div>

              <div className="form-grid">
                <Input id="q-en" label="Question (English)" required value={qForm.questionEn} onChange={e => setQForm({ ...qForm, questionEn: e.target.value })} />
                <Input id="q-ml" label="Question (Malayalam)" value={qForm.questionMl} onChange={e => setQForm({ ...qForm, questionMl: e.target.value })} />
                <Input id="q-en-0" label="Option 1 (EN)" required value={qForm.optEn0} onChange={e => setQForm({ ...qForm, optEn0: e.target.value })} />
                <Input id="q-ml-0" label="Option 1 (ML)" value={qForm.optMl0} onChange={e => setQForm({ ...qForm, optMl0: e.target.value })} />
                <Input id="q-en-1" label="Option 2 (EN)" required value={qForm.optEn1} onChange={e => setQForm({ ...qForm, optEn1: e.target.value })} />
                <Input id="q-ml-1" label="Option 2 (ML)" value={qForm.optMl1} onChange={e => setQForm({ ...qForm, optMl1: e.target.value })} />
                <Input id="q-en-2" label="Option 3 (EN)" required value={qForm.optEn2} onChange={e => setQForm({ ...qForm, optEn2: e.target.value })} />
                <Input id="q-ml-2" label="Option 3 (ML)" value={qForm.optMl2} onChange={e => setQForm({ ...qForm, optMl2: e.target.value })} />
                <Input id="q-en-3" label="Option 4 (EN)" required value={qForm.optEn3} onChange={e => setQForm({ ...qForm, optEn3: e.target.value })} />
                <Input id="q-ml-3" label="Option 4 (ML)" value={qForm.optMl3} onChange={e => setQForm({ ...qForm, optMl3: e.target.value })} />
              </div>

              <div className="row-actions">
                <Button type="submit" loading={createQMut.isPending}>Add Question</Button>
              </div>
            </form>
          </Card>

          <Card title="Question Bank & Bilingual Approval Gate" noPadding>
            {questions.length === 0 ? (
              <EmptyState title="No questions yet" description="Add English and Malayalam questions above, approve both languages, and publish." />
            ) : (
              <div className="org-table-scroll">
                <table className="table">
                  <thead><tr><th>Topic</th><th>Question (EN / ML)</th><th>EN Status</th><th>ML Status</th><th>Published</th><th>Actions</th></tr></thead>
                  <tbody>
                    {questions.map(q => (
                      <tr key={q.id}>
                        <td><div>{q.topic}</div><div style={{ fontSize: '0.75rem', opacity: 0.7 }}>{q.difficulty}</div></td>
                        <td>
                          <div>{q.questionEn}</div>
                          <div style={{ fontSize: '0.8rem', opacity: 0.75 }}>{q.questionMl || <em>Missing Malayalam translation</em>}</div>
                        </td>
                        <td>
                          <Badge variant={STATUS_TONE[q.enStatus] || 'default'}>{q.enStatus}</Badge>
                          {q.enStatus !== 'APPROVED' && (
                            <div style={{ marginTop: '4px' }}>
                              <Button size="sm" variant="secondary" onClick={() => reviewQMut.mutate({ id: q.id, body: { language: 'en', status: 'APPROVED' } })}>Approve EN</Button>
                            </div>
                          )}
                        </td>
                        <td>
                          <Badge variant={STATUS_TONE[q.mlStatus] || 'default'}>{q.mlStatus}</Badge>
                          {q.mlStatus !== 'APPROVED' && (
                            <div style={{ marginTop: '4px' }}>
                              <Button size="sm" variant="secondary" onClick={() => reviewQMut.mutate({ id: q.id, body: { language: 'ml', status: 'APPROVED' } })}>Approve ML</Button>
                            </div>
                          )}
                        </td>
                        <td><Badge variant={q.published ? 'success' : 'default'}>{q.published ? 'PUBLISHED' : 'UNPUBLISHED'}</Badge></td>
                        <td>
                          <div className="row-actions">
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                setEditQ(q);
                                setTransForm({
                                  questionEn: q.questionEn || '',
                                  optionsEn: q.optionsEn || ['', '', '', ''],
                                  questionMl: q.questionMl || '',
                                  optionsMl: q.optionsMl || ['', '', '', ''],
                                });
                              }}
                            >
                              Translate
                            </Button>
                            {!q.published && (
                              <Button size="sm" onClick={() => publishQMut.mutate(q.id)}>Publish</Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === 'templates' && (
        <div style={{ display: 'grid', gap: 'var(--space-4, 16px)' }}>
          <Card title="Create Exam Template">
            <form
              onSubmit={e => {
                e.preventDefault();
                createTplMut.mutate({
                  ...tplForm,
                  courseId: tplForm.courseId ? Number(tplForm.courseId) : null,
                  questionCount: Number(tplForm.questionCount),
                  timeLimitMinutes: Number(tplForm.timeLimitMinutes),
                  passPercent: Number(tplForm.passPercent),
                });
              }}
              className="form-grid"
            >
              <Input id="tpl-code" label="Template code" required value={tplForm.code} onChange={e => setTplForm({ ...tplForm, code: e.target.value })} placeholder="e.g. ANNUAL_SEC_2026" />
              <Input id="tpl-name" label="Template name" required value={tplForm.name} onChange={e => setTplForm({ ...tplForm, name: e.target.value })} />
              <div className="field">
                <label className="field-label" htmlFor="tpl-course">Course (optional)</label>
                <select id="tpl-course" className="input" value={tplForm.courseId} onChange={e => setTplForm({ ...tplForm, courseId: e.target.value })}>
                  <option value="">All published global questions</option>
                  {courses.map(c => <option key={c.id} value={c.id}>{c.titleEn}</option>)}
                </select>
              </div>
              <Input id="tpl-qcount" label="Questions count" type="number" min="1" required value={tplForm.questionCount} onChange={e => setTplForm({ ...tplForm, questionCount: e.target.value })} />
              <Input id="tpl-time" label="Time limit (mins)" type="number" min="1" required value={tplForm.timeLimitMinutes} onChange={e => setTplForm({ ...tplForm, timeLimitMinutes: e.target.value })} />
              <Input id="tpl-pass" label="Default pass %" type="number" min="1" max="100" required value={tplForm.passPercent} onChange={e => setTplForm({ ...tplForm, passPercent: e.target.value })} />
              <div className="row-actions" style={{ alignItems: 'end' }}>
                <Button type="submit" loading={createTplMut.isPending}>Create Template</Button>
              </div>
            </form>
          </Card>

          <Card title="Exam Templates" noPadding>
            {templates.length === 0 ? (
              <EmptyState title="No templates" description="Create an exam template above." />
            ) : (
              <div className="org-table-scroll">
                <table className="table">
                  <thead><tr><th>Code</th><th>Name</th><th>Questions</th><th>Time</th><th>Pass %</th><th>Status</th><th>Action</th></tr></thead>
                  <tbody>
                    {templates.map(t => (
                      <tr key={t.id}>
                        <td className="mono">{t.code}</td>
                        <td><strong>{t.name}</strong></td>
                        <td className="mono">{t.questionCount}</td>
                        <td className="mono">{t.timeLimitMinutes}m</td>
                        <td className="mono">{t.passPercent}%</td>
                        <td><Badge variant={STATUS_TONE[t.status] || 'default'}>{t.status}</Badge></td>
                        <td>{t.status === 'DRAFT' && <Button size="sm" onClick={() => publishTplMut.mutate(t.id)}>Publish</Button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === 'policies' && (
        <div style={{ display: 'grid', gap: 'var(--space-4, 16px)' }}>
          <Card title="Configure Per-Organisation Exam Policy">
            <form
              onSubmit={e => {
                e.preventDefault();
                policyMut.mutate({
                  ...policyForm,
                  organizationId: Number(policyForm.organizationId),
                  templateId: Number(policyForm.templateId),
                  passPercentOverride: policyForm.passPercentOverride !== '' ? Number(policyForm.passPercentOverride) : null,
                  maxAttempts: Number(policyForm.maxAttempts),
                  validityDays: Number(policyForm.validityDays),
                });
              }}
              className="form-grid"
            >
              <div className="field">
                <label className="field-label" htmlFor="pol-org">Organisation</label>
                <select id="pol-org" className="input" required value={policyForm.organizationId} onChange={e => setPolicyForm({ ...policyForm, organizationId: e.target.value })}>
                  <option value="">Select bank…</option>
                  {orgs.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </div>
              <div className="field">
                <label className="field-label" htmlFor="pol-tpl">Exam Template</label>
                <select id="pol-tpl" className="input" required value={policyForm.templateId} onChange={e => setPolicyForm({ ...policyForm, templateId: e.target.value })}>
                  <option value="">Select template…</option>
                  {templates.filter(t => t.status === 'PUBLISHED').map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </div>
              <div className="field">
                <label className="field-label" htmlFor="pol-enf">Enforcement Mode</label>
                <select id="pol-enf" className="input" value={policyForm.enforcementMode} onChange={e => setPolicyForm({ ...policyForm, enforcementMode: e.target.value })}>
                  <option value="PILOT">Pilot (logging only)</option>
                  <option value="WARNING">Warning</option>
                  <option value="ENFORCED">Enforced</option>
                </select>
              </div>
              <Input id="pol-pass" label="Pass % override (optional)" type="number" min="1" max="100" value={policyForm.passPercentOverride} onChange={e => setPolicyForm({ ...policyForm, passPercentOverride: e.target.value })} />
              <Input id="pol-att" label="Max attempts" type="number" min="1" required value={policyForm.maxAttempts} onChange={e => setPolicyForm({ ...policyForm, maxAttempts: e.target.value })} />
              <Input id="pol-val" label="Validity (days)" type="number" min="1" required value={policyForm.validityDays} onChange={e => setPolicyForm({ ...policyForm, validityDays: e.target.value })} />
              <div className="row-actions" style={{ alignItems: 'end' }}>
                <Button type="submit" loading={policyMut.isPending}>Save Org Policy</Button>
              </div>
            </form>
          </Card>

          <Card title="Assign Exam to Organisation">
            <form
              onSubmit={e => {
                e.preventDefault();
                assignMut.mutate({
                  organizationId: Number(assignForm.organizationId),
                  templateId: Number(assignForm.templateId),
                  assignedScope: 'ORGANISATION',
                  dueDate: assignForm.dueDate || null,
                });
              }}
              className="form-grid"
            >
              <div className="field">
                <label className="field-label" htmlFor="asg-org">Organisation</label>
                <select id="asg-org" className="input" required value={assignForm.organizationId} onChange={e => setAssignForm({ ...assignForm, organizationId: e.target.value })}>
                  <option value="">Select bank…</option>
                  {orgs.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </div>
              <div className="field">
                <label className="field-label" htmlFor="asg-tpl">Exam Template</label>
                <select id="asg-tpl" className="input" required value={assignForm.templateId} onChange={e => setAssignForm({ ...assignForm, templateId: e.target.value })}>
                  <option value="">Select template…</option>
                  {templates.filter(t => t.status === 'PUBLISHED').map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </div>
              <Input id="asg-due" label="Due date (optional)" type="date" value={assignForm.dueDate} onChange={e => setAssignForm({ ...assignForm, dueDate: e.target.value })} />
              <div className="row-actions" style={{ alignItems: 'end' }}>
                <Button type="submit" loading={assignMut.isPending}>Assign to All Active Employees</Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {tab === 'compliance' && (
        <Card title="Cross-Organisation Compliance League Table" noPadding>
          {compliance.length === 0 ? (
            <EmptyState title="No exam assignments yet" description="Assign an exam to an organisation to track compliance." />
          ) : (
            <div className="org-table-scroll">
              <table className="table">
                <thead><tr><th>Organisation</th><th>Assigned</th><th>Passed</th><th>Pending</th><th>Failed</th><th>Compliance</th></tr></thead>
                <tbody>
                  {compliance.map(row => (
                    <tr key={row.organizationId}>
                      <td><strong>{row.name}</strong> <span className="mono" style={{ opacity: 0.7 }}>({row.code})</span></td>
                      <td className="mono">{row.totalAssigned}</td>
                      <td className="mono">{row.passed}</td>
                      <td className="mono">{row.pending}</td>
                      <td className="mono">{row.failed}</td>
                      <td><Badge variant={row.compliancePercent >= 80 ? 'success' : row.compliancePercent > 0 ? 'warning' : 'default'}>{row.compliancePercent}%</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {tab === 'sec-training' && (
        <div style={{ display: 'grid', gap: 'var(--space-4, 16px)' }}>
          <Card title="Add Security Training Module">
            <form
              onSubmit={e => {
                e.preventDefault();
                secModMut.mutate({
                  body: {
                    title: secModForm.title,
                    durationMinutes: Number(secModForm.durationMinutes) || 5,
                    summary: secModForm.summary,
                    keyPoints: secModForm.keyPointsText.split('\n').map(s => s.trim()).filter(Boolean),
                  },
                });
              }}
              className="form-grid"
            >
              <Input id="sec-m-title" label="Module title" required value={secModForm.title} onChange={e => setSecModForm({ ...secModForm, title: e.target.value })} />
              <Input id="sec-m-dur" label="Duration (mins)" type="number" min="1" value={secModForm.durationMinutes} onChange={e => setSecModForm({ ...secModForm, durationMinutes: e.target.value })} />
              <Input id="sec-m-sum" label="Summary" value={secModForm.summary} onChange={e => setSecModForm({ ...secModForm, summary: e.target.value })} />
              <Input id="sec-m-kp" label="Key points (one per line)" value={secModForm.keyPointsText} onChange={e => setSecModForm({ ...secModForm, keyPointsText: e.target.value })} />
              <div className="row-actions" style={{ alignItems: 'end' }}>
                <Button type="submit" loading={secModMut.isPending}>Add Module</Button>
              </div>
            </form>

            <div className="org-table-scroll" style={{ marginTop: '14px' }}>
              <table className="table">
                <thead><tr><th>Order</th><th>Title</th><th>Duration</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  {secModules.map(m => (
                    <tr key={m.id}>
                      <td className="mono">{m.sortOrder}</td>
                      <td><div><strong>{m.title}</strong></div><div style={{ fontSize: '0.8rem', opacity: 0.75 }}>{m.summary}</div></td>
                      <td className="mono">{m.durationMinutes}m</td>
                      <td><Badge variant={STATUS_TONE[m.status] || 'default'}>{m.status}</Badge></td>
                      <td>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => secModMut.mutate({ id: m.id, body: { status: m.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' } })}
                        >
                          {m.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title="Add Security Training Question">
            <form
              onSubmit={e => {
                e.preventDefault();
                secQMut.mutate({
                  body: {
                    question: secQForm.question,
                    options: [secQForm.opt0, secQForm.opt1, secQForm.opt2, secQForm.opt3],
                    correctIndex: Number(secQForm.correctIndex),
                    explanation: secQForm.explanation,
                  },
                });
              }}
              style={{ display: 'grid', gap: '12px' }}
            >
              <div className="form-grid">
                <Input id="sec-q-text" label="Question" required value={secQForm.question} onChange={e => setSecQForm({ ...secQForm, question: e.target.value })} />
                <Input id="sec-q-exp" label="Explanation" value={secQForm.explanation} onChange={e => setSecQForm({ ...secQForm, explanation: e.target.value })} />
                <Input id="sec-q-o0" label="Option 1" required value={secQForm.opt0} onChange={e => setSecQForm({ ...secQForm, opt0: e.target.value })} />
                <Input id="sec-q-o1" label="Option 2" required value={secQForm.opt1} onChange={e => setSecQForm({ ...secQForm, opt1: e.target.value })} />
                <Input id="sec-q-o2" label="Option 3" required value={secQForm.opt2} onChange={e => setSecQForm({ ...secQForm, opt2: e.target.value })} />
                <Input id="sec-q-o3" label="Option 4" required value={secQForm.opt3} onChange={e => setSecQForm({ ...secQForm, opt3: e.target.value })} />
                <div className="field">
                  <label className="field-label" htmlFor="sec-q-corr">Correct Option</label>
                  <select id="sec-q-corr" className="input" value={secQForm.correctIndex} onChange={e => setSecQForm({ ...secQForm, correctIndex: e.target.value })}>
                    <option value="0">Option 1</option>
                    <option value="1">Option 2</option>
                    <option value="2">Option 3</option>
                    <option value="3">Option 4</option>
                  </select>
                </div>
                <div className="row-actions" style={{ alignItems: 'end' }}>
                  <Button type="submit" loading={secQMut.isPending}>Add Question</Button>
                </div>
              </div>
            </form>

            <div className="org-table-scroll" style={{ marginTop: '14px' }}>
              <table className="table">
                <thead><tr><th>Order</th><th>Question</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  {secQuestions.map(q => (
                    <tr key={q.id}>
                      <td className="mono">{q.sortOrder}</td>
                      <td>{q.question}</td>
                      <td><Badge variant={STATUS_TONE[q.status] || 'default'}>{q.status}</Badge></td>
                      <td>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => secQMut.mutate({ id: q.id, body: { status: q.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' } })}
                        >
                          {q.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {editQ && (
        <Modal open title={`Side-by-Side Translation — Question #${editQ.id}`} onClose={() => setEditQ(null)}>
          <form
            onSubmit={e => {
              e.preventDefault();
              transQMut.mutate({ id: editQ.id, body: transForm });
            }}
            style={{ display: 'grid', gap: '12px' }}
          >
            <Input id="tr-q-en" label="Question (English)" value={transForm.questionEn} onChange={e => setTransForm({ ...transForm, questionEn: e.target.value })} />
            <Input id="tr-q-ml" label="Question (Malayalam)" value={transForm.questionMl} onChange={e => setTransForm({ ...transForm, questionMl: e.target.value })} />
            {[0, 1, 2, 3].map(i => (
              <div key={i} className="form-grid">
                <Input
                  id={`tr-oe-${i}`}
                  label={`Option ${i + 1} (EN)`}
                  value={transForm.optionsEn[i] || ''}
                  onChange={e => {
                    const next = [...transForm.optionsEn];
                    next[i] = e.target.value;
                    setTransForm({ ...transForm, optionsEn: next });
                  }}
                />
                <Input
                  id={`tr-om-${i}`}
                  label={`Option ${i + 1} (ML)`}
                  value={transForm.optionsMl[i] || ''}
                  onChange={e => {
                    const next = [...transForm.optionsMl];
                    next[i] = e.target.value;
                    setTransForm({ ...transForm, optionsMl: next });
                  }}
                />
              </div>
            ))}
            <div className="row-actions">
              <Button type="submit" loading={transQMut.isPending}>Save Translation</Button>
              <Button type="button" variant="secondary" onClick={() => setEditQ(null)}>Cancel</Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

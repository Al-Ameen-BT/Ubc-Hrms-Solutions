import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { meExamsApi } from '../../api/exams';
import { Badge, Button, Card, EmptyState, Modal, useToast } from '../../components/ui';
import '../exams/ExamsRedesign.css';

const STATUS_BADGE = {
  PASSED: 'success',
  IN_PROGRESS: 'info',
  ASSIGNED: 'warning',
  FAILED: 'danger',
  EXPIRED: 'default',
};

function formatCountdown(seconds) {
  const s = Math.max(0, Number(seconds) || 0);
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function EmployeeExamsPage() {
  const toast = useToast();
  const qc = useQueryClient();

  const [tab, setTab] = useState('ALL');
  const [languageByAssignment, setLanguageByAssignment] = useState({});
  const [activeAttempt, setActiveAttempt] = useState(null);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [answers, setAnswers] = useState({});
  const [lastResult, setLastResult] = useState(null);
  const [certificate, setCertificate] = useState(null);
  const [downloadingId, setDownloadingId] = useState(null);

  const examsQ = useQuery({ queryKey: ['me', 'exams'], queryFn: () => meExamsApi.list() });
  const assignments = examsQ.data?.rows || examsQ.data || [];

  useEffect(() => {
    if (!activeAttempt) return undefined;
    const timer = setInterval(() => {
      setSecondsLeft(prev => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [activeAttempt]);

  const startMut = useMutation({
    mutationFn: ({ assignmentId, language, title }) => meExamsApi.start(assignmentId, language).then(d => ({ ...d, assignmentId, title })),
    onSuccess: data => {
      setActiveAttempt(data);
      setCurrentIdx(0);
      setSecondsLeft((Number(data.timeLimitMinutes) || 30) * 60);
      setAnswers({});
      setLastResult(null);
    },
    onError: e => toast.error(e.message || 'Could not start exam.'),
  });

  const submitMut = useMutation({
    mutationFn: ({ attemptId, answerList, assignmentId }) =>
      meExamsApi.submit(attemptId, answerList).then(d => ({ ...d, assignmentId })),
    onSuccess: data => {
      setActiveAttempt(null);
      setLastResult(data);
      qc.invalidateQueries({ queryKey: ['me', 'exams'] });
      if (data.passed) toast.success(`Passed with ${data.scorePercent}%! Your certificate is ready.`);
      else toast.error(`Scored ${data.scorePercent}% (pass mark ${data.passPercent}%).`);
    },
    onError: e => toast.error(e.message || 'Could not submit exam.'),
  });

  const certMut = useMutation({
    mutationFn: assignmentId => meExamsApi.certificate(assignmentId).then(d => ({ ...d, assignmentId })),
    onSuccess: data => setCertificate(data),
    onError: e => toast.error(e.message || 'Certificate unavailable.'),
  });

  const handleDownloadPdf = async (assignmentId, certNumber) => {
    setDownloadingId(assignmentId);
    try {
      await meExamsApi.downloadCertificatePdf(assignmentId, certNumber);
      toast.success('Certificate PDF downloaded.');
    } catch (e) {
      toast.error(e.message || 'Could not download certificate PDF.');
    } finally {
      setDownloadingId(null);
    }
  };

  const stats = useMemo(() => {
    const total = assignments.length;
    const passed = assignments.filter(a => a.status === 'PASSED').length;
    const pending = assignments.filter(a => ['ASSIGNED', 'IN_PROGRESS'].includes(a.status)).length;
    const certs = assignments.filter(a => a.status === 'PASSED' || Number(a.attemptsUsed) > 0).length;
    return { total, passed, pending, certs };
  }, [assignments]);

  const filtered = useMemo(() => {
    if (tab === 'PENDING') return assignments.filter(a => ['ASSIGNED', 'IN_PROGRESS'].includes(a.status));
    if (tab === 'ATTENDED') return assignments.filter(a => a.status === 'PASSED' || Number(a.attemptsUsed) > 0);
    return assignments;
  }, [assignments, tab]);

  if (examsQ.isLoading) return <Card><p>Loading your assigned exams…</p></Card>;
  if (examsQ.error) return <Card><p role="alert">{examsQ.error.message}</p></Card>;

  if (activeAttempt) {
    const questions = activeAttempt.questions || [];
    const currentQ = questions[currentIdx];
    const lang = activeAttempt.languageUsed || 'en';
    const answeredCount = questions.filter(q => answers[q.questionId] !== undefined).length;
    const progressPct = questions.length ? Math.round((answeredCount / questions.length) * 100) : 0;

    const handleSubmit = () => {
      const unanswered = questions.length - answeredCount;
      if (unanswered > 0 && !window.confirm(`You have ${unanswered} unanswered question(s). Submit anyway?`)) {
        return;
      }
      const answerList = questions.map(q => ({
        questionId: q.questionId,
        selectedIndex: answers[q.questionId],
      }));
      submitMut.mutate({ attemptId: activeAttempt.attemptId, answerList, assignmentId: activeAttempt.assignmentId });
    };

    return (
      <div className="page-container exam-page">
        <div className="exam-runner">
          <div className="exam-runner-topbar">
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-tertiary)', textTransform: 'uppercase' }}>
                Assessment in Progress · {lang === 'both' ? 'Bilingual (EN + ML)' : lang === 'ml' ? 'മലയാളം' : 'English'}
              </div>
              <h1 className="ml-text" style={{ margin: '2px 0 0', fontSize: '1.15rem' }}>{activeAttempt.title || 'Exam'}</h1>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <span className={`exam-timer-pill ${secondsLeft < 120 ? 'is-low' : ''}`}>
                Time left: {formatCountdown(secondsLeft)}
              </span>
              <span className="mono" style={{ fontSize: '0.88rem', fontWeight: 700 }}>
                {answeredCount}/{questions.length} answered
              </span>
            </div>
          </div>

          <div className="exam-progress-track" aria-label="Exam progress">
            <div className="exam-progress-fill" style={{ width: `${progressPct}%` }} />
          </div>

          <div className="exam-q-nav" role="navigation" aria-label="Question navigator">
            {questions.map((q, idx) => {
              const isCurrent = idx === currentIdx;
              const isAnswered = answers[q.questionId] !== undefined;
              return (
                <button
                  key={q.questionId}
                  type="button"
                  onClick={() => setCurrentIdx(idx)}
                  className={`exam-q-dot ${isCurrent ? 'is-current' : isAnswered ? 'is-answered' : ''}`}
                  aria-label={`Question ${idx + 1}${isAnswered ? ', answered' : ''}`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>

          {currentQ && (
            <div className="exam-q-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', fontSize: '0.82rem', color: 'var(--text-tertiary)' }}>
                <span><strong>Question {currentIdx + 1}</strong> of {questions.length}</span>
                {currentQ.topic && <Badge variant="info">{currentQ.topic}</Badge>}
              </div>

              {(lang === 'en' || lang === 'both') && (
                <div style={{ fontSize: '1.05rem', fontWeight: 700, lineHeight: 1.5, overflowWrap: 'anywhere' }}>
                  {currentQ.questionEn}
                </div>
              )}
              {(lang === 'ml' || lang === 'both') && (
                <div className="ml-text" lang="ml" style={{ fontSize: '1.05rem', fontWeight: 700, color: lang === 'both' ? '#1e40af' : 'inherit' }}>
                  {currentQ.questionMl || currentQ.questionEn}
                </div>
              )}

              <div className="exam-option-list">
                {[0, 1, 2, 3].map(optIdx => {
                  const selected = answers[currentQ.questionId] === optIdx;
                  const optEn = currentQ.optionsEn?.[optIdx];
                  const optMl = currentQ.optionsMl?.[optIdx];
                  return (
                    <label key={optIdx} className={`exam-option-label ${selected ? 'is-selected' : ''}`}>
                      <input
                        type="radio"
                        name={`q-${currentQ.questionId}`}
                        checked={selected}
                        onChange={() => setAnswers({ ...answers, [currentQ.questionId]: optIdx })}
                      />
                      <span className="exam-option-copy">
                        {(lang === 'en' || lang === 'both') && <span className="exam-option-en">{optEn}</span>}
                        {lang === 'both' && optMl && <span className="exam-option-ml" lang="ml">{optMl}</span>}
                        {lang === 'ml' && <span className="exam-option-ml" lang="ml">{optMl || optEn}</span>}
                      </span>
                    </label>
                  );
                })}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', paddingTop: '8px', borderTop: '1px solid var(--border-subtle)' }}>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <Button type="button" variant="secondary" disabled={currentIdx === 0} onClick={() => setCurrentIdx(i => Math.max(0, i - 1))}>
                    Previous
                  </Button>
                  <Button type="button" variant="secondary" disabled={currentIdx >= questions.length - 1} onClick={() => setCurrentIdx(i => Math.min(questions.length - 1, i + 1))}>
                    Next
                  </Button>
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <Button type="button" variant="secondary" onClick={() => setActiveAttempt(null)}>Save &amp; Exit</Button>
                  <Button type="button" loading={submitMut.isPending} onClick={handleSubmit}>Submit Exam</Button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="page-container exam-page">
      <header className="page-header">
        <div>
          <h1 className="page-title">My Exams &amp; Certifications</h1>
          <p className="page-subtitle">
            Complete assigned bilingual (English / മലയാളം) assessments and download your certificates anytime.
          </p>
        </div>
      </header>

      <div className="exam-kpi-grid">
        <div className="exam-kpi-card">
          <span className="exam-kpi-label">Assigned Exams</span>
          <span className="exam-kpi-value">{stats.total}</span>
        </div>
        <div className="exam-kpi-card">
          <span className="exam-kpi-label">Pending / Active</span>
          <span className="exam-kpi-value" style={{ color: '#b45309' }}>{stats.pending}</span>
        </div>
        <div className="exam-kpi-card">
          <span className="exam-kpi-label">Passed</span>
          <span className="exam-kpi-value" style={{ color: '#15803d' }}>{stats.passed}</span>
        </div>
        <div className="exam-kpi-card">
          <span className="exam-kpi-label">Certificates Ready</span>
          <span className="exam-kpi-value" style={{ color: '#1d4ed8' }}>{stats.certs}</span>
        </div>
      </div>

      <div className="exam-tabs" role="tablist" aria-label="Filter exams">
        <button type="button" role="tab" aria-selected={tab === 'ALL'} className={`exam-tab-btn ${tab === 'ALL' ? 'is-active' : ''}`} onClick={() => setTab('ALL')}>
          All Exams ({assignments.length})
        </button>
        <button type="button" role="tab" aria-selected={tab === 'PENDING'} className={`exam-tab-btn ${tab === 'PENDING' ? 'is-active' : ''}`} onClick={() => setTab('PENDING')}>
          Pending ({stats.pending})
        </button>
        <button type="button" role="tab" aria-selected={tab === 'ATTENDED'} className={`exam-tab-btn ${tab === 'ATTENDED' ? 'is-active' : ''}`} onClick={() => setTab('ATTENDED')}>
          Attended &amp; Certificates ({stats.certs})
        </button>
      </div>

      {filtered.length === 0 ? (
        <Card>
          <EmptyState
            title={assignments.length === 0 ? 'No exams assigned' : 'No exams in this view'}
            description={assignments.length === 0 ? 'You currently have no active exam assignments.' : 'Switch tabs above to view your other exams.'}
          />
        </Card>
      ) : (
        <div className="exam-cards-grid">
          {filtered.map(a => {
            const policy = a.ExamOrgPolicy || {};
            const tpl = a.ExamTemplate || {};
            const course = tpl.ExamCourse || {};
            const allowed = Array.isArray(policy.allowedLanguages) ? policy.allowedLanguages : ['en', 'ml'];
            const selectedLang = languageByAssignment[a.id] || allowed[0] || 'en';
            const canAttempt = a.status !== 'PASSED' && a.attemptsUsed < (policy.maxAttempts || 3);
            const hasCertificate = a.status === 'PASSED' || Number(a.attemptsUsed) > 0;
            const passMark = policy.passPercentOverride ?? tpl.passPercent ?? 80;
            const timeMins = policy.timeLimitOverride ?? tpl.timeLimitMinutes ?? 30;

            return (
              <div key={a.id} className="exam-item-card">
                <div style={{ display: 'grid', gap: '10px' }}>
                  <div className="exam-item-header">
                    <div style={{ minWidth: 0 }}>
                      <h2 className="exam-item-title-en">{course.titleEn || tpl.name || `Exam #${a.templateId}`}</h2>
                      {course.titleMl && (
                        <p className="exam-item-title-ml" lang="ml">{course.titleMl}</p>
                      )}
                    </div>
                    <Badge variant={STATUS_BADGE[a.status] || 'default'}>{a.status}</Badge>
                  </div>

                  <div className="exam-item-stats">
                    <div><span style={{ opacity: 0.7 }}>Pass Mark:</span> <strong className="mono">{passMark}%</strong></div>
                    <div><span style={{ opacity: 0.7 }}>Duration:</span> <strong className="mono">{timeMins} mins</strong></div>
                    <div><span style={{ opacity: 0.7 }}>Attempts:</span> <strong className="mono">{a.attemptsUsed}/{policy.maxAttempts ?? 3}</strong></div>
                    <div><span style={{ opacity: 0.7 }}>Best Score:</span> <strong className="mono">{a.bestScorePercent != null ? `${a.bestScorePercent}%` : '—'}</strong></div>
                    {a.dueDate && <div style={{ gridColumn: '1 / -1' }}><span style={{ opacity: 0.7 }}>Due Date:</span> <strong className="mono">{a.dueDate}</strong></div>}
                  </div>
                </div>

                <div className="exam-item-actions">
                  {canAttempt && (
                    <>
                      <select
                        aria-label="Exam language"
                        className="input"
                        value={selectedLang}
                        onChange={e => setLanguageByAssignment({ ...languageByAssignment, [a.id]: e.target.value })}
                      >
                        {allowed.includes('en') && <option value="en">English</option>}
                        {allowed.includes('ml') && <option value="ml">മലയാളം (Malayalam)</option>}
                        {policy.showBothLanguages && <option value="both">Bilingual (EN + ML)</option>}
                      </select>
                      <Button
                        loading={startMut.isPending}
                        onClick={() => startMut.mutate({ assignmentId: a.id, language: selectedLang, title: course.titleEn || tpl.name })}
                      >
                        {a.status === 'IN_PROGRESS' ? 'Resume Exam' : 'Start Exam'}
                      </Button>
                    </>
                  )}
                  {hasCertificate && (
                    <>
                      <Button
                        variant="secondary"
                        loading={certMut.isPending}
                        onClick={() => certMut.mutate(a.id)}
                      >
                        Preview Certificate
                      </Button>
                      <Button
                        variant={canAttempt ? 'secondary' : 'primary'}
                        loading={downloadingId === a.id}
                        onClick={() => handleDownloadPdf(a.id, a.certificateNumber)}
                      >
                        Download PDF
                      </Button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {lastResult && (
        <Modal open title={`Exam Result — ${lastResult.scorePercent}% (${lastResult.passed ? 'PASSED' : 'COMPLETED'})`} onClose={() => setLastResult(null)}>
          <div style={{ display: 'grid', gap: '12px', fontSize: '0.92rem' }}>
            <div><strong>Score:</strong> <span className="mono">{lastResult.scorePercent}%</span> (Pass Mark: <span className="mono">{lastResult.passPercent}%</span>)</div>
            {lastResult.certificateNumber && (
              <div><strong>Certificate ID:</strong> <span className="mono">{lastResult.certificateNumber}</span></div>
            )}
            {lastResult.topicBreakdown && (
              <div>
                <strong>Topic Breakdown:</strong>
                <ul style={{ margin: '6px 0 0 18px', display: 'grid', gap: '4px' }}>
                  {Object.entries(lastResult.topicBreakdown).map(([topic, s]) => (
                    <li key={topic}>{topic}: {s.correct}/{s.total} ({s.percent}%)</li>
                  ))}
                </ul>
              </div>
            )}
            {lastResult.assignmentId && (
              <div style={{ display: 'flex', gap: '8px', paddingTop: '6px' }}>
                <Button
                  loading={downloadingId === lastResult.assignmentId}
                  onClick={() => handleDownloadPdf(lastResult.assignmentId, lastResult.certificateNumber)}
                >
                  Download Certificate PDF
                </Button>
              </div>
            )}
          </div>
        </Modal>
      )}

      {certificate && (
        <Modal open title={certificate.certificateTitle || 'Exam Certificate'} onClose={() => setCertificate(null)}>
          <div style={{ display: 'grid', gap: '14px' }}>
            <div className="exam-cert-preview">
              <div style={{ fontSize: '0.8rem', fontWeight: 700, textTransform: 'uppercase', color: '#475569' }}>
                {certificate.organizationName}
              </div>
              <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#143d66' }}>
                {certificate.certificateTitle || 'Certificate of Completion'}
              </div>
              <div style={{ fontSize: '0.9rem', color: '#475569' }}>Awarded to</div>
              <div style={{ fontSize: '1.15rem', fontWeight: 800 }}>{certificate.employeeName} ({certificate.empCode})</div>
              <div style={{ fontWeight: 700, color: '#1e293b' }}>{certificate.courseTitleEn}</div>
              {certificate.courseTitleMl && (
                <div className="ml-text" lang="ml" style={{ fontWeight: 700, color: '#1e40af' }}>
                  {certificate.courseTitleMl}
                </div>
              )}
              <div style={{ fontSize: '0.86rem', color: '#334155' }}>
                Score: <strong className="mono">{certificate.scorePercent != null ? `${certificate.scorePercent}%` : 'Attended'}</strong>
                {' · '}Issued: <span className="mono">{certificate.passedAt}</span>
                {certificate.expiresAt ? <> · Valid until: <span className="mono">{certificate.expiresAt}</span></> : null}
              </div>
              <div className="mono" style={{ fontSize: '0.78rem', color: '#64748b' }}>
                Verification ID: {certificate.certificateNumber}
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <Button variant="secondary" onClick={() => setCertificate(null)}>Close</Button>
              <Button
                loading={downloadingId === certificate.assignmentId}
                onClick={() => handleDownloadPdf(certificate.assignmentId, certificate.certificateNumber)}
              >
                Download PDF
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
export default EmployeeExamsPage;

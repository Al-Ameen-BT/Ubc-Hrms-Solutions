import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { meExamsApi } from '../../api/exams';
import { Badge, Button, Card, EmptyState, Modal, useToast } from '../../components/ui';

const STATUS_BADGE = {
  PASSED: 'success',
  IN_PROGRESS: 'info',
  ASSIGNED: 'warning',
  FAILED: 'danger',
  EXPIRED: 'default',
};

export function EmployeeExamsPage() {
  const toast = useToast();
  const qc = useQueryClient();

  const [languageByAssignment, setLanguageByAssignment] = useState({});
  const [activeAttempt, setActiveAttempt] = useState(null);
  const [answers, setAnswers] = useState({});
  const [lastResult, setLastResult] = useState(null);
  const [certificate, setCertificate] = useState(null);

  const examsQ = useQuery({ queryKey: ['me', 'exams'], queryFn: () => meExamsApi.list() });
  const assignments = examsQ.data?.rows || examsQ.data || [];

  const startMut = useMutation({
    mutationFn: ({ assignmentId, language }) => meExamsApi.start(assignmentId, language),
    onSuccess: data => {
      setActiveAttempt(data);
      setAnswers({});
      setLastResult(null);
    },
    onError: e => toast.error(e.message || 'Could not start exam.'),
  });

  const submitMut = useMutation({
    mutationFn: ({ attemptId, answerList }) => meExamsApi.submit(attemptId, answerList),
    onSuccess: data => {
      setActiveAttempt(null);
      setLastResult(data);
      qc.invalidateQueries({ queryKey: ['me', 'exams'] });
      if (data.passed) toast.success(`Passed with ${data.scorePercent}%!`);
      else toast.error(`Scored ${data.scorePercent}% (pass mark ${data.passPercent}%).`);
    },
    onError: e => toast.error(e.message || 'Could not submit exam.'),
  });

  const certMut = useMutation({
    mutationFn: assignmentId => meExamsApi.certificate(assignmentId),
    onSuccess: data => setCertificate(data),
    onError: e => toast.error(e.message || 'Certificate unavailable.'),
  });

  if (examsQ.isLoading) return <Card><p>Loading your assigned exams…</p></Card>;
  if (examsQ.error) return <Card><p role="alert">{examsQ.error.message}</p></Card>;

  return (
    <div className="page-container" style={{ display: 'grid', gap: 'var(--space-4, 16px)' }}>
      <header className="page-header">
        <h1 className="page-title">My Exams &amp; Certifications</h1>
        <p className="page-subtitle">Take assigned bilingual (English / Malayalam) exams and download your certificates.</p>
      </header>

      {activeAttempt ? (
        <Card title={`Exam in Progress (${activeAttempt.languageUsed.toUpperCase()} · ${activeAttempt.timeLimitMinutes} mins)`}>
          <form
            onSubmit={e => {
              e.preventDefault();
              const answerList = activeAttempt.questions.map(q => ({
                questionId: q.questionId,
                selectedIndex: answers[q.questionId],
              }));
              submitMut.mutate({ attemptId: activeAttempt.attemptId, answerList });
            }}
            style={{ display: 'grid', gap: '16px' }}
          >
            {activeAttempt.questions.map((q, idx) => {
              const lang = activeAttempt.languageUsed;
              return (
                <div key={q.questionId} style={{ padding: '12px', border: '1px solid var(--border-color, #e2e8f0)', borderRadius: '8px' }}>
                  <div style={{ fontSize: '0.75rem', opacity: 0.7, marginBottom: '4px' }}>Question {idx + 1} · {q.topic}</div>
                  {(lang === 'en' || lang === 'both') && <div style={{ fontWeight: 600 }}>{q.questionEn}</div>}
                  {(lang === 'ml' || lang === 'both') && <div style={{ fontWeight: 600, marginTop: lang === 'both' ? '4px' : 0 }}>{q.questionMl || q.questionEn}</div>}
                  <div style={{ display: 'grid', gap: '6px', marginTop: '10px' }}>
                    {[0, 1, 2, 3].map(optIdx => (
                      <label key={optIdx} style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                        <input
                          type="radio"
                          name={`q-${q.questionId}`}
                          checked={answers[q.questionId] === optIdx}
                          onChange={() => setAnswers({ ...answers, [q.questionId]: optIdx })}
                        />
                        <span>
                          {(lang === 'en' || lang === 'both') && q.optionsEn?.[optIdx]}
                          {lang === 'both' && q.optionsMl?.[optIdx] ? ` / ${q.optionsMl[optIdx]}` : ''}
                          {lang === 'ml' && (q.optionsMl?.[optIdx] || q.optionsEn?.[optIdx])}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              );
            })}
            <div className="row-actions">
              <Button type="submit" loading={submitMut.isPending}>Submit Exam</Button>
              <Button type="button" variant="secondary" onClick={() => setActiveAttempt(null)}>Exit</Button>
            </div>
          </form>
        </Card>
      ) : assignments.length === 0 ? (
        <Card>
          <EmptyState title="No exams assigned" description="You currently have no active exam assignments." />
        </Card>
      ) : (
        <div style={{ display: 'grid', gap: '14px' }}>
          {assignments.map(a => {
            const policy = a.ExamOrgPolicy || {};
            const tpl = a.ExamTemplate || {};
            const allowed = Array.isArray(policy.allowedLanguages) ? policy.allowedLanguages : ['en', 'ml'];
            const selectedLang = languageByAssignment[a.id] || allowed[0] || 'en';
            const canAttempt = a.status !== 'PASSED' && a.attemptsUsed < (policy.maxAttempts || 3);

            return (
              <Card key={a.id} title={tpl.name || `Exam #${a.templateId}`}>
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', alignItems: 'center' }}>
                  <div style={{ display: 'grid', gap: '4px', fontSize: '0.875rem' }}>
                    <div><Badge variant={STATUS_BADGE[a.status] || 'default'}>{a.status}</Badge></div>
                    <div>Pass mark: <strong>{policy.passPercentOverride ?? tpl.passPercent}%</strong> · Attempts: <span className="mono">{a.attemptsUsed}/{policy.maxAttempts}</span></div>
                    {a.bestScorePercent != null && <div>Best score: <strong className="mono">{a.bestScorePercent}%</strong></div>}
                    {a.dueDate && <div>Due date: <span className="mono">{a.dueDate}</span></div>}
                    {a.certificateNumber && <div>Certificate: <strong className="mono">{a.certificateNumber}</strong> (valid until {a.expiresAt})</div>}
                  </div>

                  <div className="row-actions">
                    {canAttempt && (
                      <>
                        <select
                          aria-label="Exam language"
                          className="input"
                          value={selectedLang}
                          onChange={e => setLanguageByAssignment({ ...languageByAssignment, [a.id]: e.target.value })}
                        >
                          {allowed.includes('en') && <option value="en">English</option>}
                          {allowed.includes('ml') && <option value="ml">Malayalam (മലയാളം)</option>}
                          {policy.showBothLanguages && <option value="both">Both (EN + ML)</option>}
                        </select>
                        <Button loading={startMut.isPending} onClick={() => startMut.mutate({ assignmentId: a.id, language: selectedLang })}>
                          {a.status === 'IN_PROGRESS' ? 'Resume Exam' : 'Start Exam'}
                        </Button>
                      </>
                    )}
                    {a.status === 'PASSED' && (
                      <Button variant="secondary" loading={certMut.isPending} onClick={() => certMut.mutate(a.id)}>
                        View Certificate
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {lastResult && (
        <Modal open title={`Exam Result — ${lastResult.scorePercent}% (${lastResult.passed ? 'PASSED' : 'FAILED'})`} onClose={() => setLastResult(null)}>
          <div style={{ display: 'grid', gap: '10px', fontSize: '0.9rem' }}>
            <div><strong>Score:</strong> {lastResult.scorePercent}% (Required: {lastResult.passPercent}%)</div>
            {lastResult.certificateNumber && <div><strong>Certificate Number:</strong> <span className="mono">{lastResult.certificateNumber}</span></div>}
            {lastResult.topicBreakdown && (
              <div>
                <strong>Topic Breakdown:</strong>
                <ul style={{ margin: '6px 0 0 18px' }}>
                  {Object.entries(lastResult.topicBreakdown).map(([topic, s]) => (
                    <li key={topic}>{topic}: {s.correct}/{s.total} ({s.percent}%)</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </Modal>
      )}

      {certificate && (
        <Modal open title="Bilingual Completion Certificate" onClose={() => setCertificate(null)}>
          <div style={{ display: 'grid', gap: '10px', padding: '12px', border: '2px solid var(--border-color, #cbd5e1)', borderRadius: '8px' }}>
            <div style={{ fontSize: '0.8rem', opacity: 0.75 }}>{certificate.organizationName}</div>
            <h3 style={{ margin: 0 }}>{certificate.courseTitleEn}</h3>
            {certificate.courseTitleMl && <div style={{ fontWeight: 600 }}>{certificate.courseTitleMl}</div>}
            <div>Awarded to: <strong>{certificate.employeeName}</strong> ({certificate.empCode})</div>
            <div>Score: <strong className="mono">{certificate.scorePercent}%</strong></div>
            <div>Issued: <span className="mono">{certificate.passedAt}</span> · Valid until: <span className="mono">{certificate.expiresAt}</span></div>
            <div>Verification ID: <strong className="mono">{certificate.certificateNumber}</strong></div>
          </div>
        </Modal>
      )}
    </div>
  );
}

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { employeeApi } from '../../api/employee';
import { fmt } from '../../api/client';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { useToast } from '../../components/ui/Toast';
import '../exams/ExamsRedesign.css';

export function CyberSecurityPage() {
  const client = useQueryClient();
  const toast = useToast();
  const [activeTab, setActiveTab] = useState('modules');
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState({});
  const [examResult, setExamResult] = useState(null);
  const [error, setError] = useState('');

  const { data, isLoading, error: queryError } = useQuery({
    queryKey: ['me', 'cyber-security'],
    queryFn: employeeApi.cyberSecurity,
  });

  const completeModule = useMutation({
    mutationFn: (moduleId) => employeeApi.completeCyberModule(moduleId),
    onSuccess: (next) => {
      client.setQueryData(['me', 'cyber-security'], next);
      setError('');
      toast.add('Module marked as completed.', 'success');
    },
    onError: (err) => setError(err.message || 'Could not complete module.'),
  });

  const submitExam = useMutation({
    mutationFn: () => employeeApi.submitCyberExam(answers),
    onSuccess: (res) => {
      setExamResult(res);
      setError('');
      client.invalidateQueries({ queryKey: ['me', 'cyber-security'] });
      toast.add(
        res.passed
          ? `Congratulations! Passed with ${res.scorePercent}%.`
          : `Scored ${res.scorePercent}% (${res.passPercent}% required). Please review and retake.`,
        res.passed ? 'success' : 'error'
      );
    },
    onError: (err) => setError(err.message || 'Could not submit exam.'),
  });

  if (isLoading) return <Card><p>Loading Security Training…</p></Card>;
  if (queryError) return <p className="auth-error" role="alert">{queryError.message}</p>;

  const { settings, modules = [], examQuestions = [], progress = {} } = data || {};
  const completedSet = new Set(progress.completedModules || []);
  const modulePct = modules.length ? Math.round((completedSet.size / modules.length) * 100) : 0;
  const answeredCount = examQuestions.filter((q) => answers[q.id] !== undefined).length;
  const allAnswered = examQuestions.length > 0 && answeredCount === examQuestions.length;
  const currentQ = examQuestions[currentIdx] || null;

  return (
    <div style={{ display: 'grid', gap: '20px', maxWidth: '1120px' }}>
      {error && <p className="auth-error" role="alert">{error}</p>}

      <div className="exam-kpi-grid">
        <div className="exam-kpi-card">
          <span className="exam-kpi-label">Certification Status</span>
          <div style={{ marginTop: '4px' }}>
            {progress.isCurrent ? (
              <Badge variant="success">Certified (Current)</Badge>
            ) : progress.isExpired ? (
              <Badge variant="danger">Expired — Retake Required</Badge>
            ) : (
              <Badge variant="warning">{settings?.mandatory ? 'Mandatory — Pending' : 'Pending'}</Badge>
            )}
          </div>
          {progress.isCurrent && progress.expiresAt && (
            <span className="mono" style={{ fontSize: '0.78rem', color: 'var(--text-tertiary)' }}>
              Valid until {fmt.date(progress.expiresAt)}
            </span>
          )}
        </div>

        <div className="exam-kpi-card">
          <span className="exam-kpi-label">Training Progress</span>
          <span className="exam-kpi-value">{completedSet.size} / {modules.length}</span>
          <div className="exam-progress-track" aria-hidden="true">
            <div className="exam-progress-fill" style={{ width: `${modulePct}%` }} />
          </div>
        </div>

        <div className="exam-kpi-card">
          <span className="exam-kpi-label">Pass Requirement</span>
          <span className="exam-kpi-value">{settings?.passPercent ?? 80}%</span>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-tertiary)' }}>
            Valid {settings?.validityDays ?? 365} days
          </span>
        </div>

        <div className="exam-kpi-card">
          <span className="exam-kpi-label">Last Score / Certificate</span>
          <span className="exam-kpi-value">
            {progress.lastScorePercent != null ? `${progress.lastScorePercent}%` : '—'}
          </span>
          <span className="mono" style={{ fontSize: '0.78rem', color: 'var(--text-tertiary)', overflowWrap: 'anywhere' }}>
            {progress.certificateNumber || 'Not attempted'}
          </span>
        </div>
      </div>

      <div className="exam-tabs" role="tablist" aria-label="Security training sections">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'modules'}
          className={`exam-tab-btn ${activeTab === 'modules' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('modules')}
        >
          Part 1: Training Modules ({completedSet.size}/{modules.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'exam'}
          className={`exam-tab-btn ${activeTab === 'exam' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('exam')}
        >
          Part 2: Security Exam ({answeredCount}/{examQuestions.length} answered)
        </button>
      </div>

      {activeTab === 'modules' ? (
        <div style={{ display: 'grid', gap: '16px' }}>
          <div className="exam-banner">
            <p>
              Review all <strong>{modules.length}</strong> banking security training modules below and mark each module as completed to unlock the assessment.
            </p>
            {progress.allModulesCompleted && (
              <Button size="sm" onClick={() => setActiveTab('exam')}>
                Go to Security Exam →
              </Button>
            )}
          </div>

          {modules.map((mod) => {
            const done = completedSet.has(mod.id);
            return (
              <div
                key={mod.id}
                style={{
                  border: `1px solid ${done ? '#a7f3d0' : 'var(--border-subtle, #e2e8f0)'}`,
                  borderRadius: '12px',
                  padding: '20px 22px',
                  background: done ? '#f0fdf4' : 'var(--surface-card, #ffffff)',
                  display: 'grid',
                  gap: '12px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
                  <div style={{ minWidth: 0 }}>
                    <h3 className="ml-text" style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                      {mod.title}
                    </h3>
                    <span style={{ fontSize: '0.82rem', color: 'var(--text-tertiary)' }}>
                      Estimated reading: {mod.durationMinutes} min
                    </span>
                  </div>
                  {done ? (
                    <Badge variant="success">Attended</Badge>
                  ) : (
                    <Button
                      size="sm"
                      loading={completeModule.isPending && completeModule.variables === mod.id}
                      onClick={() => completeModule.mutate(mod.id)}
                    >
                      Mark Module Completed
                    </Button>
                  )}
                </div>

                <p className="ml-text" style={{ margin: 0, fontSize: '0.92rem', color: 'var(--text-secondary)', lineHeight: 1.65 }}>
                  {mod.summary}
                </p>

                <ul style={{ margin: 0, paddingLeft: '20px', display: 'grid', gap: '6px', fontSize: '0.9rem', lineHeight: 1.6 }}>
                  {mod.keyPoints.map((pt, idx) => (
                    <li key={idx} className="ml-text">{pt}</li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="exam-runner">
          {!progress.allModulesCompleted ? (
            <Card title="Assessment Locked">
              <div style={{ display: 'grid', gap: '12px' }}>
                <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
                  Complete all {modules.length} training modules in Part 1 ({completedSet.size}/{modules.length} completed) to unlock the mandatory security exam.
                </p>
                <div>
                  <Button size="sm" variant="secondary" onClick={() => setActiveTab('modules')}>
                    ← Return to Training Modules
                  </Button>
                </div>
              </div>
            </Card>
          ) : (
            <>
              {examResult && (
                <div
                  className={examResult.passed ? 'auth-notice' : 'auth-error'}
                  role="status"
                  style={{ padding: '14px 18px', borderRadius: '10px' }}
                >
                  <strong>{examResult.passed ? 'Exam Passed!' : 'Exam Not Passed.'}</strong>{' '}
                  Score: <strong>{examResult.scorePercent}%</strong> ({examResult.correctCount}/{examResult.totalQuestions} correct; required {examResult.passPercent}%).
                  {examResult.certificateNumber && ` Certificate: ${examResult.certificateNumber}.`}
                </div>
              )}

              <div className="exam-runner-topbar">
                <div>
                  <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-tertiary)', textTransform: 'uppercase' }}>
                    Mandatory Security Assessment
                  </div>
                  <div style={{ fontSize: '0.92rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                    Pass requirement: <strong>{settings?.passPercent ?? 80}%</strong>
                  </div>
                </div>
                <div className="mono" style={{ fontSize: '0.88rem', fontWeight: 700 }}>
                  {answeredCount} / {examQuestions.length} answered
                </div>
              </div>

              <div className="exam-progress-track" aria-label="Exam progress">
                <div
                  className="exam-progress-fill"
                  style={{ width: `${examQuestions.length ? Math.round((answeredCount / examQuestions.length) * 100) : 0}%` }}
                />
              </div>

              <div className="exam-q-nav" role="navigation" aria-label="Question navigator">
                {examQuestions.map((q, idx) => {
                  const isCurrent = idx === currentIdx;
                  const isAnswered = answers[q.id] !== undefined;
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setCurrentIdx(idx)}
                      className={`exam-q-dot ${isCurrent ? 'is-current' : isAnswered ? 'is-answered' : ''}`}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>

              {currentQ && (
                <div className="exam-q-card">
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-tertiary)' }}>
                    <strong>Question {currentIdx + 1}</strong> of {examQuestions.length}
                  </div>
                  <div className="ml-text" style={{ fontSize: '1.05rem', fontWeight: 700, lineHeight: 1.55 }}>
                    {currentQ.question}
                  </div>

                  <div className="exam-option-list">
                    {currentQ.options.map((opt, optIdx) => {
                      const selected = Number(answers[currentQ.id]) === optIdx;
                      return (
                        <label key={optIdx} className={`exam-option-label ${selected ? 'is-selected' : ''}`}>
                          <input
                            type="radio"
                            name={`cyber-${currentQ.id}`}
                            checked={selected}
                            onChange={() => setAnswers((prev) => ({ ...prev, [currentQ.id]: optIdx }))}
                          />
                          <span className="exam-option-copy">
                            <span className="exam-option-en ml-text">{opt}</span>
                          </span>
                        </label>
                      );
                    })}
                  </div>

                  {(() => {
                    const feedback = examResult?.results?.find((r) => r.questionId === currentQ.id);
                    if (!feedback) return null;
                    return (
                      <div
                        style={{
                          padding: '10px 14px',
                          borderRadius: '8px',
                          background: feedback.isCorrect ? '#f0fdf4' : '#fef2f2',
                          color: feedback.isCorrect ? '#166534' : '#991b1b',
                          fontSize: '0.88rem',
                          lineHeight: 1.55,
                        }}
                      >
                        <strong>{feedback.isCorrect ? 'Correct:' : 'Incorrect:'}</strong> {feedback.explanation}
                      </div>
                    );
                  })()}

                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', paddingTop: '10px', borderTop: '1px solid var(--border-subtle, #e2e8f0)' }}>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={currentIdx === 0}
                        onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                      >
                        Previous
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={currentIdx >= examQuestions.length - 1}
                        onClick={() => setCurrentIdx((i) => Math.min(examQuestions.length - 1, i + 1))}
                      >
                        Next
                      </Button>
                    </div>
                    <Button
                      type="button"
                      disabled={!allAnswered}
                      loading={submitExam.isPending}
                      onClick={() => {
                        setError('');
                        submitExam.mutate();
                      }}
                    >
                      Submit Exam
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
export default CyberSecurityPage;

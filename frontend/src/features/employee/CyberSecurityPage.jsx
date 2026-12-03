import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { employeeApi } from '../../api/employee';
import { fmt } from '../../api/client';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { useToast } from '../../components/ui/Toast';

export function CyberSecurityPage() {
  const client = useQueryClient();
  const toast = useToast();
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

  if (isLoading) return <Card><p>Loading Cyber Security Class…</p></Card>;
  if (queryError) return <p className="auth-error" role="alert">{queryError.message}</p>;

  const { settings, modules = [], examQuestions = [], progress = {} } = data || {};
  const completedSet = new Set(progress.completedModules || []);
  const allAnswered = examQuestions.length > 0 && examQuestions.every((q) => answers[q.id] !== undefined);

  return (
    <div className="stack-md">
      {error && <p className="auth-error" role="alert">{error}</p>}

      <Card title="Mandatory Cyber Security Certification">
        <div className="form-grid">
          <div>
            <strong>Status</strong>
            <p style={{ marginTop: 4 }}>
              {progress.isCurrent ? (
                <Badge variant="success">Certified (Current)</Badge>
              ) : progress.isExpired ? (
                <Badge variant="danger">Expired — Retake Required</Badge>
              ) : (
                <Badge variant="warning">{settings?.mandatory ? 'Mandatory — Pending' : 'Pending'}</Badge>
              )}
            </p>
          </div>
          <div>
            <strong>Class Progress</strong>
            <p className="mono">{completedSet.size} / {modules.length} modules completed</p>
          </div>
          <div>
            <strong>Pass Requirement</strong>
            <p className="mono">{settings?.passPercent ?? 80}% · Valid {settings?.validityDays ?? 365} days</p>
          </div>
          <div>
            <strong>Last Score / Certificate</strong>
            <p className="mono">
              {progress.lastScorePercent != null ? `${progress.lastScorePercent}%` : 'Not attempted'}
              {progress.certificateNumber ? ` · ${progress.certificateNumber}` : ''}
            </p>
          </div>
        </div>
        {progress.isCurrent && progress.expiresAt && (
          <p className="form-note" style={{ marginTop: 8 }}>
            Passed on <span className="mono">{fmt.date(progress.passedAt)}</span> · Valid until <span className="mono">{fmt.date(progress.expiresAt)}</span>.
          </p>
        )}
      </Card>

      <Card title="Part 1: Cyber Security Class Modules">
        <p className="form-note" style={{ marginBottom: 12 }}>
          Review all {modules.length} banking cyber security modules below and mark each module completed to unlock the mandatory exam.
        </p>
        <div className="stack-md">
          {modules.map((mod) => {
            const done = completedSet.has(mod.id);
            return (
              <div
                key={mod.id}
                style={{
                  border: '1px solid var(--border, #e2e7ef)',
                  borderRadius: 8,
                  padding: '14px 16px',
                  background: done ? 'var(--success-soft, rgba(16,185,129,0.06))' : 'var(--surface, #fff)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <div>
                    <h3 style={{ margin: 0, fontSize: '1rem' }}>{mod.title}</h3>
                    <span className="form-note">Estimated reading: {mod.durationMinutes} min</span>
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
                <p style={{ margin: '10px 0 6px' }}>{mod.summary}</p>
                <ul style={{ margin: 0, paddingLeft: 20 }}>
                  {mod.keyPoints.map((pt, idx) => (
                    <li key={idx} style={{ marginBottom: 4 }}>{pt}</li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </Card>

      <Card title="Part 2: Mandatory Cyber Security Exam">
        {!progress.allModulesCompleted ? (
          <p className="form-note">
            Complete all {modules.length} class modules above ({completedSet.size}/{modules.length} completed) to unlock the exam.
          </p>
        ) : (
          <form
            className="stack-md"
            onSubmit={(e) => {
              e.preventDefault();
              setError('');
              submitExam.mutate();
            }}
          >
            <p className="form-note">
              Answer all {examQuestions.length} questions. You must score at least <strong>{settings?.passPercent ?? 80}%</strong> to pass.
            </p>
            {examResult && (
              <div
                className={examResult.passed ? 'auth-notice' : 'auth-error'}
                role="status"
              >
                <strong>{examResult.passed ? 'Exam Passed!' : 'Exam Not Passed.'}</strong>{' '}
                Score: <strong>{examResult.scorePercent}%</strong> ({examResult.correctCount}/{examResult.totalQuestions} correct; required {examResult.passPercent}%).
                {examResult.certificateNumber && ` Certificate: ${examResult.certificateNumber}.`}
              </div>
            )}
            {examQuestions.map((q, idx) => {
              const feedback = examResult?.results?.find((r) => r.questionId === q.id);
              return (
                <fieldset
                  key={q.id}
                  style={{
                    border: '1px solid var(--border, #e2e7ef)',
                    borderRadius: 8,
                    padding: '12px 16px',
                  }}
                >
                  <legend style={{ fontWeight: 600, padding: '0 6px' }}>
                    Q{idx + 1}. {q.question}
                  </legend>
                  <div className="stack-xs" style={{ marginTop: 6 }}>
                    {q.options.map((opt, optIdx) => (
                      <label key={optIdx} className="checkbox-row" style={{ alignItems: 'flex-start' }}>
                        <input
                          type="radio"
                          name={`cyber-${q.id}`}
                          checked={Number(answers[q.id]) === optIdx}
                          onChange={() => setAnswers((prev) => ({ ...prev, [q.id]: optIdx }))}
                        />
                        <span>{opt}</span>
                      </label>
                    ))}
                  </div>
                  {feedback && (
                    <p
                      className="form-note"
                      style={{
                        marginTop: 8,
                        color: feedback.isCorrect ? 'var(--success, #10b981)' : 'var(--danger, #ef4444)',
                      }}
                    >
                      {feedback.isCorrect ? 'Correct.' : 'Incorrect.'} {feedback.explanation}
                    </p>
                  )}
                </fieldset>
              );
            })}
            <div className="row-actions">
              <Button type="submit" disabled={!allAnswered} loading={submitExam.isPending}>
                Submit Exam
              </Button>
            </div>
          </form>
        )}
      </Card>
    </div>
  );
}

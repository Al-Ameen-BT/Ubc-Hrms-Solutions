import React, { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { employeeChartSections, parseEmployeeChart, type Api, type ChartPerson } from '../api';
import type { EmployeeSession } from '../session';
import { sharePrivateFile, pickReceipt } from '../files';
import { bankToday, claimAmount, periodQuery } from '../validation';
import { initials, isCurrentBankPeriod, statusMeta } from '../presentation';
import { Action, Avatar, BanihalWatermark, BellIcon, CalendarGridIcon, Card, CheckboxIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon, DataRow, Empty, ErrorText, ExamIcon, Field, HomeIcon, Loading, Notice, Page, PolicyIcon, PrivacyIcon, ProfileIcon, radius, ReceiptIcon, ScreenHeading, StatusBadge, WorkplaceIcon, colors, dateText, money, styles, timeText, useResource } from '../ui';
import { checkBiometricsAvailable, isAppLockConfigured, promptAppUnlock, setAppLockConfigured } from '../appLock';
import { PasswordForm } from './Auth';
import { version } from '../../package.json';

type Props = { api: Api; session: EmployeeSession; navigate: (section: any) => void };
type Pay = { id: number; year: number; month: number; status: string; grossEarnings: number; totalDeductions: number; netPay: number };
type LeaveType = { id: number; name: string };
type Balance = { id: number; closingBalance: string | number; LeaveType?: LeaveType };
type LeaveApplication = { id: number; fromDate: string; toDate: string; days: string | number; status: string; LeaveType?: LeaveType };
type Policy = { policy: { version: number; title: string; body: string } | null; acknowledged: boolean; history: { id: number; acknowledgedAt: string; EmployeePolicy?: { title: string; version: number } }[] };
type CalendarData = { holidays: { date: string; name: string }[]; leave: LeaveApplication[]; time: TimeEntry[] };
type TimeEntry = { id: number; localDate: string; checkInAt: string; checkOutAt?: string | null; correctionReason?: string };
type Claim = { id: number; expenseDate: string; category: string; purpose: string; amount: number; status: string; decisionReason?: string; paidAt?: string; paymentReference?: string };
type NotificationMessage = { id: number; title: string; message: string; sender: string; createdAt: string; readAt?: string | null };
type ExamQuestionItem = { questionId: number; topic?: string; questionEn: string; questionMl?: string; optionsEn: string[]; optionsMl?: string[] };
type ExamAssignmentItem = {
  id: number;
  templateId: number;
  status: string;
  attemptsUsed: number;
  bestScorePercent?: number | null;
  dueDate?: string | null;
  certificateNumber?: string | null;
  expiresAt?: string | null;
  ExamTemplate?: { id: number; name: string; passPercent: number; timeLimitMinutes: number; ExamCourse?: { titleEn?: string; titleMl?: string } };
  ExamOrgPolicy?: { passPercentOverride?: number | null; timeLimitOverride?: number | null; maxAttempts?: number; allowedLanguages?: string[]; showBothLanguages?: boolean };
};

function Feedback({ error, loading, notice }: { error?: string; loading?: boolean; notice?: string }) {
  return <>{loading && <Loading />}<ErrorText message={error} /><Notice message={notice} tone="success" /></>;
}

function Notifications({ api, session }: Props) {
  const [refresh, setRefresh] = useState(0);
  const [filter, setFilter] = useState<'ALL' | 'UNREAD'>('ALL');
  const action = useAction();
  const { data, error, loading } = useResource<NotificationMessage[]>(api, '/notifications?limit=50', session.token, refresh);
  const rows = data || [];
  const unreadCount = rows.filter(r => !r.readAt).length;
  const visible = filter === 'UNREAD' ? rows.filter(r => !r.readAt) : rows;

  const read = async (row: NotificationMessage) => {
    if (row.readAt) return;
    await api.post(`/notifications/${row.id}/read`, {}, session.token);
    setRefresh(value => value + 1);
  };

  return (
    <Page>
      <ScreenHeading eyebrow="Updates" title="Notifications" description="Messages, announcements, and exam alerts from your organisation." />
      <Feedback error={error || action.error} loading={loading} notice={action.notice} />
      <View style={local.chips}>
        <Pressable onPress={() => setFilter('ALL')} style={[local.chip, filter === 'ALL' && local.chipSelected]}>
          <Text style={[local.chipText, filter === 'ALL' && local.chipTextSelected]}>All ({rows.length})</Text>
        </Pressable>
        <Pressable onPress={() => setFilter('UNREAD')} style={[local.chip, filter === 'UNREAD' && local.chipSelected]}>
          <Text style={[local.chipText, filter === 'UNREAD' && local.chipTextSelected]}>Unread ({unreadCount})</Text>
        </Pressable>
      </View>
      {unreadCount > 0 && (
        <Action
          title={`Mark all read (${unreadCount})`}
          secondary
          busy={action.busyKey === 'notif-read-all'}
          disabled={action.busy}
          onPress={() => action.run('notif-read-all', () => api.post('/notifications/read-all', {}, session.token), () => setRefresh(v => v + 1), 'All notifications marked as read.')}
        />
      )}
      <Card>
        {visible.length ? visible.map(row => (
          <Pressable key={row.id} accessibilityRole="button" accessibilityLabel={`${row.title}${row.readAt ? '' : ', unread'}`} onPress={() => read(row)} style={({ pressed }) => [local.listItem, !row.readAt && local.unreadNotice, pressed && local.pressed]}>
            <View style={local.cardHeader}>
              <Text style={[styles.cardTitle, { flex: 1, lineHeight: 23 }]}>{row.title}</Text>
              {!row.readAt && <StatusBadge label="New" tone="info" />}
            </View>
            <Text style={[styles.body, { lineHeight: 23 }]}>{row.message}</Text>
            <Text style={styles.muted}>{row.sender} · {dateText(row.createdAt)}</Text>
          </Pressable>
        )) : !loading && <Empty message={filter === 'UNREAD' ? 'You have no unread notifications.' : 'No notifications yet.'} />}
      </Card>
    </Page>
  );
}

function formatTimer(seconds: number) {
  const s = Math.max(0, seconds);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function Exams({ api, session }: Props) {
  const [refresh, setRefresh] = useState(0);
  const [tab, setTab] = useState<'ALL' | 'PENDING' | 'CERTIFICATES'>('ALL');
  const [langByAssignment, setLangByAssignment] = useState<Record<number, 'en' | 'ml' | 'both'>>({});
  const [activeAttempt, setActiveAttempt] = useState<{ attemptId: number; title: string; languageUsed: 'en' | 'ml' | 'both'; timeLimitMinutes: number; questions: ExamQuestionItem[] } | null>(null);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [lastResult, setLastResult] = useState<{ scorePercent: number; passPercent: number; passed: boolean; certificateNumber?: string | null; assignmentId: number } | null>(null);

  const action = useAction();
  const { data, error, loading } = useResource<ExamAssignmentItem[]>(api, '/me/exams', session.token, refresh);
  const assignments = data || [];

  useEffect(() => {
    if (!activeAttempt) return undefined;
    const t = setInterval(() => setSecondsLeft(prev => (prev > 0 ? prev - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, [activeAttempt]);

  const filtered = assignments.filter(a => {
    if (tab === 'PENDING') return ['ASSIGNED', 'IN_PROGRESS'].includes(a.status);
    if (tab === 'CERTIFICATES') return a.status === 'PASSED' || a.attemptsUsed > 0;
    return true;
  });

  if (activeAttempt) {
    const questions = activeAttempt.questions || [];
    const q = questions[currentIdx];
    const lang = activeAttempt.languageUsed || 'en';
    const answeredCount = questions.filter(item => answers[item.questionId] !== undefined).length;

    const submitExam = () => action.run('exam-submit', async () => {
      const payload = questions.map(item => ({ questionId: item.questionId, selectedIndex: answers[item.questionId] }));
      const res = await api.post<{ scorePercent: number; passPercent: number; passed: boolean; certificateNumber?: string | null }>(`/me/exams/attempts/${activeAttempt.attemptId}/submit`, { answers: payload }, session.token);
      setActiveAttempt(null);
      setLastResult({ ...res, assignmentId: 0 });
      setRefresh(v => v + 1);
    }, undefined, 'Exam submitted.');

    return (
      <Page>
        <ScreenHeading eyebrow="Assessment in progress" title={activeAttempt.title} description={`Time left ${formatTimer(secondsLeft)} · ${answeredCount}/${questions.length} answered`} />
        <Feedback error={action.error} />
        {q && (
          <Card title={`Question ${currentIdx + 1} of ${questions.length}`}>
            {q.topic ? <StatusBadge label={q.topic} tone="info" /> : null}
            {(lang === 'en' || lang === 'both') && (
              <Text style={[styles.cardTitle, { lineHeight: 24 }]}>{q.questionEn}</Text>
            )}
            {(lang === 'ml' || lang === 'both') && (
              <Text style={[styles.cardTitle, { lineHeight: 27, color: lang === 'both' ? colors.blue : colors.ink }]}>
                {q.questionMl || q.questionEn}
              </Text>
            )}
            <View style={{ gap: 10, marginTop: 4 }}>
              {[0, 1, 2, 3].map(optIdx => {
                const selected = answers[q.questionId] === optIdx;
                const optEn = q.optionsEn?.[optIdx];
                const optMl = q.optionsMl?.[optIdx];
                return (
                  <Pressable
                    key={optIdx}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    onPress={() => setAnswers(prev => ({ ...prev, [q.questionId]: optIdx }))}
                    style={[local.checkRow, selected && local.checkRowSelected, { alignItems: 'flex-start', paddingVertical: 12 }]}
                  >
                    <CheckboxIcon checked={selected} size={22} />
                    <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                      {(lang === 'en' || lang === 'both') && <Text style={[styles.body, { lineHeight: 22 }]}>{optEn}</Text>}
                      {lang === 'both' && optMl ? <Text style={[styles.muted, { lineHeight: 24, color: colors.ink }]}>{optMl}</Text> : null}
                      {lang === 'ml' ? <Text style={[styles.body, { lineHeight: 24 }]}>{optMl || optEn}</Text> : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>
            <View style={local.actionGrid}>
              <View style={{ flex: 1 }}>
                <Action title="Previous" secondary disabled={currentIdx === 0 || action.busy} onPress={() => setCurrentIdx(i => Math.max(0, i - 1))} />
              </View>
              <View style={{ flex: 1 }}>
                {currentIdx < questions.length - 1 ? (
                  <Action title="Next" onPress={() => setCurrentIdx(i => Math.min(questions.length - 1, i + 1))} />
                ) : (
                  <Action title="Submit exam" busy={action.busyKey === 'exam-submit'} disabled={action.busy} onPress={submitExam} />
                )}
              </View>
            </View>
            {currentIdx < questions.length - 1 && (
              <Action title="Submit exam now" secondary busy={action.busyKey === 'exam-submit'} disabled={action.busy} onPress={submitExam} />
            )}
            <Action title="Exit without submitting" secondary disabled={action.busy} onPress={() => setActiveAttempt(null)} />
          </Card>
        )}
      </Page>
    );
  }

  return (
    <Page>
      <ScreenHeading eyebrow="Learning & compliance" title="Exams & certificates" description="Take bilingual (English / മലയാളം) assessments and download certificates anytime." />
      <Feedback error={error || action.error} loading={loading} notice={action.notice} />

      {lastResult && (
        <Card title={lastResult.passed ? 'Assessment Passed!' : 'Assessment Completed'}>
          <DataRow label="Score achieved" value={`${lastResult.scorePercent}%`} emphasis />
          <DataRow label="Pass mark" value={`${lastResult.passPercent}%`} />
          {lastResult.certificateNumber && <DataRow label="Certificate ID" value={lastResult.certificateNumber} last />}
          <Notice tone={lastResult.passed ? 'success' : 'info'} message="Your certificate PDF is ready to download from your exam card below." />
        </Card>
      )}

      <View style={local.chips}>
        <Pressable onPress={() => setTab('ALL')} style={[local.chip, tab === 'ALL' && local.chipSelected]}>
          <Text style={[local.chipText, tab === 'ALL' && local.chipTextSelected]}>All ({assignments.length})</Text>
        </Pressable>
        <Pressable onPress={() => setTab('PENDING')} style={[local.chip, tab === 'PENDING' && local.chipSelected]}>
          <Text style={[local.chipText, tab === 'PENDING' && local.chipTextSelected]}>Pending</Text>
        </Pressable>
        <Pressable onPress={() => setTab('CERTIFICATES')} style={[local.chip, tab === 'CERTIFICATES' && local.chipSelected]}>
          <Text style={[local.chipText, tab === 'CERTIFICATES' && local.chipTextSelected]}>Certificates</Text>
        </Pressable>
      </View>

      {filtered.length ? filtered.map(a => {
        const policy = a.ExamOrgPolicy || {};
        const tpl = a.ExamTemplate;
        const course = tpl?.ExamCourse;
        const allowed = (Array.isArray(policy.allowedLanguages) && policy.allowedLanguages.length ? policy.allowedLanguages : ['en', 'ml']) as ('en' | 'ml')[];
        const selectedLang = langByAssignment[a.id] || allowed[0] || 'en';
        const canAttempt = a.status !== 'PASSED' && a.attemptsUsed < (policy.maxAttempts ?? 3);
        const hasCert = a.status === 'PASSED' || a.attemptsUsed > 0;
        const passMark = policy.passPercentOverride ?? tpl?.passPercent ?? 80;
        const title = course?.titleEn || tpl?.name || `Exam #${a.templateId}`;

        return (
          <Card key={a.id}>
            <View style={local.cardHeader}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.cardTitle, { lineHeight: 23 }]}>{title}</Text>
                {course?.titleMl ? <Text style={[styles.muted, { lineHeight: 24, color: colors.blue, fontWeight: '700' }]}>{course.titleMl}</Text> : null}
              </View>
              <StatusBadge {...statusMeta(a.status)} />
            </View>
            <View style={local.ledger}>
              <DataRow label="Pass mark" value={`${passMark}%`} />
              <DataRow label="Attempts" value={`${a.attemptsUsed} / ${policy.maxAttempts ?? 3}`} />
              {a.bestScorePercent != null && <DataRow label="Best score" value={`${a.bestScorePercent}%`} emphasis />}
              {a.dueDate && <DataRow label="Due date" value={dateText(a.dueDate)} last={!a.certificateNumber} />}
              {a.certificateNumber && <DataRow label="Certificate ID" value={a.certificateNumber} last />}
            </View>
            {canAttempt && (
              <>
                <Text style={styles.label}>Language</Text>
                <View style={local.chips}>
                  {allowed.includes('en') && (
                    <Pressable onPress={() => setLangByAssignment(p => ({ ...p, [a.id]: 'en' }))} style={[local.chip, selectedLang === 'en' && local.chipSelected]}>
                      <Text style={[local.chipText, selectedLang === 'en' && local.chipTextSelected]}>English</Text>
                    </Pressable>
                  )}
                  {allowed.includes('ml') && (
                    <Pressable onPress={() => setLangByAssignment(p => ({ ...p, [a.id]: 'ml' }))} style={[local.chip, selectedLang === 'ml' && local.chipSelected]}>
                      <Text style={[local.chipText, selectedLang === 'ml' && local.chipTextSelected]}>മലയാളം</Text>
                    </Pressable>
                  )}
                  {policy.showBothLanguages && (
                    <Pressable onPress={() => setLangByAssignment(p => ({ ...p, [a.id]: 'both' }))} style={[local.chip, selectedLang === 'both' && local.chipSelected]}>
                      <Text style={[local.chipText, selectedLang === 'both' && local.chipTextSelected]}>EN + ML</Text>
                    </Pressable>
                  )}
                </View>
                <Action
                  title={a.status === 'IN_PROGRESS' ? 'Resume exam' : 'Start exam'}
                  busy={action.busyKey === `exam-start-${a.id}`}
                  disabled={action.busy}
                  onPress={() => action.run(`exam-start-${a.id}`, async () => {
                    const started = await api.post<{ attemptId: number; languageUsed: 'en' | 'ml' | 'both'; timeLimitMinutes: number; questions: ExamQuestionItem[] }>(`/me/exams/${a.id}/start`, { language: selectedLang }, session.token);
                    setCurrentIdx(0);
                    setAnswers({});
                    setSecondsLeft((Number(started.timeLimitMinutes) || 30) * 60);
                    setActiveAttempt({ ...started, title });
                  })}
                />
              </>
            )}
            {hasCert && (
              <Action
                title="Download certificate PDF"
                secondary={canAttempt}
                busy={action.busyKey === `exam-cert-${a.id}`}
                disabled={action.busy}
                onPress={() => action.run(`exam-cert-${a.id}`, () => sharePrivateFile(api, `/me/exams/${a.id}/certificate.pdf`, session.token, `certificate-${a.certificateNumber || a.id}`))}
              />
            )}
          </Card>
        );
      }) : !loading && !error && <Empty message="No exams found in this view." />}
    </Page>
  );
}

function useAction() {
  const [busyKey, setBusyKey] = useState<string | null>(null); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const run = async (key: string, action: () => Promise<unknown>, done?: () => void, success?: string) => {
    setError(''); setNotice(''); setBusyKey(key);
    try { await action(); done?.(); if (success) setNotice(success); }
    catch (err) { setError(err instanceof Error ? err.message : 'Action failed. Try again.'); }
    finally { setBusyKey(null); }
  };
  return { busy: busyKey !== null, busyKey, error, notice, run };
}

function PeriodControl({ year, month, move }: { year: number; month: number; move: (direction: number) => void }) {
  const label = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }).format(new Date(year, month - 1));
  return <View style={local.period}><Pressable accessibilityRole="button" accessibilityLabel="Previous month" onPress={() => move(-1)} style={({ pressed }) => [local.periodButton, pressed && local.pressed]}><ChevronLeftIcon color={colors.blue} size={18} /></Pressable><Text style={local.periodLabel}>{label}</Text><Pressable accessibilityRole="button" accessibilityLabel="Next month" onPress={() => move(1)} style={({ pressed }) => [local.periodButton, pressed && local.pressed]}><ChevronRightIcon color={colors.blue} size={18} /></Pressable></View>;
}

function Payslips({ api, session }: Props) {
  const { data, error, loading } = useResource<Pay[]>(api, '/me/payslips', session.token);
  const action = useAction();
  return <Page><ScreenHeading eyebrow="Salary passbook" title="My payslips" description="Only approved or paid payroll appears here." /><Feedback error={error || action.error} loading={loading} />
    {data?.length ? data.map(row => { const status = statusMeta(row.status); return <Card key={row.id}>
      <View style={local.cardHeader}><View style={{ flex: 1 }}><Text style={styles.cardTitle}>{new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }).format(new Date(row.year, row.month - 1))}</Text><Text style={styles.muted}>Finalized salary statement</Text></View><StatusBadge {...status} /></View>
      <View style={local.ledger}><DataRow label="Gross earnings" value={money(row.grossEarnings)} /><DataRow label="Deductions" value={money(row.totalDeductions)} /><DataRow label="Net pay" value={money(row.netPay)} emphasis last /></View>
      <Action title="Share payslip PDF" secondary busy={action.busyKey === `payslip-${row.id}`} disabled={action.busy} onPress={() => action.run(`payslip-${row.id}`, () => sharePrivateFile(api, `/me/payslips/${row.id}/pdf`, session.token, `payslip-${row.year}-${row.month}`))} />
    </Card>; }) : !loading && !error && <Empty message="No finalized payslips are available yet." />}
  </Page>;
}

function Leave({ api, session }: Props) {
  const [refresh, setRefresh] = useState(0);
  const types = useResource<LeaveType[]>(api, '/me/leave/types', session.token);
  const balances = useResource<Balance[]>(api, '/me/leave/balances', session.token, refresh);
  const applications = useResource<LeaveApplication[]>(api, '/me/leave/applications', session.token, refresh);
  const [typeId, setTypeId] = useState<number | null>(null);
  const [fromDate, setFromDate] = useState(''); const [toDate, setToDate] = useState(''); const [reason, setReason] = useState('');
  const action = useAction();
  const submit = () => action.run('leave-submit', async () => {
    if (!typeId) throw new Error('Choose a leave type.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(toDate) || fromDate > toDate) throw new Error('Enter valid dates in YYYY-MM-DD order.');
    await api.post('/me/leave/applications', { leaveTypeId: typeId, fromDate, toDate, reason }, session.token);
  }, () => { setFromDate(''); setToDate(''); setReason(''); setTypeId(null); setRefresh(value => value + 1); }, 'Leave request submitted for approval.');
  return <Page><ScreenHeading eyebrow="Time away" title="My leave" description="Check balances, submit a request and follow its approval status." /><Feedback error={action.error || types.error || balances.error || applications.error} loading={types.loading || balances.loading || applications.loading} notice={action.notice} />
    {!!balances.data?.length && <View style={local.balanceGrid}>{balances.data.map(row => <View key={row.id} style={local.balance}><Text style={local.balanceValue}>{Number(row.closingBalance)}</Text><Text style={local.balanceUnit}>days</Text><Text style={local.balanceName}>{row.LeaveType?.name || 'Leave'}</Text></View>)}</View>}
    <Card title="Request leave">
      <Text style={styles.label}>Leave type</Text><View style={local.chips}>{types.data?.map(type => { const selected = typeId === type.id; return <Pressable accessibilityRole="radio" accessibilityState={{ selected }} key={type.id} onPress={() => setTypeId(type.id)} style={({ pressed }) => [local.chip, selected && local.chipSelected, pressed && local.pressed]}>{selected ? <CheckIcon size={14} /> : null}<Text style={[local.chipText, selected && local.chipTextSelected]}>{type.name}</Text></Pressable>; })}</View>
      <Field label="From date" value={fromDate} onChangeText={setFromDate} placeholder="YYYY-MM-DD" keyboardType="numbers-and-punctuation" /><Field label="To date" value={toDate} onChangeText={setToDate} placeholder="YYYY-MM-DD" keyboardType="numbers-and-punctuation" /><Field label="Reason (optional)" value={reason} onChangeText={setReason} multiline />
      <Action title="Submit leave request" onPress={submit} busy={action.busyKey === 'leave-submit'} disabled={action.busy} />
    </Card>
    <Card title="Request history">{applications.data?.length ? applications.data.map(row => { const status = statusMeta(row.status); return <View key={row.id} style={local.listItem}><View style={local.cardHeader}><View style={{ flex: 1 }}><Text style={styles.body}>{row.LeaveType?.name || 'Leave'}</Text><Text style={styles.muted}>{dateText(row.fromDate)} – {dateText(row.toDate)} · {Number(row.days)} days</Text></View><StatusBadge {...status} /></View>{row.status === 'PENDING' && <Action title="Withdraw request" secondary busy={action.busyKey === `leave-withdraw-${row.id}`} disabled={action.busy} onPress={() => action.run(`leave-withdraw-${row.id}`, () => api.post(`/me/leave/applications/${row.id}/cancel`, {}, session.token), () => setRefresh(value => value + 1), 'Leave request withdrawn.')} />}</View>; }) : <Empty message="No leave requests yet." />}</Card>
  </Page>;
}

function Policies({ api, session }: Props) {
  const [refresh, setRefresh] = useState(0); const [read, setRead] = useState(false); const action = useAction();
  const { data, error, loading } = useResource<Policy>(api, '/me/policy', session.token, refresh);
  return <Page><ScreenHeading eyebrow="Workplace guidance" title="Bank policies" description="Read the current policy and keep a record of acknowledgements." /><Feedback error={error || action.error} loading={loading} notice={action.notice} />
    <Card title={data?.policy?.title || 'No policy published'}>{data?.policy ? <><View style={local.cardHeader}><Text style={styles.muted}>Version {data.policy.version}</Text><StatusBadge {...statusMeta(data.acknowledged ? 'ACKNOWLEDGED' : 'REQUIRED')} /></View><View style={local.policyBody}><Text style={styles.body}>{data.policy.body}</Text></View>{!data.acknowledged && <><Pressable accessibilityRole="checkbox" accessibilityState={{ checked: read }} onPress={() => setRead(!read)} style={({ pressed }) => [local.checkRow, read && local.checkRowSelected, pressed && local.pressed]}><CheckboxIcon checked={read} /><Text style={[styles.body, { flex: 1 }]}>I have read and understood this policy</Text></Pressable><Action title="Acknowledge policy" disabled={!read || action.busy} busy={action.busyKey === 'policy-acknowledge'} onPress={() => action.run('policy-acknowledge', () => api.post('/me/policy/acknowledge', { version: data.policy?.version }, session.token), () => { setRead(false); setRefresh(value => value + 1); }, 'Policy acknowledgement recorded.')} /></>}</> : !loading && <Empty message="Your bank has not published a policy yet." />}</Card>
    <Card title="Acknowledgement history">{data?.history?.length ? data.history.map(row => <View key={row.id} style={local.listItem}><Text style={styles.body}>{row.EmployeePolicy?.title || 'Policy'}</Text><Text style={styles.muted}>Version {row.EmployeePolicy?.version} · {dateText(row.acknowledgedAt)}</Text></View>) : <Empty message="No acknowledgements yet." />}</Card>
  </Page>;
}

function Calendar({ api, session }: Props) {
  const today = bankToday(); const [year, setYear] = useState(Number(today.slice(0, 4))); const [month, setMonth] = useState(Number(today.slice(5, 7)));
  const { data, error, loading } = useResource<CalendarData>(api, `/me/calendar?${periodQuery(year, month)}`, session.token);
  const move = (direction: number) => { const date = new Date(year, month - 1 + direction, 1); setYear(date.getFullYear()); setMonth(date.getMonth() + 1); };
  const first = new Date(year, month - 1, 1).getDay(); const days = new Date(year, month, 0).getDate();
  return <Page><ScreenHeading eyebrow="Schedule" title="My calendar" description="Holidays, approved leave and recorded workdays in one view." /><PeriodControl year={year} month={month} move={move} /><Feedback error={error} loading={loading} />
    <Card><View style={local.calendar}>{['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(day => <Text key={day} style={local.weekday}>{day}</Text>)}{Array.from({ length: first }, (_, index) => <View key={`blank-${index}`} style={local.day} />)}{Array.from({ length: days }, (_, index) => {
      const date = `${year}-${String(month).padStart(2, '0')}-${String(index + 1).padStart(2, '0')}`;
      const holiday = data?.holidays.some(row => row.date === date); const leave = data?.leave.some(row => row.fromDate <= date && row.toDate >= date); const entry = data?.time.some(row => row.localDate === date);
      const marker = holiday ? 'H' : leave ? 'L' : '';
      return <View key={date} accessibilityLabel={`${date}${holiday ? ', holiday' : leave ? ', leave' : entry ? ', checked in' : ''}`} style={[local.day, date === today && local.today]}><Text style={[local.dayNumber, date === today && local.todayNumber]}>{index + 1}</Text>{entry && !holiday && !leave ? <View style={local.attendanceDot} /> : <Text style={[local.marker, holiday ? { color: colors.red } : { color: colors.blue }]}>{marker}</Text>}</View>;
    })}</View><View style={local.legend}><Text style={styles.muted}><Text style={{ color: colors.red, fontWeight: '900' }}>H</Text> Holiday</Text><Text style={styles.muted}><Text style={{ color: colors.blue, fontWeight: '900' }}>L</Text> Leave</Text><View style={local.legendItem}><View style={local.attendanceDot} /><Text style={styles.muted}>Checked in</Text></View></View></Card>
    {!!data?.holidays.length && <Card title="Holidays">{data.holidays.map(row => <DataRow key={row.date} label={dateText(row.date)} value={row.name} />)}</Card>}
    {!!data?.leave.length && <Card title="Leave on this calendar">{data.leave.map(row => <View key={row.id} style={local.listItem}><Text style={styles.body}>{row.LeaveType?.name || 'Leave'}</Text><Text style={styles.muted}>{dateText(row.fromDate)} – {dateText(row.toDate)}</Text></View>)}</Card>}
  </Page>;
}

function ChartPersonRow({ api, session, person }: Pick<Props, 'api' | 'session'> & { person: ChartPerson }) {
  const employee = 'empCode' in person;
  const title = employee ? person.position?.name || 'Position not assigned' : person.roleOther || statusMeta(person.role).label;
  const detail = employee ? [person.department?.name, person.empCode].filter(Boolean).join(' · ') : 'Head Office leadership';
  return <View style={local.person}>
    {person.photoRef
      ? <Image source={{ uri: `${api.root}${person.photoRef}`, headers: { Authorization: `Bearer ${session.token}` } }} style={local.personPhoto} accessibilityLabel={`${person.name} profile photo`} />
      : <View style={local.personMark}><Text style={local.personMarkText}>{initials(person.name)}</Text></View>}
    <View style={local.personCopy}><Text style={styles.body}>{person.name}</Text><Text style={local.personRole}>{title}</Text><Text style={styles.muted}>{detail}</Text></View>
  </View>;
}

function Workplace({ api, session }: Props) {
  const { data, error, loading } = useResource<unknown>(api, '/me/chart', session.token);
  const sections = data ? employeeChartSections(parseEmployeeChart(data)) : null;
  const departments = [...new Set(sections?.branch?.employees.map(person => person.department?.name || 'Department not assigned') || [])];
  return <Page><ScreenHeading eyebrow="Organisation" title="My workplace" description="Your branch and Head Office leadership, based on current assignments." /><Feedback error={error} loading={loading} />
    {sections && <Card title="Head Office leadership">{sections.leadership.length ? sections.leadership.map(person => <ChartPersonRow key={`${'empCode' in person ? 'employee' : 'leader'}-${person.id}`} api={api} session={session} person={person} />) : <Empty message="No Head Office leadership profiles are available." />}</Card>}
    {sections?.branch ? <Card><View style={local.branchTitle}><View style={local.branchIcon}><HomeIcon size={18} /></View><View style={local.personCopy}><Text style={styles.cardTitle}>{sections.branch.name}</Text><Text style={styles.muted}>Your current work location</Text></View></View>{departments.map(department => <View key={department} style={local.department}><Text style={local.departmentTitle}>{department}</Text>{sections.branch?.employees.filter(person => (person.department?.name || 'Department not assigned') === department).map(person => <ChartPersonRow key={person.id} api={api} session={session} person={person} />)}</View>)}</Card> : sections && <Empty message="Your branch is not assigned yet. Ask HR to complete your workplace assignment." />}
  </Page>;
}

function Time({ api, session }: Props) {
  const today = bankToday(); const [year, setYear] = useState(Number(today.slice(0, 4))); const [month, setMonth] = useState(Number(today.slice(5, 7))); const [refresh, setRefresh] = useState(0);
  const action = useAction(); const { data, error, loading } = useResource<TimeEntry[]>(api, `/me/time?${periodQuery(year, month)}`, session.token, refresh);
  const move = (direction: number) => { const date = new Date(year, month - 1 + direction, 1); setYear(date.getFullYear()); setMonth(date.getMonth() + 1); };
  const viewingCurrentMonth = isCurrentBankPeriod(today, year, month);
  const todayEntry = viewingCurrentMonth ? data?.find(row => row.localDate === today) : undefined; const open = !!todayEntry && !todayEntry.checkOutAt; const completed = !!todayEntry?.checkOutAt;
  return <Page><ScreenHeading eyebrow="Attendance" title="Check-in and check-out" description="Times use India Standard Time. HR reconciles attendance and payroll separately." /><Feedback error={error || action.error} loading={loading} notice={action.notice} />
    <Card><View style={local.cardHeader}><View><Text style={styles.cardTitle}>Today</Text><Text style={styles.muted}>{dateText(today)}</Text></View><StatusBadge {...statusMeta(viewingCurrentMonth ? completed ? 'COMPLETED' : open ? 'OPEN' : 'Not started' : 'History')} /></View>{!viewingCurrentMonth && <><Notice message="Return to the current month before recording today’s attendance." /><Action title="Return to current month" secondary onPress={() => { setYear(Number(today.slice(0, 4))); setMonth(Number(today.slice(5, 7))); }} /></>}{todayEntry && <View style={local.ledger}><DataRow label="Check-in" value={timeText(todayEntry.checkInAt)} /><DataRow label="Check-out" value={timeText(todayEntry.checkOutAt)} last /></View>}<View style={local.actionGrid}><View style={{ flex: 1 }}><Action title="Check in" disabled={!viewingCurrentMonth || !!todayEntry || action.busy} busy={action.busyKey === 'time-check-in'} onPress={() => action.run('time-check-in', () => api.post('/me/time/check-in', {}, session.token), () => setRefresh(value => value + 1), 'Check-in recorded.')} /></View><View style={{ flex: 1 }}><Action title="Check out" secondary disabled={!viewingCurrentMonth || !open || action.busy} busy={action.busyKey === 'time-check-out'} onPress={() => action.run('time-check-out', () => api.post('/me/time/check-out', {}, session.token), () => setRefresh(value => value + 1), 'Check-out recorded.')} /></View></View></Card>
    <PeriodControl year={year} month={month} move={move} />
    <Card title="My time entries">{data?.length ? data.map(row => <View key={row.id} style={local.listItem}><View style={local.cardHeader}><Text style={styles.body}>{dateText(row.localDate)}</Text><StatusBadge {...statusMeta(row.checkOutAt ? 'COMPLETED' : 'OPEN')} /></View><Text style={styles.muted}>In {timeText(row.checkInAt)} · Out {timeText(row.checkOutAt)}</Text>{row.correctionReason && <Notice message={`Correction: ${row.correctionReason}`} />}</View>) : !loading && <Empty message="No entries for this month." />}</Card>
  </Page>;
}

function Claims({ api, session }: Props) {
  const [refresh, setRefresh] = useState(0); const [date, setDate] = useState(bankToday()); const [category, setCategory] = useState(''); const [purpose, setPurpose] = useState(''); const [amount, setAmount] = useState(''); const [receipt, setReceipt] = useState<{ name: string; dataUrl: string } | null>(null);
  const action = useAction(); const { data, error, loading } = useResource<Claim[]>(api, '/me/expenses', session.token, refresh);
  const submit = () => action.run('claim-submit', async () => {
    const rupees = claimAmount(amount);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !category.trim() || !purpose.trim() || !receipt) throw new Error('Enter date, category, purpose and a receipt.');
    await api.post('/me/expenses', { expenseDate: date, category: category.trim(), purpose: purpose.trim(), amount: rupees, receiptDataUrl: receipt.dataUrl }, session.token);
  }, () => { setCategory(''); setPurpose(''); setAmount(''); setReceipt(null); setRefresh(value => value + 1); }, 'Claim submitted for approval.');
  return <Page><ScreenHeading eyebrow="Expenses" title="Reimbursement claims" description="Claims are reviewed and paid separately from payroll." /><Feedback error={error || action.error} loading={loading} notice={action.notice} />
    <Card title="Submit a claim"><Field label="Expense date" value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" keyboardType="numbers-and-punctuation" /><Field label="Category" value={category} onChangeText={setCategory} placeholder="Travel, stationery, medical…" /><Field label="Business purpose" value={purpose} onChangeText={setPurpose} multiline /><Field label="Amount (whole rupees)" value={amount} onChangeText={setAmount} keyboardType="number-pad" placeholder="₹ 0" /><Action title={receipt ? `Receipt: ${receipt.name}` : 'Choose receipt (PDF or image)'} secondary busy={action.busyKey === 'claim-receipt'} disabled={action.busy} onPress={() => action.run('claim-receipt', async () => { const selected = await pickReceipt(); if (selected) setReceipt(selected); })} /><Action title="Submit claim" onPress={submit} busy={action.busyKey === 'claim-submit'} disabled={action.busy} /></Card>
    <Card title="Claim history">{data?.length ? data.map(row => <View key={row.id} style={local.listItem}><View style={local.cardHeader}><View style={{ flex: 1 }}><Text style={styles.cardTitle}>{money(row.amount)}</Text><Text style={styles.body}>{row.purpose}</Text></View><StatusBadge {...statusMeta(row.status)} /></View><Text style={styles.muted}>{dateText(row.expenseDate)} · {row.category}</Text>{row.decisionReason && <Notice message={row.decisionReason} />}{row.paymentReference && <Notice tone="success" message={`Paid ${dateText(row.paidAt)} · ${row.paymentReference}`} />}<View style={local.actionGrid}><View style={{ flex: 1 }}><Action title="Open receipt" secondary busy={action.busyKey === `claim-receipt-open-${row.id}`} disabled={action.busy} onPress={() => action.run(`claim-receipt-open-${row.id}`, () => sharePrivateFile(api, `/me/expenses/${row.id}/receipt`, session.token, `receipt-${row.id}`))} /></View>{['SUBMITTED', 'PREPARED'].includes(row.status) && <View style={{ flex: 1 }}><Action title="Withdraw" secondary busy={action.busyKey === `claim-withdraw-${row.id}`} disabled={action.busy} onPress={() => action.run(`claim-withdraw-${row.id}`, () => api.post(`/me/expenses/${row.id}/withdraw`, {}, session.token), () => setRefresh(value => value + 1), 'Claim withdrawn.')} /></View>}</View></View>) : !loading && <Empty message="No reimbursement claims yet." />}</Card>
  </Page>;
}

type DpdpRequest = { id: number; caseId?: string; requestType: string; status: string; details: string; dpoResponse?: string; retentionReason?: string; createdAt: string; dueAt?: string };
type PrivacySummary = { employee: { empCode: string; name: string }; processingActivities: { code: string; module: string; dataCategory: string; purpose: string; lawfulBasis: string; retentionCategory: string }[] };
type PrivacyDocument = { id: number; title: string; version: number; effectiveAt: string; summary?: string; body?: string; summaryMl?: string; bodyMl?: string };
type PrivacyNotices = { terms?: PrivacyDocument; platformPrivacy?: PrivacyDocument; employeeNotice?: PrivacyDocument };
type ConsentChoice = { id: number; code: string; titleEn: string; titleMl?: string; descriptionEn: string; descriptionMl?: string; decision?: 'GRANTED' | 'WITHDRAWN' | null };
type SharingEvent = { id: number; recipientName?: string; processorId?: number; dataCategories: string[]; purpose: string; lawfulAuthority: string; sharedAt: string };
type Nomination = { nomineeName: string; relationship: string; contact: string; verificationStatus: string };
type DpoProfile = { dpoName?: string; dpoEmail?: string; dpoPhone?: string; dpoAddress?: string; grievanceProcedure?: string };
const readable = (value?: string | null) => value ? value.replaceAll('_', ' ') : '—';
const privacyLanguages = [{ language: 'EN' as const, label: 'English' }, { language: 'ML' as const, label: 'Malayalam' }];

function Privacy({ api, session }: Props) {
  const [refresh, setRefresh] = useState(0);
  const [language, setLanguage] = useState<'EN' | 'ML'>('EN');
  const [requestType, setRequestType] = useState('ACCESS');
  const [details, setDetails] = useState('');
  const [nomineeName, setNomineeName] = useState('');
  const [relationship, setRelationship] = useState('');
  const [contact, setContact] = useState('');
  const action = useAction();
  const summary = useResource<PrivacySummary>(api, '/me/dpdp/summary', session.token, refresh);
  const notices = useResource<PrivacyNotices>(api, '/me/dpdp/notices', session.token, refresh);
  const consents = useResource<ConsentChoice[]>(api, '/me/dpdp/consents', session.token, refresh);
  const sharing = useResource<SharingEvent[]>(api, '/me/dpdp/sharing', session.token, refresh);
  const requests = useResource<DpdpRequest[]>(api, '/me/dpdp/requests', session.token, refresh);
  const nomination = useResource<Nomination | null>(api, '/me/dpdp/nomination', session.token, refresh);
  const profile = useResource<DpoProfile | null>(api, '/me/dpdp/profile', session.token, refresh);
  const resources = [summary, notices, consents, sharing, requests, nomination, profile];
  const error = resources.map(item => item.error).find(Boolean);
  const loading = resources.some(item => item.loading);

  const submit = () => action.run('dpdp-request-submit', async () => {
    if (!details.trim()) throw new Error('Enter request details.');
    await api.post('/me/dpdp/requests', { requestType, details: details.trim() }, session.token);
  }, () => { setDetails(''); setRefresh(v => v + 1); }, 'Privacy request submitted to DPO.');

  const chooseConsent = (row: ConsentChoice, decision: 'grant' | 'withdraw') => action.run(`consent-${row.code}`, () => api.post(`/me/dpdp/consents/${encodeURIComponent(row.code)}/${decision}`, { language, channel: 'MOBILE' }, session.token), () => setRefresh(value => value + 1), decision === 'grant' ? 'Optional consent granted.' : 'Optional consent withdrawn.');
  const submitNomination = () => action.run('dpdp-nomination-submit', async () => {
    if (!nomineeName.trim() || !relationship.trim() || !contact.trim()) throw new Error('Enter nominee name, relationship and contact.');
    await api.post('/me/dpdp/nomination', { nomineeName: nomineeName.trim(), relationship: relationship.trim(), contact: contact.trim() }, session.token);
  }, () => { setNomineeName(''); setRelationship(''); setContact(''); setRefresh(value => value + 1); }, 'Nomination submitted for verification.');

  const documents = [notices.data?.terms, notices.data?.platformPrivacy, notices.data?.employeeNotice].filter((row): row is PrivacyDocument => !!row);

  return <Page><ScreenHeading eyebrow="DPDP compliance" title="Privacy & data rights" description="Understand your work data, manage optional choices and contact your Data Protection Officer." /><Feedback error={error || action.error} loading={loading} notice={action.notice} />
    <Card title="Your data">
      <Text style={styles.muted}>Active processing recorded for your employee profile.</Text>
      {summary.data?.processingActivities.length ? summary.data.processingActivities.map(row => <View key={row.code} style={local.listItem}><Text style={styles.cardTitle}>{row.module}</Text><Text style={styles.body}>{row.purpose}</Text><Text style={styles.muted}>{readable(row.dataCategory)} · {readable(row.lawfulBasis)} · {readable(row.retentionCategory)}</Text></View>) : !loading && <Empty message="No employee processing activities are published yet." />}
    </Card>
    <Card title="Notices & optional choices">
      <View accessibilityRole="radiogroup" style={local.chips}>{privacyLanguages.map(option => <Pressable key={option.language} accessibilityRole="radio" accessibilityState={{ selected: language === option.language }} onPress={() => setLanguage(option.language)} style={[local.chip, language === option.language && local.chipSelected]}><Text style={[local.chipText, language === option.language && local.chipTextSelected]}>{option.label}</Text></Pressable>)}</View>
      {documents.map(document => <View key={document.id} style={local.listItem}><Text style={styles.cardTitle}>{document.title}</Text><Text style={styles.muted}>Version {document.version} · effective {dateText(document.effectiveAt)}</Text><Text style={styles.body}>{language === 'ML' ? document.summaryMl || document.bodyMl || 'Malayalam translation is not available for this version.' : document.summary || document.body || 'No summary published.'}</Text></View>)}
      <Notice message="Optional choices do not affect payroll, attendance, statutory records or required employment processing." />
      {consents.data?.length ? consents.data.map(row => <View key={row.id} style={local.listItem}><View style={local.cardHeader}><View style={{ flex: 1 }}><Text style={styles.cardTitle}>{language === 'ML' ? row.titleMl || row.titleEn : row.titleEn}</Text><Text style={styles.body}>{language === 'ML' ? row.descriptionMl || row.descriptionEn : row.descriptionEn}</Text></View><StatusBadge {...statusMeta(row.decision || 'NO CHOICE')} /></View><View style={local.actionGrid}><View style={{ flex: 1 }}><Action title="Grant" disabled={action.busy || row.decision === 'GRANTED'} busy={action.busyKey === `consent-${row.code}`} onPress={() => chooseConsent(row, 'grant')} /></View><View style={{ flex: 1 }}><Action title="Withdraw" secondary disabled={action.busy || row.decision !== 'GRANTED'} onPress={() => chooseConsent(row, 'withdraw')} /></View></View></View>) : !loading && <Empty message="Your bank has not requested any optional consent choices." />}
    </Card>
    <Card title="Sharing history">
      {sharing.data?.length ? sharing.data.map(row => <View key={row.id} style={local.listItem}><Text style={styles.cardTitle}>{row.recipientName || `Processor #${row.processorId}`}</Text><Text style={styles.body}>{row.purpose}</Text><Text style={styles.muted}>{readable(row.dataCategories?.join(', '))} · {row.lawfulAuthority} · {dateText(row.sharedAt)}</Text></View>) : !loading && <Empty message="No sharing event is recorded against your employee profile." />}
    </Card>
    <Card title="Submit a data request">
      <View style={local.chips}>
        {['ACCESS', 'CORRECTION', 'ERASURE', 'GRIEVANCE', 'NOMINATION'].map(t => (
          <Pressable accessibilityRole="button" accessibilityLabel={t} key={t} onPress={() => setRequestType(t)} style={[local.chip, requestType === t && local.chipSelected]}>
            <Text style={[local.chipText, requestType === t && local.chipTextSelected]}>{t}</Text>
          </Pressable>
        ))}
      </View>
      <Field label="Request details" value={details} onChangeText={setDetails} multiline placeholder="State what personal data records or corrections you are requesting..." />
      <Action title="Submit request" onPress={submit} busy={action.busyKey === 'dpdp-request-submit'} disabled={action.busy} />
    </Card>
    <Card title="Request history">
      {requests.data?.length ? requests.data.map(req => (
        <View key={req.id} style={local.listItem}>
          <View style={local.cardHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>{req.requestType}</Text>
              <Text style={styles.body}>{req.details}</Text>
            </View>
            <StatusBadge label={req.status} tone={req.status === 'COMPLETED' ? 'success' : req.status === 'REJECTED' ? 'danger' : 'warning'} />
          </View>
          {req.dpoResponse && <Notice message={`DPO Response: ${req.dpoResponse}`} />}
          {req.retentionReason && <Notice message={`Statutory ground: ${req.retentionReason}`} />}
          <Text style={styles.muted}>{req.caseId || `Request #${req.id}`} · submitted {dateText(req.createdAt)} · target {dateText(req.dueAt)}</Text>
        </View>
      )) : !loading && <Empty message="No privacy requests submitted yet." />}
    </Card>
    <Card title="Nominate a representative">
      {nomination.data && <View style={local.listItem}><View style={local.cardHeader}><Text style={styles.cardTitle}>{nomination.data.nomineeName}</Text><StatusBadge {...statusMeta(nomination.data.verificationStatus)} /></View><Text style={styles.muted}>{nomination.data.relationship} · {nomination.data.contact}</Text></View>}
      <Field label="Nominee name" value={nomineeName} onChangeText={setNomineeName} /><Field label="Relationship" value={relationship} onChangeText={setRelationship} /><Field label="Contact" value={contact} onChangeText={setContact} />
      <Action title="Submit nomination" onPress={submitNomination} busy={action.busyKey === 'dpdp-nomination-submit'} disabled={action.busy} />
    </Card>
    <Card title="Data Protection Officer"><DataRow label="Name" value={profile.data?.dpoName || 'Not published'} /><DataRow label="Email" value={profile.data?.dpoEmail || 'Not published'} /><DataRow label="Phone" value={profile.data?.dpoPhone || 'Not published'} /><Text style={styles.muted}>{profile.data?.grievanceProcedure || 'Submit a grievance request from this privacy centre.'}</Text></Card>
  </Page>;
}

function Profile({ api, session, signOut }: Props & { signOut: () => void }) {
  const employee = session.context.employee;
  const employeePhotoUrl = employee?.photoUrl
    ? `${api.root}${employee.photoUrl}`
    : employee?.id
    ? `${api.root}/api/v1/employees/${employee.id}/photo`
    : null;

  return (
    <Page>
      <ScreenHeading eyebrow="Account" title="My profile" description="Your work identity and account security." />
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Avatar name={employee?.name || session.user.name} photoUrl={employeePhotoUrl} size={64} isOnline={true} showStatus={true} />
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>{employee?.name || session.user.name}</Text>
            <Text style={styles.muted}>{session.user.organization?.name || session.user.organizationName}</Text>
          </View>
        </View>
        <View style={local.ledger}>
          <DataRow label="Employee code" value={employee?.empCode || '—'} />
          <DataRow label="Email" value={session.user.email} />
          <DataRow label="Role" value={employee?.designation || 'Employee'} />
          <DataRow label="Department" value={employee?.department || 'Unassigned'} />
          <DataRow label="Branch" value={employee?.branchName || 'Unassigned'} last />
        </View>
      </Card>
      <PasswordForm api={api} session={session} onSignOut={signOut} />
      <AppLockSettings />
      <Action title="Sign out of this phone" secondary onPress={signOut} />
      <BanihalWatermark version={version} />
    </Page>
  );
}

function AppLockSettings() {
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [biometryInfo, setBiometryInfo] = useState({ hasHardware: false, isEnrolled: false, biometryType: 'Biometrics / Screen Lock' });
  const [statusMsg, setStatusMsg] = useState('');

  useEffect(() => {
    Promise.all([isAppLockConfigured(), checkBiometricsAvailable()]).then(([configured, info]) => {
      setEnabled(configured);
      setBiometryInfo(info);
      setLoading(false);
    });
  }, []);

  const toggleLock = async () => {
    setStatusMsg('');
    const targetState = !enabled;
    const verified = await promptAppUnlock(targetState ? 'Authenticate to Enable App Lock' : 'Authenticate to Disable App Lock');
    if (verified) {
      await setAppLockConfigured(targetState);
      setEnabled(targetState);
      setStatusMsg(targetState ? `App Lock enabled with ${biometryInfo.biometryType}` : 'App Lock disabled');
    } else {
      setStatusMsg('Authentication cancelled or not verified');
    }
  };

  return (
    <Card title="App Security & Lock">
      <View style={{ gap: 8 }}>
        <Text style={styles.muted}>
          Protect your banking workspace by requiring biometric authentication ({biometryInfo.biometryType}) or device lock PIN whenever the app is opened or resumed.
        </Text>
        <Pressable
          accessibilityRole="switch"
          accessibilityLabel="Toggle App Lock"
          accessibilityState={{ checked: enabled }}
          onPress={toggleLock}
          style={[{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: 12,
            backgroundColor: enabled ? colors.pale : colors.white,
            borderRadius: radius.sm,
            borderWidth: 1,
            borderColor: enabled ? colors.blue : colors.line,
            minHeight: 52,
          }]}
        >
          <View style={{ flex: 1, marginRight: 12 }}>
            <Text style={[styles.cardTitle, { fontSize: 14 }]}>
              {enabled ? 'App Lock is Active' : 'App Lock is Disabled'}
            </Text>
            <Text style={styles.muted}>
              {enabled ? `Protected with ${biometryInfo.biometryType}` : 'Tap to enable biometric lock protection'}
            </Text>
          </View>
          <View style={{
            width: 44,
            height: 26,
            borderRadius: 13,
            backgroundColor: enabled ? colors.blue : '#cbd5e1',
            justifyContent: 'center',
            paddingHorizontal: 2,
            alignItems: enabled ? 'flex-end' : 'flex-start',
          }}>
            <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: colors.white }} />
          </View>
        </Pressable>
        {statusMsg ? <Text style={[styles.muted, { color: enabled ? colors.blue : '#e11d48', fontWeight: '700' }]}>{statusMsg}</Text> : null}
      </View>
    </Card>
  );
}

const moreItems = [
  { section: 'Exams', icon: 'exams', title: 'Exams & certificates', detail: 'Take bilingual assessments and download certificates' },
  { section: 'Notifications', icon: 'notifications', title: 'Notifications', detail: 'Organisation messages and exam alerts' },
  { section: 'Policies', icon: 'policy', title: 'Bank policies', detail: 'Read and acknowledge current guidance' },
  { section: 'Calendar', icon: 'calendar', title: 'My calendar', detail: 'Holidays, leave and workdays' },
  { section: 'Workplace', icon: 'workplace', title: 'Workplace tree', detail: 'Branches, departments and roles' },
  { section: 'Claims', icon: 'claims', title: 'Reimbursement claims', detail: 'Submit expenses and track payment' },
  { section: 'Privacy', icon: 'privacy', title: 'Privacy & data rights', detail: 'Submit DPDP rights requests to DPO' },
  { section: 'Profile', icon: 'profile', title: 'Profile and security', detail: 'Identity, password and sign-out' },
];

function MoreServiceIcon({ name }: { name: string }) {
  if (name === 'exams') return <ExamIcon />;
  if (name === 'notifications') return <BellIcon color={colors.blue} />;
  if (name === 'policy') return <PolicyIcon />;
  if (name === 'calendar') return <CalendarGridIcon />;
  if (name === 'workplace') return <WorkplaceIcon />;
  if (name === 'claims') return <ReceiptIcon />;
  if (name === 'privacy') return <PrivacyIcon />;
  return <ProfileIcon />;
}

export function Services({ section, api, session, navigate, signOut }: Props & { section: string; signOut: () => void }) {
  if (section === 'Payslips') return <Payslips api={api} session={session} navigate={navigate} />;
  if (section === 'Leave') return <Leave api={api} session={session} navigate={navigate} />;
  if (section === 'Time') return <Time api={api} session={session} navigate={navigate} />;
  if (section === 'Exams') return <Exams api={api} session={session} navigate={navigate} />;
  if (section === 'Notifications') return <Notifications api={api} session={session} navigate={navigate} />;
  if (section === 'Policies') return <Policies api={api} session={session} navigate={navigate} />;
  if (section === 'Calendar') return <Calendar api={api} session={session} navigate={navigate} />;
  if (section === 'Workplace') return <Workplace api={api} session={session} navigate={navigate} />;
  if (section === 'Claims') return <Claims api={api} session={session} navigate={navigate} />;
  if (section === 'Privacy') return <Privacy api={api} session={session} navigate={navigate} />;
  if (section === 'Profile') return <Profile api={api} session={session} navigate={navigate} signOut={signOut} />;
  return (
    <Page>
      <ScreenHeading eyebrow="Employee services" title="More" description="Everything else you need from your workplace." />
      {moreItems.map(item => (
        <Pressable accessibilityRole="button" accessibilityLabel={item.title} key={item.section} onPress={() => navigate(item.section)} style={({ pressed }) => [local.serviceRow, pressed && local.pressed]}>
          <View style={local.serviceIcon}><MoreServiceIcon name={item.icon} /></View>
          <View style={{ flex: 1 }}><Text style={styles.cardTitle}>{item.title}</Text><Text style={styles.muted}>{item.detail}</Text></View>
          <ChevronRightIcon color={colors.blue} size={17} />
        </Pressable>
      ))}
    </Page>
  );
}

const local = StyleSheet.create({
  cardHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  ledger: { borderTopWidth: 1, borderTopColor: colors.line },
  listItem: { paddingVertical: 12, gap: 9, borderBottomWidth: 1, borderBottomColor: colors.line },
  unreadNotice: { backgroundColor: colors.pale, paddingHorizontal: 10, borderRadius: radius.sm },
  actionGrid: { flexDirection: 'row', alignItems: 'stretch', gap: 10 },
  period: { minHeight: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, paddingHorizontal: 8 },
  periodButton: { width: 48, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm },
  periodGlyph: { color: colors.blue, fontSize: 30, lineHeight: 34, fontWeight: '500' },
  periodLabel: { color: colors.ink, fontSize: 16, fontWeight: '800' },
  pressed: { opacity: 0.72, transform: [{ scale: 0.985 }] },
  balanceGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  balance: { minWidth: 108, flexGrow: 1, flexBasis: '30%', borderRadius: radius.md, backgroundColor: colors.pale, padding: 14, borderWidth: 1, borderColor: '#cbdde7' },
  balanceValue: { color: colors.ink, fontSize: 26, lineHeight: 31, fontWeight: '900' },
  balanceUnit: { color: colors.blue, fontSize: 11, fontWeight: '800', textTransform: 'uppercase' },
  balanceName: { color: colors.muted, fontSize: 13, lineHeight: 17, marginTop: 7, fontWeight: '700' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, justifyContent: 'center', alignItems: 'center', flexDirection: 'row', gap: 7, paddingHorizontal: 13, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  chipSelected: { borderColor: colors.blue, backgroundColor: colors.pale },
  chipText: { color: colors.muted, fontSize: 14, fontWeight: '700' },
  chipTextSelected: { color: colors.blue, fontWeight: '900' },
  policyBody: { paddingVertical: 5 },
  checkRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 11, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.line, padding: 10 },
  checkRowSelected: { borderColor: colors.blue, backgroundColor: colors.pale },
  calendar: { flexDirection: 'row', flexWrap: 'wrap' },
  weekday: { width: '14.28%', textAlign: 'center', color: colors.muted, fontSize: 12, fontWeight: '800', paddingBottom: 8 },
  day: { width: '14.28%', minHeight: 53, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  today: { backgroundColor: colors.ink },
  dayNumber: { color: colors.ink, fontSize: 15, fontWeight: '700' },
  todayNumber: { color: colors.white },
  marker: { minHeight: 15, fontSize: 11, fontWeight: '900' },
  attendanceDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.green, marginVertical: 4 },
  legend: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 14, paddingTop: 8 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  branchTitle: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  branchIcon: { width: 32, height: 32, borderRadius: 9, backgroundColor: colors.pale, alignItems: 'center', justifyContent: 'center' },
  department: { marginLeft: 8, paddingLeft: 14, borderLeftWidth: 2, borderLeftColor: '#c9dce7', gap: 10, paddingVertical: 8 },
  departmentTitle: { color: colors.ink, fontSize: 16, fontWeight: '800' },
  role: { gap: 7, paddingTop: 5 },
  person: { flexDirection: 'row', alignItems: 'flex-start', gap: 11, paddingVertical: 8 },
  personCopy: { flex: 1, minWidth: 0, gap: 2 },
  personRole: { color: colors.blue, fontSize: 13, lineHeight: 18, fontWeight: '800' },
  personPhoto: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.pale },
  personMark: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.pale, alignItems: 'center', justifyContent: 'center' },
  personMarkText: { color: colors.blue, fontWeight: '900' },
  profileLogo: { width: '100%', height: 72, marginBottom: 4 },
  serviceRow: { minHeight: 82, flexDirection: 'row', alignItems: 'center', gap: 13, padding: 14, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  serviceIcon: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.pale },
});

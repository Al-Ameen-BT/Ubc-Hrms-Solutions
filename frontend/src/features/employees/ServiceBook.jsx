import React from 'react';
import { fmt } from '../../api/client';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { summariseLeave } from './leaveSummary';
import './ServiceBook.css';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const todayInBank = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const dayText = (n) => `${n} day${n === 1 ? '' : 's'}`;
const period = (a) => (a.fromDate === a.toDate ? fmt.date(a.fromDate) : `${fmt.date(a.fromDate)} to ${fmt.date(a.toDate)}`);
const CYCLE_STATE = { DONE: ['is-done', 'Promoted'], DUE: ['is-due', 'Promotion due'], UPCOMING: ['', 'Upcoming'] };

function Step({ state = '', label, title, children }) {
  return (
    <li className={`sb-step ${state}`}>
      <span className="sb-step-label">{label}</span>
      <span className="sb-step-title">{title || 'Not recorded'}</span>
      {children}
    </li>
  );
}

function CareerPath({ career }) {
  const { started, current, promotions } = career;
  return (
    <Card title="Career path">
      <ol className="sb-track">
        <Step state="is-done" label="Started as" title={started.name}>
          <span className="sb-step-meta mono">{fmt.date(started.date)}</span>
          {started.branch && <span className="sb-step-meta">{started.branch}</span>}
        </Step>
        {promotions.slice(0, -1).map((p) => (
          <Step key={p.id} state="is-done" label="Promoted to" title={p.to}>
            <span className="sb-step-meta mono">{fmt.date(p.effectiveDate)}</span>
          </Step>
        ))}
        <Step state="is-current" label="Current position" title={current.name}>
          <span className="sb-step-meta mono">Since {fmt.date(current.since)}</span>
          {current.branch && <span className="sb-step-meta">{current.branch}</span>}
        </Step>
      </ol>
    </Card>
  );
}

function Promotions({ career }) {
  const { promotions, cycle, nextPositions } = career;
  return (
    <Card title="Promotions">
      {cycle && (
        <>
          <h4 className="sb-subhead" style={{ marginTop: 0 }}>{cycle.postName} promotion cycle, by total years of service</h4>
          <ol className="sb-track">
            {cycle.steps.map((step) => (
              <Step key={step.years} state={CYCLE_STATE[step.state][0]} label={CYCLE_STATE[step.state][1]} title={`${step.years} years`}>
                <span className="sb-step-meta mono">{fmt.date(step.date)}</span>
              </Step>
            ))}
          </ol>
        </>
      )}

      <h4 className="sb-subhead" style={cycle ? undefined : { marginTop: 0 }}>Promotion record</h4>
      {promotions.length ? (
        <ul className="sb-list">
          {promotions.map((p) => (
            <li key={p.id} className="sb-row">
              <div>
                <strong>{p.from || 'Not recorded'} → {p.to}</strong>
                <p>Effective <span className="mono">{fmt.date(p.effectiveDate)}</span>{p.toBranch ? `, ${p.toBranch}` : ''}</p>
              </div>
              <div>
                <strong className="mono">{fmt.money(p.previousBasicPay)} → {fmt.money(p.newBasicPay)}</strong>
                <p>{[p.fromScale, p.toScale].filter(Boolean).join(' → ')}</p>
              </div>
              <div>
                <strong>Board resolution: {p.boardResolutionRef || 'not recorded'}</strong>
                <p>{p.decidedAt ? `Approved ${fmt.date(p.decidedAt)}. ` : ''}{p.serviceYears != null ? `${p.serviceYears} years of service when proposed. ` : ''}
                  {p.eligible === true && 'All eligibility criteria met.'}
                  {p.eligible === false && `Criteria not met: ${p.unmetReasons.join('; ')}`}</p>
              </div>
            </li>
          ))}
        </ul>
      ) : <p className="form-note">No promotions have been activated for this employee.</p>}

      <h4 className="sb-subhead">Eligibility for the next position</h4>
      {nextPositions.length ? (
        <ul className="sb-list">
          {nextPositions.map((p) => (
            <li key={p.id} className="sb-row">
              <div><strong>{p.name}</strong><p>{p.branch}</p></div>
              <div><p>{p.minServiceYears != null ? `${Number(p.minServiceYears)} years of service` : 'Any length of service'}</p><p>{p.requiredQualification || 'Any qualification'}</p></div>
              <div><Badge variant={p.eligible ? 'success' : 'warning'}>{p.eligible ? 'Criteria met' : 'Not yet eligible'}</Badge>{p.unmetReasons.map((r) => <p key={r}>{r}</p>)}</div>
            </li>
          ))}
        </ul>
      ) : <p className="form-note">No position lists this employee’s post as its feeder post. Set it on the position in Organisation Structure.</p>}
    </Card>
  );
}

function Requests({ title, rows, empty, badge }) {
  return (
    <>
      <h4 className="sb-subhead">{title}</h4>
      {rows.length ? (
        <ul className="sb-list">
          {rows.map((a) => (
            <li key={a.id} className="sb-request">
              <div><strong>{a.LeaveType?.name || 'Leave'}</strong> <span>{dayText(Number(a.days))}</span><br /><span className="mono">{period(a)}</span></div>
              <div>{badge}</div>
            </li>
          ))}
        </ul>
      ) : <p className="form-note">{empty}</p>}
    </>
  );
}

function Leave({ applications, balances }) {
  const year = Number(todayInBank().slice(0, 4));
  const { months, taken, pending, upcoming } = summariseLeave(applications, todayInBank());
  const max = Math.max(1, ...months.map((m) => m.taken + m.upcoming));
  const pendingDays = pending.reduce((sum, a) => sum + Number(a.days), 0);
  const upcomingDays = upcoming.reduce((sum, a) => sum + Number(a.days), 0);
  return (
    <Card title="Leave">
      <div className="sb-leave">
        <div>
          <dl className="sb-figures">
            <div><dt>Taken in {year}</dt><dd className="mono">{taken} <small>days</small></dd></div>
            <div><dt>Waiting for approval</dt><dd className="mono">{pending.length} <small>{pending.length === 1 ? 'request' : 'requests'}, {dayText(pendingDays)}</small></dd></div>
            <div><dt>Upcoming</dt><dd className="mono">{upcomingDays} <small>days</small></dd></div>
          </dl>
          <ol className="sb-months" aria-label={`Leave days by month in ${year}`}>
            {months.map((m, i) => {
              const total = Math.round((m.taken + m.upcoming) * 10) / 10;
              const text = `${MONTHS[i]}: ${dayText(m.taken)} taken${m.upcoming ? `, ${dayText(m.upcoming)} upcoming` : ''}`;
              return (
                <li key={MONTHS[i]} className="sb-month" title={text} aria-label={text}>
                  <div className="sb-month-plot" aria-hidden="true">
                    {total > 0 && <span className="sb-month-value mono">{total}</span>}
                    {m.upcoming > 0 && <div className="sb-bar is-upcoming" style={{ height: (m.upcoming / max) * 88 }} />}
                    {m.taken > 0 && <div className="sb-bar" style={{ height: (m.taken / max) * 88 }} />}
                  </div>
                  <span className="sb-month-name" aria-hidden="true">{MONTHS[i]}</span>
                </li>
              );
            })}
          </ol>
          <p className="sb-legend"><span><i className="sb-key" />Taken</span><span><i className="sb-key is-upcoming" />Approved, upcoming</span></p>
        </div>
        <div>
          {(balances || []).map((b) => {
            const entitled = Number(b.openingBalance) + Number(b.accrued);
            return (
              <div key={b.id} className="sb-meter">
                <div className="sb-meter-line"><strong>{b.LeaveType?.name || 'Leave'}</strong><span className="mono">{Number(b.availed)} of {entitled} used, {Number(b.closingBalance)} left</span></div>
                <progress max={entitled || 1} value={Number(b.availed)} aria-label={`${b.LeaveType?.name || 'Leave'} used`} />
              </div>
            );
          })}
          <Requests title="Pending requests" rows={pending} empty="No requests are waiting for approval." badge={<Badge variant="warning">Pending</Badge>} />
          <Requests title="Upcoming leave" rows={upcoming} empty="No approved leave is coming up." badge={<Badge variant="success">Approved</Badge>} />
        </div>
      </div>
    </Card>
  );
}

/** The employee's service book. Pass `applications` only when the viewer may see leave. */
export function ServiceBook({ book, applications, balances, leaveError, actions }) {
  const timeline = book?.timeline || [];
  return (
    <div className="sb">
      {book?.career && <CareerPath career={book.career} />}
      {leaveError && <p className="auth-error" role="alert">Leave could not be loaded: {leaveError.message}</p>}
      {applications && <Leave applications={applications} balances={balances} />}
      {book?.career && <Promotions career={book.career} />}
      <Card title={`Service entries (${timeline.length})`} actions={actions} noPadding>
        <div className="service-book-timeline">
          {timeline.length ? [...timeline].reverse().map((entry) => (
            <div key={entry.id} className="timeline-entry">
              <div className="timeline-date mono">{fmt.date(entry.eventDate)}</div>
              <div className="timeline-content">
                <div className="timeline-event">{entry.eventType?.replace(/_/g, ' ').toLowerCase()}</div>
                {entry.PayHistoryEntry && (
                  <div className="timeline-pay mono">
                    Pay {fmt.money(entry.PayHistoryEntry.newBasicPay)}
                    {entry.PayHistoryEntry.previousBasicPay != null && ` (from ${fmt.money(entry.PayHistoryEntry.previousBasicPay)})`}
                  </div>
                )}
                {entry.GovernmentOrder && <div className="timeline-particulars">GO: {entry.GovernmentOrder.goNumber}</div>}
                {entry.RuleReference && <div className="timeline-particulars">Rule: {entry.RuleReference.ruleNumber || entry.RuleReference.title}</div>}
                {entry.orderRef && <div className="timeline-particulars">Ref: {entry.orderRef}</div>}
                {entry.remarks && <div className="timeline-particulars">{entry.remarks}</div>}
                {entry.document && <div className="timeline-stamp"><Badge stamp variant="info">Document</Badge></div>}
              </div>
            </div>
          )) : <EmptyState title="No service book entries" description="Entries appear here as events are recorded." />}
        </div>
      </Card>
    </div>
  );
}

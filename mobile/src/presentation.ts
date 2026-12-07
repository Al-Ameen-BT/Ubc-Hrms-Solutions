export const primarySections = ['Payslips', 'Leave', 'Home', 'Time', 'More'] as const;
export type PrimarySection = typeof primarySections[number];

export const navigationItems: ReadonlyArray<{ section: PrimarySection; label: string; accessibilityLabel: string }> = [
  { section: 'Payslips', label: 'Pay', accessibilityLabel: 'My payslips' },
  { section: 'Leave', label: 'Leave', accessibilityLabel: 'My leave' },
  { section: 'Home', label: 'Home', accessibilityLabel: 'Employee home' },
  { section: 'Time', label: 'Time', accessibilityLabel: 'Check in and time entries' },
  { section: 'More', label: 'More', accessibilityLabel: 'More employee services' },
];

const nestedSections = new Set(['Notifications', 'Exams', 'Policies', 'Calendar', 'Workplace', 'Claims', 'Privacy', 'Profile']);

export function isPrimarySectionSelected(current: string, item: PrimarySection) {
  return current === item || (item === 'More' && nestedSections.has(current));
}

export type StatusTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';
const toneByStatus: Record<string, StatusTone> = {
  APPROVED: 'success', PAID: 'success', FINALIZED: 'success', ACKNOWLEDGED: 'success', COMPLETED: 'success', PASSED: 'success',
  PENDING: 'warning', SUBMITTED: 'warning', PREPARED: 'warning', OPEN: 'warning', ASSIGNED: 'warning',
  REJECTED: 'danger', DECLINED: 'danger', CANCELLED: 'danger', WITHDRAWN: 'danger', EXPIRED: 'danger', FAILED: 'danger',
  IN_PROGRESS: 'info', REQUIRED: 'info', ACTIVE: 'info',
};

function titleCase(value: string) {
  const normalized = value.trim().replace(/[_-]+/g, ' ').toLowerCase();
  return normalized ? normalized[0].toUpperCase() + normalized.slice(1) : 'Not set';
}

export function statusMeta(status?: string | null): { label: string; tone: StatusTone } {
  const key = String(status || '').trim().toUpperCase();
  return { label: titleCase(key), tone: toneByStatus[key] || 'neutral' };
}

export function firstName(value?: string | null) {
  return value?.trim().split(/\s+/)[0] || 'Employee';
}

export function initials(value?: string | null) {
  const words = value?.trim().split(/\s+/).filter(Boolean) || [];
  return (words.slice(0, 2).map(word => word[0]).join('') || 'E').toUpperCase();
}

export function isCurrentBankPeriod(today: string, year: number, month: number) {
  return Number(today.slice(0, 4)) === year && Number(today.slice(5, 7)) === month;
}

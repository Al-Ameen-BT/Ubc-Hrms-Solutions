const DAY = 86400000;
const time = (date) => Date.parse(`${date}T00:00:00Z`);
const round1 = (n) => Math.round(n * 10) / 10;

/**
 * Splits leave into what was taken, is upcoming and is pending, and spreads the
 * charged days over the months of the current year. Charged days can be fewer than
 * calendar days (holidays), so a leave crossing months is shared by calendar days.
 */
export function summariseLeave(applications, today) {
  const year = today.slice(0, 4);
  const months = Array.from({ length: 12 }, () => ({ taken: 0, upcoming: 0 }));
  const approved = applications.filter((a) => a.status === 'APPROVED');
  for (const a of approved) {
    const perDay = Number(a.days) / ((time(a.toDate) - time(a.fromDate)) / DAY + 1);
    for (let t = time(a.fromDate); t <= time(a.toDate); t += DAY) {
      const date = new Date(t).toISOString().slice(0, 10);
      if (date.slice(0, 4) === year) months[Number(date.slice(5, 7)) - 1][date <= today ? 'taken' : 'upcoming'] += perDay;
    }
  }
  const byStart = (a, b) => a.fromDate.localeCompare(b.fromDate);
  return {
    taken: round1(months.reduce((sum, m) => sum + m.taken, 0)),
    months: months.map((m) => ({ taken: round1(m.taken), upcoming: round1(m.upcoming) })),
    pending: applications.filter((a) => a.status === 'PENDING').sort(byStart),
    upcoming: approved.filter((a) => a.fromDate > today).sort(byStart),
  };
}

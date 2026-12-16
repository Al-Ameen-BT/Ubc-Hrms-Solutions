'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');

test('service book leave summary separates taken, upcoming and pending days by month', async () => {
  const { summariseLeave } = await import('../frontend/src/features/employees/leaveSummary.js');
  const row = (status, fromDate, toDate, days) => ({ status, fromDate, toDate, days: String(days) });
  const summary = summariseLeave([
    row('APPROVED', '2025-12-30', '2026-01-02', 4),
    row('APPROVED', '2026-03-30', '2026-04-02', 2), // two holidays inside
    row('APPROVED', '2026-12-15', '2026-12-18', 4), // in progress today
    row('APPROVED', '2026-12-28', '2026-12-29', 2),
    row('PENDING', '2026-12-21', '2026-12-21', 1),
    row('REJECTED', '2026-05-01', '2026-05-05', 5),
    row('CANCELLED', '2026-06-01', '2026-06-01', 1),
  ], '2026-12-16');
  assert.equal(summary.taken, 6);
  assert.deepEqual([0, 2, 3, 4, 11].map(i => summary.months[i]), [{ taken: 2, upcoming: 0 }, { taken: 1, upcoming: 0 }, { taken: 1, upcoming: 0 }, { taken: 0, upcoming: 0 }, { taken: 2, upcoming: 4 }]);
  assert.deepEqual([summary.pending.length, summary.upcoming.length], [1, 1]);
});

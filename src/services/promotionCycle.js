'use strict';
/**
 * Service-length promotion cycle of a post: the total years of service at which
 * each successive promotion falls due. It belongs to the post the employee
 * STARTED in, so it keeps running after they are promoted out of that post.
 */
const { Op } = require('sequelize');
const { EmployeePromotion, EmployeeServiceHistory } = require('../models');

const PEON_CYCLE_YEARS = [8, 16, 23, 28];

/** Configured cycle, or the standard Peon cycle for Peon posts that have none set ([] switches it off). */
function cycleYearsFor(post) {
  if (Array.isArray(post?.promotionCycleYears)) return post.promotionCycleYears;
  return /(^|_)PEON$/i.test(post?.code || '') ? PEON_CYCLE_YEARS : [];
}

function addYears(date, years) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + years);
  return d.toISOString().slice(0, 10);
}

/** Pure: which milestones are done, due or upcoming. */
function cycleStatus({ post, doj, lastPromotionDate, promotionsReceived, asOf }) {
  const years = cycleYearsFor(post);
  if (!years.length || !doj) return null;
  const dates = years.map(value => addYears(doj, value));
  // Records imported without promotion history still carry the last promotion date.
  const done = Math.max(promotionsReceived, lastPromotionDate ? dates.filter(date => date <= lastPromotionDate).length : 0);
  const steps = years.map((value, i) => ({ years: value, date: dates[i], state: i < done ? 'DONE' : dates[i] <= asOf ? 'DUE' : 'UPCOMING' }));
  return { postName: post.name, steps, next: steps.find(step => step.state !== 'DONE') || null };
}

/** Cycle status for many employees in two queries. `postById`: Map of post id -> PostCadre. */
async function cycleStatusByEmployee(employees, postById, asOf, transaction) {
  const employeeId = { [Op.in]: employees.map(row => row.id) };
  const [promotions, events] = await Promise.all([
    EmployeePromotion.findAll({ where: { employeeId, status: 'ACTIVATED' }, attributes: ['employeeId', 'previousPostCadreId'], order: [['effectiveDate', 'ASC'], ['id', 'ASC']], raw: true, transaction }),
    EmployeeServiceHistory.findAll({ where: { employeeId, eventType: ['PROMOTION', 'HIGHER_GRADE'], eventDate: { [Op.lte]: asOf } }, attributes: ['employeeId'], raw: true, transaction }),
  ]);
  const startPost = new Map();
  for (const row of promotions) if (row.previousPostCadreId && !startPost.has(row.employeeId)) startPost.set(row.employeeId, row.previousPostCadreId);
  const received = new Map();
  for (const row of events) received.set(row.employeeId, (received.get(row.employeeId) || 0) + 1);
  return new Map(employees.map(row => [row.id, cycleStatus({
    post: postById.get(startPost.get(row.id) || row.postCadreId),
    doj: row.doj, lastPromotionDate: row.lastPromotionDate, promotionsReceived: received.get(row.id) || 0, asOf,
  })]));
}

module.exports = { PEON_CYCLE_YEARS, cycleYearsFor, cycleStatus, cycleStatusByEmployee };

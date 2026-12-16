'use strict';
/** Career view for the Service Book: where the employee started, each promotion, and what comes next. */
const { EmployeePromotion, EmployeeOrganizationAssignment, OrganizationPosition, OrganizationBranch, PostCadre, PayScale } = require('../models');
const { cycleStatusByEmployee } = require('./promotionCycle');
const { evaluateEligibility } = require('./employeePromotions');

const named = ['id', 'code', 'name'];

async function careerFor(employee, asOf) {
  const { id: employeeId, organizationId } = employee;
  const [promotions, firstAssignment, currentAssignment, posts] = await Promise.all([
    EmployeePromotion.findAll({
      where: { employeeId, organizationId, status: 'ACTIVATED' },
      order: [['effectiveDate', 'ASC'], ['id', 'ASC']],
      include: [
        { model: OrganizationPosition, as: 'PreviousPosition', attributes: named }, { model: OrganizationPosition, as: 'TargetPosition', attributes: named },
        { model: PostCadre, as: 'PreviousPostCadre', attributes: named }, { model: PostCadre, as: 'TargetPostCadre', attributes: named },
        { model: OrganizationBranch, as: 'TargetBranch', attributes: named },
        { model: PayScale, as: 'PreviousPayScale', attributes: named }, { model: PayScale, as: 'NewPayScale', attributes: named },
      ],
    }),
    EmployeeOrganizationAssignment.findOne({ where: { employeeId, organizationId, status: 'ACTIVE' }, order: [['effectiveFrom', 'ASC'], ['id', 'ASC']], include: [{ model: OrganizationPosition, attributes: named }, { model: OrganizationBranch, attributes: named }] }),
    employee.positionId ? OrganizationPosition.findOne({ where: { id: employee.positionId, organizationId }, attributes: named }) : null,
    PostCadre.findAll({ where: { organizationId } }),
  ]);
  const postById = new Map(posts.map(row => [row.id, row]));
  const cycle = (await cycleStatusByEmployee([employee], postById, asOf)).get(employee.id);
  const currentPost = postById.get(employee.postCadreId) || null;
  const firstPromotion = promotions[0];
  const assignmentIsFirst = firstAssignment?.OrganizationPosition && (!firstPromotion || firstAssignment.effectiveFrom < firstPromotion.effectiveDate);
  const currentName = currentAssignment?.name || employee.designation || currentPost?.name || null;

  const openings = employee.postCadreId ? await OrganizationPosition.findAll({
    where: { organizationId, status: 'ACTIVE', eligibleFromPostCadreId: employee.postCadreId },
    include: [{ model: OrganizationBranch, attributes: named }],
    order: [['name', 'ASC'], ['id', 'ASC']], limit: 12,
  }) : [];

  return {
    started: {
      name: (assignmentIsFirst ? firstAssignment.OrganizationPosition.name : firstPromotion?.PreviousPosition?.name || firstPromotion?.PreviousPostCadre?.name) || currentName,
      branch: assignmentIsFirst ? firstAssignment.OrganizationBranch?.name || null : null,
      date: employee.doj,
    },
    current: { name: currentName, postName: currentPost?.name || null, branch: employee.branchName || null, since: firstPromotion ? promotions.at(-1).effectiveDate : employee.lastPromotionDate || employee.doj },
    promotions: promotions.map(row => ({
      id: row.id,
      from: row.PreviousPosition?.name || row.PreviousPostCadre?.name || null,
      to: row.TargetPosition?.name || row.TargetPostCadre?.name || null,
      toBranch: row.TargetBranch?.name || null,
      effectiveDate: row.effectiveDate,
      fromScale: row.PreviousPayScale?.name || null, toScale: row.NewPayScale?.name || null,
      previousBasicPay: row.previousBasicPay == null ? null : Number(row.previousBasicPay), newBasicPay: Number(row.newBasicPay),
      boardResolutionRef: row.boardResolutionRef, decidedAt: row.decidedAt,
      serviceYears: row.serviceYearsAtProposal == null ? null : Number(row.serviceYearsAtProposal),
      eligible: row.eligibilitySnapshot?.eligible ?? null, unmetReasons: row.eligibilitySnapshot?.unmetReasons || [],
    })),
    cycle,
    nextPositions: openings.filter(row => String(row.id) !== String(employee.positionId)).map(row => {
      const result = evaluateEligibility(employee, row, postById.get(row.postCadreId), currentPost, asOf, cycle);
      return { id: row.id, name: row.name, branch: row.OrganizationBranch?.name || null, minServiceYears: row.minServiceYears, requiredQualification: row.requiredQualification, eligible: result.eligible, unmetReasons: result.unmetReasons };
    }),
  };
}

module.exports = { careerFor };

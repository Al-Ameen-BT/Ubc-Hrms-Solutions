'use strict';

/**
 * Computes an estimated monthly payslip (earnings, deductions, net pay) for
 * one employee from their salary fields + the organisation's
 * OrgPayrollSetting rates, plus whatever Festival Advance / Overdraft /
 * Recurring Deposit / LIC / Housing Loan / Vehicle Loan records are
 * currently active for them (see services/loans.js).
 *
 * All monetary calculations are done in integer paise to avoid floating-point
 * precision issues. Final values are returned as whole rupees
 * for API compatibility.
 */

const { estimateAnnualTax } = require('./incomeTax');
const { scheduleStatus, licStatus, housingLoanStatus, vehicleLoanStatus, asOfForMonth } = require('./loans');
const { toPaise, toRupees, add, subtract, multiply, divide, percentOf, min, max, round, clamp, sum } = require('../utils/money');

const SCALE = 100;

/** Pro-rate a paise amount by attendance factor (numerator/denominator). */
function proRatePaise(paise, numerator, denominator) {
  if (numerator >= denominator) return paise;
  return Math.round(paise * numerator / denominator);
}

/** Convert attendance factor to numerator/denominator for exact integer math. */
function attendanceFraction(lopDays, payableDays) {
  if (lopDays <= 0) return { num: payableDays, den: payableDays };
  const paidDays = payableDays - lopDays;
  return { num: paidDays, den: payableDays };
}

function computePayslip(employee, settings, forMonth, loans, attendance, customAllowances, compensationSegments, forYear, customDeductions) {
  const month = forMonth || (new Date().getMonth() + 1);
  loans = loans || {};
  const year = forYear || Number(compensationSegments?.[0]?.fromDate.slice(0, 4)) || new Date().getUTCFullYear();
  const asOf = asOfForMonth(month, year);
  const calendarDays = compensationSegments?.length ? new Date(Date.UTC(Number(compensationSegments[0].fromDate.slice(0, 4)), month, 0)).getUTCDate() : null;
  const segmentDays = segment => Math.round((Date.parse(segment.toDate) - Date.parse(segment.fromDate)) / 86400000) + 1;
  const weightedPaise = fn => Math.round(compensationSegments.reduce((total, segment) => {
    return total + fn(segment) * segmentDays(segment) / calendarDays;
  }, 0));
  const basicFullPaise = compensationSegments?.length ? weightedPaise(segment => toPaise(segment.basicPay)) : toPaise(employee.currentBasicPay);
  const directPay = employee.directPay === true;

  // ---- Attendance / Loss of Pay ----
  const lastSegment = compensationSegments?.at(-1);
  const payScale = directPay ? null : lastSegment?.source === 'CATALOGUE'
    ? { name: lastSegment.postName, code: lastSegment.postCode, scaleExpression: lastSegment.scaleExpression, payableDays: lastSegment.payableDays, monthDays: lastSegment.monthDays }
    : employee.CurrentPayScale || null;
  const payableDays = payScale && Number(payScale.payableDays) > 0 ? Number(payScale.payableDays) : 30;
  const lopDays = Math.max(0, Math.min(payableDays, Number(attendance && attendance.lopDays) || 0));
  // Approved leave that is not fully paid reduces Basic (and DA above the protected limit), not other allowances.
  const leaveDeductionDays = Math.max(0, Math.min(payableDays - lopDays, Number(attendance && attendance.leaveDeductionDays) || 0));
  const unpaidDays = lopDays + leaveDeductionDays;
  function proRate(paise, offDays = lopDays) {
    const { num, den } = attendanceFraction(offDays, payableDays);
    return toPaise(toRupees(proRatePaise(paise, num, den)));
  }
  // At or below the bank's limit DA stays constant; above it DA follows the Basic actually paid.
  const daProtected = (fullBasicPaise, rule) => Number(rule?.daProtectedBasicLimit) > 0 && fullBasicPaise <= toPaise(rule.daProtectedBasicLimit);
  const daOffDays = daProtected(basicFullPaise, settings) ? 0 : unpaidDays;
  // shortcut: unpaid days are spread over the month's segments, date them once attendance stores LOP per day.
  const segmentLopDays = segment => lopDays * segmentDays(segment) / calendarDays;
  const segmentUnpaidDays = segment => segmentLopDays(segment) + leaveDeductionDays;
  const segmentDaOffDays = segment => (daProtected(toPaise(segment.basicPay), segment.settings || settings) ? 0 : segmentUnpaidDays(segment));
  const paidFactor = (segment, offDays) => Math.max(0, 1 - offDays / (Number(segment.payableDays) > 0 ? Number(segment.payableDays) : 30));
  const weightedPaidPaise = (fn, offDaysOf = segmentLopDays) => weightedPaise(segment => fn(segment) * paidFactor(segment, offDaysOf(segment)));

  // ---- Earnings ----
  // DA: VARIABLE = org's daPercent x Basic; FIXED = employee's fixedDaAmount; BOTH = VARIABLE + FIXED
  const daVariableFullPaise = directPay ? 0 : compensationSegments?.length
    ? weightedPaise(segment => percentOf(toPaise(segment.basicPay), (segment.settings || settings).daPercent))
    : percentOf(basicFullPaise, settings.daPercent);
  const daFixedFullPaise = directPay ? 0 : compensationSegments?.length ? weightedPaise(segment => toPaise(segment.employeeFields?.fixedDaAmount)) : toPaise(employee.fixedDaAmount);
  const daFullPaise = compensationSegments?.length ? weightedPaise(segment => {
    const worker = segment.employeeFields || employee;
    const variable = directPay ? 0 : percentOf(toPaise(segment.basicPay), (segment.settings || settings).daPercent);
    const fixed = directPay ? 0 : toPaise(worker.fixedDaAmount);
    return worker.daType === 'FIXED' ? fixed : worker.daType === 'BOTH' ? add(variable, fixed) : variable;
  }) : employee.daType === 'FIXED' ? daFixedFullPaise
    : employee.daType === 'BOTH' ? add(daVariableFullPaise, daFixedFullPaise) : daVariableFullPaise;

  // HRA: employee fixedHraAmount, or org hraFixedAmount, or % of basic; subject to hraMaxAmount
  function hraFor(basic, ruleSettings, worker = employee) {
    let amount = worker.hraType === 'FIXED' && worker.fixedHraAmount != null && Number(worker.fixedHraAmount) >= 0
      ? toPaise(worker.fixedHraAmount)
      : ruleSettings.hraType === 'FIXED' ? toPaise(ruleSettings.hraFixedAmount) : percentOf(basic, ruleSettings.hraPercent);
    if (ruleSettings.hraMaxAmount != null && Number(ruleSettings.hraMaxAmount) > 0) amount = min(amount, toPaise(ruleSettings.hraMaxAmount));
    return amount;
  }
  const hraCalculatedFullPaise = compensationSegments?.length
    ? weightedPaise(segment => hraFor(toPaise(segment.basicPay), segment.settings || settings, segment.employeeFields || employee))
    : hraFor(basicFullPaise, settings);
  const hraFullPaise = directPay ? 0 : hraCalculatedFullPaise;
  const riskFullPaise = directPay ? 0 : compensationSegments?.length ? weightedPaise(segment => toPaise(segment.employeeFields?.riskAllowance)) : toPaise(employee.riskAllowance);
  const otherFullPaise = directPay ? 0 : compensationSegments?.length ? weightedPaise(segment => toPaise(segment.employeeFields?.otherAllowance)) : toPaise(employee.otherAllowance);

  // CCA / Conveyance
  const ccaEligible = employee.ccaOptIn !== false;
  const ccaFullPaise = directPay ? 0 : compensationSegments?.length ? weightedPaise(segment => segment.employeeFields?.ccaOptIn === false ? 0 : toPaise(segment.employeeFields?.ccaAmount != null ? segment.employeeFields.ccaAmount : segment.settings?.ccaAmount)) : ccaEligible ? toPaise(employee.ccaAmount != null ? employee.ccaAmount : settings.ccaAmount) : 0;
  const conveyanceEligible = employee.conveyanceOptIn !== false;
  const conveyanceFullPaise = directPay ? 0 : compensationSegments?.length ? weightedPaise(segment => segment.employeeFields?.conveyanceOptIn === false ? 0 : toPaise(segment.employeeFields?.conveyanceAmount != null ? segment.employeeFields.conveyanceAmount : segment.settings?.conveyanceAmount)) : conveyanceEligible ? toPaise(employee.conveyanceAmount != null ? employee.conveyanceAmount : settings.conveyanceAmount) : 0;

  // "Actual Basic" — full sanctioned Basic before LOP
  const actualBasicPaise = basicFullPaise;
  const basicPaise = compensationSegments?.length ? toPaise(toRupees(weightedPaidPaise(segment => toPaise(segment.basicPay), segmentUnpaidDays))) : proRate(basicFullPaise, unpaidDays);
  const daVariablePaise = compensationSegments?.length ? toPaise(toRupees(weightedPaidPaise(segment => directPay ? 0 : percentOf(toPaise(segment.basicPay), segment.settings?.daPercent), segmentDaOffDays))) : proRate(daVariableFullPaise, daOffDays);
  const daFixedPaise = compensationSegments?.length ? toPaise(toRupees(weightedPaidPaise(segment => directPay ? 0 : toPaise(segment.employeeFields?.fixedDaAmount), segmentDaOffDays))) : proRate(daFixedFullPaise, daOffDays);
  const daPaise = compensationSegments?.length ? toPaise(toRupees(weightedPaidPaise(segment => {
    const worker = segment.employeeFields || employee;
    const variable = directPay ? 0 : percentOf(toPaise(segment.basicPay), segment.settings?.daPercent);
    const fixed = directPay ? 0 : toPaise(worker.fixedDaAmount);
    return worker.daType === 'FIXED' ? fixed : worker.daType === 'BOTH' ? add(variable, fixed) : variable;
  }, segmentDaOffDays))) : proRate(daFullPaise, daOffDays);
  const hraPaise = compensationSegments?.length ? toPaise(toRupees(weightedPaidPaise(segment => directPay ? 0 : hraFor(toPaise(segment.basicPay), segment.settings, segment.employeeFields)))) : proRate(hraFullPaise);
  const riskPaise = compensationSegments?.length ? toPaise(toRupees(weightedPaidPaise(segment => directPay ? 0 : toPaise(segment.employeeFields?.riskAllowance)))) : proRate(riskFullPaise);
  const otherPaise = compensationSegments?.length ? toPaise(toRupees(weightedPaidPaise(segment => directPay ? 0 : toPaise(segment.employeeFields?.otherAllowance)))) : proRate(otherFullPaise);
  const ccaPaise = compensationSegments?.length ? toPaise(toRupees(weightedPaidPaise(segment => directPay || segment.employeeFields?.ccaOptIn === false ? 0 : toPaise(segment.employeeFields?.ccaAmount != null ? segment.employeeFields.ccaAmount : segment.settings?.ccaAmount)))) : proRate(ccaFullPaise);
  const conveyancePaise = compensationSegments?.length ? toPaise(toRupees(weightedPaidPaise(segment => directPay || segment.employeeFields?.conveyanceOptIn === false ? 0 : toPaise(segment.employeeFields?.conveyanceAmount != null ? segment.employeeFields.conveyanceAmount : segment.settings?.conveyanceAmount)))) : proRate(conveyanceFullPaise);

  // Medical Allowance — flat amount in configured month
  const medicalAllowancePaise = !directPay && month === Number(settings.medicalAllowanceMonth) ? toPaise(settings.medicalAllowanceAmount) : 0;

  // Bonus — paid entirely in configured month
  let bonusPaise = 0; let bonusNote = null;
  if (month === Number(settings.bonusMonth)) {
    if (settings.bonusResult === 'PROFIT') {
      bonusPaise = percentOf(basicFullPaise, 20);
    } else if (settings.bonusResult === 'LOSS') {
      bonusPaise = percentOf(basicFullPaise, 8.33);
    } else {
      bonusNote = 'Bonus month, but the organisation has not yet declared this year\'s Profit/Loss result in Payroll Settings — no bonus included.';
    }
  }

  // Admin-defined allowances
  const customAllowanceRows = (directPay ? [] : customAllowances || []).map((a) => ({ id: a.id, name: a.name, amount: toRupees(toPaise(a.amount)) }));
  const customAllowancesTotalPaise = sum(customAllowanceRows.map(a => toPaise(a.amount)));

  const grossEarningsPaise = sum([
    basicPaise, daPaise, hraPaise, riskPaise, otherPaise,
    ccaPaise, conveyancePaise, medicalAllowancePaise, bonusPaise, customAllowancesTotalPaise
  ].map(value => toPaise(toRupees(value))));

  // ---- Provident Fund ----
  const pfBasePaise = employee.pfApplicable === false ? 0 : settings.pfCalculationBase === 'BASIC_PLUS_DA' ? add(basicPaise, daPaise) : basicPaise;
  // PF wages actually paid for the segment, as a full-month amount.
  function segmentPfBase(segment) {
    const rule = segment.settings || settings;
    const basic = toPaise(segment.basicPay);
    const variableDa = directPay ? 0 : percentOf(basic, rule.daPercent);
    const worker = segment.employeeFields || employee;
    if (worker.pfApplicable === false) return 0;
    const fixedDa = directPay ? 0 : toPaise(worker.fixedDaAmount);
    const da = worker.daType === 'FIXED' ? fixedDa : worker.daType === 'BOTH' ? add(variableDa, fixedDa) : variableDa;
    const paidBasic = basic * paidFactor(segment, segmentUnpaidDays(segment));
    return rule.pfCalculationBase === 'BASIC_PLUS_DA' ? paidBasic + da * paidFactor(segment, segmentDaOffDays(segment)) : paidBasic;
  }
  // Contribution at `rateKey` on PF wages up to `ceilingKey` (blank/0 = no ceiling).
  function pfSharePaise(rateKey, ceilingKey, applies = () => true) {
    const share = (wagePaise, rule, worker) => {
      if (!applies(worker)) return 0;
      const ceiling = Number(rule[ceilingKey]) > 0 ? toPaise(rule[ceilingKey]) : Infinity;
      return percentOf(Math.min(wagePaise, ceiling), rule[rateKey]);
    };
    return compensationSegments?.length
      ? toPaise(toRupees(weightedPaise(segment => share(segmentPfBase(segment), segment.settings || settings, segment.employeeFields || employee))))
      : share(pfBasePaise, settings, employee);
  }
  const pfEmployeePaise = pfSharePaise('pfEmployeePercent', 'pfEmployeeWageCeiling');
  const pfEmployerPaise = pfSharePaise('pfEmployerPercent', 'pfEmployerWageCeiling'); // informational
  const pfEmployerEpsPaise = min(pfEmployerPaise, pfSharePaise('pfEpsPercent', 'pfEpsWageCeiling', worker => worker.epsApplicable !== false));
  const vpfPaise = compensationSegments?.length
    ? toPaise(toRupees(weightedPaise(segment => percentOf(segmentPfBase(segment), segment.employeeFields?.vpfPercent || 0))))
    : employee.vpfPercent ? percentOf(pfBasePaise, employee.vpfPercent) : 0;

  // ---- Welfare Fund ----
  let welfareEmployeePaise = 0;
  let welfareEmployerPaise = 0;
  if (employee.welfareFundOptIn) {
    if (employee.welfareFundAmount != null && Number(employee.welfareFundAmount) > 0) {
      welfareEmployeePaise = toPaise(employee.welfareFundAmount);
      welfareEmployerPaise = toPaise(settings.welfareFundBaseEmployer != null ? settings.welfareFundBaseEmployer : 45);
    } else {
      const rule = settings.welfareFundRule || 'SLAB';
      if (rule === 'FLAT') {
        welfareEmployeePaise = toPaise(settings.welfareFundBaseEmployee != null ? settings.welfareFundBaseEmployee : 45);
        welfareEmployerPaise = toPaise(settings.welfareFundBaseEmployer != null ? settings.welfareFundBaseEmployer : 45);
      } else {
        // Slab based on Basic + DA
        const salaryBasePaise = add(basicPaise, daPaise);
        const salaryBaseRupees = toRupees(salaryBasePaise);
        const threshold = settings.welfareFundThreshold != null ? Number(settings.welfareFundThreshold) : 10000;
        if (salaryBaseRupees > threshold) {
          welfareEmployeePaise = toPaise(settings.welfareFundAboveEmployee != null ? settings.welfareFundAboveEmployee : 300);
          welfareEmployerPaise = toPaise(settings.welfareFundAboveEmployer != null ? settings.welfareFundAboveEmployer : 250);
        } else {
          welfareEmployeePaise = toPaise(settings.welfareFundBelowEmployee != null ? settings.welfareFundBelowEmployee : 250);
          welfareEmployerPaise = toPaise(settings.welfareFundBelowEmployer != null ? settings.welfareFundBelowEmployer : 200);
        }
      }
    }
  }

  // ---- GSLI ----
  const gsliEligible = employee.gsliOptIn === true
    || (employee.gsliOptIn !== false && employee.doj && String(employee.doj) < String(settings.gsliCutoffDate));
  const gsliPaise = gsliEligible ? toPaise(employee.gsliAmount != null ? employee.gsliAmount : settings.gsliAmount) : 0;

  // ---- Professional Tax ----
  let ptPaise = 0;
  if (employee.ptAmount) {
    if (settings.ptSchedule === 'MONTHLY') ptPaise = toPaise(employee.ptAmount);
    else if (month === Number(settings.ptMonth1) || month === Number(settings.ptMonth2)) ptPaise = toPaise(employee.ptAmount);
  }

  // ---- Festival Advance / Overdraft / Recurring Deposit ----
  const faStatus = loans.festivalAdvance ? scheduleStatus(loans.festivalAdvance, asOf) : null;
  const festivalAdvancePaise = faStatus ? toPaise(faStatus.dueThisMonth) : 0;
  const odStatus = loans.overdraft ? scheduleStatus(loans.overdraft, asOf) : null;
  const overdraftPaise = odStatus ? toPaise(odStatus.dueThisMonth) : 0;
  const recurringDepositPaise = loans.recurringDeposit && !loans.recurringDeposit.overdraftId && loans.recurringDeposit.status !== 'CLOSED' ? toPaise(loans.recurringDeposit.monthlyAmount) : 0;

  // ---- LIC / Housing Loan / Vehicle Loan ----
  const licRows = (loans.lics || []).map((r) => ({ id: r.id, ...licStatus(r, asOf, true) }));
  const licPaise = sum(licRows.map(r => toPaise(r.deductionAmount)));
  const housingLoanRows = (loans.housingLoans || []).map((r) => ({
    id: r.id, amount: toRupees(toPaise(r.totalLoanAmount)), periodMonths: r.periodMonths, ...housingLoanStatus(r, asOf, true),
  }));
  const housingLoanPaise = sum(housingLoanRows.map(r => toPaise(r.dueThisMonth)));
  const vehicleLoanRows = (loans.vehicleLoans || []).map((r) => ({
    id: r.id, amount: toRupees(toPaise(r.totalAmount)), periodMonths: r.periodMonths, ...vehicleLoanStatus(r, asOf, true),
  }));
  const vehicleLoanPaise = sum(vehicleLoanRows.map(r => toPaise(r.dueThisMonth)));

  // ---- Income Tax ----
  const grossAnnualSalaryPaise = grossEarningsPaise * 12;
  const annual80CPaise = employee.taxRegime === 'OLD' ? (pfEmployeePaise + vpfPaise) * 12 : 0;
  const tax = estimateAnnualTax({
    grossAnnualSalary: toRupees(grossAnnualSalaryPaise),
    regime: employee.taxRegime || 'NEW',
    annual80C: toRupees(annual80CPaise),
    otherDeclaredDeductions: employee.taxOtherDeductions || 0,
  });
  const monthlyTaxPaise = toPaise(tax.monthlyTax);

  // ---- Line item rupee conversions (integer-rounded) ----
  const basicRupees = toRupees(basicPaise);
  const daRupees = toRupees(daPaise);
  const hraRupees = toRupees(hraPaise);
  const riskRupees = toRupees(riskPaise);
  const otherRupees = toRupees(otherPaise);
  const ccaRupees = toRupees(ccaPaise);
  const conveyanceRupees = toRupees(conveyancePaise);
  const medicalAllowanceRupees = toRupees(medicalAllowancePaise);
  const bonusRupees = toRupees(bonusPaise);
  const customAllowancesTotalRupees = toRupees(customAllowancesTotalPaise);

  const grossEarningsRupees = basicRupees + daRupees + hraRupees + riskRupees + otherRupees
    + ccaRupees + conveyanceRupees + medicalAllowanceRupees + bonusRupees + customAllowancesTotalRupees;

  const customDeductionRows = (directPay ? [] : customDeductions || []).map((d) => ({
    id: d.id,
    name: d.name,
    category: d.category || 'OTHER',
    amount: toRupees(toPaise(d.amount)),
    employerAmount: d.employerAmount ? toRupees(toPaise(d.employerAmount)) : 0,
  }));
  const customDeductionsTotalPaise = sum(customDeductionRows.map(d => toPaise(d.amount)));
  const customDeductionsTotalRupees = toRupees(customDeductionsTotalPaise);

  const pfEmployeeRupees = toRupees(pfEmployeePaise);
  const pfEmployerRupees = toRupees(pfEmployerPaise);
  const pfEmployerEpsRupees = toRupees(pfEmployerEpsPaise);
  const vpfRupees = toRupees(vpfPaise);
  const welfareRupees = toRupees(welfareEmployeePaise);
  const welfareEmployerRupees = toRupees(welfareEmployerPaise);
  const gsliRupees = toRupees(gsliPaise);
  const ptRupees = toRupees(ptPaise);
  const monthlyTaxRupees = toRupees(monthlyTaxPaise);
  const festivalAdvanceRupees = toRupees(festivalAdvancePaise);
  const overdraftRupees = toRupees(overdraftPaise);
  const recurringDepositRupees = toRupees(recurringDepositPaise);
  const licRupees = toRupees(licPaise);
  const housingLoanRupees = toRupees(housingLoanPaise);
  const vehicleLoanRupees = toRupees(vehicleLoanPaise);

  const totalDeductionsRupees = pfEmployeeRupees + vpfRupees + welfareRupees + gsliRupees + ptRupees
    + monthlyTaxRupees + festivalAdvanceRupees + overdraftRupees + recurringDepositRupees + licRupees + housingLoanRupees + vehicleLoanRupees
    + customDeductionsTotalRupees;

  const netPayRupees = grossEarningsRupees - totalDeductionsRupees;

  // ---- Grade Details ----
  const grade = payScale ? {
    name: payScale.name, code: payScale.code, scaleExpression: payScale.scaleExpression,
    payableDays: payScale.payableDays, monthDays: payScale.monthDays,
  } : null;

  // Convert all values to clean whole rupees for API response
  return {
    forMonth: month,
    directPay,
    grade,
    compensationSegments: compensationSegments?.map(({ employeeFields, ...segment }) => segment) || null,
    attendance: { payableDays, lopDays, leaveDeductionDays, paidDays: payableDays - unpaidDays },
    earnings: {
      actualBasic: toRupees(actualBasicPaise),
      basic: basicRupees,
      da: daRupees,
      daType: employee.daType || 'VARIABLE',
      daVariable: toRupees(daVariablePaise),
      daFixed: toRupees(daFixedPaise),
      hra: hraRupees,
      riskAllowance: riskRupees,
      otherAllowance: otherRupees,
      cca: ccaRupees,
      conveyance: conveyanceRupees,
      medicalAllowance: medicalAllowanceRupees,
      bonus: bonusRupees,
      customAllowances: customAllowanceRows,
      customAllowancesTotal: customAllowancesTotalRupees,
      grossEarnings: grossEarningsRupees,
    },
    deductions: {
      pfEmployee: pfEmployeeRupees,
      pfEmployer: pfEmployerRupees,
      pfEmployerEps: pfEmployerEpsRupees,
      pfEmployerEpf: pfEmployerRupees - pfEmployerEpsRupees,
      pfCalculationBase: settings.pfCalculationBase || 'BASIC',
      vpf: vpfRupees,
      welfareFund: welfareRupees,
      welfareFundEmployer: welfareEmployerRupees,
      gsli: gsliRupees,
      professionalTax: ptRupees,
      incomeTax: monthlyTaxRupees,
      festivalAdvance: festivalAdvanceRupees,
      overdraft: overdraftRupees,
      recurringDeposit: recurringDepositRupees,
      lic: licRupees,
      housingLoan: housingLoanRupees,
      vehicleLoan: vehicleLoanRupees,
      customDeductions: customDeductionRows,
      customDeductionsTotal: customDeductionsTotalRupees,
      totalDeductions: totalDeductionsRupees,
    },
    loanStatus: {
      festivalAdvance: faStatus ? { ...faStatus, amount: toRupees(toPaise(loans.festivalAdvance.amount)) } : null,
      overdraft: odStatus ? { ...odStatus, amount: toRupees(toPaise(loans.overdraft.amount)) } : null,
      lics: licRows,
      housingLoans: housingLoanRows,
      vehicleLoans: vehicleLoanRows,
    },
    incomeTaxDetail: tax,
    netPay: netPayRupees,
    note: [
      'Estimate for payroll purposes.',
      'New loan records use bank-entered total repayment and monthly payment; this application does not calculate their interest. Older loans retain their saved repayment formulas.',
      lopDays > 0 ? `Basic, DA and allowances are pro-rated for ${lopDays} Loss of Pay day(s) this month out of ${payableDays} payable days.` : null,
      leaveDeductionDays > 0 ? `Basic is reduced by ${leaveDeductionDays} day(s) for approved leave that is not fully paid.` : null,
      unpaidDays > 0 && daPaise > 0 && daProtected(lastSegment ? toPaise(lastSegment.basicPay) : basicFullPaise, lastSegment?.settings || settings) ? 'DA is paid in full because Basic is within the protected limit.' : null,
      bonusNote,
    ].filter(Boolean).join(' '),
  };
}

module.exports = { computePayslip };

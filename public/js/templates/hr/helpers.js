/* ============================================================
   hr/helpers.js — Pure helpers for the HR & Expenses template
   ============================================================ */

import { fmtCurrency, parseAmt } from '../shared.js';

/* ---------- Constants ---------- */

const ATTENDANCE_STATES = ['In', 'Remote', 'Out', 'On Leave'];
const APPROVAL_STATES = ['Pending', 'Approved', 'Paid', 'Declined'];

/* ---------- Formatting & Cycling ---------- */

/**
 * Normalize a label into a safe lowercase CSS slug.
 * @param {string} val
 * @returns {string}
 */
function hrSlug(val) {
  return String(val || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-') || 'default';
}

/**
 * Cycle an employee attendance status to the next state.
 * @param {string} current
 * @returns {string}
 */
function nextAttendance(current) {
  const cur = String(current || '').toLowerCase().trim();
  const idx = ATTENDANCE_STATES.findIndex(s => s.toLowerCase() === cur);
  return ATTENDANCE_STATES[(idx + 1) % ATTENDANCE_STATES.length];
}

/**
 * Cycle a leave/expense approval status to the next state.
 * @param {string} current
 * @returns {string}
 */
function nextApproval(current) {
  const cur = String(current || '').toLowerCase().trim();
  const idx = APPROVAL_STATES.findIndex(s => s.toLowerCase() === cur);
  return APPROVAL_STATES[(idx + 1) % APPROVAL_STATES.length];
}

/**
 * Group employee primary rows and continuation request rows per §4.7.
 * @param {string[][]} rows
 * @param {Object} cols
 * @param {function} cellFn
 * @returns {Array<Object>}
 */
function groupEmployees(rows, cols, cellFn) {
  const employees = [];
  let current = null;

  const extractReq = (row, idx) => {
    const type = cellFn(row, cols.requestType).trim();
    const days = cols.days >= 0 ? cellFn(row, cols.days).trim() : '';
    const expenseRaw = cols.expense >= 0 ? cellFn(row, cols.expense).trim() : '';
    const expense = expenseRaw ? parseAmt(expenseRaw) : 0;
    const approval = cols.approval >= 0 ? cellFn(row, cols.approval).trim() : '';
    const notes = cols.notes >= 0 ? cellFn(row, cols.notes).trim() : '';
    if (!type && !days && !expenseRaw && !approval && !notes) return null;
    return {
      rowIdx: idx,
      type: type || (expense > 0 ? 'Expense' : 'Time Off'),
      days,
      expense,
      approval: approval || 'Pending',
      notes,
    };
  };

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const name = cellFn(row, cols.employee).trim();
    if (name) {
      current = {
        firstRowIdx: i,
        employee:    name,
        department:  cellFn(row, cols.department).trim() || 'General',
        jobTitle:    cellFn(row, cols.jobTitle).trim(),
        attendance:  cellFn(row, cols.attendance).trim() || 'In',
        manager:     cellFn(row, cols.manager).trim(),
        requests:    [],
      };
      const req = extractReq(row, i);
      if (req) current.requests.push(req);
      employees.push(current);
    } else if (current) {
      const req = extractReq(row, i);
      if (req) current.requests.push(req);
    }
  }
  return employees;
}

/**
 * Compute HR summary metrics across grouped employees and their requests.
 * @param {Array<Object>} employees
 * @returns {{ headcount:number, activeCount:number, pendingCount:number, approvedExpenseTotal:number }}
 */
function computeHrSummary(employees) {
  let activeCount = 0;
  let pendingCount = 0;
  let approvedExpenseTotal = 0;

  for (const emp of employees) {
    if (/^(in|remote)$/i.test(emp.attendance)) activeCount += 1;
    for (const req of emp.requests) {
      const app = req.approval.toLowerCase();
      if (app === 'pending') pendingCount += 1;
      if ((app === 'approved' || app === 'paid') && req.expense > 0) {
        approvedExpenseTotal += req.expense;
      }
    }
  }

  return {
    headcount: employees.length,
    activeCount,
    pendingCount,
    approvedExpenseTotal,
  };
}

export {
  APPROVAL_STATES,
  ATTENDANCE_STATES,
  computeHrSummary,
  fmtCurrency,
  groupEmployees,
  hrSlug,
  nextApproval,
  nextAttendance,
};

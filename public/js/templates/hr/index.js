/* ============================================================
   hr/index.js — HR Employees, Attendance, Time Off & Expenses:
   headcount KPIs, attendance toggle, approval cycling
   ============================================================ */

import {
  el, cell, emitEdit, registerTemplate,
  delegateEvent, buildDirSyncBtn,
} from '../shared.js';
import {
  APPROVAL_STATES,
  ATTENDANCE_STATES,
  computeHrSummary,
  fmtCurrency,
  groupEmployees,
  hrSlug,
  nextApproval,
  nextAttendance,
} from './helpers.js';

/* ---------- Helpers ---------- */

/**
 * Derive 1-2 uppercase initials from an employee name.
 * @param {string} name
 * @returns {string}
 */
function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/* ---------- Card Builder ---------- */

/**
 * Build an HR employee card with attendance toggle and time-off/expense rows.
 * @param {Object} emp
 * @param {Object} cols
 * @returns {HTMLElement}
 */
function buildEmployeeCard(emp, cols) {
  const attBtn = el('button', {
    className: `hr-attendance-btn hr-att-${hrSlug(emp.attendance)}`,
    type: 'button',
    title: 'Click to cycle attendance status',
  }, [emp.attendance]);

  if (cols.attendance >= 0) {
    attBtn.addEventListener('click', () => {
      const next = nextAttendance(attBtn.textContent.trim());
      attBtn.textContent = next;
      attBtn.className = `hr-attendance-btn hr-att-${hrSlug(next)}`;
      emp.attendance = next;
      emitEdit(emp.firstRowIdx + 1, cols.attendance, next);
    });
  }

  const reqList = el('div', { className: 'hr-requests' }, emp.requests.map(req => {
    const appBtn = el('button', {
      className: `hr-approval-btn hr-app-${hrSlug(req.approval)}`,
      type: 'button',
      title: 'Click to cycle approval status',
    }, [req.approval]);

    if (cols.approval >= 0) {
      appBtn.addEventListener('click', () => {
        const next = nextApproval(appBtn.textContent.trim());
        appBtn.textContent = next;
        appBtn.className = `hr-approval-btn hr-app-${hrSlug(next)}`;
        req.approval = next;
        emitEdit(req.rowIdx + 1, cols.approval, next);
      });
    }

    const detailParts = [];
    if (req.days) detailParts.push(`${req.days}d`);
    if (req.expense > 0) detailParts.push(fmtCurrency(req.expense));

    return el('div', { className: 'hr-req-row' }, [
      el('div', { className: 'hr-req-main' }, [
        el('span', { className: 'hr-req-type' }, [req.type]),
        detailParts.length > 0
          ? el('span', { className: 'hr-req-metric' }, [detailParts.join(' · ')])
          : null,
        req.notes ? el('span', { className: 'hr-req-note' }, [req.notes]) : null,
      ].filter(Boolean)),
      appBtn,
    ]);
  }));

  return el('div', { className: 'hr-card', 'data-employee': emp.employee }, [
    el('div', { className: 'hr-card-header' }, [
      el('div', { className: 'hr-avatar' }, [initials(emp.employee)]),
      el('div', { className: 'hr-card-meta' }, [
        el('div', { className: 'hr-card-name-row' }, [
          el('span', { className: 'hr-card-name' }, [emp.employee]),
          el('span', { className: 'hr-dept-pill' }, [emp.department]),
        ]),
        el('div', { className: 'hr-card-sub' }, [
          emp.jobTitle || null,
          emp.manager ? `Reports to ${emp.manager}` : null,
        ].filter(Boolean).join(' · ')),
      ]),
      attBtn,
    ]),
    emp.requests.length > 0 ? reqList : el('div', { className: 'hr-no-requests' }, ['No open leave or expense requests']),
  ]);
}

/* ---------- Template Definition ---------- */

const definition = {
  name: 'HR & Expenses',
  icon: '👥',
  color: '#4f46e5',
  priority: 24,
  itemNoun: 'Employee',
  defaultHeaders: ['Employee', 'Department', 'Job Title', 'Attendance', 'Request Type', 'Days', 'Expense', 'Approval', 'Manager', 'Notes'],

  detect(lower) {
    const hasDaysOfWeek = lower.some(h => /^(mon|tue|wed|thu|fri|sat|sun|monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/.test(h));
    if (hasDaysOfWeek) return false;
    const hasEmployee = lower.some(h => /^(employee|staff|team.?member)/.test(h));
    if (!hasEmployee) return false;
    const signals = [
      lower.some(h => /^(department|dept|division)/.test(h)),
      lower.some(h => /^(job.?title|position)/.test(h)),
      lower.some(h => /^(attendance|check.?in|presence)/.test(h)),
      lower.some(h => /^(request.?type|leave.?type|time.?off|pto)/.test(h)),
      lower.some(h => /^(expense|reimbursement|claim)/.test(h)),
      lower.some(h => /^(approval|approved|hr.?status)/.test(h)),
    ].filter(Boolean).length;
    return signals >= 2;
  },

  columns(lower) {
    const cols = {
      employee: -1, department: -1, jobTitle: -1, attendance: -1,
      requestType: -1, days: -1, expense: -1, approval: -1, manager: -1, notes: -1,
    };
    const used = () => Object.values(cols).filter(v => v >= 0);
    cols.employee    = lower.findIndex(h => /^(employee|staff|team.?member)/.test(h));
    cols.department  = lower.findIndex((h, i) => !used().includes(i) && /^(department|dept|division)/.test(h));
    cols.jobTitle    = lower.findIndex((h, i) => !used().includes(i) && /^(job.?title|position|role|title)/.test(h));
    cols.attendance  = lower.findIndex((h, i) => !used().includes(i) && /^(attendance|check.?in|presence)/.test(h));
    cols.requestType = lower.findIndex((h, i) => !used().includes(i) && /^(request.?type|leave.?type|time.?off|pto|type)/.test(h));
    cols.days        = lower.findIndex((h, i) => !used().includes(i) && /^(days?|duration|hours?)/.test(h));
    cols.expense     = lower.findIndex((h, i) => !used().includes(i) && /^(expense|reimbursement|claim|amount)/.test(h));
    cols.approval    = lower.findIndex((h, i) => !used().includes(i) && /^(approval|approved|hr.?status|status)/.test(h));
    cols.manager     = lower.findIndex((h, i) => !used().includes(i) && /^(manager|supervisor|reports.?to)/.test(h));
    cols.notes       = lower.findIndex((h, i) => !used().includes(i) && /^(notes?|reason|memo|comment)/.test(h));
    return cols;
  },

  addRowFields(cols) {
    return [
      { role: 'employee',    label: 'Employee',     colIndex: cols.employee,    type: 'text',   placeholder: 'Full name', required: true },
      { role: 'department',  label: 'Department',   colIndex: cols.department,  type: 'text',   placeholder: 'Engineering' },
      { role: 'jobTitle',    label: 'Job Title',    colIndex: cols.jobTitle,    type: 'text',   placeholder: 'Software Engineer' },
      { role: 'attendance',  label: 'Attendance',   colIndex: cols.attendance,  type: 'select', options: ATTENDANCE_STATES, defaultValue: 'In' },
      { role: 'requestType', label: 'Request Type', colIndex: cols.requestType, type: 'text',   placeholder: 'PTO, Travel Expense' },
      { role: 'days',        label: 'Days',         colIndex: cols.days,        type: 'number', placeholder: '0' },
      { role: 'expense',     label: 'Expense',      colIndex: cols.expense,     type: 'number', placeholder: '0.00' },
      { role: 'approval',    label: 'Approval',     colIndex: cols.approval,    type: 'select', options: APPROVAL_STATES, defaultValue: 'Pending' },
      { role: 'manager',     label: 'Manager',      colIndex: cols.manager,     type: 'text',   placeholder: 'Manager name' },
      { role: 'notes',       label: 'Notes',        colIndex: cols.notes,       type: 'text',   placeholder: 'Request details' },
    ];
  },

  render(container, rows, cols) {
    container.innerHTML = '';

    const employees = groupEmployees(rows, cols, cell);
    const summary = computeHrSummary(employees);

    container.append(el('div', { className: 'hr-summary' }, [
      el('div', { className: 'hr-kpi' }, [
        el('span', { className: 'hr-kpi-label' }, ['Headcount']),
        el('span', { className: 'hr-kpi-value' }, [String(summary.headcount)]),
      ]),
      el('div', { className: 'hr-kpi hr-kpi-active' }, [
        el('span', { className: 'hr-kpi-label' }, ['In / Remote']),
        el('span', { className: 'hr-kpi-value' }, [String(summary.activeCount)]),
      ]),
      el('div', { className: 'hr-kpi hr-kpi-pending' }, [
        el('span', { className: 'hr-kpi-label' }, ['Pending Approvals']),
        el('span', { className: 'hr-kpi-value' }, [String(summary.pendingCount)]),
      ]),
      el('div', { className: 'hr-kpi hr-kpi-expense' }, [
        el('span', { className: 'hr-kpi-label' }, ['Approved Expenses']),
        el('span', { className: 'hr-kpi-value' }, [fmtCurrency(summary.approvedExpenseTotal)]),
      ]),
    ]));

    let activeDept = 'all';
    let activeView = 'all';

    const depts = ['all', ...Array.from(new Set(employees.map(e => e.department))).sort()];
    const deptBtns = depts.map(d => el('button', {
      className: `hr-dept-btn ${d === activeDept ? 'hr-dept-active' : ''}`,
      'data-dept': d,
      type: 'button',
    }, [d === 'all' ? 'All Depts' : d]));
    const deptBar = el('div', { className: 'hr-dept-bar' }, deptBtns);

    const viewFilters = [
      { id: 'all', label: 'All' },
      { id: 'active', label: 'Active' },
      { id: 'pending', label: 'Pending' },
      { id: 'expenses', label: 'Expenses' },
    ];
    const filterBtns = viewFilters.map(v => el('button', {
      className: `hr-filter-btn ${v.id === activeView ? 'hr-filter-active' : ''}`,
      'data-filter': v.id,
      type: 'button',
    }, [v.label]));
    const filterBar = el('div', { className: 'hr-filter-bar' }, filterBtns);

    container.append(el('div', { className: 'hr-toolbar' }, [deptBar, filterBar]));

    const cardsWrap = el('div', { className: 'hr-cards' });
    container.append(cardsWrap);

    function renderCards() {
      cardsWrap.innerHTML = '';
      const visible = employees.filter(emp => {
        if (activeDept !== 'all' && emp.department !== activeDept) return false;
        if (activeView === 'active') return /^(in|remote)$/i.test(emp.attendance);
        if (activeView === 'pending') return emp.requests.some(r => /^pending$/i.test(r.approval));
        if (activeView === 'expenses') return emp.requests.some(r => r.expense > 0);
        return true;
      });
      if (visible.length === 0) {
        cardsWrap.append(el('div', { className: 'hr-empty' }, ['No employees match the current filter.']));
        return;
      }
      for (const emp of visible) {
        cardsWrap.append(buildEmployeeCard(emp, cols));
      }
    }

    renderCards();

    delegateEvent(deptBar, 'click', '.hr-dept-btn', (e, btn) => {
      const next = btn.dataset.dept;
      if (next === activeDept) return;
      activeDept = next;
      deptBtns.forEach(b => b.classList.toggle('hr-dept-active', b.dataset.dept === next));
      renderCards();
    });

    delegateEvent(filterBar, 'click', '.hr-filter-btn', (e, btn) => {
      const next = btn.dataset.filter;
      if (next === activeView) return;
      activeView = next;
      filterBtns.forEach(b => b.classList.toggle('hr-filter-active', b.dataset.filter === next));
      renderCards();
    });
  },

  renderDirectory(container, sheets) {
    container.innerHTML = '';
    let headcount = 0;
    let pending = 0;
    let expenses = 0;

    for (const { rows, cols } of sheets) {
      const emps = groupEmployees(rows, cols, cell);
      const sum = computeHrSummary(emps);
      headcount += sum.headcount;
      pending += sum.pendingCount;
      expenses += sum.approvedExpenseTotal;
    }

    container.append(el('div', { className: 'hr-directory' }, [
      el('div', { className: 'hr-dir-header' }, [
        el('span', { className: 'hr-dir-icon' }, ['👥']),
        el('span', { className: 'hr-dir-title' }, ['HR & Expenses Overview']),
        el('span', { className: 'hr-dir-count' }, [`${sheets.length} roster${sheets.length !== 1 ? 's' : ''}`]),
      ]),
      el('div', { className: 'hr-summary' }, [
        el('div', { className: 'hr-kpi' }, [
          el('span', { className: 'hr-kpi-label' }, ['Headcount']),
          el('span', { className: 'hr-kpi-value' }, [String(headcount)]),
        ]),
        el('div', { className: 'hr-kpi hr-kpi-pending' }, [
          el('span', { className: 'hr-kpi-label' }, ['Pending']),
          el('span', { className: 'hr-kpi-value' }, [String(pending)]),
        ]),
        el('div', { className: 'hr-kpi hr-kpi-expense' }, [
          el('span', { className: 'hr-kpi-label' }, ['Approved Expenses']),
          el('span', { className: 'hr-kpi-value' }, [fmtCurrency(expenses)]),
        ]),
      ]),
      buildDirSyncBtn(container),
    ]));
  },
};

registerTemplate('hr', definition);
export default definition;

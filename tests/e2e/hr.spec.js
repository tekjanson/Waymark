// @ts-check
const { test, expect } = require('@playwright/test');
const { setupApp, navigateToSheet, getCreatedRecords } = require('../helpers/test-utils');

/* ============================================================
   hr.spec.js — E2E & helper tests for HR & Expenses template
   ============================================================ */

test('hr sheet is detected as HR & Expenses template', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-086');
  await page.waitForSelector('.hr-summary', { timeout: 5_000 });
  await expect(page.locator('#template-badge')).toContainText('HR & Expenses');
});

test('hr summary renders 4 KPI cards and employee cards with continuation requests', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-086');
  await page.waitForSelector('.hr-card', { timeout: 5_000 });

  await expect(page.locator('.hr-kpi')).toHaveCount(4);
  await expect(page.locator('.hr-kpi-value').nth(0)).toContainText('4');
  await expect(page.locator('.hr-kpi-active .hr-kpi-value')).toContainText('3');
  await expect(page.locator('.hr-kpi-pending .hr-kpi-value')).toContainText('2');
  await expect(page.locator('.hr-kpi-expense .hr-kpi-value')).toContainText('$88.00');

  await expect(page.locator('.hr-card')).toHaveCount(4);
  await expect(page.locator('.hr-card').first().locator('.hr-req-row')).toHaveCount(2);
});

test('hr department and status filters narrow employee cards', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-086');
  await page.waitForSelector('.hr-dept-bar', { timeout: 5_000 });

  await page.locator('.hr-dept-btn[data-dept="Engineering"]').click();
  await expect(page.locator('.hr-card')).toHaveCount(2);

  await page.locator('.hr-filter-btn[data-filter="pending"]').click();
  await expect(page.locator('.hr-card')).toHaveCount(1);
  await expect(page.locator('.hr-card-name')).toContainText('Maya Lin');
});

test('hr attendance and approval pills cycle state and emit cell-update records', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-086');
  await page.waitForSelector('.hr-attendance-btn', { timeout: 5_000 });

  await page.locator('.hr-attendance-btn').first().click();
  await page.locator('.hr-app-pending').first().click();

  const records = await getCreatedRecords(page);
  expect(records.some(r => r.type === 'cell-update' && r.value === 'Remote')).toBe(true);
  expect(records.some(r => r.type === 'cell-update' && r.value === 'Approved')).toBe(true);
});

test('hr helpers: groupEmployees, computeHrSummary, nextAttendance, nextApproval', async ({ page }) => {
  await setupApp(page);
  const res = await page.evaluate(async () => {
    const {
      groupEmployees,
      computeHrSummary,
      nextAttendance,
      nextApproval,
    } = await import('/js/templates/hr/helpers.js');

    const cell = (row, i) => (i >= 0 ? row[i] : '');
    const cols = {
      employee: 0, department: 1, jobTitle: 2, attendance: 3,
      requestType: 4, days: 5, expense: 6, approval: 7, manager: 8, notes: 9,
    };
    const rows = [
      ['Alice', 'Eng', 'Dev', 'In', 'Travel', '', '150', 'Approved', 'Bob', ''],
      ['',      '',    '',    '',   'PTO',    '3', '',   'Pending',  '',    ''],
      ['Cara',  'Ops', 'Ops', 'Out','Supply', '', '50',  'Paid',     'Bob', ''],
    ];

    const emps = groupEmployees(rows, cols, cell);
    const sum = computeHrSummary(emps);
    return {
      count: emps.length,
      aliceReqs: emps[0].requests.length,
      sum,
      nextAtt: nextAttendance('In'),
      nextApp: nextApproval('Pending'),
    };
  });

  expect(res.count).toBe(2);
  expect(res.aliceReqs).toBe(2);
  expect(res.sum.headcount).toBe(2);
  expect(res.sum.activeCount).toBe(1);
  expect(res.sum.pendingCount).toBe(1);
  expect(res.sum.approvedExpenseTotal).toBe(200);
  expect(res.nextAtt).toBe('Remote');
  expect(res.nextApp).toBe('Approved');
});

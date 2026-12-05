// @ts-check
const { test, expect } = require('@playwright/test');
const { setupApp, navigateToSheet, getCreatedRecords } = require('../helpers/test-utils');

/* ============================================================
   purchase.spec.js — E2E & helper tests for Purchase Orders
   ============================================================ */

test('purchase orders sheet is detected as Purchase Orders template', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-084');
  await page.waitForSelector('.purchase-summary', { timeout: 5_000 });
  await expect(page.locator('#template-badge')).toContainText('Purchase Orders');
});

test('purchase summary renders 4 KPI cards and late delivery pill', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-084');
  await page.waitForSelector('.purchase-summary', { timeout: 5_000 });

  await expect(page.locator('.purchase-kpi')).toHaveCount(4);
  await expect(page.locator('.purchase-kpi-committed .purchase-kpi-value')).toContainText('$1,355.00');
  await expect(page.locator('.purchase-kpi-rfq .purchase-kpi-value')).toContainText('2');
  await expect(page.locator('.purchase-late-pill')).toHaveCount(1);
});

test('purchase vendor select and status filter narrow PO cards', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-084');
  await page.waitForSelector('.purchase-vendor-select', { timeout: 5_000 });

  await expect(page.locator('.purchase-card')).toHaveCount(4);
  await page.locator('.purchase-vendor-select').selectOption('Apex Components');
  await expect(page.locator('.purchase-card')).toHaveCount(2);

  await page.locator('.purchase-filter-btn[data-filter="received"]').click();
  await expect(page.locator('.purchase-card')).toHaveCount(1);
  await expect(page.locator('.purchase-card-num')).toContainText('PO-2004');
});

test('purchase status badge click cycles status and emits cell-update', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-084');
  await page.waitForSelector('.purchase-status-rfq', { timeout: 5_000 });

  await page.locator('.purchase-status-rfq').first().click();
  const records = await getCreatedRecords(page);
  expect(records.some(r => r.type === 'cell-update' && r.value === 'Sent')).toBe(true);
});

test('purchase receive all marks lines received and updates PO status', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-084');
  await page.waitForSelector('.purchase-card-toggle', { timeout: 5_000 });

  const firstCard = page.locator('.purchase-card').first();
  await firstCard.locator('.purchase-card-toggle').click();
  await firstCard.locator('.purchase-receive-all-btn').click();

  await expect(firstCard.locator('.purchase-recv-pill')).toContainText('60/60 recv');
  const records = await getCreatedRecords(page);
  expect(records.some(r => r.type === 'cell-update' && r.value === '20')).toBe(true);
  expect(records.some(r => r.type === 'cell-update' && r.value === 'Received')).toBe(true);
});

test('purchase helpers: groupPurchaseOrders, poTotals, computeProcurementSummary, isDeliveryLate', async ({ page }) => {
  await setupApp(page);
  const res = await page.evaluate(async () => {
    const {
      groupPurchaseOrders,
      poTotals,
      computeProcurementSummary,
      isDeliveryLate,
    } = await import('/js/templates/purchase/helpers.js');

    const cell = (row, i) => (i >= 0 ? row[i] : '');
    const cols = {
      po: 0, vendor: 1, date: 2, expected: 3, status: 4,
      item: 5, qty: 6, received: 7, unitCost: 8, notes: 9,
    };
    const rows = [
      ['PO-1', 'Vendor A', '2026-11-01', '2020-01-01', 'Confirmed', 'Bolt', '10', '4', '2.50', ''],
      ['PO-2', 'Vendor B', '2026-11-02', '2099-01-01', 'RFQ',       'Nut',  '20', '0', '1.00', ''],
      ['PO-3', 'Vendor C', '2026-11-03', '2020-01-01', 'Received',  'Wash', '5',  '5', '4.00', ''],
    ];

    const orders = groupPurchaseOrders(rows, cols, cell);
    const t1 = poTotals(orders[0], cols, cell);
    const summary = computeProcurementSummary(orders, cols, cell);
    return {
      count: orders.length,
      t1,
      summary,
      lateOpen: isDeliveryLate('2020-01-01', 'Confirmed'),
      lateDone: isDeliveryLate('2020-01-01', 'Received'),
    };
  });

  expect(res.count).toBe(3);
  expect(res.t1.totalCost).toBe(25);
  expect(res.t1.receivedQty).toBe(4);
  expect(res.t1.fullyReceived).toBe(false);
  expect(res.summary.totalCommitted).toBe(65);
  expect(res.summary.openRfqCount).toBe(1);
  expect(res.summary.pendingReceiveQty).toBe(26);
  expect(res.lateOpen).toBe(true);
  expect(res.lateDone).toBe(false);
});

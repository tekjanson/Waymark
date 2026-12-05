// @ts-check
const { test, expect } = require('@playwright/test');
const { setupApp, navigateToSheet, getCreatedRecords } = require('../helpers/test-utils');

/* ============================================================
   sales.spec.js — E2E & helper tests for Sales Orders template
   ============================================================ */

test('sales orders sheet is detected as Sales Orders template', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-083');
  await page.waitForSelector('.sales-summary', { timeout: 5_000 });
  await expect(page.locator('#template-badge')).toContainText('Sales Orders');
});

test('sales summary renders 4 KPI cards with pipeline and confirmed revenue', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-083');
  await page.waitForSelector('.sales-summary', { timeout: 5_000 });

  await expect(page.locator('.sales-kpi')).toHaveCount(4);
  await expect(page.locator('.sales-kpi-pipeline .sales-kpi-value')).toContainText('$5,015.52');
  await expect(page.locator('.sales-kpi-confirmed .sales-kpi-value')).toContainText('$6,090.36');
  await expect(page.locator('.sales-kpi-conv .sales-kpi-value')).toContainText('50%');
});

test('sales order card expands to show discounted and taxed line items', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-083');
  await page.waitForSelector('.sales-card', { timeout: 5_000 });

  const firstCard = page.locator('.sales-card').first();
  await expect(firstCard.locator('.sales-card-details')).toHaveClass(/hidden/);

  await firstCard.locator('.sales-card-toggle').click();
  await expect(firstCard.locator('.sales-card-details')).not.toHaveClass(/hidden/);
  await expect(firstCard.locator('.sales-line-row')).toHaveCount(2);
  await expect(firstCard.locator('.sales-grand-total')).toContainText('$3,045.60');
});

test('sales status filter and search narrow visible order cards', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-083');
  await page.waitForSelector('.sales-filter-bar', { timeout: 5_000 });

  await expect(page.locator('.sales-card')).toHaveCount(4);
  await page.locator('.sales-filter-btn[data-filter="confirmed"]').click();
  await expect(page.locator('.sales-card')).toHaveCount(1);
  await expect(page.locator('.sales-card-num')).toContainText('SO-1003');

  await page.locator('.sales-filter-btn[data-filter="all"]').click();
  await page.locator('.sales-search').fill('Northstar');
  await expect(page.locator('.sales-card')).toHaveCount(1);
  await expect(page.locator('.sales-card-num')).toContainText('SO-1002');
});

test('sales status badge click advances status and emits cell-update record', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-083');
  await page.waitForSelector('.sales-status-quotation', { timeout: 5_000 });

  await page.locator('.sales-status-quotation').first().click();
  const records = await getCreatedRecords(page);
  expect(records.some(r => r.type === 'cell-update' && r.value === 'Sent')).toBe(true);
});

test('sales copy as invoice button triggers toast confirmation', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-083');
  await page.waitForSelector('.sales-card-toggle', { timeout: 5_000 });

  await page.locator('.sales-card-toggle').first().click();
  await page.locator('.sales-copy-invoice-btn').first().click();
  await expect(page.locator('.toast')).toContainText('SO-1001');
});

test('sales helpers: salesLineTotals, groupSalesOrders, computeSalesSummary, formatInvoiceTsv', async ({ page }) => {
  await setupApp(page);
  const res = await page.evaluate(async () => {
    const {
      salesLineTotals,
      groupSalesOrders,
      computeSalesSummary,
      formatInvoiceTsv,
    } = await import('/js/templates/sales/helpers.js');

    const cell = (row, i) => (i >= 0 ? row[i] : '');
    const cols = {
      order: 0, customer: 1, date: 2, validUntil: 3, status: 4,
      product: 5, qty: 6, unitPrice: 7, discount: 8, tax: 9, notes: 10,
    };
    const rows = [
      ['SO-10', 'Acme', '2026-11-01', '2026-12-01', 'Quotation', 'Widget', '2', '100', '10', '5', 'Term'],
      ['',      '',     '',           '',           '',          'Setup',  '1', '50',  '0',  '0', ''],
      ['SO-11', 'Beta', '2026-11-02', '2026-12-02', 'Confirmed', 'Suite',  '1', '500', '0',  '10', ''],
    ];

    const line = salesLineTotals(rows[0], cols, cell);
    const orders = groupSalesOrders(rows, cols, cell);
    const summary = computeSalesSummary(orders, cols, cell);
    const tsv = formatInvoiceTsv(orders[0], cols, cell);
    return { line, orderCount: orders.length, summary, tsv };
  });

  expect(res.line.gross).toBe(200);
  expect(res.line.discountAmt).toBe(20);
  expect(res.line.taxAmt).toBe(9);
  expect(res.line.total).toBe(189);
  expect(res.orderCount).toBe(2);
  expect(res.summary.pipelineValue).toBeCloseTo(239);
  expect(res.summary.confirmedValue).toBeCloseTo(550);
  expect(res.summary.conversionPct).toBe(50);
  expect(res.tsv).toContain('INV-10\tAcme');
});

// @ts-check
const { test, expect } = require('@playwright/test');
const { setupApp, navigateToSheet, getCreatedRecords } = require('../helpers/test-utils');

/* ============================================================
   pos.spec.js — E2E & helper tests for Point of Sale template
   ============================================================ */

test('pos sheet is detected as Point of Sale template', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-085');
  await page.waitForSelector('.pos-workspace', { timeout: 5_000 });
  await expect(page.locator('#template-badge')).toContainText('Point of Sale');
});

test('pos renders catalog tiles, disables out-of-stock tile, and filters by category', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-085');
  await page.waitForSelector('.pos-tile', { timeout: 5_000 });

  await expect(page.locator('.pos-tile')).toHaveCount(6);
  await expect(page.locator('.pos-tile-empty')).toHaveCount(1);
  await expect(page.locator('.pos-tile-empty')).toBeDisabled();

  await page.locator('.pos-cat-btn[data-cat="Beverages"]').click();
  await expect(page.locator('.pos-tile')).toHaveCount(2);

  await page.locator('.pos-cat-btn[data-cat="all"]').click();
  await page.locator('.pos-search').fill('Espresso');
  await expect(page.locator('.pos-tile')).toHaveCount(1);
});

test('pos cart updates quantity, discount, tax, and cash change due', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-085');
  await page.waitForSelector('.pos-tile', { timeout: 5_000 });

  // Add Espresso Roast ($16.50, 8% tax) twice -> $33.00 + $2.64 tax = $35.64
  await page.locator('.pos-tile[data-row-idx="0"]').click();
  await expect(page.locator('.pos-cart-row')).toHaveCount(1);
  await page.locator('.pos-qty-inc').first().click();
  await expect(page.locator('.pos-cart-qty').first()).toContainText('2');
  await expect(page.locator('.pos-grand-value')).toContainText('$35.64');

  // Tender $40.00 cash -> $4.36 change
  await page.locator('.pos-tendered-input').fill('40');
  await expect(page.locator('.pos-change-due')).toContainText('$4.36');

  // Apply 10% discount -> $29.70 net + $2.38 tax = $32.08
  await page.locator('.pos-discount-input').fill('10');
  await expect(page.locator('.pos-grand-value')).toContainText('$32.08');
});

test('pos complete sale emits sheet cell-update records and opens receipt modal', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-085');
  await page.waitForSelector('.pos-tile', { timeout: 5_000 });

  await page.locator('.pos-tile[data-row-idx="0"]').click();
  await page.locator('.pos-pay-btn[data-pay="Card"]').click();
  await page.locator('.pos-checkout-btn').click();

  await page.waitForSelector('.pos-receipt-overlay:not(.hidden)', { timeout: 3_000 });
  await expect(page.locator('.pos-receipt-num')).toContainText('POS-1005');

  const records = await getCreatedRecords(page);
  expect(records.some(r => r.type === 'cell-update' && r.value === '17')).toBe(true);
  expect(records.some(r => r.type === 'cell-update' && r.value === '13')).toBe(true);
  expect(records.some(r => r.type === 'cell-update' && r.value === 'POS-1005')).toBe(true);

  await page.locator('.pos-receipt-close').click();
  await expect(page.locator('.pos-receipt-overlay')).toHaveClass(/hidden/);
});

test('pos helpers: computeCartTotals, nextReceiptNumber, formatReceiptText', async ({ page }) => {
  await setupApp(page);
  const res = await page.evaluate(async () => {
    const {
      computeCartTotals,
      nextReceiptNumber,
      formatReceiptText,
    } = await import('/js/templates/pos/helpers.js');

    const totals = computeCartTotals([
      { item: { price: 20, taxPct: 10 }, qty: 2 },
    ], 10);
    const nextRec = nextReceiptNumber([{ receipt: 'POS-1012' }], [{ receiptNum: 'POS-1014' }]);
    const txt = formatReceiptText({
      receiptNum: nextRec,
      timestamp: '10:00 AM',
      paymentMethod: 'Card',
      lines: [{ product: 'Coffee', qty: 2, price: 20 }],
      subtotal: totals.subtotal,
      discountAmt: totals.discountAmt,
      taxAmt: totals.taxAmt,
      total: totals.total,
      changeDue: 0,
    });
    return { totals, nextRec, txt };
  });

  expect(res.totals.subtotal).toBe(40);
  expect(res.totals.discountAmt).toBe(4);
  expect(res.totals.taxAmt).toBeCloseTo(3.6);
  expect(res.totals.total).toBeCloseTo(39.6);
  expect(res.nextRec).toBe('POS-1015');
  expect(res.txt).toContain('Receipt: POS-1015');
});

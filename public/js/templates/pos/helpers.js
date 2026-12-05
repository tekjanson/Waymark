/* ============================================================
   pos/helpers.js — Pure helpers for the Point of Sale template
   ============================================================ */

import { fmtCurrency, parseAmt } from '../shared.js';

/* ---------- Constants ---------- */

const PAYMENT_METHODS = ['Cash', 'Card', 'Split'];

/* ---------- Parsing & Formatting ---------- */

/**
 * Parse a numeric cell value with a safe fallback.
 * @param {string} raw
 * @param {number} fallback
 * @returns {number}
 */
function parsePosNum(raw, fallback = 0) {
  const n = parseFloat(String(raw || '').replace(/[%$,]/g, '').trim());
  return isFinite(n) ? n : fallback;
}

/**
 * Parse sheet rows into structured POS catalog items.
 * @param {string[][]} rows
 * @param {Object} cols
 * @param {function} cellFn
 * @returns {Array<Object>}
 */
function parsePosItems(rows, cols, cellFn) {
  const items = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const product = cellFn(row, cols.product).trim();
    const sku = cellFn(row, cols.sku).trim();
    if (!product && !sku) continue;
    const taxRaw = cols.tax >= 0 ? parsePosNum(cellFn(row, cols.tax), 0) : 0;
    const taxPct = Math.max(0, Math.min(100, taxRaw));
    items.push({
      rowIdx:   i,
      sku:      sku || `ITEM-${i + 1}`,
      product:  product || sku || `Product ${i + 1}`,
      category: cellFn(row, cols.category).trim() || 'General',
      price:    parseAmt(cellFn(row, cols.price)),
      taxPct,
      stock:    cols.stock >= 0 ? Math.max(0, Math.floor(parsePosNum(cellFn(row, cols.stock), 0))) : 99,
      sold:     cols.sold >= 0 ? Math.max(0, Math.floor(parsePosNum(cellFn(row, cols.sold), 0))) : 0,
      payment:  cellFn(row, cols.payment).trim(),
      receipt:  cellFn(row, cols.receipt).trim(),
      notes:    cellFn(row, cols.notes).trim(),
    });
  }
  return items;
}

/**
 * Compute cart subtotal, discount, tax, and total.
 * @param {Array<{ item:Object, qty:number }>} cartItems
 * @param {number} discountPct
 * @returns {{ itemCount:number, subtotal:number, discountAmt:number, taxAmt:number, total:number }}
 */
function computeCartTotals(cartItems, discountPct = 0) {
  const disc = Math.max(0, Math.min(100, isFinite(discountPct) ? discountPct : 0));
  let itemCount = 0;
  let subtotal = 0;
  let taxAmt = 0;

  for (const entry of cartItems) {
    const qty = Math.max(0, Math.floor(entry.qty || 0));
    if (!qty || !entry.item) continue;
    itemCount += qty;
    const lineGross = entry.item.price * qty;
    const lineNet = lineGross * (1 - disc / 100);
    subtotal += lineGross;
    taxAmt += lineNet * ((entry.item.taxPct || 0) / 100);
  }

  const discountAmt = subtotal * (disc / 100);
  const total = subtotal - discountAmt + taxAmt;
  return { itemCount, subtotal, discountAmt, taxAmt, total };
}

/**
 * Compute register shift KPIs across catalog items and completed shift receipts.
 * @param {Array<Object>} items
 * @param {Array<Object>} shiftReceipts
 * @returns {{ catalogCount:number, totalUnitsSold:number, grossSales:number, shiftOrderCount:number }}
 */
function computeShiftMetrics(items, shiftReceipts = []) {
  let totalUnitsSold = 0;
  let grossSales = 0;
  for (const item of items) {
    totalUnitsSold += item.sold || 0;
    grossSales += (item.sold || 0) * (item.price || 0);
  }
  return {
    catalogCount:    items.length,
    totalUnitsSold,
    grossSales,
    shiftOrderCount: shiftReceipts.length,
  };
}

/**
 * Generate the next sequential POS receipt number (e.g. POS-1005).
 * @param {Array<Object>} items
 * @param {Array<Object>} shiftReceipts
 * @returns {string}
 */
function nextReceiptNumber(items, shiftReceipts = []) {
  let maxNum = 1000;
  const check = (val) => {
    const m = String(val || '').match(/(\d+)/);
    if (m) {
      const n = parseInt(m[1], 10);
      if (isFinite(n) && n > maxNum) maxNum = n;
    }
  };
  for (const item of items) check(item.receipt);
  for (const rec of shiftReceipts) check(rec.receiptNum);
  return `POS-${maxNum + 1}`;
}

/**
 * Format a receipt object as plain text for copy/print export.
 * @param {Object} receipt
 * @returns {string}
 */
function formatReceiptText(receipt) {
  const lines = [
    `Receipt: ${receipt.receiptNum}`,
    `Time: ${receipt.timestamp}`,
    `Payment: ${receipt.paymentMethod}`,
    '------------------------------',
  ];
  for (const line of receipt.lines || []) {
    lines.push(`${line.qty}x ${line.product} @ ${fmtCurrency(line.price)} = ${fmtCurrency(line.qty * line.price)}`);
  }
  lines.push('------------------------------');
  lines.push(`Subtotal: ${fmtCurrency(receipt.subtotal)}`);
  if (receipt.discountAmt > 0) lines.push(`Discount: -${fmtCurrency(receipt.discountAmt)}`);
  lines.push(`Tax: ${fmtCurrency(receipt.taxAmt)}`);
  lines.push(`Total: ${fmtCurrency(receipt.total)}`);
  if (receipt.changeDue > 0) lines.push(`Change Due: ${fmtCurrency(receipt.changeDue)}`);
  return lines.join('\n');
}

export {
  PAYMENT_METHODS,
  computeCartTotals,
  computeShiftMetrics,
  fmtCurrency,
  formatReceiptText,
  nextReceiptNumber,
  parsePosItems,
  parsePosNum,
};

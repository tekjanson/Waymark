/* ============================================================
   sales/helpers.js — Pure helpers for the Sales Orders template
   ============================================================ */

import {
  fmtCurrency,
  nextStatusFromMap,
  parseAmt,
  parseGroups,
} from '../shared.js';

/* ---------- Constants ---------- */

const SALES_STATUSES = ['Quotation', 'Sent', 'Confirmed', 'Invoiced', 'Delivered', 'Cancelled'];
const STATUS_NEXT = {
  quotation: 'Sent',
  sent:      'Confirmed',
  confirmed: 'Invoiced',
  invoiced:  'Delivered',
  delivered: 'Delivered',
  cancelled: 'Quotation',
};

/* ---------- Parsing & Math ---------- */

/**
 * Parse a percentage string ("10%" or "10") clamped to 0..100.
 * @param {string} raw
 * @returns {number}
 */
function parsePct(raw) {
  const n = parseFloat(String(raw || '').replace(/%/g, '').trim());
  if (!isFinite(n) || n < 0) return 0;
  return n > 100 ? 100 : n;
}

/**
 * Compute discount, tax, and net/gross totals for a single sales line row.
 * @param {string[]} row
 * @param {Object} cols
 * @param {function} cellFn
 * @returns {{ qty:number, unitPrice:number, gross:number, discountPct:number, discountAmt:number, net:number, taxPct:number, taxAmt:number, total:number }}
 */
function salesLineTotals(row, cols, cellFn) {
  const rawQty = parseFloat(String(cellFn(row, cols.qty) || '').trim());
  const qty = isFinite(rawQty) && rawQty > 0 ? rawQty : 1;
  const unitPrice = parseAmt(cellFn(row, cols.unitPrice));
  const discountPct = cols.discount >= 0 ? parsePct(cellFn(row, cols.discount)) : 0;
  const taxPct = cols.tax >= 0 ? parsePct(cellFn(row, cols.tax)) : 0;
  const gross = qty * unitPrice;
  const discountAmt = gross * (discountPct / 100);
  const net = gross - discountAmt;
  const taxAmt = net * (taxPct / 100);
  const total = net + taxAmt;
  return { qty, unitPrice, gross, discountPct, discountAmt, net, taxPct, taxAmt, total };
}

/**
 * Advance to the next sales order lifecycle status.
 * @param {string} current
 * @returns {string}
 */
function nextSalesStatus(current) {
  return nextStatusFromMap(current || 'quotation', STATUS_NEXT, 'Sent');
}

/**
 * Group row-per-item rows into sales orders (non-empty Order # starts a new order).
 * @param {string[][]} rows
 * @param {Object} cols
 * @param {function} cellFn
 * @returns {Array<Object>}
 */
function groupSalesOrders(rows, cols, cellFn) {
  return parseGroups(rows, cols.order).map(g => ({
    orderNum:    cellFn(g.row, cols.order).trim(),
    customer:    cellFn(g.row, cols.customer).trim(),
    date:        cellFn(g.row, cols.date).trim(),
    validUntil:  cellFn(g.row, cols.validUntil).trim(),
    status:      cellFn(g.row, cols.status).trim() || 'Quotation',
    notes:       cellFn(g.row, cols.notes).trim(),
    firstRowIdx: g.idx,
    rows:        [{ row: g.row, idx: g.idx }, ...g.children],
  }));
}

/**
 * Compute pipeline, confirmed revenue, average order value, and conversion rate.
 * @param {Array<Object>} orders
 * @param {Object} cols
 * @param {function} cellFn
 * @returns {{ pipelineValue:number, confirmedValue:number, totalOrders:number, avgOrderValue:number, conversionPct:number, orderTotals:Map }}
 */
function computeSalesSummary(orders, cols, cellFn) {
  let pipelineValue = 0;
  let confirmedValue = 0;
  let activeCount = 0;
  let wonCount = 0;
  const orderTotals = new Map();

  for (const order of orders) {
    let subtotal = 0;
    let discountTotal = 0;
    let taxTotal = 0;
    let grandTotal = 0;
    for (const { row } of order.rows) {
      const lt = salesLineTotals(row, cols, cellFn);
      subtotal += lt.gross;
      discountTotal += lt.discountAmt;
      taxTotal += lt.taxAmt;
      grandTotal += lt.total;
    }
    orderTotals.set(order.orderNum, { subtotal, discountTotal, taxTotal, grandTotal });

    const st = order.status.toLowerCase();
    if (st === 'cancelled') continue;
    activeCount += 1;
    if (/^(confirmed|invoiced|delivered)$/.test(st)) {
      confirmedValue += grandTotal;
      wonCount += 1;
    } else {
      pipelineValue += grandTotal;
    }
  }

  const totalOrders = orders.length;
  const avgOrderValue = activeCount > 0 ? (pipelineValue + confirmedValue) / activeCount : 0;
  const conversionPct = activeCount > 0 ? Math.round((wonCount / activeCount) * 100) : 0;

  return {
    pipelineValue,
    confirmedValue,
    totalOrders,
    avgOrderValue,
    conversionPct,
    orderTotals,
  };
}

/**
 * Format a sales order into Waymark Invoice TSV lines for clipboard handoff.
 * @param {Object} order
 * @param {Object} cols
 * @param {function} cellFn
 * @returns {string}
 */
function formatInvoiceTsv(order, cols, cellFn) {
  const invNum = `INV-${order.orderNum.replace(/^SO-?/i, '')}`;
  const today = new Date().toISOString().slice(0, 10);
  return order.rows.map(({ row }, idx) => {
    const product = cellFn(row, cols.product).trim() || 'Line Item';
    const lt = salesLineTotals(row, cols, cellFn);
    const effectiveUnit = lt.qty > 0 ? (lt.total / lt.qty).toFixed(2) : lt.unitPrice.toFixed(2);
    if (idx === 0) {
      return [invNum, order.customer, today, '', 'Draft', product, String(lt.qty), effectiveUnit, order.notes || `From ${order.orderNum}`].join('\t');
    }
    return ['', '', '', '', '', product, String(lt.qty), effectiveUnit, ''].join('\t');
  }).join('\n');
}

export {
  SALES_STATUSES,
  computeSalesSummary,
  fmtCurrency,
  formatInvoiceTsv,
  groupSalesOrders,
  nextSalesStatus,
  parsePct,
  salesLineTotals,
};

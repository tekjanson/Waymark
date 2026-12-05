/* ============================================================
   purchase/helpers.js — Pure helpers for the Purchase Orders template
   ============================================================ */

import {
  fmtCurrency,
  nextStatusFromMap,
  parseAmt,
  parseGroups,
} from '../shared.js';

/* ---------- Constants ---------- */

const PO_STATUSES = ['RFQ', 'Sent', 'Confirmed', 'Received', 'Billed', 'Cancelled'];
const STATUS_NEXT = {
  rfq:       'Sent',
  sent:      'Confirmed',
  confirmed: 'Received',
  received:  'Billed',
  billed:    'Billed',
  cancelled: 'RFQ',
};

/* ---------- Formatting & Parsing ---------- */

/**
 * Normalize a PO status string into a CSS class suffix.
 * @param {string} status
 * @returns {string}
 */
function poStatusClass(status) {
  const clean = String(status || 'rfq').toLowerCase().trim();
  return PO_STATUSES.some(s => s.toLowerCase() === clean) ? clean : 'rfq';
}

/**
 * Cycle a purchase order to its next lifecycle status.
 * @param {string} current
 * @returns {string}
 */
function nextPoStatus(current) {
  return nextStatusFromMap(current || 'rfq', STATUS_NEXT, 'Sent');
}

/**
 * Parse a non-negative quantity string.
 * @param {string} raw
 * @param {number} fallback
 * @returns {number}
 */
function parsePoQty(raw, fallback = 0) {
  const n = parseFloat(String(raw || '').trim());
  return isFinite(n) && n >= 0 ? n : fallback;
}

/**
 * Group row-per-item rows into purchase orders whenever PO # is non-empty.
 * @param {string[][]} rows
 * @param {Object} cols
 * @param {function} cellFn
 * @returns {Array<Object>}
 */
function groupPurchaseOrders(rows, cols, cellFn) {
  const orders = [];
  for (const g of parseGroups(rows, cols.po)) {
    const order = {
      poNum:       cellFn(g.row, cols.po).trim(),
      vendor:      cellFn(g.row, cols.vendor).trim(),
      date:        cellFn(g.row, cols.date).trim(),
      expected:    cellFn(g.row, cols.expected).trim(),
      status:      cellFn(g.row, cols.status).trim() || 'RFQ',
      notes:       cellFn(g.row, cols.notes).trim(),
      firstRowIdx: g.idx,
      rows:        [{ row: g.row, idx: g.idx }, ...g.children],
    };
    order.totals = poTotals(order, cols, cellFn);
    orders.push(order);
  }
  return orders;
}

/**
 * Compute cost and receiving progress totals for one purchase order.
 * @param {Object} order
 * @param {Object} cols
 * @param {function} cellFn
 * @returns {{ totalCost:number, orderedQty:number, receivedQty:number, fullyReceived:boolean }}
 */
function poTotals(order, cols, cellFn) {
  let totalCost = 0;
  let orderedQty = 0;
  let receivedQty = 0;
  for (const { row } of order.rows) {
    const qty = parsePoQty(cellFn(row, cols.qty), 1);
    const recv = cols.received >= 0 ? parsePoQty(cellFn(row, cols.received), 0) : 0;
    const cost = parseAmt(cellFn(row, cols.unitCost));
    orderedQty += qty;
    receivedQty += Math.min(recv, qty);
    totalCost += qty * cost;
  }
  return {
    totalCost,
    orderedQty,
    receivedQty,
    fullyReceived: orderedQty > 0 && receivedQty >= orderedQty,
  };
}

/**
 * Compute aggregate procurement spend, open RFQs, pending units, and billed value.
 * @param {Array<Object>} orders
 * @param {Object} cols
 * @param {function} cellFn
 * @returns {{ totalCommitted:number, openRfqCount:number, pendingReceiveQty:number, receivedBilledValue:number }}
 */
function computeProcurementSummary(orders, cols, cellFn) {
  let totalCommitted = 0;
  let openRfqCount = 0;
  let pendingReceiveQty = 0;
  let receivedBilledValue = 0;

  for (const order of orders) {
    const tot = poTotals(order, cols, cellFn);
    const st = order.status.toLowerCase();
    if (st === 'cancelled') continue;
    totalCommitted += tot.totalCost;
    if (st === 'rfq' || st === 'sent') openRfqCount += 1;
    if (st === 'received' || st === 'billed') {
      receivedBilledValue += tot.totalCost;
    } else {
      pendingReceiveQty += Math.max(0, tot.orderedQty - tot.receivedQty);
    }
  }

  return {
    totalCommitted,
    openRfqCount,
    pendingReceiveQty,
    receivedBilledValue,
  };
}

/**
 * Return true if the expected delivery date is in the past and the order is still open.
 * @param {string} expectedDate
 * @param {string} status
 * @returns {boolean}
 */
function isDeliveryLate(expectedDate, status) {
  if (!expectedDate || /^(received|billed|cancelled)/i.test(String(status || '').trim())) {
    return false;
  }
  const dt = new Date(expectedDate);
  return !isNaN(dt.getTime()) && dt < new Date();
}

export {
  PO_STATUSES,
  computeProcurementSummary,
  fmtCurrency,
  groupPurchaseOrders,
  isDeliveryLate,
  nextPoStatus,
  poStatusClass,
  poTotals,
};

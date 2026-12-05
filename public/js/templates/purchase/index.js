/* ============================================================
   purchase/index.js — Purchase Orders & Vendors: procurement KPIs,
   RFQ-to-bill status cycling, inline & batch receiving
   ============================================================ */

import {
  el, cell, editableCell, emitEdit, registerTemplate,
  delegateEvent, buildDirSyncBtn, showToast, parseAmt,
} from '../shared.js';
import {
  PO_STATUSES,
  computeProcurementSummary,
  fmtCurrency,
  groupPurchaseOrders,
  isDeliveryLate,
  nextPoStatus,
  poStatusClass,
  poTotals,
} from './helpers.js';

/* ---------- Status Badge ---------- */

/**
 * Build a clickable PO status badge that advances on click.
 * @param {string} status
 * @param {number} rowIdx
 * @param {number} colIdx
 * @returns {HTMLElement}
 */
function buildPoStatusBadge(status, rowIdx, colIdx) {
  const badge = el('span', {
    className: `purchase-status purchase-status-${poStatusClass(status)}`,
    title: 'Click to advance PO status',
  }, [status || 'RFQ']);

  if (colIdx >= 0) {
    badge.classList.add('purchase-status-interactive');
    badge.addEventListener('click', (e) => {
      e.stopPropagation();
      const next = nextPoStatus(badge.textContent.trim());
      badge.textContent = next;
      badge.className = `purchase-status purchase-status-interactive purchase-status-${poStatusClass(next)}`;
      emitEdit(rowIdx, colIdx, next);
    });
  }
  return badge;
}

/* ---------- PO Card ---------- */

/**
 * Build a collapsible purchase order card with receiving controls.
 * @param {Object} order
 * @param {Object} cols
 * @returns {HTMLElement}
 */
function buildPoCard(order, cols) {
  const tot = poTotals(order, cols, cell);
  const late = isDeliveryLate(order.expected, order.status);
  const badge = buildPoStatusBadge(order.status, order.firstRowIdx + 1, cols.status);
  const toggleBtn = el('button', {
    className: 'purchase-card-toggle',
    type: 'button',
    'aria-label': 'Toggle PO lines',
  }, ['▸']);

  const recvPill = el('span', {
    className: `purchase-recv-pill ${tot.fullyReceived ? 'purchase-recv-done' : ''}`,
  }, [`${tot.receivedQty}/${tot.orderedQty} recv`]);

  const header = el('div', { className: 'purchase-card-header' }, [
    el('div', { className: 'purchase-card-meta' }, [
      el('div', { className: 'purchase-card-title-row' }, [
        el('span', { className: 'purchase-card-num' }, [order.poNum]),
        late ? el('span', { className: 'purchase-late-pill' }, ['Late']) : null,
      ].filter(Boolean)),
      order.vendor ? el('span', { className: 'purchase-card-vendor' }, [order.vendor]) : null,
    ].filter(Boolean)),
    el('div', { className: 'purchase-card-right' }, [
      recvPill,
      el('span', { className: 'purchase-card-total' }, [fmtCurrency(tot.totalCost)]),
      badge,
      toggleBtn,
    ]),
  ]);

  const dateRow = el('div', { className: 'purchase-card-dates' }, [
    order.date ? el('span', { className: 'purchase-card-date' }, [`Ordered: ${order.date}`]) : null,
    order.expected ? el('span', { className: `purchase-card-expected ${late ? 'purchase-late' : ''}` }, [`Expected: ${order.expected}`]) : null,
    order.notes ? el('span', { className: 'purchase-card-note' }, [order.notes]) : null,
  ].filter(Boolean));

  const recvCells = [];
  const lineRows = order.rows.map(({ row, idx }) => {
    const item = cols.item >= 0 ? cell(row, cols.item).trim() : '';
    const qtyRaw = cols.qty >= 0 ? cell(row, cols.qty).trim() : '1';
    const qtyNum = parseFloat(qtyRaw) || 1;
    const recvRaw = cols.received >= 0 ? cell(row, cols.received).trim() : '0';
    const cost = parseAmt(cols.unitCost >= 0 ? cell(row, cols.unitCost) : '');
    const lineCost = qtyNum * cost;

    const recvNode = cols.received >= 0
      ? editableCell('span', { className: 'purchase-line-recv' }, recvRaw || '0', idx + 1, cols.received)
      : el('span', { className: 'purchase-line-recv' }, [recvRaw || '0']);
    recvCells.push({ node: recvNode, qtyStr: String(qtyNum), rowIdx: idx + 1 });

    return el('div', { className: 'purchase-line-row' }, [
      el('span', { className: 'purchase-line-item' }, [item || '—']),
      el('span', { className: 'purchase-line-qty' }, [String(qtyNum)]),
      recvNode,
      el('span', { className: 'purchase-line-cost' }, [fmtCurrency(cost)]),
      el('span', { className: 'purchase-line-total' }, [fmtCurrency(lineCost)]),
    ]);
  });

  const receiveAllBtn = el('button', {
    className: 'purchase-receive-all-btn',
    type: 'button',
  }, ['📦 Receive All']);

  receiveAllBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (cols.received >= 0) {
      for (const rc of recvCells) {
        rc.node.textContent = rc.qtyStr;
        emitEdit(rc.rowIdx, cols.received, rc.qtyStr);
      }
    }
    if (cols.status >= 0) {
      badge.textContent = 'Received';
      badge.className = 'purchase-status purchase-status-interactive purchase-status-received';
      emitEdit(order.firstRowIdx + 1, cols.status, 'Received');
    }
    recvPill.textContent = `${tot.orderedQty}/${tot.orderedQty} recv`;
    recvPill.classList.add('purchase-recv-done');
    showToast(`${order.poNum} marked fully received`, 'success');
  });

  const lineTable = el('div', { className: 'purchase-line-table' }, [
    el('div', { className: 'purchase-line-header' }, [
      el('span', {}, ['Item']),
      el('span', {}, ['Ordered']),
      el('span', {}, ['Received']),
      el('span', {}, ['Unit Cost']),
      el('span', {}, ['Total']),
    ]),
    ...lineRows,
    el('div', { className: 'purchase-line-footer' }, [
      el('span', { className: 'purchase-line-subtotal' }, [`PO Total: ${fmtCurrency(tot.totalCost)}`]),
      receiveAllBtn,
    ]),
  ]);

  const details = el('div', { className: 'purchase-card-details hidden' }, [
    dateRow,
    lineTable,
  ]);

  const card = el('div', {
    className: `purchase-card purchase-card-${poStatusClass(order.status)}`,
    'data-po': order.poNum,
  }, [header, details]);

  toggleBtn.addEventListener('click', () => {
    const open = details.classList.toggle('hidden') === false;
    toggleBtn.textContent = open ? '▾' : '▸';
    card.classList.toggle('purchase-card-open', open);
  });

  return card;
}

/* ---------- Template Definition ---------- */

const definition = {
  name: 'Purchase Orders',
  icon: '📦',
  color: '#d97706',
  priority: 24,
  itemNoun: 'PO',
  defaultHeaders: ['PO #', 'Vendor', 'Order Date', 'Expected Date', 'Status', 'Item', 'Qty', 'Received', 'Unit Cost', 'Notes'],

  detect(lower) {
    const hasPo = lower.some(h => /^(po\s*#|po.?no|purchase.?order|rfq\s*#|rfq.?no)/.test(h));
    const hasVendor = lower.some(h => /^(vendor|supplier)/.test(h));
    const hasCostOrRecv = lower.some(h => /^(unit.?cost|po.?cost|received|qty.?received)/.test(h));
    return hasPo || (hasVendor && hasCostOrRecv);
  },

  columns(lower) {
    const cols = {
      po: -1, vendor: -1, date: -1, expected: -1, status: -1,
      item: -1, qty: -1, received: -1, unitCost: -1, notes: -1,
    };
    const used = () => Object.values(cols).filter(v => v >= 0);
    cols.po       = lower.findIndex(h => /^(po\s*#|po.?no|purchase.?order|rfq\s*#|rfq.?no)/.test(h));
    cols.vendor   = lower.findIndex((h, i) => !used().includes(i) && /^(vendor|supplier)/.test(h));
    cols.date     = lower.findIndex((h, i) => !used().includes(i) && /^(order.?date|date|issued)/.test(h));
    cols.expected = lower.findIndex((h, i) => !used().includes(i) && /^(expected|eta|delivery.?date|due)/.test(h));
    cols.status   = lower.findIndex((h, i) => !used().includes(i) && /^(status|state|stage)/.test(h));
    cols.item     = lower.findIndex((h, i) => !used().includes(i) && /^(item|product|part|material|description)/.test(h));
    cols.qty      = lower.findIndex((h, i) => !used().includes(i) && /^(qty|quantity|ordered)/.test(h));
    cols.received = lower.findIndex((h, i) => !used().includes(i) && /^(received|qty.?received|recv)/.test(h));
    cols.unitCost = lower.findIndex((h, i) => !used().includes(i) && /^(unit.?cost|po.?cost|cost|price)/.test(h));
    cols.notes    = lower.findIndex((h, i) => !used().includes(i) && /^(notes?|memo|terms?|comment)/.test(h));
    return cols;
  },

  addRowFields(cols) {
    return [
      { role: 'po',       label: 'PO #',          colIndex: cols.po,       type: 'text',   placeholder: 'e.g. PO-201', required: true },
      { role: 'vendor',   label: 'Vendor',        colIndex: cols.vendor,   type: 'text',   placeholder: 'Supplier name', required: true },
      { role: 'date',     label: 'Order Date',    colIndex: cols.date,     type: 'date',   defaultValue: '__TODAY__' },
      { role: 'expected', label: 'Expected Date', colIndex: cols.expected, type: 'date' },
      { role: 'status',   label: 'Status',        colIndex: cols.status,   type: 'select', options: PO_STATUSES, defaultValue: 'RFQ' },
      { role: 'item',     label: 'Item',          colIndex: cols.item,     type: 'text',   placeholder: 'Item or part description' },
      { role: 'qty',      label: 'Qty',           colIndex: cols.qty,      type: 'number', placeholder: '1' },
      { role: 'received', label: 'Received',      colIndex: cols.received, type: 'number', placeholder: '0' },
      { role: 'unitCost', label: 'Unit Cost',     colIndex: cols.unitCost, type: 'number', placeholder: '0.00' },
      { role: 'notes',    label: 'Notes',         colIndex: cols.notes,    type: 'text',   placeholder: 'Shipping or PO notes' },
    ];
  },

  render(container, rows, cols) {
    container.innerHTML = '';

    const orders = groupPurchaseOrders(rows, cols, cell);
    const summary = computeProcurementSummary(orders, cols, cell);

    container.append(el('div', { className: 'purchase-summary' }, [
      el('div', { className: 'purchase-kpi purchase-kpi-committed' }, [
        el('span', { className: 'purchase-kpi-label' }, ['Committed Spend']),
        el('span', { className: 'purchase-kpi-value' }, [fmtCurrency(summary.totalCommitted)]),
      ]),
      el('div', { className: 'purchase-kpi purchase-kpi-rfq' }, [
        el('span', { className: 'purchase-kpi-label' }, ['Open RFQs']),
        el('span', { className: 'purchase-kpi-value' }, [String(summary.openRfqCount)]),
      ]),
      el('div', { className: 'purchase-kpi purchase-kpi-pending' }, [
        el('span', { className: 'purchase-kpi-label' }, ['Pending Units']),
        el('span', { className: 'purchase-kpi-value' }, [String(summary.pendingReceiveQty)]),
      ]),
      el('div', { className: 'purchase-kpi purchase-kpi-billed' }, [
        el('span', { className: 'purchase-kpi-label' }, ['Received / Billed']),
        el('span', { className: 'purchase-kpi-value' }, [fmtCurrency(summary.receivedBilledValue)]),
      ]),
    ]));

    let activeFilter = 'all';
    let activeVendor = 'all';

    const counts = { all: orders.length };
    for (const st of PO_STATUSES) {
      counts[st.toLowerCase()] = orders.filter(o => o.status.toLowerCase() === st.toLowerCase()).length;
    }

    const filterBtns = ['all', ...PO_STATUSES.map(s => s.toLowerCase())].map(key => {
      const label = key === 'all'
        ? `All (${counts.all})`
        : `${key.toUpperCase() === 'RFQ' ? 'RFQ' : key.charAt(0).toUpperCase() + key.slice(1)} (${counts[key] || 0})`;
      return el('button', {
        className: `purchase-filter-btn ${key === activeFilter ? 'purchase-filter-active' : ''}`,
        'data-filter': key,
        type: 'button',
      }, [label]);
    });

    const filterBar = el('div', { className: 'purchase-filter-bar' }, filterBtns);

    const vendors = Array.from(new Set(orders.map(o => o.vendor).filter(Boolean))).sort();
    const vendorSelect = el('select', {
      className: 'purchase-vendor-select',
      'aria-label': 'Filter by vendor',
    }, [
      el('option', { value: 'all' }, ['All Vendors']),
      ...vendors.map(v => el('option', { value: v }, [v])),
    ]);

    container.append(el('div', { className: 'purchase-toolbar' }, [filterBar, vendorSelect]));

    const cardsWrap = el('div', { className: 'purchase-cards' });
    container.append(cardsWrap);

    function renderCards() {
      cardsWrap.innerHTML = '';
      const visible = orders.filter(order => {
        if (activeFilter !== 'all' && order.status.toLowerCase() !== activeFilter) return false;
        if (activeVendor !== 'all' && order.vendor !== activeVendor) return false;
        return true;
      });
      if (visible.length === 0) {
        cardsWrap.append(el('div', { className: 'purchase-empty' }, ['No purchase orders match the selected filter.']));
        return;
      }
      for (const order of visible) {
        cardsWrap.append(buildPoCard(order, cols));
      }
    }

    renderCards();

    delegateEvent(filterBar, 'click', '.purchase-filter-btn', (e, btn) => {
      const next = btn.dataset.filter;
      if (next === activeFilter) return;
      activeFilter = next;
      filterBtns.forEach(b => b.classList.toggle('purchase-filter-active', b.dataset.filter === next));
      renderCards();
    });

    vendorSelect.addEventListener('change', () => {
      activeVendor = vendorSelect.value;
      renderCards();
    });
  },

  renderDirectory(container, sheets) {
    container.innerHTML = '';
    let committed = 0;
    let pendingUnits = 0;
    let totalPos = 0;

    for (const { rows, cols } of sheets) {
      const orders = groupPurchaseOrders(rows, cols, cell);
      const sum = computeProcurementSummary(orders, cols, cell);
      committed += sum.totalCommitted;
      pendingUnits += sum.pendingReceiveQty;
      totalPos += orders.length;
    }

    container.append(el('div', { className: 'purchase-directory' }, [
      el('div', { className: 'purchase-dir-header' }, [
        el('span', { className: 'purchase-dir-icon' }, ['📦']),
        el('span', { className: 'purchase-dir-title' }, ['Procurement Overview']),
        el('span', { className: 'purchase-dir-count' }, [`${totalPos} POs across ${sheets.length} sheet${sheets.length !== 1 ? 's' : ''}`]),
      ]),
      el('div', { className: 'purchase-dir-totals' }, [
        el('div', { className: 'purchase-kpi purchase-kpi-committed' }, [
          el('span', { className: 'purchase-kpi-label' }, ['Committed Spend']),
          el('span', { className: 'purchase-kpi-value' }, [fmtCurrency(committed)]),
        ]),
        el('div', { className: 'purchase-kpi purchase-kpi-pending' }, [
          el('span', { className: 'purchase-kpi-label' }, ['Pending Units']),
          el('span', { className: 'purchase-kpi-value' }, [String(pendingUnits)]),
        ]),
      ]),
      buildDirSyncBtn(container),
    ]));
  },
};

registerTemplate('purchase', definition);
export default definition;

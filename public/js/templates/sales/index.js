/* ============================================================
   sales/index.js — Sales Orders & Quotes: pipeline summary,
   order cards with discount/tax line items, invoice handoff
   ============================================================ */

import {
  el, cell, emitEdit, registerTemplate,
  delegateEvent, buildDirSyncBtn, copyToClipboard, showToast,
} from '../shared.js';
import {
  SALES_STATUSES,
  computeSalesSummary,
  fmtCurrency,
  formatInvoiceTsv,
  groupSalesOrders,
  nextSalesStatus,
  salesLineTotals,
} from './helpers.js';

/* ---------- Helpers ---------- */

/**
 * Return true if a quote is past its valid-until date and still open.
 * @param {string} validUntil
 * @param {string} status
 * @returns {boolean}
 */
function isQuoteExpired(validUntil, status) {
  if (!validUntil || !/^(quotation|sent)$/i.test(String(status || '').trim())) return false;
  const dt = new Date(validUntil);
  return !isNaN(dt.getTime()) && dt < new Date();
}

/**
 * Build a clickable status badge for a sales order.
 * @param {string} status
 * @param {number} rowIdx
 * @param {number} colIdx
 * @returns {HTMLElement}
 */
function buildSalesStatusBadge(status, rowIdx, colIdx) {
  const slug = String(status || 'quotation').toLowerCase().trim().replace(/\s+/g, '-');
  const badge = el('span', {
    className: `sales-status sales-status-${slug}`,
    title: 'Click to advance order status',
  }, [status || 'Quotation']);

  if (colIdx >= 0) {
    badge.classList.add('sales-status-interactive');
    badge.addEventListener('click', (e) => {
      e.stopPropagation();
      const next = nextSalesStatus(badge.textContent.trim());
      const nextSlug = next.toLowerCase().replace(/\s+/g, '-');
      badge.textContent = next;
      badge.className = `sales-status sales-status-interactive sales-status-${nextSlug}`;
      emitEdit(rowIdx, colIdx, next);
    });
  }
  return badge;
}

/* ---------- Order Card ---------- */

/**
 * Build a collapsible sales order card with line items and invoice export.
 * @param {Object} order
 * @param {Object} totals
 * @param {Object} cols
 * @returns {HTMLElement}
 */
function buildSalesCard(order, totals, cols) {
  const slug = order.status.toLowerCase().trim().replace(/\s+/g, '-');
  const expired = isQuoteExpired(order.validUntil, order.status);
  const badge = buildSalesStatusBadge(order.status, order.firstRowIdx + 1, cols.status);
  const toggleBtn = el('button', {
    className: 'sales-card-toggle',
    type: 'button',
    'aria-label': 'Toggle order lines',
  }, ['▸']);

  const header = el('div', { className: 'sales-card-header' }, [
    el('div', { className: 'sales-card-meta' }, [
      el('div', { className: 'sales-card-title-row' }, [
        el('span', { className: 'sales-card-num' }, [order.orderNum]),
        expired ? el('span', { className: 'sales-expired-pill' }, ['Expired']) : null,
      ].filter(Boolean)),
      order.customer ? el('span', { className: 'sales-card-customer' }, [order.customer]) : null,
    ].filter(Boolean)),
    el('div', { className: 'sales-card-right' }, [
      el('span', { className: 'sales-card-total' }, [fmtCurrency(totals.grandTotal)]),
      badge,
      toggleBtn,
    ]),
  ]);

  const metaRow = el('div', { className: 'sales-card-dates' }, [
    order.date ? el('span', { className: 'sales-card-date' }, [`Date: ${order.date}`]) : null,
    order.validUntil ? el('span', { className: `sales-card-valid ${expired ? 'sales-valid-expired' : ''}` }, [`Valid until: ${order.validUntil}`]) : null,
    order.notes ? el('span', { className: 'sales-card-note' }, [order.notes]) : null,
  ].filter(Boolean));

  const lineRows = order.rows.map(({ row }) => {
    const product = cols.product >= 0 ? cell(row, cols.product).trim() : '';
    const lt = salesLineTotals(row, cols, cell);
    return el('div', { className: 'sales-line-row' }, [
      el('span', { className: 'sales-line-product' }, [product || '—']),
      el('span', { className: 'sales-line-qty' }, [String(lt.qty)]),
      el('span', { className: 'sales-line-price' }, [fmtCurrency(lt.unitPrice)]),
      el('span', { className: 'sales-line-disc' }, [lt.discountPct ? `${lt.discountPct}%` : '—']),
      el('span', { className: 'sales-line-tax' }, [lt.taxPct ? `${lt.taxPct}%` : '—']),
      el('span', { className: 'sales-line-total' }, [fmtCurrency(lt.total)]),
    ]);
  });

  const copyBtn = el('button', {
    className: 'sales-copy-invoice-btn',
    type: 'button',
  }, ['🧾 Copy as Invoice TSV']);

  copyBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const tsv = formatInvoiceTsv(order, cols, cell);
    copyToClipboard(tsv);
    showToast(`Copied ${order.orderNum} lines for Invoice import`, 'success');
  });

  const lineTable = el('div', { className: 'sales-line-table' }, [
    el('div', { className: 'sales-line-header' }, [
      el('span', {}, ['Product']),
      el('span', {}, ['Qty']),
      el('span', {}, ['Unit Price']),
      el('span', {}, ['Disc']),
      el('span', {}, ['Tax']),
      el('span', {}, ['Total']),
    ]),
    ...lineRows,
    el('div', { className: 'sales-totals-footer' }, [
      el('div', { className: 'sales-totals-breakdown' }, [
        el('span', {}, [`Subtotal: ${fmtCurrency(totals.subtotal)}`]),
        totals.discountTotal > 0 ? el('span', {}, [`Discount: -${fmtCurrency(totals.discountTotal)}`]) : null,
        totals.taxTotal > 0 ? el('span', {}, [`Tax: ${fmtCurrency(totals.taxTotal)}`]) : null,
        el('strong', { className: 'sales-grand-total' }, [`Total: ${fmtCurrency(totals.grandTotal)}`]),
      ].filter(Boolean)),
      copyBtn,
    ]),
  ]);

  const details = el('div', { className: 'sales-card-details hidden' }, [
    metaRow,
    lineTable,
  ]);

  const card = el('div', {
    className: `sales-card sales-card-${slug}`,
    'data-order': order.orderNum,
  }, [header, details]);

  toggleBtn.addEventListener('click', () => {
    const open = details.classList.toggle('hidden') === false;
    toggleBtn.textContent = open ? '▾' : '▸';
    card.classList.toggle('sales-card-open', open);
  });

  return card;
}

/* ---------- Template Definition ---------- */

const definition = {
  name: 'Sales Orders',
  icon: '💼',
  color: '#0284c7',
  priority: 24,
  itemNoun: 'Order',
  defaultHeaders: ['Order #', 'Customer', 'Date', 'Valid Until', 'Status', 'Product', 'Qty', 'Unit Price', 'Discount %', 'Tax %', 'Notes'],

  detect(lower) {
    if (lower.some(h => /^(invoice|inv\.?\s*#|po\s*#|purchase.?order)/.test(h))) return false;
    const hasOrder = lower.some(h => /^(order\s*#|order.?no|so\s*#|sales.?order|quotation)/.test(h));
    const hasCustomer = lower.some(h => /^(customer|client|buyer|account)/.test(h));
    const hasProduct = lower.some(h => /^(product|item|sku|description|service)/.test(h));
    const hasPrice = lower.some(h => /^(unit.?price|price|rate)/.test(h));
    return hasOrder && (hasCustomer || hasProduct || hasPrice);
  },

  columns(lower) {
    const cols = {
      order: -1, customer: -1, date: -1, validUntil: -1, status: -1,
      product: -1, qty: -1, unitPrice: -1, discount: -1, tax: -1, notes: -1,
    };
    const used = () => Object.values(cols).filter(v => v >= 0);
    cols.order      = lower.findIndex(h => /^(order\s*#|order.?no|so\s*#|sales.?order|quotation)/.test(h));
    cols.customer   = lower.findIndex((h, i) => !used().includes(i) && /^(customer|client|buyer|account)/.test(h));
    cols.date       = lower.findIndex((h, i) => !used().includes(i) && /^(date|order.?date|issued)/.test(h));
    cols.validUntil = lower.findIndex((h, i) => !used().includes(i) && /^(valid|expir|quote.?exp|due)/.test(h));
    cols.status     = lower.findIndex((h, i) => !used().includes(i) && /^(status|state|stage)/.test(h));
    cols.product    = lower.findIndex((h, i) => !used().includes(i) && /^(product|item|sku|description|service)/.test(h));
    cols.qty        = lower.findIndex((h, i) => !used().includes(i) && /^(qty|quantity|units?|hours?)/.test(h));
    cols.unitPrice  = lower.findIndex((h, i) => !used().includes(i) && /^(unit.?price|price|rate)/.test(h));
    cols.discount   = lower.findIndex((h, i) => !used().includes(i) && /^(discount|disc)/.test(h));
    cols.tax        = lower.findIndex((h, i) => !used().includes(i) && /^(tax|vat|gst)/.test(h));
    cols.notes      = lower.findIndex((h, i) => !used().includes(i) && /^(notes?|memo|terms?|comment)/.test(h));
    return cols;
  },

  addRowFields(cols) {
    return [
      { role: 'order',      label: 'Order #',     colIndex: cols.order,      type: 'text',   placeholder: 'e.g. SO-1001', required: true },
      { role: 'customer',   label: 'Customer',    colIndex: cols.customer,   type: 'text',   placeholder: 'Customer name', required: true },
      { role: 'date',       label: 'Date',        colIndex: cols.date,       type: 'date',   defaultValue: '__TODAY__' },
      { role: 'validUntil', label: 'Valid Until', colIndex: cols.validUntil, type: 'date' },
      { role: 'status',     label: 'Status',      colIndex: cols.status,     type: 'select', options: SALES_STATUSES, defaultValue: 'Quotation' },
      { role: 'product',    label: 'Product',     colIndex: cols.product,    type: 'text',   placeholder: 'Product or service' },
      { role: 'qty',        label: 'Qty',         colIndex: cols.qty,        type: 'number', placeholder: '1' },
      { role: 'unitPrice',  label: 'Unit Price',  colIndex: cols.unitPrice,  type: 'number', placeholder: '0.00' },
      { role: 'discount',   label: 'Discount %',  colIndex: cols.discount,   type: 'number', placeholder: '0' },
      { role: 'tax',        label: 'Tax %',       colIndex: cols.tax,        type: 'number', placeholder: '0' },
      { role: 'notes',      label: 'Notes',       colIndex: cols.notes,      type: 'text',   placeholder: 'Payment terms' },
    ];
  },

  render(container, rows, cols) {
    container.innerHTML = '';

    const orders = groupSalesOrders(rows, cols, cell);
    const summary = computeSalesSummary(orders, cols, cell);

    container.append(el('div', { className: 'sales-summary' }, [
      el('div', { className: 'sales-kpi sales-kpi-pipeline' }, [
        el('span', { className: 'sales-kpi-label' }, ['Open Pipeline']),
        el('span', { className: 'sales-kpi-value' }, [fmtCurrency(summary.pipelineValue)]),
      ]),
      el('div', { className: 'sales-kpi sales-kpi-confirmed' }, [
        el('span', { className: 'sales-kpi-label' }, ['Confirmed Revenue']),
        el('span', { className: 'sales-kpi-value' }, [fmtCurrency(summary.confirmedValue)]),
      ]),
      el('div', { className: 'sales-kpi sales-kpi-avg' }, [
        el('span', { className: 'sales-kpi-label' }, ['Avg Order']),
        el('span', { className: 'sales-kpi-value' }, [fmtCurrency(summary.avgOrderValue)]),
      ]),
      el('div', { className: 'sales-kpi sales-kpi-conv' }, [
        el('span', { className: 'sales-kpi-label' }, ['Win Rate']),
        el('span', { className: 'sales-kpi-value' }, [`${summary.conversionPct}%`]),
      ]),
    ]));

    let activeFilter = 'all';
    let searchQuery = '';

    const counts = { all: orders.length };
    for (const st of SALES_STATUSES) {
      counts[st.toLowerCase()] = orders.filter(o => o.status.toLowerCase() === st.toLowerCase()).length;
    }

    const filterBtns = ['all', ...SALES_STATUSES.map(s => s.toLowerCase())].map(key => {
      const label = key === 'all'
        ? `All (${counts.all})`
        : `${key.charAt(0).toUpperCase() + key.slice(1)} (${counts[key] || 0})`;
      return el('button', {
        className: `sales-filter-btn ${key === activeFilter ? 'sales-filter-active' : ''}`,
        'data-filter': key,
        type: 'button',
      }, [label]);
    });

    const filterBar = el('div', { className: 'sales-filter-bar' }, filterBtns);
    const searchInput = el('input', {
      type: 'search',
      className: 'sales-search',
      placeholder: 'Filter by order # or customer...',
      'aria-label': 'Filter sales orders',
    });

    container.append(el('div', { className: 'sales-toolbar' }, [filterBar, searchInput]));

    const cardsWrap = el('div', { className: 'sales-cards' });
    container.append(cardsWrap);

    function renderCards() {
      cardsWrap.innerHTML = '';
      const q = searchQuery.toLowerCase().trim();
      const visible = orders.filter(order => {
        if (activeFilter !== 'all' && order.status.toLowerCase() !== activeFilter) return false;
        if (!q) return true;
        return order.orderNum.toLowerCase().includes(q)
          || order.customer.toLowerCase().includes(q)
          || order.notes.toLowerCase().includes(q);
      });

      if (visible.length === 0) {
        cardsWrap.append(el('div', { className: 'sales-empty' }, ['No sales orders match the current filter.']));
        return;
      }

      for (const order of visible) {
        const totals = summary.orderTotals.get(order.orderNum) || { subtotal: 0, discountTotal: 0, taxTotal: 0, grandTotal: 0 };
        cardsWrap.append(buildSalesCard(order, totals, cols));
      }
    }

    renderCards();

    delegateEvent(filterBar, 'click', '.sales-filter-btn', (e, btn) => {
      const next = btn.dataset.filter;
      if (next === activeFilter) return;
      activeFilter = next;
      filterBtns.forEach(b => b.classList.toggle('sales-filter-active', b.dataset.filter === next));
      renderCards();
    });

    searchInput.addEventListener('input', () => {
      searchQuery = searchInput.value;
      renderCards();
    });
  },

  renderDirectory(container, sheets) {
    container.innerHTML = '';
    let pipelineTotal = 0;
    let confirmedTotal = 0;
    let orderCount = 0;

    for (const { rows, cols } of sheets) {
      const orders = groupSalesOrders(rows, cols, cell);
      const sum = computeSalesSummary(orders, cols, cell);
      pipelineTotal += sum.pipelineValue;
      confirmedTotal += sum.confirmedValue;
      orderCount += orders.length;
    }

    container.append(el('div', { className: 'sales-directory' }, [
      el('div', { className: 'sales-dir-header' }, [
        el('span', { className: 'sales-dir-icon' }, ['💼']),
        el('span', { className: 'sales-dir-title' }, ['Sales Orders Overview']),
        el('span', { className: 'sales-dir-count' }, [`${orderCount} orders across ${sheets.length} sheet${sheets.length !== 1 ? 's' : ''}`]),
      ]),
      el('div', { className: 'sales-dir-totals' }, [
        el('div', { className: 'sales-kpi sales-kpi-pipeline' }, [
          el('span', { className: 'sales-kpi-label' }, ['Open Pipeline']),
          el('span', { className: 'sales-kpi-value' }, [fmtCurrency(pipelineTotal)]),
        ]),
        el('div', { className: 'sales-kpi sales-kpi-confirmed' }, [
          el('span', { className: 'sales-kpi-label' }, ['Confirmed Revenue']),
          el('span', { className: 'sales-kpi-value' }, [fmtCurrency(confirmedTotal)]),
        ]),
      ]),
      buildDirSyncBtn(container),
    ]));
  },
};

registerTemplate('sales', definition);
export default definition;

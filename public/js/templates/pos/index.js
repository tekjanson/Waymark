/* ============================================================
   pos/index.js — Point of Sale Register: touch product grid,
   live cart & tax math, cash change, receipt modal, shift sync
   ============================================================ */

import {
  el, cell, emitEdit, registerTemplate,
  delegateEvent, buildDirSyncBtn, copyToClipboard, showToast,
} from '../shared.js';
import {
  PAYMENT_METHODS,
  computeCartTotals,
  computeShiftMetrics,
  fmtCurrency,
  formatReceiptText,
  nextReceiptNumber,
  parsePosItems,
  parsePosNum,
} from './helpers.js';

/* ---------- Template Definition ---------- */

const definition = {
  name: 'Point of Sale',
  icon: '🛒',
  color: '#059669',
  priority: 24,
  itemNoun: 'Product',
  defaultHeaders: ['SKU', 'Product', 'Category', 'Price', 'Tax %', 'Stock', 'Sold', 'Payment', 'Receipt #', 'Notes'],

  detect(lower) {
    const hasSkuOrRec = lower.some(h => /^(sku|barcode|pos.?code|plu|receipt|register|till)/.test(h));
    const hasPrice = lower.some(h => /^(price|unit.?price|sell.?price)/.test(h));
    const hasPosSignal = lower.some(h => /^(sold|sales.?qty|payment|tender|receipt|register|till)/.test(h));
    return hasSkuOrRec && hasPrice && hasPosSignal;
  },

  columns(lower) {
    const cols = {
      sku: -1, product: -1, category: -1, price: -1, tax: -1,
      stock: -1, sold: -1, payment: -1, receipt: -1, notes: -1,
    };
    const used = () => Object.values(cols).filter(v => v >= 0);
    cols.sku      = lower.findIndex(h => /^(sku|barcode|pos.?code|plu)/.test(h));
    cols.product  = lower.findIndex((h, i) => !used().includes(i) && /^(product|item|name|title)/.test(h));
    cols.category = lower.findIndex((h, i) => !used().includes(i) && /^(category|dept|department|group)/.test(h));
    cols.price    = lower.findIndex((h, i) => !used().includes(i) && /^(price|unit.?price|sell.?price)/.test(h));
    cols.tax      = lower.findIndex((h, i) => !used().includes(i) && /^(tax|vat|gst)/.test(h));
    cols.stock    = lower.findIndex((h, i) => !used().includes(i) && /^(stock|qty|quantity|on.?hand|available)/.test(h));
    cols.sold     = lower.findIndex((h, i) => !used().includes(i) && /^(sold|sales.?qty)/.test(h));
    cols.payment  = lower.findIndex((h, i) => !used().includes(i) && /^(payment|tender|method)/.test(h));
    cols.receipt  = lower.findIndex((h, i) => !used().includes(i) && /^(receipt|register|till)/.test(h));
    cols.notes    = lower.findIndex((h, i) => !used().includes(i) && /^(notes?|memo|comment)/.test(h));
    return cols;
  },

  addRowFields(cols) {
    return [
      { role: 'sku',      label: 'SKU',       colIndex: cols.sku,      type: 'text',   placeholder: 'e.g. SKU-101', required: true },
      { role: 'product',  label: 'Product',   colIndex: cols.product,  type: 'text',   placeholder: 'Product name', required: true },
      { role: 'category', label: 'Category',  colIndex: cols.category, type: 'text',   placeholder: 'Beverages' },
      { role: 'price',    label: 'Price',     colIndex: cols.price,    type: 'number', placeholder: '0.00', required: true },
      { role: 'tax',      label: 'Tax %',     colIndex: cols.tax,      type: 'number', placeholder: '8' },
      { role: 'stock',    label: 'Stock',     colIndex: cols.stock,    type: 'number', placeholder: '25' },
      { role: 'sold',     label: 'Sold',      colIndex: cols.sold,     type: 'number', placeholder: '0' },
      { role: 'payment',  label: 'Payment',   colIndex: cols.payment,  type: 'select', options: PAYMENT_METHODS, defaultValue: 'Card' },
      { role: 'receipt',  label: 'Receipt #', colIndex: cols.receipt,  type: 'text',   placeholder: 'POS-1001' },
      { role: 'notes',    label: 'Notes',     colIndex: cols.notes,    type: 'text',   placeholder: 'Register notes' },
    ];
  },

  render(container, rows, cols) {
    container.innerHTML = '';

    const items = parsePosItems(rows, cols, cell);
    const cart = new Map();
    const shiftReceipts = [];
    let activeCategory = 'all';
    let searchQuery = '';
    let discountPct = 0;
    let paymentMethod = 'Cash';
    let tenderedStr = '';

    /* ---------- Shift Summary Bar ---------- */
    const summaryEl = el('div', { className: 'pos-summary' });
    container.append(summaryEl);

    /* ---------- Workspace: Catalog + Cart ---------- */
    const categories = ['all', ...Array.from(new Set(items.map(it => it.category))).sort()];
    const catBtns = categories.map(cat => el('button', {
      className: `pos-cat-btn ${cat === activeCategory ? 'pos-cat-active' : ''}`,
      'data-cat': cat,
      type: 'button',
    }, [cat === 'all' ? 'All Items' : cat]));

    const catBar = el('div', { className: 'pos-cat-bar' }, catBtns);
    const searchInput = el('input', {
      type: 'search',
      className: 'pos-search',
      placeholder: 'Search SKU or product...',
      'aria-label': 'Search POS catalog',
    });

    const gridEl = el('div', { className: 'pos-grid' });
    const catalogPane = el('div', { className: 'pos-catalog-pane' }, [
      el('div', { className: 'pos-catalog-controls' }, [catBar, searchInput]),
      gridEl,
    ]);

    const cartListEl = el('div', { className: 'pos-cart-list' });
    const discountInput = el('input', {
      type: 'number',
      min: '0',
      max: '100',
      step: '1',
      value: '0',
      className: 'pos-discount-input',
      'aria-label': 'Order discount percentage',
    });
    const totalsEl = el('div', { className: 'pos-totals' });

    const payBtns = PAYMENT_METHODS.map(m => el('button', {
      className: `pos-pay-btn ${m === paymentMethod ? 'pos-pay-active' : ''}`,
      'data-pay': m,
      type: 'button',
    }, [m]));
    const payRow = el('div', { className: 'pos-pay-row' }, payBtns);

    const tenderedInput = el('input', {
      type: 'number',
      min: '0',
      step: '0.01',
      placeholder: 'Cash tendered',
      className: 'pos-tendered-input',
      'aria-label': 'Cash tendered amount',
    });
    const changeDueEl = el('span', { className: 'pos-change-due' }, ['Change: $0.00']);
    const cashRow = el('div', { className: 'pos-cash-row' }, [tenderedInput, changeDueEl]);

    const clearBtn = el('button', { className: 'pos-clear-btn', type: 'button' }, ['Clear']);
    const checkoutBtn = el('button', { className: 'pos-checkout-btn', type: 'button' }, ['Complete Sale']);

    const cartPane = el('div', { className: 'pos-cart-pane' }, [
      el('div', { className: 'pos-cart-header' }, [
        el('span', { className: 'pos-cart-title' }, ['Current Ticket']),
        clearBtn,
      ]),
      cartListEl,
      el('div', { className: 'pos-discount-row' }, [
        el('label', { className: 'pos-discount-label' }, ['Discount %']),
        discountInput,
      ]),
      totalsEl,
      el('div', { className: 'pos-payment-section' }, [
        el('span', { className: 'pos-payment-label' }, ['Payment Method']),
        payRow,
        cashRow,
      ]),
      checkoutBtn,
    ]);

    container.append(el('div', { className: 'pos-workspace' }, [catalogPane, cartPane]));

    /* ---------- Receipt Modal ---------- */
    const receiptOverlay = el('div', { className: 'pos-receipt-overlay hidden' });
    container.append(receiptOverlay);

    function openReceiptModal(receipt) {
      receiptOverlay.innerHTML = '';
      const closeBtn = el('button', { className: 'pos-receipt-close', type: 'button' }, ['New Sale']);
      const copyBtn = el('button', { className: 'pos-receipt-copy', type: 'button' }, ['Copy Receipt']);

      closeBtn.addEventListener('click', () => {
        receiptOverlay.classList.add('hidden');
      });
      copyBtn.addEventListener('click', () => {
        copyToClipboard(formatReceiptText(receipt));
        showToast(`Copied ${receipt.receiptNum} receipt`, 'success');
      });

      const lineNodes = receipt.lines.map(line =>
        el('div', { className: 'pos-receipt-line' }, [
          el('span', {}, [`${line.qty}x ${line.product}`]),
          el('span', {}, [fmtCurrency(line.qty * line.price)]),
        ])
      );

      receiptOverlay.append(el('div', { className: 'pos-receipt-modal' }, [
        el('div', { className: 'pos-receipt-head' }, [
          el('strong', { className: 'pos-receipt-num' }, [`Receipt ${receipt.receiptNum}`]),
          el('span', { className: 'pos-receipt-meta' }, [`${receipt.paymentMethod} · ${receipt.timestamp}`]),
        ]),
        el('div', { className: 'pos-receipt-lines' }, lineNodes),
        el('div', { className: 'pos-receipt-summary' }, [
          el('div', { className: 'pos-receipt-line' }, [el('span', {}, ['Subtotal']), el('span', {}, [fmtCurrency(receipt.subtotal)])]),
          receipt.discountAmt > 0
            ? el('div', { className: 'pos-receipt-line' }, [el('span', {}, ['Discount']), el('span', {}, [`-${fmtCurrency(receipt.discountAmt)}`])])
            : null,
          el('div', { className: 'pos-receipt-line' }, [el('span', {}, ['Tax']), el('span', {}, [fmtCurrency(receipt.taxAmt)])]),
          el('div', { className: 'pos-receipt-line pos-receipt-total' }, [el('strong', {}, ['Total']), el('strong', {}, [fmtCurrency(receipt.total)])]),
          receipt.changeDue > 0
            ? el('div', { className: 'pos-receipt-line' }, [el('span', {}, ['Change Due']), el('span', {}, [fmtCurrency(receipt.changeDue)])])
            : null,
        ].filter(Boolean)),
        el('div', { className: 'pos-receipt-actions' }, [copyBtn, closeBtn]),
      ]));
      receiptOverlay.classList.remove('hidden');
    }

    /* ---------- Render Updates ---------- */

    function getCartArray() {
      return Array.from(cart.values());
    }

    function renderSummary() {
      const metrics = computeShiftMetrics(items, shiftReceipts);
      const cartTotals = computeCartTotals(getCartArray(), discountPct);
      summaryEl.innerHTML = '';
      summaryEl.append(
        el('div', { className: 'pos-kpi' }, [
          el('span', { className: 'pos-kpi-label' }, ['Catalog Items']),
          el('span', { className: 'pos-kpi-value' }, [String(metrics.catalogCount)]),
        ]),
        el('div', { className: 'pos-kpi' }, [
          el('span', { className: 'pos-kpi-label' }, ['Units Sold']),
          el('span', { className: 'pos-kpi-value' }, [String(metrics.totalUnitsSold)]),
        ]),
        el('div', { className: 'pos-kpi pos-kpi-sales' }, [
          el('span', { className: 'pos-kpi-label' }, ['Shift Sales']),
          el('span', { className: 'pos-kpi-value' }, [fmtCurrency(metrics.grossSales)]),
        ]),
        el('div', { className: 'pos-kpi pos-kpi-cart' }, [
          el('span', { className: 'pos-kpi-label' }, ['Ticket']),
          el('span', { className: 'pos-kpi-value' }, [`${cartTotals.itemCount} · ${fmtCurrency(cartTotals.total)}`]),
        ])
      );
    }

    function renderGrid() {
      gridEl.innerHTML = '';
      const q = searchQuery.toLowerCase().trim();
      const filtered = items.filter(item => {
        if (activeCategory !== 'all' && item.category !== activeCategory) return false;
        if (!q) return true;
        return item.product.toLowerCase().includes(q) || item.sku.toLowerCase().includes(q);
      });

      if (filtered.length === 0) {
        gridEl.append(el('div', { className: 'pos-empty' }, ['No products match your search.']));
        return;
      }

      for (const item of filtered) {
        const inCart = cart.get(item.rowIdx)?.qty || 0;
        const remaining = item.stock - inCart;
        const outOfStock = remaining <= 0;
        const tile = el('button', {
          className: `pos-tile ${outOfStock ? 'pos-tile-empty' : ''}`,
          type: 'button',
          'data-row-idx': String(item.rowIdx),
        }, [
          el('div', { className: 'pos-tile-top' }, [
            el('span', { className: 'pos-tile-sku' }, [item.sku]),
            el('span', { className: `pos-tile-stock ${outOfStock ? 'pos-stock-out' : ''}` }, [
              outOfStock ? 'Out' : `${remaining} left`,
            ]),
          ]),
          el('span', { className: 'pos-tile-name' }, [item.product]),
          el('div', { className: 'pos-tile-bottom' }, [
            el('span', { className: 'pos-tile-cat' }, [item.category]),
            el('span', { className: 'pos-tile-price' }, [fmtCurrency(item.price)]),
          ]),
        ]);
        if (outOfStock) tile.disabled = true;
        gridEl.append(tile);
      }
    }

    function renderCart() {
      const entries = getCartArray();
      cartListEl.innerHTML = '';

      if (entries.length === 0) {
        cartListEl.append(el('div', { className: 'pos-cart-empty' }, ['Tap a product tile to start a sale.']));
      } else {
        for (const entry of entries) {
          const { item, qty } = entry;
          cartListEl.append(el('div', { className: 'pos-cart-row', 'data-row-idx': String(item.rowIdx) }, [
            el('div', { className: 'pos-cart-info' }, [
              el('span', { className: 'pos-cart-name' }, [item.product]),
              el('span', { className: 'pos-cart-unit' }, [`${fmtCurrency(item.price)} each`]),
            ]),
            el('div', { className: 'pos-cart-controls' }, [
              el('button', { className: 'pos-qty-dec', type: 'button', 'aria-label': 'Decrease quantity' }, ['−']),
              el('span', { className: 'pos-cart-qty' }, [String(qty)]),
              el('button', { className: 'pos-qty-inc', type: 'button', 'aria-label': 'Increase quantity' }, ['+']),
              el('button', { className: 'pos-qty-rm', type: 'button', 'aria-label': 'Remove item' }, ['✕']),
            ]),
            el('span', { className: 'pos-cart-line-total' }, [fmtCurrency(item.price * qty)]),
          ]));
        }
      }

      const totals = computeCartTotals(entries, discountPct);
      totalsEl.innerHTML = '';
      totalsEl.append(
        el('div', { className: 'pos-tot-row' }, [el('span', {}, ['Subtotal']), el('span', {}, [fmtCurrency(totals.subtotal)])]),
        totals.discountAmt > 0
          ? el('div', { className: 'pos-tot-row pos-tot-disc' }, [el('span', {}, [`Discount (${discountPct}%)`]), el('span', {}, [`-${fmtCurrency(totals.discountAmt)}`])])
          : null,
        el('div', { className: 'pos-tot-row' }, [el('span', {}, ['Tax']), el('span', {}, [fmtCurrency(totals.taxAmt)])]),
        el('div', { className: 'pos-tot-row pos-tot-grand' }, [el('strong', {}, ['Total']), el('strong', { className: 'pos-grand-value' }, [fmtCurrency(totals.total)])]),
      );

      const isCash = paymentMethod === 'Cash';
      cashRow.classList.toggle('hidden', !isCash);
      const tendered = parsePosNum(tenderedStr, 0);
      const change = isCash && tendered > totals.total ? tendered - totals.total : 0;
      changeDueEl.textContent = `Change: ${fmtCurrency(change)}`;
      checkoutBtn.disabled = entries.length === 0;
      renderSummary();
    }

    renderGrid();
    renderCart();

    /* ---------- Event Wiring ---------- */

    delegateEvent(catBar, 'click', '.pos-cat-btn', (e, btn) => {
      const next = btn.dataset.cat;
      if (next === activeCategory) return;
      activeCategory = next;
      catBtns.forEach(b => b.classList.toggle('pos-cat-active', b.dataset.cat === next));
      renderGrid();
    });

    searchInput.addEventListener('input', () => {
      searchQuery = searchInput.value;
      renderGrid();
    });

    delegateEvent(gridEl, 'click', '.pos-tile', (e, tile) => {
      const idx = parseInt(tile.dataset.rowIdx, 10);
      const item = items.find(it => it.rowIdx === idx);
      if (!item) return;
      const existing = cart.get(idx);
      const curQty = existing ? existing.qty : 0;
      if (curQty >= item.stock) {
        showToast(`No more stock for ${item.product}`, 'warn');
        return;
      }
      cart.set(idx, { item, qty: curQty + 1 });
      renderGrid();
      renderCart();
    });

    delegateEvent(cartListEl, 'click', '.pos-qty-inc', (e, btn) => {
      const row = btn.closest('.pos-cart-row');
      const idx = parseInt(row.dataset.rowIdx, 10);
      const entry = cart.get(idx);
      if (!entry) return;
      if (entry.qty >= entry.item.stock) {
        showToast(`Only ${entry.item.stock} in stock`, 'warn');
        return;
      }
      entry.qty += 1;
      renderGrid();
      renderCart();
    });

    delegateEvent(cartListEl, 'click', '.pos-qty-dec', (e, btn) => {
      const row = btn.closest('.pos-cart-row');
      const idx = parseInt(row.dataset.rowIdx, 10);
      const entry = cart.get(idx);
      if (!entry) return;
      if (entry.qty <= 1) cart.delete(idx);
      else entry.qty -= 1;
      renderGrid();
      renderCart();
    });

    delegateEvent(cartListEl, 'click', '.pos-qty-rm', (e, btn) => {
      const row = btn.closest('.pos-cart-row');
      const idx = parseInt(row.dataset.rowIdx, 10);
      cart.delete(idx);
      renderGrid();
      renderCart();
    });

    discountInput.addEventListener('input', () => {
      const raw = parsePosNum(discountInput.value, 0);
      discountPct = Math.max(0, Math.min(100, raw));
      renderCart();
    });

    delegateEvent(payRow, 'click', '.pos-pay-btn', (e, btn) => {
      paymentMethod = btn.dataset.pay;
      payBtns.forEach(b => b.classList.toggle('pos-pay-active', b.dataset.pay === paymentMethod));
      renderCart();
    });

    tenderedInput.addEventListener('input', () => {
      tenderedStr = tenderedInput.value;
      renderCart();
    });

    clearBtn.addEventListener('click', () => {
      cart.clear();
      tenderedStr = '';
      tenderedInput.value = '';
      renderGrid();
      renderCart();
    });

    checkoutBtn.addEventListener('click', () => {
      const entries = getCartArray();
      if (entries.length === 0) return;

      const totals = computeCartTotals(entries, discountPct);
      const receiptNum = nextReceiptNumber(items, shiftReceipts);
      const tendered = parsePosNum(tenderedStr, 0);
      const changeDue = paymentMethod === 'Cash' && tendered > totals.total ? tendered - totals.total : 0;

      for (const { item, qty } of entries) {
        item.stock = Math.max(0, item.stock - qty);
        item.sold += qty;
        item.payment = paymentMethod;
        item.receipt = receiptNum;
        const sheetRow = item.rowIdx + 1;
        if (cols.stock >= 0) emitEdit(sheetRow, cols.stock, String(item.stock));
        if (cols.sold >= 0) emitEdit(sheetRow, cols.sold, String(item.sold));
        if (cols.payment >= 0) emitEdit(sheetRow, cols.payment, paymentMethod);
        if (cols.receipt >= 0) emitEdit(sheetRow, cols.receipt, receiptNum);
      }

      const receipt = {
        receiptNum,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        paymentMethod,
        lines: entries.map(({ item, qty }) => ({ product: item.product, qty, price: item.price })),
        subtotal: totals.subtotal,
        discountAmt: totals.discountAmt,
        taxAmt: totals.taxAmt,
        total: totals.total,
        changeDue,
      };
      shiftReceipts.push(receipt);

      cart.clear();
      discountPct = 0;
      discountInput.value = '0';
      tenderedStr = '';
      tenderedInput.value = '';
      renderGrid();
      renderCart();
      openReceiptModal(receipt);
      showToast(`Completed ${receiptNum} (${fmtCurrency(totals.total)})`, 'success');
    });
  },

  renderDirectory(container, sheets) {
    container.innerHTML = '';
    let catalogTotal = 0;
    let unitsTotal = 0;
    let salesTotal = 0;

    for (const { rows, cols } of sheets) {
      const items = parsePosItems(rows, cols, cell);
      const metrics = computeShiftMetrics(items, []);
      catalogTotal += metrics.catalogCount;
      unitsTotal += metrics.totalUnitsSold;
      salesTotal += metrics.grossSales;
    }

    container.append(el('div', { className: 'pos-directory' }, [
      el('div', { className: 'pos-dir-header' }, [
        el('span', { className: 'pos-dir-icon' }, ['🛒']),
        el('span', { className: 'pos-dir-title' }, ['POS Registers Overview']),
        el('span', { className: 'pos-dir-count' }, [`${sheets.length} register${sheets.length !== 1 ? 's' : ''}`]),
      ]),
      el('div', { className: 'pos-summary' }, [
        el('div', { className: 'pos-kpi' }, [
          el('span', { className: 'pos-kpi-label' }, ['Catalog SKUs']),
          el('span', { className: 'pos-kpi-value' }, [String(catalogTotal)]),
        ]),
        el('div', { className: 'pos-kpi' }, [
          el('span', { className: 'pos-kpi-label' }, ['Units Sold']),
          el('span', { className: 'pos-kpi-value' }, [String(unitsTotal)]),
        ]),
        el('div', { className: 'pos-kpi pos-kpi-sales' }, [
          el('span', { className: 'pos-kpi-label' }, ['Register Sales']),
          el('span', { className: 'pos-kpi-value' }, [fmtCurrency(salesTotal)]),
        ]),
      ]),
      buildDirSyncBtn(container),
    ]));
  },
};

registerTemplate('pos', definition);
export default definition;

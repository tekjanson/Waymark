/* ============================================================
   sheets.js — Google Sheets REST API wrapper (production mode)
   ============================================================ */

const BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

// Keep Google's numeric tab IDs, rather than attempting addSheet on every save.
const workbookTabs = new Map();
const pendingTabLookups = new Map();

/* ---------- Error classification ---------- */

/**
 * Build a descriptive error from a failed Sheets API response.
 * Attaches a `status` property so callers can distinguish auth
 * failures (401/403) from not-found (404) and other errors.
 * @param {string} label  human context (e.g. 'Sheets read', 'Sheets create')
 * @param {Response} res  fetch Response object
 * @returns {Error}
 */
function sheetsError(label, res) {
  let msg = `${label} ${res.status}`;
  if (res.status === 401) msg = 'Session expired — please sign in again';
  else if (res.status === 403) msg = 'Permission denied — open this sheet via the Drive picker to grant access';
  else if (res.status === 404) msg = 'Sheet not found — it may have been deleted or moved';
  else if (res.status === 429) msg = 'Rate limit reached — sign in for uninterrupted access';
  const err = new Error(msg);
  err.status = res.status;
  return err;
}

async function sheetWriteError(label, res) {
  const err = sheetsError(label, res);
  const body = await res.json().catch(() => null);
  if (body?.error?.message) {
    err.apiMessage = body.error.message;
    if (res.status === 400) err.message = `${label}: ${err.apiMessage}`;
  }
  return err;
}

/* ---------- Global throttled request queue ---------- */

// Google Sheets API quota: 60 read requests/user/minute, 60 write/user/minute.
// We allow at most MAX_CONCURRENT in-flight requests and enforce a
// minimum gap of MIN_GAP_MS between request starts to stay well
// under the quota.  All reads AND writes go through this queue.
const MAX_CONCURRENT = 3;
const MIN_GAP_MS = 1000;

let _inFlight = 0;
let _lastRequestTime = 0;
const _queue = [];        // Array of { resolve }

/**
 * Acquire a slot from the global throttle.  Returns a promise that
 * resolves once the caller is allowed to fire a request.  Call
 * `releaseSlot()` when the response is received.
 */
function acquireSlot() {
  return new Promise(resolve => {
    _queue.push({ resolve });
    _drain();
  });
}

function releaseSlot() {
  _inFlight = Math.max(0, _inFlight - 1);
  _drain();
}

function _drain() {
  while (_queue.length > 0 && _inFlight < MAX_CONCURRENT) {
    const now = Date.now();
    const wait = Math.max(0, _lastRequestTime + MIN_GAP_MS - now);
    if (wait > 0) {
      setTimeout(() => _drain(), wait);
      return;   // will re-enter after the gap elapses
    }
    const next = _queue.shift();
    _inFlight++;
    _lastRequestTime = Date.now();
    next.resolve();
  }
}

/* ---------- Rate-limit retry helper ---------- */

const MAX_RETRIES = 5;
const BASE_DELAY_MS = 2000;

/**
 * Fetch with automatic retry on 429 (rate-limit) responses.
 * Uses exponential backoff with jitter and the global throttle queue.
 * @param {string} url
 * @param {RequestInit} opts
 * @returns {Promise<Response>}
 */
async function fetchWithRetry(url, opts) {
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    await acquireSlot();
    let res;
    try {
      res = await fetch(url, opts);
    } finally {
      releaseSlot();
    }

    if (res.status !== 429) return res;

    if (attempt === MAX_RETRIES) return res; // give up, let caller handle

    // Respect Retry-After header if present, otherwise exponential backoff
    const retryAfter = res.headers.get('Retry-After');
    const delay = retryAfter
      ? parseInt(retryAfter, 10) * 1000
      : BASE_DELAY_MS * Math.pow(2, attempt) + Math.random() * 500;

    console.warn(`[sheets] 429 on attempt ${attempt + 1}, retrying in ${Math.round(delay)}ms`);
    await new Promise(r => setTimeout(r, delay));
  }
}

/**
 * Convert a sheet's rowData grid into a 2D string array.
 * @param {Array} rawSheet  one element from body.sheets[]
 * @returns {string[][]}
 */
function gridToValues(rawSheet) {
  const rowData = rawSheet?.data?.[0]?.rowData || [];
  return rowData.map(row =>
    (row.values || []).map(cell => {
      const v = cell?.userEnteredValue;
      if (!v) return '';
      return v.stringValue ?? v.numberValue?.toString() ?? v.boolValue?.toString() ?? '';
    })
  );
}

/**
 * Get spreadsheet metadata + cell values for ALL sheets (tabs).
 * Returns every tab's data in a single API call — no extra requests.
 * The top-level sheetTitle/numericSheetId/values reflect the primary tab (index 0).
 * templates may read the full tabs[] array to access any tab's data.
 * @param {string} token
 * @param {string} spreadsheetId
 * @returns {Promise<Object>}  { id, title, sheetTitle, numericSheetId, values, tabs }
 */
async function getSpreadsheet(token, spreadsheetId) {
  const res = await fetchWithRetry(
    `${BASE}/${spreadsheetId}?fields=properties.title,sheets.properties(sheetId,title,gridProperties),sheets.data.rowData.values.userEnteredValue`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!res.ok) throw sheetsError('Sheets read', res);
  const body = await res.json();

  const title = body.properties?.title || 'Untitled';
  const rawSheets = body.sheets || [];
  workbookTabs.set(spreadsheetId, rawSheets.map(sheet => sheet.properties));

  // Map every tab into { title, numericSheetId, values }
  const tabs = rawSheets.map(s => ({
    title: s.properties?.title || 'Sheet1',
    numericSheetId: s.properties?.sheetId ?? 0,
    values: gridToValues(s),
  }));

  // Primary tab (index 0) exposed at the top level for all existing consumers
  const primary = tabs[0] || { title: 'Sheet1', numericSheetId: 0, values: [] };

  return {
    id: spreadsheetId,
    title,
    sheetTitle: primary.title,
    numericSheetId: primary.numericSheetId,
    values: primary.values,
    tabs,
  };
}

/**
 * Fetch all protected ranges for a spreadsheet.
 * The existing drive.file OAuth scope (managed by auth.js / api-client.js) is
 * sufficient to call this endpoint — no service account or additional GCP scope
 * is required.
 * @param {string} token
 * @param {string} spreadsheetId
 * @returns {Promise<Array>} flat array of protectedRange objects across all sheets
 */
async function getProtectedRanges(token, spreadsheetId) {
  const res = await fetchWithRetry(
    `${BASE}/${spreadsheetId}?fields=sheets.protectedRanges`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!res.ok) throw sheetsError('Protected ranges read', res);
  const body = await res.json();
  const ranges = [];
  for (const sheet of (body.sheets || [])) {
    for (const pr of (sheet.protectedRanges || [])) {
      ranges.push(pr);
    }
  }
  return ranges;
}

/**
 * Protect a single row against edits by non-owners.
 * Routed through fetchWithRetry (respects acquireSlot throttle queue and
 * exponential backoff on 429s). If all retries are exhausted the caller
 * MUST catch the error and surface 'Row saved but not locked' via showToast.
 *
 * The drive.file scope already held by the authenticated session is sufficient
 * for addProtectedRange on files this user has opened — no extra scope needed.
 *
 * @param {string} token        OAuth access token (owner's session)
 * @param {string} spreadsheetId
 * @param {number} sheetId      numeric Google Sheets tab ID (not the spreadsheetId)
 * @param {number} rowIndex     0-based row index to protect
 * @param {string} ownerEmail   owner email — added to editors list so they keep full access
 * @returns {Promise<Object>}   batchUpdate response
 */
async function addProtectedRange(token, spreadsheetId, sheetId, rowIndex, ownerEmail, description) {
  const protectedRange = {
    range: {
      sheetId,
      startRowIndex: rowIndex,
      endRowIndex: rowIndex + 1,
    },
    description: description || 'Row locked on form submission',
    warningOnly: false,
    editors: ownerEmail ? { users: [ownerEmail] } : { users: [] },
  };
  const body = { requests: [{ addProtectedRange: { protectedRange } }] };
  const res = await fetchWithRetry(
    `${BASE}/${spreadsheetId}:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    }
  );
  if (!res.ok) throw sheetsError('Protected range add', res);
  return res.json();
}

/**
 * Get only the header row and first data row of a spreadsheet.
 * Uses a single API call with a limited range, much cheaper than getSpreadsheet.
 * Sufficient for template detection and directory-view metadata.
 * @param {string} token
 * @param {string} spreadsheetId
 * @returns {Promise<Object>}  { id, title, sheetTitle, values }
 */

/**
 * Delete a protected range by its integer ID.
 * @param {string} token
 * @param {string} spreadsheetId
 * @param {number} protectedRangeId
 * @returns {Promise<Object>}
 */
async function deleteProtectedRange(token, spreadsheetId, protectedRangeId) {
  const body = { requests: [{ deleteProtectedRange: { protectedRangeId } }] };
  const res = await fetchWithRetry(
    `${BASE}/${spreadsheetId}:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    }
  );
  if (!res.ok) throw sheetsError('Protected range delete', res);
  return res.json();
}

/**
 * Delete one or more rows from a spreadsheet.
 * Uses batchUpdate with DeleteDimensionRequest.
 * @param {string} token
 * @param {string} spreadsheetId
 * @param {number} sheetId      numeric Google Sheets tab ID
 * @param {number} startRowIndex 0-based row index (first row to delete)
 * @param {number} endRowIndex   0-based row index + 1 (exclusive)
 * @returns {Promise<Object>}   batchUpdate response
 */
async function deleteRows(token, spreadsheetId, sheetId, startRowIndex, endRowIndex) {
  const body = {
    requests: [{
      deleteDimension: {
        range: {
          sheetId,
          dimension: 'ROWS',
          startIndex: startRowIndex,
          endIndex: endRowIndex,
        },
      },
    }],
  };
  const res = await fetchWithRetry(
    `${BASE}/${spreadsheetId}:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    }
  );
  if (!res.ok) throw sheetsError('Rows delete', res);
  return res.json();
}

/**
 * Get only the header + first data row of a spreadsheet (for template detection and directory views).
 * Uses a single API call fetching minimal fields — much cheaper than getSpreadsheet.
 * Works for any tab name (does NOT hardcode 'Sheet1').
 * @param {string} token
 * @param {string} spreadsheetId
 * @returns {Promise<Object>}  { id, title, sheetTitle, values }
 */
async function getSpreadsheetSummary(token, spreadsheetId) {
  // Fetch metadata + grid data without a range filter so the first-tab title is
  // read dynamically from the response (avoids the 'Sheet1!1:2' hardcode bug).
  // Google returns all rowData for the sheet; we truncate to 2 rows after parsing.
  const res = await fetchWithRetry(
    `${BASE}/${spreadsheetId}?fields=properties.title,sheets.properties.title,sheets.data.rowData.values.userEnteredValue`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!res.ok) throw sheetsError('Sheets summary', res);
  const body = await res.json();

  const title = body.properties?.title || 'Untitled';
  const firstSheet = body.sheets?.[0];
  const sheetTitle = firstSheet?.properties?.title || 'Sheet1';
  const values = gridToValues(firstSheet).slice(0, 2);

  return { id: spreadsheetId, title, sheetTitle, values };
}

/**
 * Read a publicly shared spreadsheet using an API key (no OAuth).
 * The spreadsheet must be shared as "Anyone with the link can view"
 * in Google Sheets sharing settings.
 * @param {string} apiKey         Google Cloud API key
 * @param {string} spreadsheetId
 * @returns {Promise<Object>}  { id, title, sheetTitle, values }
 */
async function getPublicSpreadsheet(apiKey, spreadsheetId) {
  const url = `${BASE}/${encodeURIComponent(spreadsheetId)}?key=${encodeURIComponent(apiKey)}&fields=properties.title,sheets.properties.sheetId,sheets.properties.title,sheets.data.rowData.values.userEnteredValue`;
  const res = await fetchWithRetry(url, {});
  if (!res.ok) throw sheetsError('Public sheet read', res);
  const body = await res.json();

  const title = body.properties?.title || 'Untitled';
  const rawSheets = body.sheets || [];
  const tabs = rawSheets.map(s => ({
    title: s.properties?.title || 'Sheet1',
    numericSheetId: s.properties?.sheetId ?? 0,
    values: gridToValues(s),
  }));
  const primary = tabs[0] || { title: 'Sheet1', numericSheetId: 0, values: [] };

  return { id: spreadsheetId, title, sheetTitle: primary.title, values: primary.values, tabs };
}

/**
 * Read a publicly shared spreadsheet WITHOUT an API key or OAuth.
 * Uses Google's gviz CSV export endpoint, which is enabled for any sheet
 * shared as "Anyone with the link can view" and returns permissive CORS
 * headers. This is the zero-config fallback used when no server API key
 * is configured (window.__WAYMARK_API_KEY is absent).
 * @param {string} spreadsheetId
 * @returns {Promise<Object>}  { id, title, sheetTitle, values }
 */
async function getPublicSpreadsheetCsv(spreadsheetId) {
  const url = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/gviz/tq?tqx=out:csv&headers=1`;
  const res = await fetchWithRetry(url, {});
  if (!res.ok) throw sheetsError('Public sheet read', res);

  // A non-public sheet redirects to an HTML sign-in/error page instead of CSV.
  const contentType = res.headers.get('Content-Type') || '';
  if (!/text\/csv/i.test(contentType)) {
    const err = new Error('Permission denied — sheet is not publicly shared');
    err.status = 403;
    throw err;
  }

  const csv = await res.text();
  const values = parseCsv(csv);
  return { id: spreadsheetId, title: 'Shared Sheet', sheetTitle: 'Sheet1', values, tabs: [{ title: 'Sheet1', numericSheetId: 0, values }] };
}

/**
 * Parse CSV text into a 2D array of string cells.
 * Handles quoted fields, escaped quotes ("") and CRLF/LF line endings.
 * @param {string} csv
 * @returns {string[][]}
 */
function parseCsv(csv) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < csv.length; i++) {
    const ch = csv[i];
    const next = csv[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') { field += '"'; i++; }
      else if (ch === '"') { inQuotes = false; }
      else { field += ch; }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field); field = '';
    } else if (ch === '\n' || (ch === '\r' && next === '\n')) {
      if (ch === '\r') i++;
      row.push(field);
      rows.push(row);
      row = []; field = '';
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }

  return rows;
}

/**
 * Create a new spreadsheet with initial data.
 * @param {string} token
 * @param {string} title      spreadsheet title
 * @param {string[][]} rows   2D array of cell values
 * @param {string} [parentId] optional parent folder ID
 * @returns {Promise<Object>}
 */
async function createSpreadsheet(token, title, rows = [], parentId) {
  const body = {
    properties: { title },
    sheets: [{
      properties: { title: 'Sheet1' },
      data: rows.length ? [{
        startRow: 0,
        startColumn: 0,
        rowData: rows.map(row => ({
          values: row.map(cell => ({ userEnteredValue: { stringValue: String(cell) } }))
        })),
      }] : [],
    }],
  };

  const res = await fetch(BASE, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw sheetsError('Sheets create', res);
  const created = await res.json();

  // Move to parent folder if specified (requires drive.file scope)
  if (parentId) {
    const moveRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${created.spreadsheetId}?addParents=${parentId}&fields=id`,
      {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}` },
      }
    );
    if (!moveRes.ok) {
      console.warn(`[sheets] Failed to move sheet to folder (${moveRes.status}) — sheet created at Drive root`);
    }
  }

  return created;
}

/**
 * Append one or more rows to the end of a sheet.
 * Uses the Sheets API values:append endpoint.
 * @param {string}     token
 * @param {string}     spreadsheetId
 * @param {string}     sheetTitle     e.g. 'Sheet1'
 * @param {string[][]} rows           array of row arrays (each row is string[])
 * @returns {Promise<Object>}
 */
async function appendRows(token, spreadsheetId, sheetTitle, rows) {
  const range = `${sheetTitle}!A1`;
  const res = await fetchWithRetry(
    `${BASE}/${spreadsheetId}/values/${encodeURIComponent(range)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ values: rows }),
    }
  );
  if (!res.ok) throw sheetsError('Sheets append', res);
  return res.json();
}

/**
 * Update a single cell value in a spreadsheet.
 * @param {string} token
 * @param {string} spreadsheetId
 * @param {string} sheetTitle   e.g. 'Sheet1'
 * @param {number} row          0-based row index (includes header row)
 * @param {number} col          0-based column index
 * @param {string} value        new cell value
 */
async function updateCell(token, spreadsheetId, sheetTitle, row, col, value) {
  const colLetter = String.fromCharCode(65 + col);  // A-Z
  const range = `${sheetTitle}!${colLetter}${row + 1}`;
  const res = await fetchWithRetry(
    `${BASE}/${spreadsheetId}/values/${encodeURIComponent(range)}?valueInputOption=RAW`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ values: [[value]] }),
    }
  );
  if (!res.ok) throw sheetsError('Sheets update', res);
  return res.json();
}

/**
 * Update multiple cells on the same row with one Sheets API request.
 * @param {string} token
 * @param {string} spreadsheetId
 * @param {string} sheetTitle
 * @param {number} row 0-based row index including the header
 * @param {Array<[number,string]>} updates 0-based column/value pairs
 */
async function updateCells(token, spreadsheetId, sheetTitle, row, updates) {
  const columnName = (index) => {
    let n = index + 1;
    let label = '';
    while (n > 0) {
      const remainder = (n - 1) % 26;
      label = String.fromCharCode(65 + remainder) + label;
      n = Math.floor((n - 1) / 26);
    }
    return label;
  };
  const quotedTitle = `'${String(sheetTitle).replace(/'/g, "''")}'`;
  const data = updates.map(([col, value]) => ({
    range: `${quotedTitle}!${columnName(col)}${row + 1}`,
    values: [[value]],
  }));
  const res = await fetchWithRetry(
    `${BASE}/${spreadsheetId}/values:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ valueInputOption: 'RAW', data }),
    }
  );
  if (!res.ok) throw sheetsError('Sheets batch update', res);
  return res.json();
}

/**
 * Replace all sheet data: clears the sheet then writes new rows.
 * Used by re-sync to overwrite a sheet with fresh content.
 * @param {string}     token
 * @param {string}     spreadsheetId
 * @param {string}     sheetTitle   e.g. 'Sheet1'
 * @param {string[][]} rows         2D array including header row
 */
async function replaceSheetData(token, spreadsheetId, sheetTitle, rows) {
  // Clear existing data
  await fetch(
    `${BASE}/${spreadsheetId}/values/${encodeURIComponent(sheetTitle)}:clear`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    }
  );

  // Write new data starting at A1
  const range = `${sheetTitle}!A1`;
  const res = await fetch(
    `${BASE}/${spreadsheetId}/values/${encodeURIComponent(range)}?valueInputOption=RAW`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ values: rows }),
    }
  );
  if (!res.ok) throw sheetsError('Sheets replace', res);
  return res.json();
}

/**
 * Create a new tab (sheet) within a spreadsheet.
 * Returns the new tab's numeric sheetId. Callers must check whether the tab
 * exists before creating it; a 400 can also indicate an invalid request.
 * @param {string} token
 * @param {string} spreadsheetId
 * @param {string} tabTitle
 * @returns {Promise<number|null>}  numeric sheetId of the created tab, or null
 */
async function addSheetTab(token, spreadsheetId, tabTitle) {
  const body = { requests: [{ addSheet: { properties: { title: tabTitle } } }] };
  const res = await fetchWithRetry(
    `${BASE}/${spreadsheetId}:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    }
  );
  if (!res.ok) throw await sheetWriteError('Sheet tab add', res);
  const out = await res.json();
  const properties = out.replies?.[0]?.addSheet?.properties;
  if (!Number.isInteger(properties?.sheetId)) throw new Error('Google did not return the new tab ID');
  const tabs = workbookTabs.get(spreadsheetId) || [];
  workbookTabs.set(spreadsheetId, [...tabs.filter(tab => tab.sheetId !== properties.sheetId), properties]);
  return properties.sheetId;
}

async function readTabProperties(token, spreadsheetId) {
  const res = await fetchWithRetry(
    `${BASE}/${spreadsheetId}?fields=sheets.properties(sheetId,title,gridProperties)`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!res.ok) throw sheetsError('Sheet tabs read', res);
  const body = await res.json();
  const tabs = (body.sheets || []).map(sheet => sheet.properties);
  workbookTabs.set(spreadsheetId, tabs);
  return tabs;
}

function findTab(tabs, tabTitle) {
  return tabs?.find(tab => tab.title.toLowerCase() === tabTitle.toLowerCase());
}

async function ensureSheetTab(token, spreadsheetId, tabTitle) {
  const key = JSON.stringify([spreadsheetId, tabTitle.toLowerCase()]);
  if (pendingTabLookups.has(key)) return pendingTabLookups.get(key);
  const lookup = (async () => {
    const tabs = workbookTabs.get(spreadsheetId) || await readTabProperties(token, spreadsheetId);
    const existing = findTab(tabs, tabTitle);
    if (existing) return existing;
    try {
      await addSheetTab(token, spreadsheetId, tabTitle);
    } catch (err) {
      if (err.status !== 400) throw err;
      // Another collaborator may have created it since our metadata read.
      // Only recover if Google now confirms a tab with this title exists.
      const refreshed = await readTabProperties(token, spreadsheetId);
      const createdByPeer = findTab(refreshed, tabTitle);
      if (createdByPeer) return createdByPeer;
      throw err;
    }
    return findTab(workbookTabs.get(spreadsheetId), tabTitle);
  })();
  pendingTabLookups.set(key, lookup);
  try {
    return await lookup;
  } finally {
    pendingTabLookups.delete(key);
  }
}

function rawCellData(value) {
  if (value === null || value === undefined) return {};
  if (typeof value === 'boolean') return { userEnteredValue: { boolValue: value } };
  if (typeof value === 'number') return { userEnteredValue: { numberValue: value } };
  return { userEnteredValue: { stringValue: String(value) } };
}

/**
 * Write (create-or-replace) a named tab's full contents.
 * Resolves the tab once, then replaces its values atomically. Missing cells in
 * the range are cleared by updateCells, including chunks left by a larger plan.
 * This is the durable persistence primitive for template-managed metadata tabs
 * (e.g. the calorie tracker's "Profile" tab).
 * @param {string}     token
 * @param {string}     spreadsheetId
 * @param {string}     tabTitle
 * @param {string[][]} rows          2D array including header row
 */
async function writeTabData(token, spreadsheetId, tabTitle, rows) {
  let tab = await ensureSheetTab(token, spreadsheetId, tabTitle);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const rowCount = Math.max(tab.gridProperties?.rowCount || 1, rows.length);
    const columnCount = rows.reduce((max, row) => Math.max(max, row.length), tab.gridProperties?.columnCount || 1);
    const requests = [];
    if (rowCount > (tab.gridProperties?.rowCount || 0) || columnCount > (tab.gridProperties?.columnCount || 0)) {
      requests.push({ updateSheetProperties: {
        properties: { sheetId: tab.sheetId, gridProperties: { rowCount, columnCount } },
        fields: 'gridProperties.rowCount,gridProperties.columnCount',
      } });
    }
    requests.push({ updateCells: {
      range: { sheetId: tab.sheetId },
      rows: rows.map(row => ({ values: row.map(rawCellData) })),
      fields: 'userEnteredValue',
    } });
    const res = await fetchWithRetry(`${BASE}/${spreadsheetId}:batchUpdate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests }),
    });
    if (res.ok) {
      tab.gridProperties = { ...tab.gridProperties, rowCount, columnCount };
      return res.json();
    }
    const err = await sheetWriteError('Sheet tab save', res);
    if (attempt === 0 && (err.status === 400 || err.status === 404)) {
      // A tab can be deleted/recreated by another editor while the page is open.
      const refreshed = await readTabProperties(token, spreadsheetId);
      const current = findTab(refreshed, tabTitle);
      if (!current || current.sheetId !== tab.sheetId) {
        tab = current || await ensureSheetTab(token, spreadsheetId, tabTitle);
        continue;
      }
    }
    throw err;
  }
}

export {
  addProtectedRange,
  addSheetTab,
  appendRows,
  createSpreadsheet,
  deleteProtectedRange,
  deleteRows,
  getProtectedRanges,
  getPublicSpreadsheet,
  getPublicSpreadsheetCsv,
  getSpreadsheet,
  getSpreadsheetSummary,
  replaceSheetData,
  updateCell,
  updateCells,
  writeTabData,
};

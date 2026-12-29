#!/usr/bin/env node
/* ============================================================
   waymark.mjs — Waymark-focused MCP server

   Abstracts Google Sheets into Waymark template concepts so
   agents can think in "Waymark sheets / templates / entries"
   rather than raw spreadsheet IDs, ranges, and cell indices.

   Auth: Google Service Account via GOOGLE_APPLICATION_CREDENTIALS.
   ============================================================ */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  ListToolsRequestSchema,
  CallToolRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { GoogleAuth } from "google-auth-library";
import { readFileSync, existsSync, realpathSync } from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/* ---------- Template registry ---------- */

const REGISTRY = JSON.parse(
  readFileSync(path.join(__dirname, "../template-registry.json"), "utf8")
);

/** Default column headers per template key (used for sheet creation). */
const DEFAULT_HEADERS = {
  testcases:  ["Test Case", "Result", "Expected", "Actual", "Priority", "Notes"],
  checklist:  ["Item", "Status", "Category", "Due", "Notes"],
  tracker:    ["Goal", "Progress", "Target", "Started", "Notes"],
  schedule:   ["Day", "Time", "Activity", "Location"],
  inventory:  ["Item", "Quantity", "Category", "Notes"],
  contacts:   ["Name", "Phone", "Email", "Role"],
  log:        ["Timestamp", "Activity", "Duration", "Type"],
  budget:     ["Description", "Amount", "Category", "Date", "Budget"],
  kanban:     ["Task", "Description", "Stage", "Project", "Assignee", "Priority", "Due", "Label", "Note", "Reported By"],
  habit:      ["Habit", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun", "Streak"],
  grading:    ["Student", "Assignment 1", "Assignment 2", "Grade"],
  timesheet:  ["Project", "Client", "Hours", "Rate", "Billable", "Date"],
  poll:       ["Option", "Votes", "Percent", "Notes"],
  changelog:  ["Version", "Date", "Type", "What Changed"],
  crm:        ["Company", "Contact", "Deal Stage", "Value", "Notes"],
  meal:       ["Day", "Meal", "Recipe", "Calories", "Protein"],
  travel:     ["Activity", "Date", "Location", "Booking", "Cost"],
  roster:     ["Employee", "Role", "Shift", "Mon", "Tue", "Wed", "Thu", "Fri"],
  recipe:     ["Recipe", "Servings", "Prep Time", "Cook Time", "Category", "Difficulty", "Qty", "Unit", "Ingredient", "Step", "Notes", "Source"],
  flow:       ["Flow", "Step", "Type", "Next", "Condition", "Notes"],
  social:     ["Post", "Author", "Date", "Category", "Mood", "Link", "Comment", "Likes", "Image"],
  automation: ["Workflow", "Step", "Action", "Target", "Value", "Status"],
  guide:      ["Guide", "Slide", "Objective", "Instruction", "Visual", "Duration", "Status", "Parts", "Checklist", "Warning"],
  knowledge:  ["Title", "Category", "Content", "Tags", "Author", "Updated", "Status", "Source"],
  notification: ["Title", "Message", "Type", "Status", "Source", "Created"],
  iot:        ["Sensor", "Timestamp", "Reading", "Unit", "Min", "Max", "Alert"],
  okr:        ["Objective", "Key Result", "Progress", "Target", "Owner", "Quarter"],
  gantt:      ["Task", "Start Date", "End Date", "Progress", "Dependencies", "Assignee"],
  passwords:  ["Site", "Username", "Password", "URL", "Category", "Notes"],
  marketing:  ["Post", "Platform", "Status", "Topic", "Posted Date", "Likes", "Shares", "Comments", "Views", "Link", "Takeaway"],
  linker:     ["Name", "Description", "Link", "Type", "Tags", "Icon", "Relation", "Target", "Synthesis"],
  agents:     ["Name", "Model", "Provider", "Status", "Tuning", "Task", "Project", "Heartbeat", "Workboard", "Command"],
  arcade:     ["Game", "Player 1", "Player 2", "Score", "Status", "Date"],
  worker:     ["Job", "Handler", "Status", "Schedule", "Input", "Output", "LastRun", "Logs"],
  photos:     ["Photo", "Title", "Date", "Album", "Description"],
  blog:       ["Title", "Doc", "Date", "Author", "Category", "Status"],
  ledger:     ["Date", "Type", "Category", "Description", "Amount", "Reference"],
  invoice:    ["Invoice #", "Client", "Client Email", "Client Address", "Issue Date", "Due Date", "Status", "Item", "Category", "Qty", "Unit Price", "Tax %", "Discount", "Notes"],
  calorie:    ["Date", "Meal", "Item", "Qty", "Unit", "Calories", "Protein", "Carbs", "Fat", "Burned", "Target"],
  party:      ["Party", "Guest of Honor", "Date", "Theme", "Venue", "Host"],
  floorplan:  ["Type", "Label", "Layer", "X", "Y", "Width", "Height", "Length", "Notes"],
  rfi:        ["RFI Number", "Subject", "Status", "Assigned To", "Response Due", "Official Response", "Note"],
  weight:     ["Date", "Weight", "Unit", "Body Fat %", "Notes"],
  sales:      ["Order #", "Customer", "Date", "Valid Until", "Status", "Product", "Qty", "Unit Price", "Discount %", "Tax %", "Notes"],
  purchase:   ["PO #", "Vendor", "Order Date", "Expected Date", "Status", "Item", "Qty", "Received", "Unit Cost", "Notes"],
  pos:        ["SKU", "Product", "Category", "Price", "Tax %", "Stock", "Sold", "Payment", "Receipt #", "Notes"],
  hr:         ["Employee", "Department", "Job Title", "Attendance", "Request Type", "Days", "Expense", "Approval", "Manager", "Notes"],
};

const MULTI_TAB_HEADERS = {
  party: [
    { title: "Details", headers: ["Party Details", "Value", "Notes"] },
    { title: "Guests", headers: ["Guest Name", "Email / Phone", "RSVP Status", "Plus Ones", "Dietary Restrictions", "Notes"] },
    { title: "Menu", headers: ["Dish / Beverage", "Category", "Servings", "Assigned To", "Prep Status", "Recipe / Link", "Notes"] },
    { title: "Budget", headers: ["Expense Item", "Category", "Estimated", "Actual", "Paid", "Vendor / Store", "Notes"] },
    { title: "Thank You Notes", headers: ["Guest Name", "Gift Received", "Thank You Sent", "Date Sent", "Address / Email", "Notes"] },
    { title: "Decorations", headers: ["Decoration Item", "Area / Zone", "Quantity", "Status", "Source / Link", "Notes"] },
    { title: "Links", headers: ["Resource Title", "URL", "Category", "Notes"] },
    { title: "Layout", headers: ["Room Name", "Type", "Points", "Doors", "Windows", "Color", "Notes"] },
  ],
};

/* ---------- Auth ---------- */

const SHEETS_BASE = "https://sheets.googleapis.com/v4/spreadsheets";
const DRIVE_BASE  = "https://www.googleapis.com/drive/v3";
const DOCS_BASE   = "https://docs.googleapis.com/v1/documents";
const TOKEN_URL   = "https://oauth2.googleapis.com/token";

// Hard per-request timeout so a single stalled Google call can never hang the
// whole agent task (the agy CLI kills the task at 180s; a hung fetch would eat
// the entire budget). Fails fast so the model can recover or report instead.
const HTTP_TIMEOUT_MS = Number(process.env.WAYMARK_HTTP_TIMEOUT_MS) || 45000;
async function fetchWithTimeout(url, opts = {}, ms = HTTP_TIMEOUT_MS) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), ms);
  try {
    return await globalThis.fetch(url, { ...opts, signal: ac.signal });
  } finally {
    clearTimeout(timer);
  }
}

const defaultSaPath = path.join(
  os.homedir(),
  ".config",
  "gcloud",
  "waymark-service-account-key.json"
);
const credPath = process.env.GOOGLE_APPLICATION_CREDENTIALS || (existsSync(defaultSaPath) ? defaultSaPath : null);

let auth = null;
let SA_EMAIL = null;

if (credPath && existsSync(credPath)) {
  try {
    auth = new GoogleAuth({
      keyFile: credPath,
      scopes: [
        "https://www.googleapis.com/auth/spreadsheets",
        "https://www.googleapis.com/auth/drive",
        "https://www.googleapis.com/auth/documents",
      ],
    });
    SA_EMAIL = JSON.parse(readFileSync(credPath, "utf8")).client_email || null;
  } catch (err) {
    process.stderr.write(`Warning: Failed initializing service account auth: ${err.message}\n`);
  }
}

async function getSaToken() {
  if (!auth) return null;
  try {
    const client = await auth.getClient();
    const { token } = await client.getAccessToken();
    return token || null;
  } catch {
    return null;
  }
}

const _cachedUserEmails = new Map();
async function getAuthenticatedUserEmail(userToken) {
  if (!userToken) return null;
  const cacheKey = userToken.slice(-24);
  if (_cachedUserEmails.has(cacheKey)) return _cachedUserEmails.get(cacheKey);
  try {
    const res = await fetchWithTimeout(`${DRIVE_BASE}/about?fields=user`, {
      headers: { Authorization: `Bearer ${userToken}` },
    });
    if (!res.ok) return null;
    const data = await res.json();
    const email = data?.user?.emailAddress?.trim() || null;
    if (email) _cachedUserEmails.set(cacheKey, email);
    return email;
  } catch {
    return null;
  }
}

async function getToken() {
  const userToken = await getUserOAuthToken();
  if (userToken) return userToken;
  const saToken = await getSaToken();
  if (saToken) return saToken;
  throw new Error("No Google authentication configured. Provide GOOGLE_APPLICATION_CREDENTIALS or WAYMARK_OAUTH_TOKEN_PATH.");
}

/**
 * Resolve the OAuth client_id/client_secret used to refresh a token. A
 * collaborator's tunneled token carries a refresh_token (and often client_id)
 * but never the client_secret — so fall back to the agent host's own copy of
 * the shared app credentials (env, then the host's own token file). This is
 * what lets the agent durably act as a collaborator in THEIR Drive.
 * @param {Object} tokenData
 * @param {string} tokenPath
 * @returns {{ client_id?: string, client_secret?: string }}
 */
function resolveClientCreds(tokenData, tokenPath) {
  let client_id = tokenData.client_id || process.env.WAYMARK_OAUTH_CLIENT_ID || "";
  let client_secret = tokenData.client_secret || process.env.WAYMARK_OAUTH_CLIENT_SECRET || "";
  if (client_id && client_secret) return { client_id, client_secret };

  // Fall back to the host owner's token file (same OAuth app) in the same dir.
  try {
    const hostPath = path.join(path.dirname(tokenPath), "waymark-oauth-token.json");
    if (existsSync(hostPath) && realpathSync(hostPath) !== realpathSync(tokenPath)) {
      const host = JSON.parse(readFileSync(hostPath, "utf8"));
      if (!client_id && host.client_id) client_id = host.client_id;
      if (!client_secret && host.client_secret) client_secret = host.client_secret;
    }
  } catch { /* best effort */ }
  return { client_id, client_secret };
}

async function loadTokenFromPath(tokenPath) {
  let tokenData;
  try {
    const { readFileSync: read } = await import("node:fs");
    tokenData = JSON.parse(read(tokenPath, "utf8"));
  } catch {
    return null;
  }

  const expiryMs = Number(tokenData.expiry_date);
  if (!tokenData.access_token || !Number.isFinite(expiryMs) || Date.now() >= (expiryMs - 60_000)) {
    if (!tokenData.refresh_token) return null;
    const { client_id, client_secret } = resolveClientCreds(tokenData, tokenPath);
    if (!client_id || !client_secret) return null;
    const res = await fetchWithTimeout(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: tokenData.refresh_token,
        client_id,
        client_secret,
      }),
    });
    const refreshed = await res.json();
    if (refreshed.error || !refreshed.access_token) return null;
    tokenData.access_token = refreshed.access_token;
    if (refreshed.refresh_token) tokenData.refresh_token = refreshed.refresh_token;
    tokenData.expiry_date = Date.now() + ((Number(refreshed.expires_in) || 3600) * 1000);
    try {
      const { writeFileSync: write, renameSync: rename, chmodSync: chmod } = await import("node:fs");
      const tmpPath = `${tokenPath}.${process.pid}.tmp`;
      write(tmpPath, JSON.stringify(tokenData, null, 2) + "\n", { mode: 0o600 });
      if (process.platform !== "win32") {
        try { chmod(tmpPath, 0o600); } catch {}
      }
      rename(tmpPath, tokenPath);
    } catch { /* read-only mount — ignore, token still usable this session */ }
  }

  return tokenData.access_token;
}

/**
 * Get an OAuth access token for the human user (for sheet creation).
 *
 * Deterministic per-process precedence so two concurrent agy tasks (two people
 * driving the agent at once) never authenticate as each other:
 *   1. WAYMARK_ACTIVE_REQUESTER_FILE — a task-scoped pointer file written by the
 *      runner for THIS process (immune to the global file being overwritten).
 *   2. WAYMARK_OAUTH_TOKEN_PATH — an explicit per-process token path.
 *   3. waymark-active-requester.json — the legacy global pointer (fallback only).
 *   4. the owner's default token.
 * Returns null if no token file is usable — caller falls back to SA.
 */
async function getUserOAuthToken() {
  const gcloudDir = path.join(os.homedir(), ".config", "gcloud");

  // 1. Task-scoped requester pointer for THIS process.
  if (process.env.WAYMARK_ACTIVE_REQUESTER_FILE) {
    try {
      const scopedPath = process.env.WAYMARK_ACTIVE_REQUESTER_FILE;
      if (existsSync(scopedPath)) {
        const scopedMeta = JSON.parse(readFileSync(scopedPath, "utf8"));
        if (scopedMeta?.tokenPath && existsSync(scopedMeta.tokenPath)) {
          const scopedToken = await loadTokenFromPath(scopedMeta.tokenPath);
          if (scopedToken) return scopedToken;
        }
      }
    } catch {}
  }

  // 2. Explicit per-process token path.
  if (process.env.WAYMARK_OAUTH_TOKEN_PATH) {
    const token = await loadTokenFromPath(process.env.WAYMARK_OAUTH_TOKEN_PATH);
    if (token) return token;
  } else {
    // 3. Legacy global pointer (only when no per-process override exists).
    try {
      const activePath = path.join(gcloudDir, "waymark-active-requester.json");
      if (existsSync(activePath)) {
        const activeMeta = JSON.parse(readFileSync(activePath, "utf8"));
        if (
          activeMeta?.tokenPath &&
          existsSync(activeMeta.tokenPath) &&
          Date.now() - Number(activeMeta.updatedAt || 0) < 10 * 60 * 1000
        ) {
          const reqToken = await loadTokenFromPath(activeMeta.tokenPath);
          if (reqToken) return reqToken;
        }
      }
    } catch {}
  }

  // 4. Owner default.
  const defaultPath = path.join(gcloudDir, "waymark-oauth-token.json");
  return loadTokenFromPath(defaultPath);
}

/* ---------- REST helpers ---------- */

async function apiRequest(baseUrl, pathSuffix, { method = "GET", body } = {}) {
  const userToken = await getUserOAuthToken();
  const primaryToken = userToken || await getToken();
  try {
    return await apiRequestWithToken(primaryToken, baseUrl, pathSuffix, { method, body });
  } catch (err) {
    if (userToken && String(err.message || "").includes("API 403")) {
      const saToken = await getSaToken();
      if (saToken) {
        return await apiRequestWithToken(saToken, baseUrl, pathSuffix, { method, body });
      }
    }
    throw err;
  }
}

async function apiRequestWithToken(token, baseUrl, path, { method = "GET", body } = {}) {
  const opts = {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
  };
  if (body) opts.body = JSON.stringify(body);
  const res = await fetchWithTimeout(`${baseUrl}${path}`, opts);
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`API ${res.status}: ${text}`);
  }
  return res.json();
}

const sheets = (path, opts) => apiRequest(SHEETS_BASE, path, opts);
const drive  = (path, opts) => apiRequest(DRIVE_BASE, path, opts);
const driveAs = (token, path, opts) => apiRequestWithToken(token, DRIVE_BASE, path, opts);
const docsAs  = (token, path, opts) => apiRequestWithToken(token, DOCS_BASE, path, opts);

/* ---------- Template detection (Node.js, pure) ---------- */

/**
 * Detect the best Waymark template for a set of column headers.
 * Scores each template by how many detectSignals appear in the headers.
 * @param {string[]} headers
 * @returns {{ templateKey: string, templateName: string, score: number }}
 */
function detectTemplate(headers) {
  const lower = headers.map(h => h.toLowerCase().trim());
  const joined = lower.join(" ");

  let best = { templateKey: "checklist", templateName: "Checklist", score: 0 };

  for (const tmpl of REGISTRY.templates) {
    const signals = tmpl.detectSignals || [];
    let score = 0;
    for (const sig of signals) {
      const pattern = new RegExp(sig, "i");
      if (lower.some(h => pattern.test(h)) || pattern.test(joined)) {
        score++;
      }
    }
    // Reward exact column-header alignment with template columnRoles / DEFAULT_HEADERS
    const expected = new Set([
      ...(tmpl.columnRoles || []).map(r => String(r || "").toLowerCase().trim()),
      ...(DEFAULT_HEADERS[tmpl.key] || []).map(h => String(h || "").toLowerCase().trim()),
    ].filter(Boolean));
    let exactMatches = 0;
    for (const h of lower) {
      if (h && expected.has(h)) exactMatches++;
    }
    score += exactMatches * 0.5;
    // Bonus for priority (more specific templates win ties)
    const priorityBonus = (tmpl.priority || 10) / 1000;
    const total = score + priorityBonus;
    if (total > best.score) {
      best = { templateKey: tmpl.key, templateName: tmpl.name, score: total };
    }
  }

  return best;
}

/**
 * Map column headers to role names using the registry's columnRoles list.
 * Returns an object: { roleName: colIndex, ... }
 * @param {string[]} headers
 * @param {string} templateKey
 * @returns {Record<string, number>}
 */
function mapColumnRoles(headers, templateKey) {
  const tmpl = REGISTRY.templates.find(t => t.key === templateKey);
  if (!tmpl || !tmpl.columnRoles) return {};

  const lower = headers.map(h => h.toLowerCase().trim());
  const roles = {};
  const used = new Set();

  for (const role of tmpl.columnRoles) {
    const idx = lower.findIndex((h, i) => !used.has(i) && (
      h === role ||
      h.includes(role) ||
      role.includes(h) ||
      h.replace(/[^a-z]/g, "") === role.replace(/[^a-z]/g, "")
    ));
    if (idx >= 0) {
      roles[role] = idx;
      used.add(idx);
    }
  }

  // Always include raw column indices as fallback (col_0, col_1, ...)
  for (let i = 0; i < headers.length; i++) {
    if (!used.has(i)) roles[`col_${i}`] = i;
  }

  return roles;
}

/* ---------- Sheet data helpers ---------- */

function formatSheetRange(sheetTitle, a1 = "A1:ZZ") {
  if (!sheetTitle) return a1;
  const raw = String(sheetTitle);
  const quoted = /^[A-Za-z0-9_]+$/.test(raw) ? raw : `'${raw.replace(/'/g, "''")}'`;
  return a1 ? `${quoted}!${a1}` : quoted;
}

function escapeDriveQueryValue(val) {
  return String(val || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

async function getSheetValues(spreadsheetId, sheetTitle) {
  const range = sheetTitle ? formatSheetRange(sheetTitle, "A1:ZZ") : "A1:ZZ";
  const data = await sheets(`/${spreadsheetId}/values/${encodeURIComponent(range)}`);
  return data.values || [];
}

async function getFirstSheetTitle(spreadsheetId) {
  const meta = await sheets(`/${spreadsheetId}?fields=sheets.properties`);
  return meta.sheets?.[0]?.properties?.title || "Sheet1";
}

/* ---------- Tool definitions ---------- */

const TOOLS = [
  {
    name: "waymark_list_templates",
    description: "List all available Waymark template types with their name, key, icon, category, and default column headers.",
    inputSchema: {
      type: "object",
      properties: {
        category: {
          type: "string",
          description: "Filter by category (e.g. 'Project Management', 'Engineering'). Omit to list all.",
        },
      },
    },
  },
  {
    name: "waymark_detect_template",
    description: "Detect which Waymark template a sheet uses based on its column headers. Pass the header row from the sheet.",
    inputSchema: {
      type: "object",
      required: ["headers"],
      properties: {
        headers: {
          type: "array",
          items: { type: "string" },
          description: "The column header row from the sheet (first row of data).",
        },
      },
    },
  },
  {
    name: "waymark_get_sheet",
    description: "Get a Waymark sheet with template-detected structure. Returns the template type, column role mapping, and all rows as objects with named keys. This is the primary way to read a Waymark sheet.",
    inputSchema: {
      type: "object",
      required: ["spreadsheetId"],
      properties: {
        spreadsheetId: {
          type: "string",
          description: "The Google Sheets spreadsheet ID (from the URL).",
        },
        sheetTitle: {
          type: "string",
          description: "The sheet tab name (defaults to first sheet).",
        },
        maxRows: {
          type: "number",
          description: "Maximum data rows to return (default: 200). Use to avoid huge responses.",
        },
      },
    },
  },
  {
    name: "waymark_add_entry",
    description: "Add a new entry (row) to a Waymark sheet using column role names instead of cell indices. The template is auto-detected from headers. Pass entry data as { roleName: value } — e.g. { title: 'My Task', stage: 'To Do' }.",
    inputSchema: {
      type: "object",
      required: ["spreadsheetId", "entry"],
      properties: {
        spreadsheetId: {
          type: "string",
          description: "The spreadsheet ID.",
        },
        sheetTitle: {
          type: "string",
          description: "Sheet tab name (defaults to first sheet).",
        },
        entry: {
          type: "object",
          description: "Key-value pairs of column role names to values. Use waymark_get_sheet first to learn the available column roles.",
        },
      },
    },
  },
  {
    name: "waymark_update_entry",
    description: "Update specific columns of an existing row in a Waymark sheet using column role names. Pass the 1-based row index and a { roleName: newValue } map.",
    inputSchema: {
      type: "object",
      required: ["spreadsheetId", "rowIndex", "updates"],
      properties: {
        spreadsheetId: {
          type: "string",
          description: "The spreadsheet ID.",
        },
        sheetTitle: {
          type: "string",
          description: "Sheet tab name (defaults to first sheet).",
        },
        rowIndex: {
          type: "number",
          description: "The 1-based data row to update (1 = first data row, after headers). Use waymark_get_sheet to find row indices.",
        },
        updates: {
          type: "object",
          description: "Column role names mapped to new values. Only the specified columns are changed.",
        },
      },
    },
  },
  {
    name: "waymark_create_sheet",
    description: "Create a new Google Sheet pre-configured with the correct column headers for a Waymark template. The sheet is created under the user's Google account and automatically shared with the Waymark service account. Returns the new spreadsheetId and a Waymark viewer URL.",
    inputSchema: {
      type: "object",
      required: ["templateKey", "title"],
      properties: {
        templateKey: {
          type: "string",
          description: "The template key (e.g. 'kanban', 'checklist', 'budget'). Use waymark_list_templates to see all keys.",
        },
        title: {
          type: "string",
          description: "Title for the new spreadsheet.",
        },
        parentFolderId: {
          type: "string",
          description: "Google Drive folder ID to place the file in (optional). Defaults to the configured Waymark folder.",
        },
        shareWith: {
          type: "array",
          items: { type: "string" },
          description: "Additional email addresses to share the sheet with as editors (optional).",
        },
        seedRows: {
          type: "array",
          items: {
            type: "object",
            description: "Initial data rows as { roleName: value } entries.",
          },
          description: "Optional initial data rows to pre-populate the sheet.",
        },
      },
    },
  },
  {
    name: "waymark_share_sheet",
    description: "Share an existing Google Sheet with one or more users (or with anyone who has the link). The Waymark service account must be the owner or have edit access to the file.",
    inputSchema: {
      type: "object",
      required: ["spreadsheetId"],
      properties: {
        spreadsheetId: {
          type: "string",
          description: "The spreadsheet ID to share.",
        },
        shareWith: {
          type: "array",
          items: { type: "string" },
          description: "Email addresses to grant writer (editor) access to.",
        },
        shareWithAnyone: {
          type: "boolean",
          description: "If true, grant anyone-with-the-link writer access. Default: false.",
        },
        role: {
          type: "string",
          enum: ["writer", "reader", "commenter"],
          description: "Permission role for all shareWith addresses. Default: writer.",
        },
      },
    },
  },
  {
    name: "waymark_create_doc",
    description: "Create a new Google Doc for blog post content (or any long-form writing). Returns the documentId and editing URL. Use this when adding a post that needs a full document for its body — store the returned URL in the blog sheet's 'doc' column.",
    inputSchema: {
      type: "object",
      required: ["title"],
      properties: {
        title: {
          type: "string",
          description: "Title for the new Google Doc.",
        },
        body: {
          type: "string",
          description: "Initial text content to insert into the document (optional). Plain text; newlines are preserved.",
        },
        parentFolderId: {
          type: "string",
          description: "Google Drive folder ID to place the file in (optional). Defaults to the configured Waymark folder.",
        },
        shareWith: {
          type: "array",
          items: { type: "string" },
          description: "Email addresses to share the doc with as editors (optional).",
        },
      },
    },
  },
  {
    name: "waymark_search_entries",
    description: "Search entries in a Waymark sheet by text across all columns. Returns matching rows with their row indices and role-mapped data.",
    inputSchema: {
      type: "object",
      required: ["spreadsheetId", "query"],
      properties: {
        spreadsheetId: {
          type: "string",
          description: "The spreadsheet ID.",
        },
        sheetTitle: {
          type: "string",
          description: "Sheet tab name (defaults to first sheet).",
        },
        query: {
          type: "string",
          description: "Text to search for (case-insensitive, matches any column).",
        },
        column: {
          type: "string",
          description: "Restrict search to a specific column role name (optional).",
        },
      },
    },
  },
  {
    name: "waymark_list_files",
    description: "List or search files in Google Drive (Waymarks, Google Sheets, Google Docs, or folders). Filter by keyword matching file title, file type, or parent folder.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Search keyword matching file title (e.g. 'Kanban', 'Recipe', 'Budget').",
        },
        type: {
          type: "string",
          enum: ["all", "spreadsheet", "document", "folder"],
          description: "Filter by file type: 'all', 'spreadsheet', 'document', or 'folder'. Default: 'all'.",
        },
        parentFolderId: {
          type: "string",
          description: "Google Drive folder ID to search within. Defaults to the configured Waymark parent folder.",
        },
        pageSize: {
          type: "number",
          description: "Maximum number of files to return (default: 25, max: 100).",
        },
      },
    },
  },
  {
    name: "waymark_get_doc",
    description: "Read the plain text content, title, and structure of a Google Doc by documentId.",
    inputSchema: {
      type: "object",
      required: ["documentId"],
      properties: {
        documentId: {
          type: "string",
          description: "The Google Docs document ID (from URL or waymark_list_files).",
        },
      },
    },
  },
  {
    name: "waymark_append_doc",
    description: "Append text content to an existing Google Doc by documentId.",
    inputSchema: {
      type: "object",
      required: ["documentId", "text"],
      properties: {
        documentId: {
          type: "string",
          description: "The Google Docs document ID.",
        },
        text: {
          type: "string",
          description: "Text content to append to the document.",
        },
      },
    },
  },
  {
    name: "waymark_link_entries",
    description: "Record a relational link between two Waymarks to build a cross-sheet knowledge graph (e.g. a Travel itinerary 'funded by' a Budget, a Meal plan 'uses' a Recipe). Links are stored in a shared 'Waymark Knowledge Graph' sheet in the user's Drive. Use this to capture how data across Waymarks relates so the graph can drive smarter, context-aware actions.",
    inputSchema: {
      type: "object",
      required: ["fromSheetId", "toSheetId", "relation"],
      properties: {
        fromSheetId: { type: "string", description: "Source Waymark spreadsheet ID." },
        fromTitle: { type: "string", description: "Human-readable title of the source Waymark (optional but recommended)." },
        relation: { type: "string", description: "The relationship verb/phrase, e.g. 'funded by', 'uses', 'blocks', 'depends on', 'related to'." },
        toSheetId: { type: "string", description: "Target Waymark spreadsheet ID." },
        toTitle: { type: "string", description: "Human-readable title of the target Waymark (optional but recommended)." },
        note: { type: "string", description: "Optional note describing the link." },
      },
    },
  },
  {
    name: "waymark_get_links",
    description: "Read the Waymark knowledge graph — the relational links between Waymarks. Optionally filter to links touching a specific sheetId or a specific relation. Returns the links plus a neighbor adjacency map for building synthetic understanding of how the user's data connects.",
    inputSchema: {
      type: "object",
      properties: {
        sheetId: { type: "string", description: "Only return links where this spreadsheet ID is the source or target." },
        relation: { type: "string", description: "Only return links with this relation (case-insensitive)." },
      },
    },
  },
];

/* ---------- Tool implementations ---------- */

async function handleWaymarkListTemplates({ category } = {}) {
  let templates = REGISTRY.templates.map(t => ({
    key: t.key,
    name: t.name,
    icon: t.icon,
    category: t.category || "General",
    columnRoles: t.columnRoles || [],
    defaultHeaders: DEFAULT_HEADERS[t.key] || [],
    interactionType: t.interactionType || null,
    interactionStates: t.interactionStates || null,
  }));

  if (category) {
    templates = templates.filter(t =>
      t.category.toLowerCase().includes(category.toLowerCase())
    );
  }

  return { templates, total: templates.length };
}

async function handleWaymarkDetectTemplate({ headers }) {
  if (!Array.isArray(headers) || headers.length === 0) {
    throw new Error("headers must be a non-empty array");
  }
  const result = detectTemplate(headers);
  const tmpl = REGISTRY.templates.find(t => t.key === result.templateKey);
  return {
    templateKey: result.templateKey,
    templateName: result.templateName,
    confidence: result.score > 2 ? "high" : result.score > 0 ? "medium" : "low",
    columnRoles: tmpl?.columnRoles || [],
    defaultHeaders: DEFAULT_HEADERS[result.templateKey] || [],
  };
}

async function handleWaymarkGetSheet({ spreadsheetId, sheetTitle, maxRows = 200 }) {
  const title = sheetTitle || await getFirstSheetTitle(spreadsheetId);
  const values = await getSheetValues(spreadsheetId, title);
  if (values.length === 0) {
    return { templateKey: null, headers: [], rows: [], totalRows: 0, sheetTitle: title };
  }

  const headers = values[0];
  const detection = detectTemplate(headers);
  const columnRoles = mapColumnRoles(headers, detection.templateKey);

  // Build reverse map: colIndex → roleName
  const indexToRole = {};
  for (const [role, idx] of Object.entries(columnRoles)) {
    if (!indexToRole[idx]) indexToRole[idx] = role; // first role wins
  }

  const dataRows = values.slice(1, 1 + maxRows);
  const rows = dataRows.map((row, i) => {
    const entry = { _rowIndex: i + 1 };
    for (let c = 0; c < headers.length; c++) {
      const role = indexToRole[c] || `col_${c}`;
      entry[role] = row[c] || "";
    }
    return entry;
  });

  return {
    spreadsheetId,
    sheetTitle: title,
    templateKey: detection.templateKey,
    templateName: detection.templateName,
    headers,
    columnRoles,
    rows,
    totalRows: dataRows.length,
    truncated: values.length - 1 > maxRows,
  };
}

async function handleWaymarkAddEntry({ spreadsheetId, sheetTitle, entry }) {
  const title = sheetTitle || await getFirstSheetTitle(spreadsheetId);
  const values = await getSheetValues(spreadsheetId, title);
  if (values.length === 0) throw new Error("Sheet has no header row");

  const headers = values[0];
  const detection = detectTemplate(headers);
  const columnRoles = mapColumnRoles(headers, detection.templateKey);

  // Build a row array aligned to headers
  const row = new Array(headers.length).fill("");
  for (const [role, val] of Object.entries(entry)) {
    const colIdx = columnRoles[role];
    if (colIdx !== undefined && colIdx >= 0) {
      row[colIdx] = String(val);
    }
  }

  const range = formatSheetRange(title, "A1");
  await sheets(`/${spreadsheetId}/values/${encodeURIComponent(range)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, {
    method: "POST",
    body: { values: [row] },
  });

  return {
    success: true,
    appendedRow: row,
    columnRoles,
    templateKey: detection.templateKey,
  };
}

async function handleWaymarkUpdateEntry({ spreadsheetId, sheetTitle, rowIndex, updates }) {
  const parsedRowIndex = Number(rowIndex);
  if (!Number.isInteger(parsedRowIndex) || parsedRowIndex < 1) {
    throw new Error(
      `Invalid rowIndex (${rowIndex}). rowIndex must be a 1-based integer (>= 1) matching _rowIndex from waymark_get_sheet or waymark_search_entries (row 1 is the first data row; header row cannot be overwritten).`
    );
  }
  const title = sheetTitle || await getFirstSheetTitle(spreadsheetId);
  const values = await getSheetValues(spreadsheetId, title);
  if (values.length === 0) throw new Error("Sheet has no header row");

  const headers = values[0];
  const detection = detectTemplate(headers);
  const columnRoles = mapColumnRoles(headers, detection.templateKey);

  // Rows in the sheet are 1-indexed, header is row 1, first data row is row 2
  // rowIndex is 1-based data row, so sheet row = parsedRowIndex + 1
  const sheetRow = parsedRowIndex + 1;

  const results = [];
  for (const [role, val] of Object.entries(updates)) {
    const colIdx = columnRoles[role];
    if (colIdx === undefined || colIdx < 0) continue;

    // Convert col index to A1 column letter
    const colLetter = colIndexToLetter(colIdx);
    const cellRange = formatSheetRange(title, `${colLetter}${sheetRow}`);

    await sheets(`/${spreadsheetId}/values/${encodeURIComponent(cellRange)}?valueInputOption=USER_ENTERED`, {
      method: "PUT",
      body: { range: cellRange, majorDimension: "ROWS", values: [[String(val)]] },
    });
    results.push({ role, colIdx, cellRange, value: val });
  }

  return { success: true, updated: results, rowIndex: parsedRowIndex };
}

function mergeAutoShareEmails(shareWith = []) {
  const envRaw = [
    process.env.WAYMARK_AUTO_SHARE_EMAILS || "",
    process.env.WAYSIDE_ALLOWED_USERS || "",
  ].join(",");
  const combined = [
    ...(Array.isArray(shareWith) ? shareWith : []),
    ...envRaw.split(","),
  ]
    .map(e => String(e || "").trim().toLowerCase())
    .filter(e => e && e.includes("@") && !e.endsWith(".internal") && !e.endsWith(".local"));
  return [...new Set(combined)];
}

async function handleWaymarkCreateSheet({ templateKey, title, parentFolderId, shareWith = [], seedRows = [] }) {
  shareWith = mergeAutoShareEmails(shareWith);
  // Fall back to the env-configured default folder so sheets land in the shared Waymark Drive folder
  const effectiveFolderId = parentFolderId || process.env.WAYMARK_PARENT_FOLDER_ID || null;

  // Prefer user OAuth for sheet creation so files count against the user's Drive quota, not the SA's.
  // Fall back to SA token if the OAuth token file is missing.
  const userToken = await getUserOAuthToken();
  const createToken = userToken || await getToken();
  const createdWithOAuth = !!userToken;
  const headers = DEFAULT_HEADERS[templateKey];
  if (!headers) throw new Error(`Unknown template key: ${templateKey}. Use waymark_list_templates to see valid keys.`);

  const detection = detectTemplate(headers); // Verify we'd detect the right template
  const columnRoles = mapColumnRoles(headers, templateKey);

  // Build initial rows: header + any seed rows
  const rows = [headers];
  for (const entry of seedRows) {
    const row = new Array(headers.length).fill("");
    for (const [role, val] of Object.entries(entry)) {
      const colIdx = columnRoles[role];
      if (colIdx !== undefined && colIdx >= 0) row[colIdx] = String(val);
    }
    rows.push(row);
  }

  // Create the spreadsheet (with multi-tab support for templates like 'party')
  const multiTabs = MULTI_TAB_HEADERS[templateKey];
  const sheetDefs = multiTabs
    ? multiTabs.map((tab, idx) => {
        const tabRows = idx === 0 ? rows : [tab.headers];
        return {
          properties: { title: tab.title },
          data: [{
            startRow: 0,
            startColumn: 0,
            rowData: tabRows.map(row => ({
              values: row.map(cell => ({ userEnteredValue: { stringValue: cell } })),
            })),
          }],
        };
      })
    : [{
        properties: { title: "Sheet1" },
        data: [{
          startRow: 0,
          startColumn: 0,
          rowData: rows.map(row => ({
            values: row.map(cell => ({ userEnteredValue: { stringValue: cell } })),
          })),
        }],
      }];

  const body = {
    properties: { title },
    sheets: sheetDefs,
  };

  // Use whichever token we resolved (user OAuth preferred, SA fallback)
  const created = await (async () => {
    const token = createToken;
    const res = await fetchWithTimeout(SHEETS_BASE, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Sheets create ${res.status}: ${await res.text()}`);
    return res.json();
  })();
  const spreadsheetId = created.spreadsheetId;

  // All Drive mutations on the new file must use the token of the owner (createToken).
  // If created via SA token, that IS the SA — drive() works as before.
  // If created via user OAuth, the user owns the file; must use createToken for Drive calls.

  // Move to folder
  if (effectiveFolderId && spreadsheetId) {
    try {
      await driveAs(createToken, `/files/${spreadsheetId}?addParents=${effectiveFolderId}&fields=id`, { method: "PATCH", body: {} });
    } catch { /* non-fatal */ }
  }

  // Always share with the service account so it can read/write the new sheet
  const saShared = [];
  if (createdWithOAuth && SA_EMAIL) {
    try {
      await driveAs(createToken, `/files/${spreadsheetId}/permissions`, {
        method: "POST",
        body: { type: "user", role: "writer", emailAddress: SA_EMAIL },
      });
      saShared.push(SA_EMAIL);
    } catch (err) {
      saShared.push(`${SA_EMAIL} (failed: ${err.message})`);
    }
  }

  // Share with specific users requested by the caller
  const sharedWith = [];
  for (const email of shareWith) {
    try {
      await driveAs(createToken, `/files/${spreadsheetId}/permissions`, {
        method: "POST",
        body: { type: "user", role: "writer", emailAddress: email },
      });
      sharedWith.push(email);
    } catch (err) {
      sharedWith.push(`${email} (failed: ${err.message})`);
    }
  }

  // Share with anyone-with-the-link
  return {
    spreadsheetId,
    title,
    templateKey,
    templateName: REGISTRY.templates.find(t => t.key === templateKey)?.name || templateKey,
    waymarkUrl: `https://swiftirons.com/waymark/#/sheet/${spreadsheetId}`,
    sheetsUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    headers,
    columnRoles,
    rowsCreated: rows.length,
    sharedWith,
    serviceAccountShared: saShared,
    createdWithOAuth,
  };
}

async function handleWaymarkCreateDoc({ title, body, parentFolderId, shareWith = [] }) {
  if (!title) throw new Error("title is required.");
  shareWith = mergeAutoShareEmails(shareWith);

  const effectiveFolderId = parentFolderId || process.env.WAYMARK_PARENT_FOLDER_ID || null;

  const userToken = await getUserOAuthToken();
  let createToken = userToken || await getToken();
  let createdWithOAuth = !!userToken;

  // Create the Google Doc (with automatic SA fallback if an older user OAuth token lacks the documents scope)
  let res = await fetchWithTimeout(DOCS_BASE, {
    method: "POST",
    headers: { Authorization: `Bearer ${createToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ title }),
  });
  if (!res.ok && res.status === 403 && createdWithOAuth) {
    const saToken = await getSaToken();
    if (saToken) {
      const retryRes = await fetchWithTimeout(DOCS_BASE, {
        method: "POST",
        headers: { Authorization: `Bearer ${saToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ title }),
      });
      if (retryRes.ok) {
        res = retryRes;
        createToken = saToken;
        createdWithOAuth = false;
        const userEmail = await getAuthenticatedUserEmail(userToken);
        if (userEmail && !shareWith.includes(userEmail)) {
          shareWith = [userEmail, ...shareWith];
        }
      }
    }
  }
  if (!res.ok) {
    const errText = await res.text();
    const hint = res.status === 403 && errText.includes("ACCESS_TOKEN_SCOPE_INSUFFICIENT")
      ? " (Hint: run 'node scripts/setup-headless-auth.mjs' to grant the Google Docs OAuth scope)"
      : "";
    throw new Error(`Docs create ${res.status}: ${errText}${hint}`);
  }
  const created = await res.json();
  const documentId = created.documentId;

  // Insert initial body text if provided
  if (body) {
    try {
      const insertRes = await fetchWithTimeout(`${DOCS_BASE}/${documentId}:batchUpdate`, {
        method: "POST",
        headers: { Authorization: `Bearer ${createToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          requests: [{ insertText: { location: { index: 1 }, text: body } }],
        }),
      });
      if (!insertRes.ok) {
        const errText = await insertRes.text();
        process.stderr.write(`Docs batchUpdate warning: ${errText}\n`);
      }
    } catch { /* non-fatal — doc was still created */ }
  }

  // Move to Drive folder
  if (effectiveFolderId) {
    try {
      await driveAs(createToken, `/files/${documentId}?addParents=${effectiveFolderId}&fields=id`, { method: "PATCH", body: {} });
    } catch { /* non-fatal */ }
  }

  // Share with the service account so it can read/write the doc
  const saShared = [];
  if (createdWithOAuth && SA_EMAIL) {
    try {
      await driveAs(createToken, `/files/${documentId}/permissions`, {
        method: "POST",
        body: { type: "user", role: "writer", emailAddress: SA_EMAIL },
      });
      saShared.push(SA_EMAIL);
    } catch (err) {
      saShared.push(`${SA_EMAIL} (failed: ${err.message})`);
    }
  }

  // Share with additional users
  const sharedWith = [];
  for (const email of shareWith) {
    try {
      await driveAs(createToken, `/files/${documentId}/permissions`, {
        method: "POST",
        body: { type: "user", role: "writer", emailAddress: email },
      });
      sharedWith.push(email);
    } catch (err) {
      sharedWith.push(`${email} (failed: ${err.message})`);
    }
  }

  return {
    documentId,
    title,
    docsUrl: `https://docs.google.com/document/d/${documentId}/edit`,
    sharedWith,
    serviceAccountShared: saShared,
    createdWithOAuth,
  };
}

async function handleWaymarkShareSheet({ spreadsheetId, shareWith = [], shareWithAnyone = false, role = "writer" }) {
  if (!spreadsheetId) throw new Error("spreadsheetId is required.");
  if (!shareWith.length && !shareWithAnyone) throw new Error("Provide at least one of shareWith or shareWithAnyone:true.");

  const userToken = await getUserOAuthToken();
  const token = userToken || await getToken();

  const sharedWith = [];
  for (const email of shareWith) {
    try {
      await driveAs(token, `/files/${spreadsheetId}/permissions`, {
        method: "POST",
        body: { type: "user", role, emailAddress: email },
      });
      sharedWith.push({ email, status: "ok", role });
    } catch (err) {
      sharedWith.push({ email, status: "failed", error: err.message });
    }
  }

  let sharedPublicly = false;
  if (shareWithAnyone) {
    try {
      await driveAs(token, `/files/${spreadsheetId}/permissions`, {
        method: "POST",
        body: { type: "anyone", role: "writer" },
      });
      sharedPublicly = true;
    } catch (err) {
      sharedPublicly = false;
      sharedWith.push({ email: "anyone", status: "failed", error: err.message });
    }
  }

  return {
    spreadsheetId,
    sheetsUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    waymarkUrl: `https://swiftirons.com/waymark/#/sheet/${spreadsheetId}`,
    sharedWith,
    sharedPublicly,
  };
}

async function handleWaymarkListFiles({ query, type = "all", parentFolderId, pageSize, maxResults, includeSystemFiles = false } = {}) {
  // Only restrict by folder when parentFolderId is explicitly provided so sheets in subfolders or root Drive are never hidden
  const effectiveFolderId = (typeof parentFolderId === "string" && parentFolderId.trim())
    ? parentFolderId.trim()
    : null;

  const normalizedType = type === "sheets" ? "spreadsheet" : (type === "docs" ? "document" : type);
  const clauses = ["trashed = false"];

  if (normalizedType === "spreadsheet") {
    clauses.push("mimeType = 'application/vnd.google-apps.spreadsheet'");
  } else if (normalizedType === "document") {
    clauses.push("mimeType = 'application/vnd.google-apps.document'");
  } else if (normalizedType === "folder") {
    clauses.push("mimeType = 'application/vnd.google-apps.folder'");
  }

  if (effectiveFolderId) {
    clauses.push(`'${escapeDriveQueryValue(effectiveFolderId)}' in parents`);
  }

  if (query) {
    clauses.push(`name contains '${escapeDriveQueryValue(query)}'`);
  }

  const q = encodeURIComponent(clauses.join(" and "));
  const userToken = await getUserOAuthToken();
  const token = userToken || await getToken();
  const fields = encodeURIComponent("files(id, name, mimeType, modifiedTime, createdTime, size, webViewLink, parents)");
  const requestedLimit = Number(pageSize ?? maxResults ?? 25) || 25;
  const limit = Math.min(Math.max(requestedLimit, 1), 100);
  const allowDotfiles = includeSystemFiles || (typeof query === "string" && query.trim().startsWith(".waymark"));
  const fetchLimit = allowDotfiles ? limit : Math.min(limit + 15, 100);

  const res = await apiRequestWithToken(
    token,
    DRIVE_BASE,
    `/files?q=${q}&pageSize=${fetchLimit}&fields=${fields}&orderBy=modifiedTime desc`
  );

  const rawFiles = allowDotfiles
    ? (res.files || [])
    : (res.files || []).filter(f => !String(f.name || "").startsWith(".waymark-"));

  const files = rawFiles.slice(0, limit).map(f => ({
    id: f.id,
    name: f.name,
    mimeType: f.mimeType,
    type: f.mimeType === "application/vnd.google-apps.spreadsheet"
      ? "spreadsheet"
      : f.mimeType === "application/vnd.google-apps.document"
      ? "document"
      : f.mimeType === "application/vnd.google-apps.folder"
      ? "folder"
      : "file",
    modifiedTime: f.modifiedTime,
    createdTime: f.createdTime,
    webViewLink: f.webViewLink,
    waymarkUrl: f.mimeType === "application/vnd.google-apps.spreadsheet"
      ? `https://swiftirons.com/waymark/#/sheet/${f.id}`
      : null,
    parents: f.parents || [],
  }));

  return { files, count: files.length, total: files.length };
}

async function docsRequestWithFallback(pathSuffix, opts = {}) {
  const userToken = await getUserOAuthToken();
  const primaryToken = userToken || await getToken();
  try {
    return await apiRequestWithToken(primaryToken, DOCS_BASE, pathSuffix, opts);
  } catch (err) {
    if (userToken && String(err.message || "").includes("API 403")) {
      const saToken = await getSaToken();
      if (saToken) {
        return await apiRequestWithToken(saToken, DOCS_BASE, pathSuffix, opts);
      }
    }
    throw err;
  }
}

async function handleWaymarkGetDoc({ documentId }) {
  if (!documentId) throw new Error("documentId is required.");
  const doc = await docsRequestWithFallback(`/${documentId}`);

  let plainText = "";
  if (doc.body && Array.isArray(doc.body.content)) {
    for (const element of doc.body.content) {
      if (element.paragraph && Array.isArray(element.paragraph.elements)) {
        for (const el of element.paragraph.elements) {
          if (el.textRun && el.textRun.content) {
            plainText += el.textRun.content;
          }
        }
      } else if (element.table && Array.isArray(element.table.tableRows)) {
        for (const row of element.table.tableRows) {
          for (const cell of (row.tableCells || [])) {
            for (const cellEl of (cell.content || [])) {
              if (cellEl.paragraph && Array.isArray(cellEl.paragraph.elements)) {
                for (const el of cellEl.paragraph.elements) {
                  if (el.textRun && el.textRun.content) {
                    plainText += el.textRun.content;
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  const words = plainText.trim().split(/\s+/).filter(Boolean).length;
  return {
    documentId,
    title: doc.title,
    revisionId: doc.revisionId,
    wordCount: words,
    characterCount: plainText.length,
    text: plainText,
    docsUrl: `https://docs.google.com/document/d/${documentId}/edit`,
  };
}

async function handleWaymarkAppendDoc({ documentId, text }) {
  if (!documentId) throw new Error("documentId is required.");
  if (text === undefined || text === null) throw new Error("text is required.");

  const doc = await docsRequestWithFallback(`/${documentId}`);

  let endIndex = 1;
  if (doc.body && Array.isArray(doc.body.content) && doc.body.content.length > 0) {
    const lastElement = doc.body.content[doc.body.content.length - 1];
    endIndex = Math.max(1, (lastElement.endIndex || 1) - 1);
  }

  const textToInsert = (endIndex > 1 ? "\n" : "") + String(text);

  await docsRequestWithFallback(`/${documentId}:batchUpdate`, {
    method: "POST",
    body: {
      requests: [
        {
          insertText: {
            location: { index: endIndex },
            text: textToInsert,
          },
        },
      ],
    },
  });

  return {
    success: true,
    documentId,
    appendedLength: textToInsert.length,
    docsUrl: `https://docs.google.com/document/d/${documentId}/edit`,
  };
}

async function handleWaymarkSearchEntries({ spreadsheetId, sheetTitle, query, column, role }) {
  const targetColumn = column || role;
  const title = sheetTitle || await getFirstSheetTitle(spreadsheetId);
  const values = await getSheetValues(spreadsheetId, title);
  if (values.length === 0) return { matches: [], totalRows: 0 };

  const headers = values[0];
  const detection = detectTemplate(headers);
  const columnRoles = mapColumnRoles(headers, detection.templateKey);
  const indexToRole = {};
  for (const [rName, idx] of Object.entries(columnRoles)) {
    if (!indexToRole[idx]) indexToRole[idx] = rName;
  }

  // If column role specified, find its index
  let searchColIdx = -1;
  if (targetColumn) {
    searchColIdx = columnRoles[targetColumn] ?? -1;
    if (searchColIdx < 0) throw new Error(`Column role '${targetColumn}' not found. Available roles: ${Object.keys(columnRoles).join(", ")}`);
  }

  const lQuery = query.toLowerCase();
  const matches = [];

  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    const searchIn = searchColIdx >= 0
      ? [(row[searchColIdx] || "")]
      : row;

    if (searchIn.some(v => (v || "").toLowerCase().includes(lQuery))) {
      const entry = { _rowIndex: r };
      for (let c = 0; c < headers.length; c++) {
        const role = indexToRole[c] || `col_${c}`;
        entry[role] = row[c] || "";
      }
      matches.push(entry);
    }
  }

  return {
    spreadsheetId,
    sheetTitle: title,
    templateKey: detection.templateKey,
    query,
    matches,
    totalMatches: matches.length,
    totalRows: values.length - 1,
  };
}

/* ---------- Knowledge graph (relational links across Waymarks) ---------- */

const GRAPH_SHEET_NAME = "Waymark Knowledge Graph";
const GRAPH_TAB = "Links";
const GRAPH_HEADERS = ["From_ID", "From_Title", "Relation", "To_ID", "To_Title", "Note", "Created"];

/** Find the user's knowledge-graph spreadsheet by name, or null. */
async function findGraphSheetId() {
  const q = `name='${GRAPH_SHEET_NAME}' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`;
  const res = await drive(`/files?q=${encodeURIComponent(q)}&fields=files(id,name,createdTime)&pageSize=5&orderBy=createdTime`);
  return res?.files?.[0]?.id || null;
}

/** Find-or-create the knowledge-graph spreadsheet (a Links tab with headers). */
async function ensureGraphSheet() {
  const existing = await findGraphSheetId();
  if (existing) return existing;

  const created = await sheets("", {
    method: "POST",
    body: {
      properties: { title: GRAPH_SHEET_NAME },
      sheets: [{
        properties: { title: GRAPH_TAB },
        data: [{
          startRow: 0,
          startColumn: 0,
          rowData: [{ values: GRAPH_HEADERS.map(h => ({ userEnteredValue: { stringValue: h } })) }],
        }],
      }],
    },
  });
  const graphId = created.spreadsheetId;

  const folder = process.env.WAYMARK_PARENT_FOLDER_ID;
  if (folder && graphId) {
    try { await drive(`/files/${graphId}?addParents=${folder}&fields=id`, { method: "PATCH", body: {} }); } catch { /* non-fatal */ }
  }
  if (SA_EMAIL && graphId) {
    try {
      await drive(`/files/${graphId}/permissions`, {
        method: "POST",
        body: { type: "user", role: "writer", emailAddress: SA_EMAIL },
      });
    } catch { /* non-fatal */ }
  }
  return graphId;
}

async function handleWaymarkLinkEntries({ fromSheetId, fromTitle = "", relation, toSheetId, toTitle = "", note = "" }) {
  if (!fromSheetId || !toSheetId || !relation) {
    throw new Error("fromSheetId, toSheetId, and relation are required");
  }
  const graphId = await ensureGraphSheet();
  const row = [
    String(fromSheetId), String(fromTitle || ""), String(relation),
    String(toSheetId), String(toTitle || ""), String(note || ""), new Date().toISOString(),
  ];
  await sheets(`/${graphId}/values/${encodeURIComponent(GRAPH_TAB)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, {
    method: "POST",
    body: { values: [row] },
  });
  return {
    graphSheetId: graphId,
    link: { fromSheetId, fromTitle, relation, toSheetId, toTitle, note },
    waymarkUrl: `https://swiftirons.com/waymark/#/sheet/${graphId}`,
  };
}

async function handleWaymarkGetLinks({ sheetId, relation } = {}) {
  const graphId = await findGraphSheetId();
  if (!graphId) return { graphSheetId: null, links: [], total: 0, neighbors: {} };

  const res = await sheets(`/${graphId}/values/${encodeURIComponent(GRAPH_TAB)}`);
  const values = res?.values || [];
  const rows = values.slice(1).filter(r => Array.isArray(r) && r.some(c => (c || "").trim()));
  let links = rows.map(r => ({
    fromSheetId: r[0] || "", fromTitle: r[1] || "", relation: r[2] || "",
    toSheetId: r[3] || "", toTitle: r[4] || "", note: r[5] || "", created: r[6] || "",
  }));
  if (sheetId) links = links.filter(l => l.fromSheetId === sheetId || l.toSheetId === sheetId);
  if (relation) links = links.filter(l => l.relation.toLowerCase() === String(relation).toLowerCase());

  // Adjacency map (both directions) for synthetic understanding of the graph.
  const neighbors = {};
  for (const l of links) {
    (neighbors[l.fromSheetId] ||= []).push({ relation: l.relation, direction: "out", sheetId: l.toSheetId, title: l.toTitle });
    (neighbors[l.toSheetId] ||= []).push({ relation: l.relation, direction: "in", sheetId: l.fromSheetId, title: l.fromTitle });
  }
  return { graphSheetId: graphId, links, total: links.length, neighbors };
}

/* ---------- Utility ---------- */

function colIndexToLetter(idx) {
  let letter = "";
  let n = idx + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    letter = String.fromCharCode(65 + rem) + letter;
    n = Math.floor((n - 1) / 26);
  }
  return letter;
}

/* ---------- MCP server setup ---------- */

const server = new Server(
  { name: "waymark", version: "1.0.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  try {
    let result;
    switch (name) {
      case "waymark_list_templates":    result = await handleWaymarkListTemplates(args); break;
      case "waymark_detect_template":   result = await handleWaymarkDetectTemplate(args); break;
      case "waymark_get_sheet":         result = await handleWaymarkGetSheet(args); break;
      case "waymark_add_entry":         result = await handleWaymarkAddEntry(args); break;
      case "waymark_update_entry":      result = await handleWaymarkUpdateEntry(args); break;
      case "waymark_create_sheet":      result = await handleWaymarkCreateSheet(args); break;
      case "waymark_create_doc":        result = await handleWaymarkCreateDoc(args); break;
      case "waymark_get_doc":           result = await handleWaymarkGetDoc(args); break;
      case "waymark_append_doc":        result = await handleWaymarkAppendDoc(args); break;
      case "waymark_list_files":        result = await handleWaymarkListFiles(args); break;
      case "waymark_search_entries":    result = await handleWaymarkSearchEntries(args); break;
      case "waymark_share_sheet":       result = await handleWaymarkShareSheet(args); break;
      case "waymark_link_entries":      result = await handleWaymarkLinkEntries(args); break;
      case "waymark_get_links":         result = await handleWaymarkGetLinks(args); break;
      default:
        return {
          content: [{ type: "text", text: `Unknown tool: ${name}` }],
          isError: true,
        };
    }
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  } catch (err) {
    return {
      content: [{ type: "text", text: `Error: ${err.message}` }],
      isError: true,
    };
  }
});

function isMainModule(metaUrl) {
  if (!process.argv[1]) return false;
  try {
    const a = realpathSync(fileURLToPath(metaUrl));
    const b = realpathSync(path.resolve(process.argv[1]));
    return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
  } catch {
    const a = path.resolve(fileURLToPath(metaUrl));
    const b = path.resolve(process.argv[1]);
    return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
  }
}

if (isMainModule(import.meta.url)) {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write("Waymark MCP server ready (12 tools)\n");
}

export {
  handleWaymarkListTemplates,
  handleWaymarkDetectTemplate,
  handleWaymarkGetSheet,
  handleWaymarkAddEntry,
  handleWaymarkUpdateEntry,
  handleWaymarkCreateSheet,
  handleWaymarkCreateDoc,
  handleWaymarkGetDoc,
  handleWaymarkAppendDoc,
  handleWaymarkListFiles,
  handleWaymarkShareSheet,
  handleWaymarkSearchEntries,
  handleWaymarkLinkEntries,
  handleWaymarkGetLinks,
  detectTemplate,
  mapColumnRoles,
  getUserOAuthToken,
  getToken,
  TOOLS,
};

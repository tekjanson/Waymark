import * as storage from './storage.js';
/* ============================================================
   api-client.js — THE critical abstraction layer

   In production mode → delegates to drive.js, sheets.js,
   auth.js (which call real Google APIs).

   In local/mock mode → fetches fixture data from the
   server's /__fixtures/ endpoint and uses canned responses.
   Created records are stored in window.__WAYMARK_RECORDS
   for test assertions via page.evaluate().
   ============================================================ */

import * as clientAuth from './auth.js';

const isLocal = window.__WAYMARK_LOCAL === true;
const BASE = window.__WAYMARK_BASE || '';

/* ---------- Dynamic imports for production ---------- */
let driveApi, sheetsApi, pickerApi;
if (!isLocal) {
  [driveApi, sheetsApi, pickerApi] = await Promise.all([
    import('./drive.js'),
    import('./sheets.js'),
    import('./picker.js'),
  ]);
}

/* ---------- Token helpers (production only) ---------- */

/**
 * Get the access token, throwing a descriptive error instead of
 * silently passing null to Google APIs (which yields opaque 401/403).
 * @returns {Promise<string>}
 */
async function requireToken() {
  const token = await clientAuth.getToken();
  if (!token) throw new Error('Not signed in — please log in to continue');
  return token;
}

/**
 * Run a Google API call with a single auto-retry on 401 (expired token).
 * If the first attempt fails with 401, refreshes the token and retries once.
 * Genuine 403 permission denials are NOT retried (they would just fail again).
 * @param {function(): Promise<T>} fn  async function that calls a Google API
 * @returns {Promise<T>}
 */
async function withAuthRetry(fn) {
  try {
    return await fn();
  } catch (err) {
    if (err.status === 401) {
      const ok = await clientAuth.refreshToken();
      if (!ok) throw new Error('Session expired — please sign in again');
      return fn();
    }
    throw err;
  }
}

/* ---------- Mock state ---------- */
let mockFixtures = null;
const MOCK_CREATED_SHEETS_KEY = 'waymark_mock_created_sheets_v1';

function loadPersistedMockSheets() {
  try {
    const raw = storage.getRaw(MOCK_CREATED_SHEETS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function persistMockSheetRecord(sheetId, data) {
  if (!sheetId || !data) return;
  try {
    const existing = loadPersistedMockSheets();
    existing[sheetId] = data;
    storage.setRaw(MOCK_CREATED_SHEETS_KEY, JSON.stringify(existing));
  } catch {
    // Best-effort persistence in local mode.
  }
}

function persistIfCreatedSheet(sheetId, data) {
  if (!sheetId || !data) return;
  persistMockSheetRecord(sheetId, data);
}

/**
 * Deep-copy a mock spreadsheet payload so callers get independent arrays,
 * matching the real Sheets API (which returns freshly-parsed JSON each call).
 * @param {Object} data
 * @returns {Object}
 */
function cloneMockData(data) {
  try {
    return structuredClone(data);
  } catch {
    try {
      return JSON.parse(JSON.stringify(data));
    } catch {
      return data;
    }
  }
}

async function loadFixtures() {
  if (mockFixtures) {
    Object.assign(mockFixtures.sheets, loadPersistedMockSheets());
    return mockFixtures;
  }
  const [folders, users] = await Promise.all([
    fetch(BASE + '/__fixtures/folders.json').then(r => r.json()),
    fetch(BASE + '/__fixtures/users.json').then(r => r.json()),
  ]);
  mockFixtures = { folders, users, sheets: { ...loadPersistedMockSheets() } };
  return mockFixtures;
}

async function loadMockSheet(sheetId) {
  const fix = await loadFixtures();
  const persisted = loadPersistedMockSheets();
  if (persisted[sheetId]) {
    fix.sheets[sheetId] = persisted[sheetId];
    return fix.sheets[sheetId];
  }
  if (fix.sheets[sheetId]) return fix.sheets[sheetId];

  // Try to load a fixture file for this sheet
  const mapping = {
    'sheet-001': 'groceries',
    'sheet-002': 'home-projects',
    'sheet-003': 'shared-chores',
    'sheet-004': 'groceries-categorized',
    'sheet-010': 'tracker-fitness',
    'sheet-011': 'schedule-weekly',
    'sheet-012': 'inventory-pantry',
    'sheet-013': 'contacts-emergency',
    'sheet-014': 'log-workout',
    'sheet-015': 'testcases-login',
    'sheet-016': 'budget-personal',
    'sheet-017': 'kanban-project',
    'sheet-018': 'habit-morning',
    'sheet-019': 'grading-math',
    'sheet-020': 'timesheet-weekly',
    'sheet-021': 'poll-team',
    'sheet-022': 'changelog-app',
    'sheet-023': 'crm-sales',
    'sheet-024': 'meal-weekly',
    'sheet-025': 'travel-europe',
    'sheet-034': 'meal-next-week',
    'sheet-026': 'roster-team',
    'sheet-027': 'recipe-spaghetti-bolognese',
    'sheet-028': 'kanban-waymark',
    'sheet-029': 'flow-login',
    'sheet-030': 'social-wall',
    'sheet-031': 'flow-large',
    'sheet-032': 'recipe-legacy',
    'sheet-033': 'budget-april',
    'sheet-035': 'grading-science',
    'sheet-036': 'automation-workflow',
    'sheet-037': 'testcases-api',
    'sheet-038': 'habit-multiweek',
    'sheet-039': 'kanban-many-projects',
    'sheet-040': 'habit-nonmonday',
    'sheet-043': 'kanban-ai-status',
    'sheet-044': 'knowledge-devops',
    'sheet-045': 'knowledge-waymark',
    'sheet-078': 'knowledge-with-comments',
    'sheet-079': 'knowledge-article-comments',
    'sheet-063': 'knowledge-no-comments-id',
    'sheet-046': 'notification-waymark',
    'sheet-082': 'notification-rules',
    'sheet-049': 'guide-composting',
    'sheet-047': 'iot-sensor-dashboard',
    'sheet-048': 'iot-sensor-log',
    'sheet-050': 'checklist-ai-demo',
    'sheet-053': 'okr-company',
    'sheet-054': 'okr-team',
    'sheet-055': 'gantt-campaign',
    'sheet-056': 'gantt-sprint',
    'sheet-057': 'agents-registry',
    'sheet-iot-blank': 'iot-blank',
    'sheet-069': 'passwords-personal',
    'sheet-070': 'passwords-api-keys',
    'sheet-058': 'linker-community',
    'sheet-059': 'marketing-waymark',
    'sheet-060': 'arcade-lobby',
    'sheet-061': 'worker-jobs',
    'sheet-062': 'blog-posts',
    'sheet-064': 'photos-gallery',
    'sheet-065': 'travel-roadtrip',
    'sheet-066': 'lock-submit-tracker',
    'sheet-067': 'ledger-business',
    'sheet-068': 'invoice-sample',
    'sheet-071': 'rfi',
    'sheet-072': 'calorie-default',
    'sheet-073': 'kanban-multitab',
    'sheet-074': 'party-birthday',
    'sheet-075': 'floorplan-house',
    'sheet-077': 'contacts-crews',
    'sheet-080': 'linker-knowledge-graph',
    'sheet-081': 'linker-federated-subgraph',
    'sheet-083': 'sales-orders',
    'sheet-084': 'purchase-orders',
    'sheet-085': 'pos-register',
    'sheet-086': 'hr-workspace',
  };
  const filename = mapping[sheetId];
  if (!filename) {
    if (/^created-sheet-/.test(String(sheetId))) {
      const fallback = {
        id: sheetId,
        title: 'My Floor Plan',
        sheetTitle: 'Sheet1',
        values: [['Type', 'Label', 'Layer', 'X', 'Y', 'Width', 'Height', 'Length', 'Notes']],
        tabs: [{
          title: 'Sheet1',
          numericSheetId: 0,
          values: [['Type', 'Label', 'Layer', 'X', 'Y', 'Width', 'Height', 'Length', 'Notes']],
        }],
      };
      fix.sheets[sheetId] = fallback;
      persistMockSheetRecord(sheetId, fallback);
      return fallback;
    }
    return null;
  }

  try {
    const data = await fetch(BASE + `/__fixtures/sheets/${filename}.json`).then(r => r.json());
    fix.sheets[sheetId] = data;
    return data;
  } catch {
    return null;
  }
}

/* Init records store for test assertions */
if (isLocal) {
  window.__WAYMARK_RECORDS = window.__WAYMARK_RECORDS || [];
}

/* ---------- Unified API ---------- */

export const api = {

  /* ---- Auth ---- */
  auth: {
    login() {
      if (isLocal) {
        // Set mock state and reload
        window.location.href = BASE + '/auth/login';
        return;
      }
      clientAuth.login();
    },

    async init() {
      if (isLocal) {
        // call server mock auth
        const res = await fetch(BASE + '/auth/refresh', { method: 'POST', credentials: 'include' });
        if (!res.ok) return null;
        await loadFixtures();
        return mockFixtures.users[0];
      }
      return clientAuth.init();
    },

    async logout() {
      if (isLocal) {
        await fetch(BASE + '/auth/logout', { method: 'POST', credentials: 'include' });
        window.location.reload();
        return;
      }
      await clientAuth.logout();
    },

    getUser() {
      if (isLocal) return mockFixtures?.users?.[0] || null;
      return clientAuth.getUser();
    },

    isLoggedIn() {
      if (isLocal) return !!mockFixtures;
      return clientAuth.isLoggedIn();
    },

    async getToken() {
      if (isLocal) return 'mock-access-token';
      return clientAuth.getToken();
    },

    async getAgentTokenBundle() {
      // Pull a DURABLE credential bundle from the server (includes the user's
      // refresh_token + client_id) so an agent host can act on this user's
      // behalf over time — creating Waymarks in THEIR own Drive. Falls back to
      // the in-memory access token only if the durable endpoint is unavailable.
      let bundle = null;
      try {
        const res = await fetch(BASE + '/auth/agent-bundle', { method: 'POST', credentials: 'include' });
        if (res.ok) {
          const data = await res.json();
          if (data && (data.refresh_token || data.access_token)) {
            bundle = {
              access_token: data.access_token || '',
              ...(data.refresh_token ? { refresh_token: data.refresh_token } : {}),
              ...(data.client_id ? { client_id: data.client_id } : {}),
              token_type: data.token_type || 'Bearer',
              expiry_date: data.expiry_date || (Date.now() + 3600 * 1000),
              ...(data.scope ? { scope: data.scope } : {}),
            };
          }
        }
      } catch { /* fall through to access-token-only */ }

      if (!bundle) {
        const token = await this.getToken();
        if (!token) throw new Error('Not signed in — please log in first');
        bundle = {
          access_token: token,
          token_type: 'Bearer',
          expiry_date: Date.now() + 3600 * 1000,
        };
      }

      if (isLocal && window.__WAYMARK_RECORDS) {
        window.__WAYMARK_RECORDS.push({
          type: 'agent-token-bundle',
          bundle,
          createdAt: new Date().toISOString(),
        });
      }
      return bundle;
    },
  },

  /* ---- Drive ---- */
  drive: {
    async listRootFolders() {
      if (isLocal) {
        if (window.__WAYMARK_MOCK_ERROR === 'drive') throw new Error('Mock Drive error');
        const fix = await loadFixtures();
        return { files: fix.folders.myDrive };
      }
      return withAuthRetry(async () => {
        const token = await requireToken();
        return driveApi.listRootFolders(token);
      });
    },

    async listChildren(folderId) {
      if (isLocal) {
        if (window.__WAYMARK_MOCK_ERROR === 'drive') throw new Error('Mock Drive error');
        const fix = await loadFixtures();
        // Search all folders for matching ID and return its children
        const find = (folders) => {
          for (const f of folders) {
            if (f.id === folderId) return f.children || [];
            if (f.children) {
              const found = find(f.children.filter(c => c.mimeType === 'application/vnd.google-apps.folder'));
              if (found) return found;
            }
          }
          return null;
        };
        const children = find([...fix.folders.myDrive, ...fix.folders.sharedWithMe]) || [];
        return { files: children };
      }
      return withAuthRetry(async () => {
        const token = await requireToken();
        return driveApi.listChildren(token, folderId);
      });
    },

    async getSharedWithMe() {
      if (isLocal) {
        if (window.__WAYMARK_MOCK_ERROR === 'drive') throw new Error('Mock Drive error');
        const fix = await loadFixtures();
        return { files: fix.folders.sharedWithMe };
      }
      const token = await requireToken();
      return driveApi.getSharedWithMe(token);
    },

    async createFile(name, mimeType, parents) {
      if (isLocal) {
        const record = {
          id: `created-${Date.now()}`,
          name,
          mimeType,
          parents,
          createdAt: new Date().toISOString(),
        };
        window.__WAYMARK_RECORDS.push(record);
        return record;
      }
      const token = await requireToken();
      return driveApi.createFile(token, name, mimeType, parents);
    },

    async findFolder(name, parentId) {
      if (isLocal) {
        const fix = await loadFixtures();
        const search = (folders) => {
          for (const f of folders) {
            if (f.name === name && f.mimeType === 'application/vnd.google-apps.folder') return f;
            if (f.children) {
              const found = search(f.children);
              if (found) return found;
            }
          }
          return null;
        };
        return search(fix.folders.myDrive) || null;
      }
      return withAuthRetry(async () => {
        const token = await requireToken();
        return driveApi.findFolder(token, name, parentId);
      });
    },

    async listSpreadsheets(query) {
      if (isLocal) {
        const fix = await loadFixtures();
        // Return all sheets from mock data
        const sheets = [];
        const collect = (items) => {
          for (const item of items) {
            if (item.mimeType === 'application/vnd.google-apps.spreadsheet') sheets.push(item);
            if (item.children) collect(item.children);
          }
        };
        collect([...fix.folders.myDrive, ...fix.folders.sharedWithMe]);
        return { files: sheets };
      }
      const token = await requireToken();
      return driveApi.listSpreadsheets(token, query);
    },

    async listImportableFiles() {
      if (isLocal) {
        const fix = await loadFixtures();
        // Return all sheets and docs from mock data
        const files = [];
        const collect = (items) => {
          for (const item of items) {
            if (item.mimeType === 'application/vnd.google-apps.spreadsheet' ||
                item.mimeType === 'application/vnd.google-apps.document') {
              files.push(item);
            }
            if (item.children) collect(item.children);
          }
        };
        collect([...fix.folders.myDrive, ...fix.folders.sharedWithMe]);
        return { files };
      }
      const token = await requireToken();
      return driveApi.listImportableFiles(token);
    },

    /**
     * Get all sheets (for search context).
     * In local mode walks the fixture folder tree.
     * In production queries Drive for all spreadsheets.
     * @returns {Promise<{id:string, name:string, folder:string}[]>}
     */
    async getAllSheets() {
      if (isLocal) {
        const fix = await loadFixtures();
        const sheets = [];
        const collect = (items, folder) => {
          for (const item of items) {
            if (item.mimeType === 'application/vnd.google-apps.spreadsheet') {
              sheets.push({ id: item.id, name: item.name, folder: folder || '' });
            }
            if (item.children) collect(item.children, item.name);
          }
        };
        collect([...fix.folders.myDrive, ...(fix.folders.sharedWithMe || [])], '');
        return sheets;
      }
      const token = await requireToken();
      const res = await driveApi.listSpreadsheets(token);
      return (res.files || []).map(f => ({ id: f.id, name: f.name, folder: '' }));
    },

    async exportDoc(fileId) {
      if (isLocal) {
        // In mock mode return a simple table-like text
        return 'Item\tStatus\tNotes\nTask 1\tDone\tSample note\nTask 2\tPending\tAnother note\n';
      }
      const token = await requireToken();
      return driveApi.exportDoc(token, fileId);
    },

    async exportDocAsHtml(fileId) {
      if (isLocal) {
        if (window.__WAYMARK_MOCK_EXPORT_HTML) return window.__WAYMARK_MOCK_EXPORT_HTML;
        // Mock: return minimal HTML that simulates a private doc loaded via OAuth
        return '<html><body style="font-family:sans-serif;padding:16px"><h1>Mock Blog Post</h1><p>This content was loaded via the Drive API with the user\'s OAuth token, enabling private Google Docs to be read within Waymark.</p></body></html>';
      }
      return withAuthRetry(async () => {
        const token = await requireToken();
        return driveApi.exportDocAsHtml(token, fileId);
      });
    },

    /**
     * Export a Google Doc as HTML without OAuth, for publicly-shared documents.
     * Uses the server-side /api/fetch-url proxy to bypass CORS.
     * Works when the doc is shared as "Anyone with the link can view".
     * Throws if the doc is private (proxy returns 403 → falls back to iframe).
     * @param {string} docId
     * @returns {Promise<string>}  the document content as HTML
     */
    async exportDocAsHtmlPublic(docId) {
      if (isLocal) {
        if (window.__WAYMARK_MOCK_EXPORT_HTML) return window.__WAYMARK_MOCK_EXPORT_HTML;
        return '<html><body style="font-family:sans-serif;padding:16px"><h1>Mock Blog Post</h1><p>This is a public Google Document.</p></body></html>';
      }
      const exportUrl = `https://docs.google.com/document/d/${encodeURIComponent(docId)}/export?format=html`;
      const res = await fetch(`${BASE}/api/fetch-url`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: exportUrl }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        const err = new Error(body.error || `Public doc export failed (${res.status})`);
        err.status = res.status;
        throw err;
      }
      const { html } = await res.json();
      if (!html) throw new Error('Empty response from public doc export');
      return html;
    },

    async getFile(fileId) {
      if (isLocal) {
        return { id: fileId, name: 'Mock File', mimeType: 'application/vnd.google-apps.spreadsheet' };
      }
      return withAuthRetry(async () => {
        const token = await requireToken();
        return driveApi.getFile(token, fileId);
      });
    },

    async findFile(name, parentId) {
      if (isLocal) {
        const fix = await loadFixtures();
        const search = (folders) => {
          for (const f of folders) {
            if (f.name === name) return f;
            if (f.children) {
              const found = search(f.children);
              if (found) return found;
            }
          }
          return null;
        };
        return search(fix.folders.myDrive) || null;
      }
      const token = await requireToken();
      return driveApi.findFile(token, name, parentId);
    },

    /**
     * Find a file anywhere in the user's Drive by exact name (incl. shared).
     * Used for find-or-create of bilateral sharing sheets.
     * @param {string} name
     * @returns {Promise<{id: string, name: string}|null>}
     */
    async findFileGlobal(name) {
      const matches = await api.drive.findFilesGlobal(name);
      return matches[0] || null;
    },

    /** Find all exact-name Drive files visible to this account, stably ordered. */
    async findFilesGlobal(name) {
      if (isLocal) {
        const fix = await loadFixtures();
        return Object.entries(fix.sheets || {})
          .filter(([, data]) => data && data.title === name)
          .map(([id]) => ({ id, name }))
          .sort((a, b) => a.id.localeCompare(b.id));
      }
      return withAuthRetry(async () => {
        const token = await requireToken();
        return driveApi.findFilesGlobal(token, name);
      });
    },

    async createJsonFile(name, content, parents) {
      if (isLocal) {
        const record = {
          id: `json-${Date.now()}`,
          name,
          mimeType: 'application/json',
          content,
          parents,
          createdAt: new Date().toISOString(),
        };
        window.__WAYMARK_RECORDS.push(record);
        // Store in a local map for subsequent reads
        if (!window.__WAYMARK_JSON_FILES) window.__WAYMARK_JSON_FILES = {};
        window.__WAYMARK_JSON_FILES[record.id] = content;
        return record;
      }
      const token = await requireToken();
      return driveApi.createJsonFile(token, name, content, parents);
    },

    async readJsonFile(fileId) {
      if (isLocal) {
        if (window.__WAYMARK_JSON_FILES?.[fileId]) {
          return window.__WAYMARK_JSON_FILES[fileId];
        }
        return {};
      }
      const token = await requireToken();
      return driveApi.readJsonFile(token, fileId);
    },

    async updateJsonFile(fileId, content) {
      if (isLocal) {
        if (!window.__WAYMARK_JSON_FILES) window.__WAYMARK_JSON_FILES = {};
        window.__WAYMARK_JSON_FILES[fileId] = content;
        const record = {
          type: 'json-update',
          fileId,
          content,
          updatedAt: new Date().toISOString(),
        };
        window.__WAYMARK_RECORDS.push(record);
        return { id: fileId, name: 'updated', mimeType: 'application/json' };
      }
      const token = await requireToken();
      return driveApi.updateJsonFile(token, fileId, content);
    },

    /**
     * Read plain text content from a Drive file.
     * @param {string} fileId
     * @returns {Promise<string>}
     */
    async readTextFile(fileId) {
      if (isLocal) {
        // In mock mode, check for stored text files
        if (window.__WAYMARK_TEXT_FILES?.[fileId]) {
          return window.__WAYMARK_TEXT_FILES[fileId];
        }
        return '';
      }
      const token = await requireToken();
      return driveApi.readTextFile(token, fileId);
    },

    /**
     * Find a file by name inside a specific folder.
     * Looks for any MIME type. Returns null if not found.
     * @param {string} name       file name to find
     * @param {string} parentId   parent folder ID
     * @returns {Promise<Object|null>}
     */
    async findFileInFolder(name, parentId) {
      if (isLocal) {
        const fix = await loadFixtures();

        // 'root' means the top level of myDrive
        if (parentId === 'root') {
          return fix.folders.myDrive.find(c => c.name === name) || null;
        }

        const search = (items) => {
          for (const item of items) {
            if (item.id === parentId && item.children) {
              return item.children.find(c => c.name === name) || null;
            }
            if (item.children) {
              const found = search(item.children);
              if (found) return found;
            }
          }
          return null;
        };
        return search([...fix.folders.myDrive, ...fix.folders.sharedWithMe]);
      }
      const token = await requireToken();
      return driveApi.findFile(token, name, parentId);
    },

    /**
     * Create a plain text file in Drive.
     * @param {string} name       file name
     * @param {string} content    plain text content
     * @param {string[]} parents  parent folder IDs
     * @returns {Promise<Object>}  created file metadata
     */
    async createTextFile(name, content, parents) {
      if (isLocal) {
        const record = {
          id: `text-${Date.now()}`,
          name,
          mimeType: 'text/plain',
          content,
          parents,
          createdAt: new Date().toISOString(),
        };
        window.__WAYMARK_RECORDS.push(record);
        if (!window.__WAYMARK_TEXT_FILES) window.__WAYMARK_TEXT_FILES = {};
        window.__WAYMARK_TEXT_FILES[record.id] = content;

        // Inject into fixture tree so findFileInFolder/listChildren find it
        if (parents && parents.length > 0) {
          const fix = await loadFixtures();

          if (parents[0] === 'root') {
            // Root-level file — add to top of myDrive
            fix.folders.myDrive.push({ id: record.id, name, mimeType: 'text/plain' });
          } else {
            const inject = (items) => {
              for (const item of items) {
                if (item.id === parents[0]) {
                  if (!item.children) item.children = [];
                  item.children.push({ id: record.id, name, mimeType: 'text/plain' });
                  return true;
                }
                if (item.children) {
                  if (inject(item.children)) return true;
                }
              }
              return false;
            };
            inject([...fix.folders.myDrive, ...fix.folders.sharedWithMe]);
          }
        }

        return record;
      }
      const token = await requireToken();
      return driveApi.createTextFile(token, name, content, parents);
    },

    /**
     * Upload a binary image file to Google Drive and make it publicly readable.
     * @param {File}   file              Browser File object
     * @param {string} [parentFolderId]  Drive folder ID to place the file in
     * @returns {Promise<{id: string, webViewLink: string}>}  uploaded file metadata
     */
    async uploadFile(file, parentFolderId) {
      if (isLocal) {
        const fakeId = `photo-${Date.now()}`;
        const record = {
          id: fakeId,
          type: 'photo-upload',
          name: file.name,
          mimeType: file.type || 'image/jpeg',
          parentFolderId: parentFolderId || null,
          webViewLink: `https://drive.google.com/file/d/${fakeId}/view`,
          createdAt: new Date().toISOString(),
        };
        window.__WAYMARK_RECORDS.push(record);
        return record;
      }
      return withAuthRetry(async () => {
        const token = await requireToken();
        return driveApi.uploadImageFile(token, file, parentFolderId);
      });
    },

    /**
     * Update plain text content of an existing Drive file.
     * @param {string} fileId
     * @param {string} content  plain text content
     * @returns {Promise<Object>}  updated file metadata
     */
    async updateTextFile(fileId, content) {
      if (isLocal) {
        if (!window.__WAYMARK_TEXT_FILES) window.__WAYMARK_TEXT_FILES = {};
        window.__WAYMARK_TEXT_FILES[fileId] = content;
        const record = {
          type: 'text-update',
          fileId,
          content,
          updatedAt: new Date().toISOString(),
        };
        window.__WAYMARK_RECORDS.push(record);
        return { id: fileId, name: 'updated', mimeType: 'text/plain' };
      }
      const token = await requireToken();
      return driveApi.updateTextFile(token, fileId, content);
    },

    /**
     * Grant a collaborator read/write access to a file.
     * @param {string} fileId
     * @param {string} email
     * @param {'reader'|'writer'} role
     * @param {{ sendNotificationEmail?: boolean, emailMessage?: string }} [opts]
     * @returns {Promise<void>}
     */
    async createDrivePermission(fileId, email, role = 'reader', opts = {}) {
      if (!fileId) throw new Error('fileId is required');
      if (!email) throw new Error('email is required');
      const normalizedRole = role === 'writer' ? 'writer' : 'reader';
      if (isLocal) {
        window.__WAYMARK_RECORDS.push({
          type: 'drive-permission',
          fileId,
          email,
          role: normalizedRole,
          ...(typeof opts.sendNotificationEmail === 'boolean' ? { sendNotificationEmail: opts.sendNotificationEmail } : {}),
          ...(opts.emailMessage ? { emailMessage: opts.emailMessage } : {}),
          createdAt: new Date().toISOString(),
        });
        return;
      }
      return withAuthRetry(async () => {
        const token = await requireToken();
        await driveApi.createDrivePermission(token, fileId, email, normalizedRole, opts);
      });
    },

    /**
     * Generate a Waymark deep-link invite for one-click picker authorization.
     * @param {string} fileId
     * @param {string} fileName
     * @param {string} [parentFolderId]
     * @param {{ ledger?: string, from?: string, group?: string }} [extraParams]
     * @returns {string}
     */
    generateShareLink(fileId, fileName, parentFolderId, extraParams = {}) {
      if (!fileId && !extraParams?.ledger) throw new Error('fileId is required');
      const base = window.__WAYMARK_BASE || '';
      const url = new URL(`${window.location.origin}${base}/`);
      if (fileId) {
        url.searchParams.set('fileId', fileId);
        url.searchParams.set('fileName', fileName || '');
      }
      if (parentFolderId) {
        url.searchParams.set('parent', parentFolderId);
      }
      if (extraParams?.ledger) {
        url.searchParams.set('ledger', extraParams.ledger);
      }
      if (extraParams?.from) {
        url.searchParams.set('from', extraParams.from);
      }
      if (extraParams?.group) {
        url.searchParams.set('group', extraParams.group);
      }
      url.hash = '#/';
      return url.toString();
    },
  },

  /* ---- Picker ---- */
  picker: {
    /**
     * Open Google Picker to select spreadsheets.
     * In local mode, returns a mock selection from fixtures.
     * @param {Object} [opts]  { multiSelect, includeDocs, includeSharedDrives }
     * @returns {Promise<Object[]|null>}
     */
    async pickSpreadsheets(opts = {}) {
      if (isLocal) {
        const fix = await loadFixtures();
        const sheets = [];
        const collect = (items) => {
          for (const item of items) {
            if (item.mimeType === 'application/vnd.google-apps.spreadsheet') sheets.push(item);
            if (item.children) collect(item.children);
          }
        };
        // If parentFolderId is given, only collect from that folder
        if (opts.parentFolderId) {
          const findFolder = (items) => {
            for (const item of items) {
              if (item.id === opts.parentFolderId && item.children) return item.children;
              if (item.children) {
                const found = findFolder(item.children);
                if (found) return found;
              }
            }
            return null;
          };
          const children = findFolder([...fix.folders.myDrive, ...fix.folders.sharedWithMe]);
          if (children) collect(children);
        } else {
          collect([...fix.folders.myDrive, ...fix.folders.sharedWithMe]);
        }
        // Simulate picking: return all matches when multiSelect, else first
        if (!sheets.length) return null;
        return opts.multiSelect
          ? sheets.map(s => ({ id: s.id, name: s.name, mimeType: s.mimeType }))
          : [{ id: sheets[0].id, name: sheets[0].name, mimeType: sheets[0].mimeType }];
      }
      const token = await requireToken();
      return pickerApi.pickSpreadsheets(token, opts);
    },

    /**
     * Open Google Picker to select a folder.
     * @returns {Promise<Object|null>}  { id, name } or null
     */
    async pickFolder() {
      if (isLocal) {
        const fix = await loadFixtures();
        const first = fix.folders.myDrive.find(f => f.mimeType === 'application/vnd.google-apps.folder');
        return first ? { id: first.id, name: first.name } : null;
      }
      const token = await requireToken();
      return pickerApi.pickFolder(token);
    },

    /**
     * Open Google Picker for import (spreadsheets + docs).
     * @returns {Promise<Object[]|null>}
     */
    async pickFilesForImport() {
      if (isLocal) {
        const fix = await loadFixtures();
        const files = [];
        const collect = (items) => {
          for (const item of items) {
            if (item.mimeType === 'application/vnd.google-apps.spreadsheet' ||
                item.mimeType === 'application/vnd.google-apps.document') {
              files.push(item);
            }
            if (item.children) collect(item.children);
          }
        };
        collect([...fix.folders.myDrive, ...fix.folders.sharedWithMe]);
        return files.length ? [{ id: files[0].id, name: files[0].name, mimeType: files[0].mimeType }] : null;
      }
      const token = await requireToken();
      return pickerApi.pickFilesForImport(token);
    },

    /**
     * Open a pre-filtered picker for a deep-link invite flow.
     * @param {Object} opts
     * @param {string} opts.fileId
     * @param {string} [opts.fileName]
     * @param {string} [opts.parentFolderId]
     * @returns {Promise<Object|null>}
     */
    async pickSpreadsheetForInvite(opts = {}) {
      if (isLocal) {
        if (!opts.fileId) return null;
        return {
          id: opts.fileId,
          name: opts.fileName || 'Shared Spreadsheet',
          mimeType: 'application/vnd.google-apps.spreadsheet',
        };
      }
      const token = await requireToken();
      return pickerApi.pickSpreadsheetForInvite(token, opts);
    },

    /**
     * Open a Google Picker focused on spreadsheets shared with the user.
     * @param {{ query?: string, title?: string, multiSelect?: boolean }} [opts]
     * @returns {Promise<Array<{id:string,name:string,mimeType:string}>|null>}
     */
    async pickSharedFiles(opts = {}) {
      if (isLocal) {
        if (Array.isArray(window.__WAYMARK_MOCK_PICKED_SHARED_FILES)) {
          return window.__WAYMARK_MOCK_PICKED_SHARED_FILES;
        }
        const fix = await loadFixtures();
        const q = (opts.query || '').toLowerCase();
        const matches = Object.entries(fix.sheets || {})
          .filter(([, s]) => s && (!q || (s.title || '').toLowerCase().includes(q)))
          .map(([id, s]) => ({
            id,
            name: s.title || id,
            mimeType: 'application/vnd.google-apps.spreadsheet',
          }));
        if (!matches.length) return null;
        return opts.multiSelect === false ? [matches[0]] : matches;
      }
      const token = await requireToken();
      return pickerApi.pickSharedFiles(token, opts);
    },
  },

  /* ---- Sheets ---- */
  sheets: {
    async getSpreadsheet(spreadsheetId) {
      if (isLocal) {
        if (window.__WAYMARK_MOCK_ERROR === 'sheets') throw new Error('Mock Sheets error');
        const data = await loadMockSheet(spreadsheetId);
        if (!data) throw new Error(`No fixture for sheet ${spreadsheetId}`);
        // Normalise fixture: ensure tabs[] is present for multi-tab fixtures
        // and synthesised from top-level values for legacy single-tab fixtures.
        const tabs = data.tabs || [{ title: data.sheetTitle || 'Sheet1', numericSheetId: 0, values: data.values }];
        // Return an independent copy so callers never share the mock's internal
        // arrays. The real Sheets API returns freshly-parsed JSON on every call;
        // leaking the same `values` reference lets an in-place appendRows mutate
        // a caller's cached snapshot, defeating change-detection on re-render.
        return cloneMockData({ numericSheetId: 0, ...data, tabs });
      }
      return withAuthRetry(async () => {
        const token = await requireToken();
        return sheetsApi.getSpreadsheet(token, spreadsheetId);
      });
    },

    /**
     * Read a publicly shared spreadsheet without OAuth.
     * Uses an API key for sheets shared as "Anyone with the link can view".
     * @param {string} spreadsheetId
     * @returns {Promise<Object>}  { id, title, sheetTitle, values, tabs }
     */
    async getPublicSpreadsheet(spreadsheetId) {
      if (isLocal) {
        if (window.__WAYMARK_MOCK_ERROR === 'sheets') throw new Error('Mock Sheets error');
        const data = await loadMockSheet(spreadsheetId);
        if (!data) throw new Error(`No fixture for sheet ${spreadsheetId}`);
        const tabs = data.tabs || [{ title: data.sheetTitle || 'Sheet1', numericSheetId: 0, values: data.values }];
        return { ...data, tabs };
      }
      const apiKey = window.__WAYMARK_API_KEY;
      // No server API key configured → use the keyless gviz CSV export,
      // which works for any sheet shared "Anyone with the link can view".
      if (!apiKey) return sheetsApi.getPublicSpreadsheetCsv(spreadsheetId);
      return sheetsApi.getPublicSpreadsheet(apiKey, spreadsheetId);
    },

    /**
     * Get only the header + first data row (for template detection and directory views).
     * Much cheaper than getSpreadsheet — single API call, minimal data.
     * @param {string} spreadsheetId
     * @returns {Promise<Object>}  { id, title, sheetTitle, values }
     */
    async getSpreadsheetSummary(spreadsheetId) {
      if (isLocal) {
        if (window.__WAYMARK_MOCK_ERROR === 'sheets') throw new Error('Mock Sheets error');
        const data = await loadMockSheet(spreadsheetId);
        if (!data) throw new Error(`No fixture for sheet ${spreadsheetId}`);
        // Return only first two rows to mirror production behavior
        const values = (data.values || []).slice(0, 2);
        return { ...data, values };
      }
      return withAuthRetry(async () => {
        const token = await requireToken();
        return sheetsApi.getSpreadsheetSummary(token, spreadsheetId);
      });
    },

    async createSpreadsheet(title, rows, parentId) {
      if (isLocal) {
        const sheetId = `created-sheet-${Date.now()}`;
        const record = {
          spreadsheetId: sheetId,
          title,
          rows,
          parentId,
          createdAt: new Date().toISOString(),
        };
        window.__WAYMARK_RECORDS.push(record);

        // Register in fixture cache so getSpreadsheet can find it
        const fix = await loadFixtures();
        fix.sheets[sheetId] = {
          id: sheetId,
          title,
          sheetTitle: 'Sheet1',
          values: rows,
          tabs: [{ title: 'Sheet1', numericSheetId: 0, values: rows }],
        };
        persistMockSheetRecord(sheetId, fix.sheets[sheetId]);

        return record;
      }
      const token = await requireToken();
      return sheetsApi.createSpreadsheet(token, title, rows, parentId);
    },

    /**
     * Append one or more rows to the end of a sheet.
     * @param {string}     spreadsheetId
     * @param {string}     sheetTitle     e.g. 'Sheet1'
     * @param {string[][]} rows           array of row arrays
     * @returns {Promise<Object>}
     */
    async appendRows(spreadsheetId, sheetTitle, rows) {
      if (isLocal) {
        if (window.__WAYMARK_MOCK_ERROR === 'sheets') throw new Error('Mock Sheets error');
        const data = await loadMockSheet(spreadsheetId);
        if (data) {
          // Route the append to the named tab when the sheet has multiple tabs
          // (e.g. bilateral sharing sheets). Falls back to the primary values
          // array for legacy single-tab fixtures.
          let tab = null;
          if (Array.isArray(data.tabs) && sheetTitle) {
            tab = data.tabs.find(t => (t.title || '').toLowerCase() === sheetTitle.toLowerCase());
          }
          if (tab) {
            if (!Array.isArray(tab.values)) tab.values = [];
            for (const row of rows) tab.values.push(row);
            // Keep the primary values array in sync when appending to tab 0.
            if (data.tabs[0] === tab && data.values && data.values !== tab.values) {
              for (const row of rows) data.values.push(row);
            }
          } else if (data.values) {
            for (const row of rows) data.values.push(row);
          }
        }
        persistIfCreatedSheet(spreadsheetId, data);
        const record = {
          type: 'row-append',
          spreadsheetId, sheetTitle, rows,
          createdAt: new Date().toISOString(),
        };
        window.__WAYMARK_RECORDS.push(record);
        return record;
      }
      const token = await requireToken();
      return sheetsApi.appendRows(token, spreadsheetId, sheetTitle, rows);
    },

    /**
     * Update a single cell in a spreadsheet.
     * @param {string} spreadsheetId
     * @param {string} sheetTitle   e.g. 'Sheet1'
     * @param {number} row          0-based row index (includes header)
     * @param {number} col          0-based column index
     * @param {string} value        new cell value
     */
    async updateCell(spreadsheetId, sheetTitle, row, col, value) {
      if (isLocal) {
        // In mock mode, update the cached fixture data (including named tabs on multi-tab sheets)
        const data = await loadMockSheet(spreadsheetId);
        if (data) {
          let targetValues = data.values;
          let tab = null;
          if (Array.isArray(data.tabs) && sheetTitle) {
            tab = data.tabs.find(t => (t.title || '').toLowerCase() === sheetTitle.toLowerCase());
            if (tab) {
              if (!Array.isArray(tab.values)) tab.values = [];
              targetValues = tab.values;
            }
          }
          if (Array.isArray(targetValues) && row >= 0 && col >= 0) {
            while (targetValues.length <= row) targetValues.push([]);
            if (!Array.isArray(targetValues[row])) targetValues[row] = [];
            while (targetValues[row].length <= col) targetValues[row].push('');
            targetValues[row][col] = value;
            if (tab && data.tabs[0] === tab && data.values && data.values !== tab.values) {
              while (data.values.length <= row) data.values.push([]);
              if (!Array.isArray(data.values[row])) data.values[row] = [];
              while (data.values[row].length <= col) data.values[row].push('');
              data.values[row][col] = value;
            }
          }
        }
        persistIfCreatedSheet(spreadsheetId, data);
        const record = {
          type: 'cell-update',
          spreadsheetId, sheetTitle, row, col, value,
          createdAt: new Date().toISOString(),
        };
        window.__WAYMARK_RECORDS.push(record);
        return record;
      }
      const token = await requireToken();
      return sheetsApi.updateCell(token, spreadsheetId, sheetTitle, row, col, value);
    },

    /** Update several cells in one row using one Sheets API batch request. */
    async updateCells(spreadsheetId, sheetTitle, row, updates) {
      if (isLocal) {
        const data = await loadMockSheet(spreadsheetId);
        let targetValues = data?.values;
        let tab = null;
        if (Array.isArray(data?.tabs) && sheetTitle) {
          tab = data.tabs.find(t => (t.title || '').toLowerCase() === sheetTitle.toLowerCase());
          if (tab) {
            if (!Array.isArray(tab.values)) tab.values = [];
            targetValues = tab.values;
          }
        }
        for (const [col, value] of updates || []) {
          if (!Array.isArray(targetValues) || row < 0 || col < 0) continue;
          while (targetValues.length <= row) targetValues.push([]);
          if (!Array.isArray(targetValues[row])) targetValues[row] = [];
          while (targetValues[row].length <= col) targetValues[row].push('');
          targetValues[row][col] = value;
          if (tab && data.tabs[0] === tab && data.values && data.values !== tab.values) {
            while (data.values.length <= row) data.values.push([]);
            if (!Array.isArray(data.values[row])) data.values[row] = [];
            while (data.values[row].length <= col) data.values[row].push('');
            data.values[row][col] = value;
          }
        }
        persistIfCreatedSheet(spreadsheetId, data);
        const record = {
          type: 'cells-update',
          spreadsheetId, sheetTitle, row, updates,
          createdAt: new Date().toISOString(),
        };
        window.__WAYMARK_RECORDS.push(record);
        return record;
      }
      const token = await requireToken();
      return sheetsApi.updateCells(token, spreadsheetId, sheetTitle, row, updates);
    },

    /**
     * Replace all data in a sheet (clear + write).
     * Used for recipe re-sync from source URL.
     * @param {string}     spreadsheetId
     * @param {string}     sheetTitle  e.g. 'Sheet1'
     * @param {string[][]} rows        2D array including header row
     */
    async replaceSheetData(spreadsheetId, sheetTitle, rows) {
      if (isLocal) {
        if (window.__WAYMARK_MOCK_ERROR === 'sheets') throw new Error('Mock Sheets error');
        const fix = await loadFixtures();
        // Replace the cached fixture data entirely
        if (fix.sheets[spreadsheetId]) {
          fix.sheets[spreadsheetId].values = rows;
        }
        const record = {
          type: 'sheet-replace',
          spreadsheetId, sheetTitle, rows,
          createdAt: new Date().toISOString(),
        };
        window.__WAYMARK_RECORDS.push(record);
        return record;
      }
      const token = await requireToken();
      return sheetsApi.replaceSheetData(token, spreadsheetId, sheetTitle, rows);
    },

    /**
     * Create-or-replace a named tab's full contents within a workbook.
     * Ensures the tab exists (creates it if missing) then writes rows.
     * The durable persistence primitive for template-managed metadata tabs
     * (e.g. the calorie tracker's "Profile" tab).
     * @param {string}     spreadsheetId
     * @param {string}     tabTitle
     * @param {string[][]} rows          2D array including header row
     */
    async writeTab(spreadsheetId, tabTitle, rows) {
      if (isLocal) {
        if (window.__WAYMARK_MOCK_ERROR === 'sheets') throw new Error('Mock Sheets error');
        const fix = await loadFixtures();
        const data = fix.sheets[spreadsheetId];
        if (data) {
          if (!Array.isArray(data.tabs)) {
            data.tabs = [{ title: data.sheetTitle || 'Sheet1', numericSheetId: 0, values: data.values }];
          }
          const existing = data.tabs.find(t => (t.title || '').toLowerCase() === tabTitle.toLowerCase());
          if (existing) {
            existing.values = rows;
            if (data.tabs[0] === existing) data.values = rows;
          } else {
            const nextId = Math.max(0, ...data.tabs.map(t => t.numericSheetId || 0)) + 1;
            data.tabs.push({ title: tabTitle, numericSheetId: nextId, values: rows });
          }
          persistIfCreatedSheet(spreadsheetId, data);
        }
        persistIfCreatedSheet(spreadsheetId, data);
        const record = {
          type: 'tab-write',
          spreadsheetId, tabTitle, rows,
          createdAt: new Date().toISOString(),
        };
        window.__WAYMARK_RECORDS.push(record);
        return record;
      }
      const token = await requireToken();
      return sheetsApi.writeTabData(token, spreadsheetId, tabTitle, rows);
    },

    /**
     * Delete rows from a spreadsheet.
     * @param {string} spreadsheetId
     * @param {number} sheetId      numeric Google Sheets tab ID
     * @param {number} startRowIndex 0-based row index (first row to delete)
     * @param {number} endRowIndex   0-based row index + 1 (exclusive)
     * @returns {Promise<Object>}
     */
    async deleteRows(spreadsheetId, sheetId, startRowIndex, endRowIndex) {
      if (isLocal) {
        if (window.__WAYMARK_MOCK_ERROR === 'sheets') throw new Error('Mock Sheets error');
        const fix = await loadFixtures();
        const data = fix.sheets[spreadsheetId];
        if (data && data.values) {
          // Remove rows from startRowIndex to endRowIndex (exclusive)
          data.values.splice(startRowIndex, endRowIndex - startRowIndex);
        }
        const record = {
          type: 'row-delete',
          spreadsheetId, sheetId, startRowIndex, endRowIndex,
          createdAt: new Date().toISOString(),
        };
        window.__WAYMARK_RECORDS.push(record);
        return record;
      }
      const token = await requireToken();
      return sheetsApi.deleteRows(token, spreadsheetId, sheetId, startRowIndex, endRowIndex);
    },

    /**
     * Fetch all protected ranges for a spreadsheet.
     * Returns an array of protectedRange objects (flat, across all sheet tabs).
     * @param {string} spreadsheetId
     * @returns {Promise<Array>}
     */
    async getProtectedRanges(spreadsheetId) {
      if (isLocal) {
        if (!window.__WAYMARK_PROTECTED_RANGES) window.__WAYMARK_PROTECTED_RANGES = {};
        return (window.__WAYMARK_PROTECTED_RANGES[spreadsheetId] || []).slice();
      }
      return withAuthRetry(async () => {
        const token = await requireToken();
        return sheetsApi.getProtectedRanges(token, spreadsheetId);
      });
    },

    /**
     * Protect a single row from editing by non-owners.
     * Routed through the global throttle queue and retry logic in sheets.js.
     * @param {string} spreadsheetId
     * @param {number} sheetId       numeric Google Sheets tab ID
     * @param {number} rowIndex      0-based row index to protect
     * @param {string|null} ownerEmail owner email added to editors; null for empty editors
     * @param {string} [description] protection description; defaults to 'Row locked on form submission'
     * @returns {Promise<Object>}
     */
    async addProtectedRange(spreadsheetId, sheetId, rowIndex, ownerEmail, description) {
      if (isLocal) {
        if (!window.__WAYMARK_PROTECTED_RANGES) window.__WAYMARK_PROTECTED_RANGES = {};
        if (!window.__WAYMARK_PROTECTED_RANGES[spreadsheetId]) {
          window.__WAYMARK_PROTECTED_RANGES[spreadsheetId] = [];
        }
        const pr = {
          protectedRangeId: Date.now() + Math.random(),
          range: { sheetId, startRowIndex: rowIndex, endRowIndex: rowIndex + 1 },
          description: description || 'Row locked on form submission',
          warningOnly: false,
          editors: ownerEmail ? { users: [ownerEmail] } : { users: [] },
        };
        window.__WAYMARK_PROTECTED_RANGES[spreadsheetId].push(pr);
        const record = {
          type: 'row-protect',
          spreadsheetId, sheetId, rowIndex, ownerEmail: ownerEmail || null,
          description: pr.description,
          createdAt: new Date().toISOString(),
        };
        window.__WAYMARK_RECORDS.push(record);
        return { replies: [{ addProtectedRange: { protectedRange: pr } }] };
      }
      return withAuthRetry(async () => {
        const token = await requireToken();
        return sheetsApi.addProtectedRange(token, spreadsheetId, sheetId, rowIndex, ownerEmail, description);
      });
    },

    /**
     * Delete a protected range by its integer ID.
     * @param {string} spreadsheetId
     * @param {number} protectedRangeId
     * @returns {Promise<Object>}
     */
    async deleteProtectedRange(spreadsheetId, protectedRangeId) {
      if (isLocal) {
        if (window.__WAYMARK_PROTECTED_RANGES?.[spreadsheetId]) {
          window.__WAYMARK_PROTECTED_RANGES[spreadsheetId] =
            window.__WAYMARK_PROTECTED_RANGES[spreadsheetId].filter(
              pr => pr.protectedRangeId !== protectedRangeId
            );
        }
        return { replies: [] };
      }
      return withAuthRetry(async () => {
        const token = await requireToken();
        return sheetsApi.deleteProtectedRange(token, spreadsheetId, protectedRangeId);
      });
    },

  },
};

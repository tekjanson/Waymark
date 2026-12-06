/* ============================================================
   templates/index.js — Template registry & detection engine

   Imports all template modules (which self-register via
   registerTemplate), then exports the public API:

   - TEMPLATES  — registry of all template definitions
   - detectTemplate(headers) — pick the best template for headers
   - onEdit(fn) — register a cell-edit callback
   ============================================================ */

import { TEMPLATES, onEdit } from './shared.js';

/* Import each template — side-effect: they self-register */
import './testcases.js';
import './checklist.js';
import './tracker.js';
import './schedule.js';
import './inventory.js';
import './contacts.js';
import './log.js';
import './budget/index.js';
import './kanban/index.js';
import './habit/index.js';
import './grading.js';
import './timesheet.js';
import './poll.js';
import './changelog.js';
import './crm.js';
import './meal.js';
import './travel.js';
import './roster.js';
import './recipe/index.js';
import './flow/index.js';
import './social/index.js';
import './automation.js';
import './guide/index.js';
import './knowledge/index.js';
import './notification.js';
import './iot/index.js';
import './okr/index.js';
import './gantt/index.js';
import './agents.js';
import './passwords.js';
import './linker.js';
import './marketing.js';
import './arcade/index.js';
import './worker.js';
import './blog.js';
import './photos.js';
import './ledger/index.js';
import './invoice/index.js';
import './rfi.js';
import './calorie/index.js';
import './weight.js';
import './party/index.js';
import './floorplan/index.js';
import './sales/index.js';
import './purchase/index.js';
import './pos/index.js';
import './hr/index.js';
/* ---------- Detection ---------- */

/**
 * Detect the best-matching template for the given headers.
 * Returns { key, template } or defaults to checklist.
 */
export function detectTemplate(headers) {
  if (!headers || headers.length === 0) {
    return { key: 'checklist', template: TEMPLATES.checklist };
  }

  const lower = headers.map(h => (h || '').toLowerCase().trim());

  // Sort by priority (higher = more specific = preferred)
  const candidates = Object.entries(TEMPLATES)
    // Defensive: never let one malformed template crash detection for all.
    .filter(([, t]) => t && typeof t.detect === 'function' && t.detect(lower))
    .sort((a, b) => (b[1].priority || 0) - (a[1].priority || 0));

  if (candidates.length > 0) {
    const [key, template] = candidates[0];
    return { key, template };
  }

  // Default to checklist
  return { key: 'checklist', template: TEMPLATES.checklist };
}

if (typeof window !== 'undefined') window.__WAYMARK_TEMPLATES = TEMPLATES;

export { TEMPLATES, onEdit };

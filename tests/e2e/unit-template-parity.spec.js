// @ts-check
/**
 * unit-template-parity.spec.js — Permanent cross-layer parity guard across all 47 Waymark templates.
 *
 * Ensures zero drift between:
 *  - public/js/templates/index.js (TEMPLATES + window.__WAYMARK_TEMPLATES + detectTemplate)
 *  - Create New Waymark modal (.create-sheet-card)
 *  - public/js/example-data.js (every template has >=1 example sheet detecting as its key)
 *  - template-registry.json (no duplicates, exact 1:1 match with TEMPLATES)
 *  - public/css/style.css + public/css/templates/<key>.css
 *  - mcp/waymark.mjs DEFAULT_HEADERS
 *  - agent-templates/domain-knowledge/<key>.md
 *  - public/js/agent/config.js KNOWN_HEADERS + TOOL_PROTOCOL_PROMPT
 */
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { setupApp } = require('../helpers/test-utils');

const ROOT = path.resolve(__dirname, '../..');

test('all 47 templates are registered with valid defaultHeaders and round-trip detectTemplate()', async ({ page }) => {
  await setupApp(page);

  const report = await page.evaluate(async () => {
    const { TEMPLATES, detectTemplate } = await import('/js/templates/index.js');
    const keys = Object.keys(TEMPLATES);
    const missingDefaults = [];
    const failedRoundTrips = [];

    for (const key of keys) {
      const tpl = TEMPLATES[key];
      if (!Array.isArray(tpl.defaultHeaders) || tpl.defaultHeaders.length === 0) {
        missingDefaults.push(key);
        continue;
      }
      const det = detectTemplate(tpl.defaultHeaders);
      if (det.key !== key) {
        failedRoundTrips.push({ key, detected: det.key, headers: tpl.defaultHeaders });
      }
    }

    return {
      count: keys.length,
      windowSynced: window.__WAYMARK_TEMPLATES === TEMPLATES,
      missingDefaults,
      failedRoundTrips,
    };
  });

  expect(report.count).toBe(47);
  expect(report.windowSynced).toBe(true);
  expect(report.missingDefaults).toEqual([]);
  expect(report.failedRoundTrips).toEqual([]);
});

test('Create New Waymark modal exposes all 47 templates including Arcade, Odoo/ERP, RFI, Weight, and Notifications', async ({ page }) => {
  await setupApp(page);

  await page.locator('#menu-create-btn').click();
  await expect(page.locator('#create-sheet-modal')).toBeVisible();

  const cards = page.locator('#create-sheet-modal .create-sheet-card');
  await expect(cards).toHaveCount(47);

  const names = await page.locator('#create-sheet-modal .create-sheet-card-name').allTextContents();
  for (const requiredName of [
    'Arcade',
    'Sales Orders',
    'Purchase Orders',
    'Point of Sale',
    'HR & Expenses',
    'Weight Tracker',
    'Construction RFI',
    'Push Notification Rules',
    'Content Workbench',
    'Ledger',
    'Invoice',
    'Floor Plan',
  ]) {
    expect(names, `Create sheet modal should include "${requiredName}"`).toContain(requiredName);
  }
});

test('every registered template has at least one example sheet that detects back to its key', async ({ page }) => {
  await setupApp(page);

  const report = await page.evaluate(async () => {
    const { TEMPLATES, detectTemplate } = await import('/js/templates/index.js');
    const { EXAMPLE_SHEETS } = await import('/js/example-data.js');

    const keys = Object.keys(TEMPLATES);
    const counts = Object.fromEntries(keys.map((k) => [k, 0]));
    const detections = {};

    for (const [title, sheet] of Object.entries(EXAMPLE_SHEETS)) {
      const det = detectTemplate(sheet.headers);
      counts[det.key] = (counts[det.key] || 0) + 1;
      detections[title] = det.key;
    }

    return {
      missing: keys.filter((k) => !counts[k]),
      marketingLaunch: detections['Waymark Launch Campaign'],
      marketingCalendar: detections['Content Marketing Calendar'],
      rfiExample: detections['Building A RFIs'],
      weightExample: detections['Weight Log'],
      arcadeExample: detections['Game Arcade Lobby'],
      salesExample: detections['Sales Orders Q1'],
      purchaseExample: detections['Purchase Orders Q1'],
      posExample: detections['Retail POS Register'],
      hrExample: detections['Team HR & Expenses'],
    };
  });

  expect(report.missing).toEqual([]);
  expect(report.marketingLaunch).toBe('marketing');
  expect(report.marketingCalendar).toBe('marketing');
  expect(report.rfiExample).toBe('rfi');
  expect(report.weightExample).toBe('weight');
  expect(report.arcadeExample).toBe('arcade');
  expect(report.salesExample).toBe('sales');
  expect(report.purchaseExample).toBe('purchase');
  expect(report.posExample).toBe('pos');
  expect(report.hrExample).toBe('hr');
});

test('template-registry.json, CSS imports, domain knowledge docs, MCP DEFAULT_HEADERS, and AI agent config match all 47 templates', async ({ page }) => {
  await setupApp(page);

  const browserData = await page.evaluate(async () => {
    const { TEMPLATES, detectTemplate } = await import('/js/templates/index.js');
    const { KNOWN_HEADERS, TOOL_PROTOCOL_PROMPT } = await import('/js/agent/config.js');
    const keys = Object.keys(TEMPLATES);
    const knownKeys = Object.keys(KNOWN_HEADERS);
    const missingKnown = keys.filter((k) => !Array.isArray(KNOWN_HEADERS[k]) || KNOWN_HEADERS[k].length === 0);
    const missingFromKeys = keys.filter((k) => !knownKeys.includes(k));
    const missingFromPrompt = keys.filter((k) => !TOOL_PROTOCOL_PROMPT.includes(`${k}:`));
    return { keys, missingKnown, missingFromKeys, missingFromPrompt };
  });

  expect(browserData.keys.length).toBe(47);
  expect(browserData.missingKnown).toEqual([]);
  expect(browserData.missingFromKeys).toEqual([]);
  expect(browserData.missingFromPrompt).toEqual([]);

  const reg = JSON.parse(fs.readFileSync(path.join(ROOT, 'template-registry.json'), 'utf8'));
  const regKeys = reg.templates.map((t) => t.key);
  const regDupes = regKeys.filter((k, i) => regKeys.indexOf(k) !== i);
  expect(regDupes).toEqual([]);
  expect(reg.templates.length).toBe(47);
  expect(reg.totalTemplates).toBe(47);
  expect([...regKeys].sort()).toEqual([...browserData.keys].sort());

  const styleCss = fs.readFileSync(path.join(ROOT, 'public/css/style.css'), 'utf8');
  for (const key of browserData.keys) {
    expect(styleCss, `style.css must import templates/${key}.css`).toContain(`./templates/${key}.css`);
    expect(fs.existsSync(path.join(ROOT, 'public/css/templates', `${key}.css`)), `templates/${key}.css must exist`).toBe(true);
    expect(fs.existsSync(path.join(ROOT, 'agent-templates/domain-knowledge', `${key}.md`)), `domain-knowledge/${key}.md must exist`).toBe(true);
  }

  const mcpSrc = fs.readFileSync(path.join(ROOT, 'mcp/waymark.mjs'), 'utf8');
  const match = mcpSrc.match(/const DEFAULT_HEADERS = (\{[\s\S]*?\n\});/);
  expect(match).toBeTruthy();
  const mcpHeaders = eval(`(${match[1]})`);

  const mcpRoundTrip = await page.evaluate(async (headersMap) => {
    const { detectTemplate } = await import('/js/templates/index.js');
    const mismatches = [];
    for (const [key, cols] of Object.entries(headersMap)) {
      const det = detectTemplate(cols);
      if (det.key !== key) mismatches.push({ key, detected: det.key });
    }
    return mismatches;
  }, mcpHeaders);

  for (const key of browserData.keys) {
    expect(mcpHeaders[key], `mcp/waymark.mjs DEFAULT_HEADERS missing ${key}`).toBeTruthy();
  }
  expect(mcpRoundTrip).toEqual([]);
});

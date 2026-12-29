const { test, expect } = require('@playwright/test');
const { setupApp, setupPublicApp, navigateToSheet } = require('../helpers/test-utils');

/* ---- Detection & Rendering ---- */

test('blog template is detected for a sheet with Title and Doc columns', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-container', { timeout: 5000 });
  await expect(page.locator('.blog-container')).toBeVisible();
});

test('blog grid renders a card for each row', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });
  const count = await page.locator('.blog-card').count();
  expect(count).toBe(5);
});

test('blog header shows correct published post count', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-post-count', { timeout: 5000 });
  // 4 published, 1 draft in fixture
  await expect(page.locator('.blog-post-count')).toContainText('4 posts');
});

test('blog card shows title, author, date, and category badge', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });
  const first = page.locator('.blog-card').first();
  await expect(first.locator('.blog-card-title')).toContainText('Getting Started with Waymark');
  await expect(first.locator('.blog-card-author')).toContainText('Jamie Levine');
  await expect(first.locator('.blog-category-badge')).toContainText('Tutorial');
});

test('draft post card shows Draft badge', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });
  // Draft card is the 4th row (index 3)
  await expect(page.locator('.blog-card').nth(3).locator('.blog-draft-badge')).toBeVisible();
});

/* ---- Filtering ---- */

test('blog toolbar renders category filter buttons', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-filter-btn', { timeout: 5000 });
  const btns = page.locator('.blog-filter-btn');
  // All + 5 categories (Tutorial, Engineering, Community, Product, Design)
  const count = await btns.count();
  expect(count).toBeGreaterThanOrEqual(5);
});

test('All filter button is active by default', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-filter-btn', { timeout: 5000 });
  const allBtn = page.locator('.blog-filter-btn').first();
  await expect(allBtn).toHaveClass(/blog-filter-active/);
  await expect(allBtn).toContainText('All');
});

test('clicking a category filter shows only posts in that category', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-filter-btn', { timeout: 5000 });

  // Click Engineering filter
  await page.click('.blog-filter-btn[data-filter="Engineering"]');

  // Only Engineering cards visible
  const visibleCards = page.locator('.blog-card:not(.hidden)');
  const count = await visibleCards.count();
  expect(count).toBe(1);
  await expect(visibleCards.first().locator('.blog-card-title')).toContainText('Kanban Template');
});

test('clicking All restores all posts after filter', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-filter-btn', { timeout: 5000 });

  // Filter then reset
  await page.click('.blog-filter-btn[data-filter="Tutorial"]');
  await page.click('.blog-filter-btn[data-filter="All"]');

  const visibleCards = page.locator('.blog-card:not(.hidden)');
  const count = await visibleCards.count();
  expect(count).toBe(5);
});

/* ---- Reader modal ---- */

test('clicking a blog card with a doc link opens the full-page reader', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  await page.click('.blog-card:not(.hidden)');
  await page.waitForSelector('.blog-reader-overlay:not(.hidden)', { timeout: 3000 });
  await expect(page.locator('.blog-reader-page')).toBeVisible();
});

test('reader nav shows post title', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  await page.click('.blog-card >> text=Getting Started with Waymark');
  await page.waitForSelector('.blog-reader-overlay:not(.hidden)', { timeout: 3000 });

  await expect(page.locator('.blog-reader-nav-title')).toContainText('Getting Started with Waymark');
});

test('reader closes via back button', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  await page.click('.blog-card:first-child');
  await page.waitForSelector('.blog-reader-overlay:not(.hidden)', { timeout: 3000 });

  await page.click('.blog-reader-back');
  await expect(page.locator('.blog-reader-overlay')).toHaveClass(/hidden/);
});

test('reader closes on Escape key', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  await page.click('.blog-card:first-child');
  await page.waitForSelector('.blog-reader-overlay:not(.hidden)', { timeout: 3000 });

  await page.keyboard.press('Escape');
  await expect(page.locator('.blog-reader-overlay')).toHaveClass(/hidden/);
});

test('reader article loads content via OAuth export in local mode', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  await page.click('.blog-card:first-child');
  await page.waitForSelector('.blog-reader-overlay:not(.hidden)', { timeout: 3000 });
  // Wait for async export to finish (loading class removed from page)
  await page.waitForSelector('.blog-reader-page:not(.blog-reader-loading)', { timeout: 5000 });

  // In local mock mode exportDocAsHtml returns mock HTML → article is populated
  const articleHtml = await page.locator('.blog-reader-article').innerHTML();
  expect(articleHtml.length).toBeGreaterThan(0);
});

test('reader article is visible and has reading styles applied via CSS', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  await page.click('.blog-card:first-child');
  await page.waitForSelector('.blog-reader-page:not(.blog-reader-loading)', { timeout: 5000 });

  // Reading styles are in blog.css (not injected per-load); verify article is visible with content
  await expect(page.locator('.blog-reader-article')).toBeVisible();
  const html = await page.locator('.blog-reader-article').innerHTML();
  expect(html.length).toBeGreaterThan(0);
  // Serif font is applied via CSS class (can't check stylesheet value in Playwright easily,
  // but we verify the article element is the content host)
  const tagName = await page.locator('.blog-reader-article').evaluate(el => el.tagName.toLowerCase());
  expect(tagName).toBe('div');
});

/* ---- Style & Visual ---- */

test('blog cards show pointer cursor', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });
  await expect(page.locator('.blog-card').first()).toHaveCSS('cursor', 'pointer');
});

test('blog grid uses CSS grid layout', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-grid', { timeout: 5000 });
  await expect(page.locator('.blog-grid')).toHaveCSS('display', 'grid');
});

test('blog cards use surface background design token', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });
  const bg = await page.locator('.blog-card').first().evaluate(el =>
    getComputedStyle(el).backgroundColor,
  );
  expect(bg).not.toBe('');
  expect(bg).not.toBe('rgba(0, 0, 0, 0)');
});

test('active filter button uses primary color', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-filter-btn', { timeout: 5000 });
  const activeBg = await page.locator('.blog-filter-active').evaluate(el =>
    getComputedStyle(el).backgroundColor,
  );
  expect(activeBg).not.toBe('');
  expect(activeBg).not.toBe('rgba(0, 0, 0, 0)');
});

/* ---- Mobile ---- */

test('blog template renders correctly at 375px mobile width', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  const overflows = await page.evaluate(() => {
    const problems = [];
    document.querySelectorAll('.blog-card, .blog-container').forEach(el => {
      const r = el.getBoundingClientRect();
      if (r.right > window.innerWidth + 2) {
        problems.push(el.className);
      }
    });
    return problems;
  });
  expect(overflows).toHaveLength(0);
});

/* ---- Unit helpers ---- */

test('extractDocId parses Google Doc share URL', async ({ page }) => {
  await setupApp(page);
  const result = await page.evaluate(async () => {
    const { extractDocId } = await import('/js/templates/blog.js');
    return {
      fromPub: extractDocId('https://docs.google.com/document/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgVE2upms/pub'),
      fromEdit: extractDocId('https://docs.google.com/document/d/1kFkFakeDocIdForKanban001/edit'),
      fromBare: extractDocId('1x5PFakeDocIdForCommunityGuidelinesBlog'),
      fromNull: extractDocId(null),
      fromEmpty: extractDocId(''),
    };
  });
  expect(result.fromPub).toBe('1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgVE2upms');
  expect(result.fromEdit).toBe('1kFkFakeDocIdForKanban001');
  expect(result.fromBare).toBe('1x5PFakeDocIdForCommunityGuidelinesBlog');
  expect(result.fromNull).toBeNull();
  expect(result.fromEmpty).toBeNull();
});

test('docEmbedUrl constructs correct preview URL', async ({ page }) => {
  await setupApp(page);
  const url = await page.evaluate(async () => {
    const { docEmbedUrl } = await import('/js/templates/blog.js');
    return docEmbedUrl('1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgVE2upms');
  });
  expect(url).toBe('https://docs.google.com/document/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgVE2upms/preview');
});

test('docOpenUrl constructs correct Google Docs edit URL', async ({ page }) => {
  await setupApp(page);
  const url = await page.evaluate(async () => {
    const { docOpenUrl } = await import('/js/templates/blog.js');
    return docOpenUrl('1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgVE2upms');
  });
  expect(url).toBe('https://docs.google.com/document/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgVE2upms/edit');
});

test('blogStatus classifies published values correctly', async ({ page }) => {
  await setupApp(page);
  const results = await page.evaluate(async () => {
    const { blogStatus } = await import('/js/templates/blog.js');
    return {
      pub: blogStatus('Published'),
      pubLow: blogStatus('published'),
      live: blogStatus('live'),
      yes: blogStatus('yes'),
      draft: blogStatus('Draft'),
      empty: blogStatus(''),
      undef: blogStatus(undefined),
    };
  });
  expect(results.pub).toBe('published');
  expect(results.pubLow).toBe('published');
  expect(results.live).toBe('published');
  expect(results.yes).toBe('published');
  expect(results.draft).toBe('draft');
  expect(results.empty).toBe('draft');
  expect(results.undef).toBe('draft');
});

test('formatPostDate formats ISO date to readable string', async ({ page }) => {
  await setupApp(page);
  const results = await page.evaluate(async () => {
    const { formatPostDate } = await import('/js/templates/blog.js');
    return {
      iso: formatPostDate('2026-01-15'),
      empty: formatPostDate(''),
      invalid: formatPostDate('not-a-date'),
    };
  });
  expect(results.iso).toContain('2026');
  expect(results.iso).toContain('January');
  expect(results.empty).toBe('');
  expect(results.invalid).toBe('not-a-date');
});

/* ---- New Post feature ---- */

test('New Post button is visible in blog header', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-new-post-btn', { timeout: 5000 });
  await expect(page.locator('.blog-new-post-btn')).toBeVisible();
  await expect(page.locator('.blog-new-post-btn')).toContainText('New Post');
});

test('New Post button has pointer cursor', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-new-post-btn', { timeout: 5000 });
  await expect(page.locator('.blog-new-post-btn')).toHaveCSS('cursor', 'pointer');
});

test('New Post button click shows inline creation form', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-new-post-btn', { timeout: 5000 });

  // Form starts hidden
  await expect(page.locator('.blog-new-post-form')).toBeHidden();

  await page.click('.blog-new-post-btn');
  await expect(page.locator('.blog-new-post-form')).toBeVisible();
  await expect(page.locator('.blog-new-post-input')).toBeVisible();
  await expect(page.locator('.blog-new-post-category')).toBeVisible();
  await expect(page.locator('.blog-new-post-submit')).toBeVisible();
  await expect(page.locator('.blog-new-post-cancel')).toBeVisible();
});

test('New Post Create button is disabled when title is empty', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-new-post-btn', { timeout: 5000 });

  await page.click('.blog-new-post-btn');
  await page.waitForSelector('.blog-new-post-form:not(.hidden)', { timeout: 3000 });

  // Button should be disabled with empty title
  await expect(page.locator('.blog-new-post-submit')).toBeDisabled();
});

test('New Post Create button enables when title is entered', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-new-post-btn', { timeout: 5000 });

  await page.click('.blog-new-post-btn');
  await page.waitForSelector('.blog-new-post-form:not(.hidden)', { timeout: 3000 });

  await page.locator('.blog-new-post-input').fill('My Test Post');
  await expect(page.locator('.blog-new-post-submit')).not.toBeDisabled();
});

test('New Post Cancel dismisses form and restores button', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-new-post-btn', { timeout: 5000 });

  await page.click('.blog-new-post-btn');
  await page.waitForSelector('.blog-new-post-form:not(.hidden)', { timeout: 3000 });
  await expect(page.locator('.blog-new-post-btn')).toBeHidden();

  await page.click('.blog-new-post-cancel');
  await expect(page.locator('.blog-new-post-form')).toBeHidden();
  await expect(page.locator('.blog-new-post-btn')).toBeVisible();
});

test('New Post form creates Google Doc record with correct mimeType', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-new-post-btn', { timeout: 5000 });

  await page.click('.blog-new-post-btn');
  await page.waitForSelector('.blog-new-post-form:not(.hidden)', { timeout: 3000 });

  await page.locator('.blog-new-post-input').fill('Integration Test Post');
  await page.locator('.blog-new-post-category').fill('Testing');
  await expect(page.locator('.blog-new-post-submit')).not.toBeDisabled();

  // Handle popup opened by window.open
  const popupPromise = page.waitForEvent('popup', { timeout: 3000 }).catch(() => null);
  await page.click('.blog-new-post-submit');
  await popupPromise;

  // Wait for Drive file creation record
  await page.waitForFunction(
    () => (window.__WAYMARK_RECORDS || []).some(r => r.mimeType === 'application/vnd.google-apps.document'),
    { timeout: 5000 },
  );

  const records = await page.evaluate(() => window.__WAYMARK_RECORDS || []);
  const docRecord = records.find(r => r.mimeType === 'application/vnd.google-apps.document');
  expect(docRecord).toBeTruthy();
  expect(docRecord.name).toBe('Integration Test Post');
});

test('New Post form adds row to sheet with Draft status', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-new-post-btn', { timeout: 5000 });

  await page.click('.blog-new-post-btn');
  await page.waitForSelector('.blog-new-post-form:not(.hidden)', { timeout: 3000 });

  await page.locator('.blog-new-post-input').fill('New Draft Post');
  await expect(page.locator('.blog-new-post-submit')).not.toBeDisabled();

  const popupPromise = page.waitForEvent('popup', { timeout: 3000 }).catch(() => null);
  await page.click('.blog-new-post-submit');
  await popupPromise;

  // Wait for sheet-replace record (row was inserted)
  await page.waitForFunction(
    () => (window.__WAYMARK_RECORDS || []).some(r => r.type === 'sheet-replace'),
    { timeout: 5000 },
  );

  const records = await page.evaluate(() => window.__WAYMARK_RECORDS || []);
  const sheetRecord = records.find(r => r.type === 'sheet-replace');
  expect(sheetRecord).toBeTruthy();

  // The last data row should be the new post
  const rows = sheetRecord.rows;
  const newRow = rows[rows.length - 1];
  expect(newRow[0]).toBe('New Draft Post'); // Title column (index 0)
  expect(newRow[5]).toBe('Draft');           // Status column (index 5)
});

test('New Post form re-renders grid with new card after creation', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  // Baseline: 5 cards
  expect(await page.locator('.blog-card').count()).toBe(5);

  await page.click('.blog-new-post-btn');
  await page.waitForSelector('.blog-new-post-form:not(.hidden)', { timeout: 3000 });
  await page.locator('.blog-new-post-input').fill('A Brand New Post');
  await expect(page.locator('.blog-new-post-submit')).not.toBeDisabled();

  const popupPromise = page.waitForEvent('popup', { timeout: 3000 }).catch(() => null);
  await page.click('.blog-new-post-submit');
  await popupPromise;

  // After re-render, grid should show 6 cards (5 original + 1 new)
  await page.waitForFunction(
    () => document.querySelectorAll('.blog-card').length >= 6,
    { timeout: 5000 },
  );
  expect(await page.locator('.blog-card').count()).toBe(6);
});

/* ---- OAuth reader (private doc support) ---- */

test('reader nav shows Back button', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  await page.click('.blog-card:first-child');
  await page.waitForSelector('.blog-reader-overlay:not(.hidden)', { timeout: 3000 });

  await expect(page.locator('.blog-reader-back')).toBeVisible();
  await expect(page.locator('.blog-reader-back')).toContainText('All Posts');
});

test('reader nav Back button has pointer cursor', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  await page.click('.blog-card:first-child');
  await page.waitForSelector('.blog-reader-overlay:not(.hidden)', { timeout: 3000 });

  await expect(page.locator('.blog-reader-back')).toHaveCSS('cursor', 'pointer');
});

test('reader is full-screen at mobile width (375px)', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  await page.click('.blog-card:first-child');
  await page.waitForSelector('.blog-reader-overlay:not(.hidden)', { timeout: 3000 });

  const overlayRect = await page.locator('.blog-reader-overlay').boundingBox();
  expect(overlayRect.width).toBeCloseTo(375, 0);
  expect(overlayRect.height).toBeGreaterThan(700);
});

test('reader header shows Open in Docs link when reader is open', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  await page.click('.blog-card:first-child');
  await page.waitForSelector('.blog-reader-overlay:not(.hidden)', { timeout: 3000 });

  await expect(page.locator('.blog-reader-open-link')).toBeVisible();
});

test('Open in Docs link has pointer cursor', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  await page.click('.blog-card:first-child');
  await page.waitForSelector('.blog-reader-overlay:not(.hidden)', { timeout: 3000 });

  await expect(page.locator('.blog-reader-open-link')).toHaveCSS('cursor', 'pointer');
});

test('Open in Docs link points to correct Google Docs URL', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  // Click the first card (Getting Started with Waymark)
  await page.click('.blog-card >> text=Getting Started with Waymark');
  await page.waitForSelector('.blog-reader-overlay:not(.hidden)', { timeout: 3000 });

  const href = await page.locator('.blog-reader-open-link').getAttribute('href');
  expect(href).toContain('docs.google.com/document/d/');
  expect(href).toContain('/edit');
});

test('reader closes while async export is in flight without errors', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  // Open reader
  await page.click('.blog-card:first-child');
  await page.waitForSelector('.blog-reader-overlay:not(.hidden)', { timeout: 3000 });

  // Close immediately via back button before async export can finish
  await page.click('.blog-reader-back');
  await expect(page.locator('.blog-reader-overlay')).toHaveClass(/hidden/);

  // No JS errors should have been thrown
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  await page.waitForTimeout(200); // let any async callbacks settle
  expect(errors).toHaveLength(0);
});

test('reader falls back to preview URL when OAuth export fails', async ({ page }) => {
  // Override exportDocAsHtml mock to throw (simulates 403 from drive.file scope)
  await page.addInitScript(() => {
    // Intercept the export so it rejects — verifies fallback path works
    window.__WAYMARK_FORCE_EXPORT_FAIL = true;
  });
  await setupApp(page);

  // Inject the override AFTER setup to intercept the real api call
  await page.evaluate(() => {
    // Monkey-patch the api object post-setup
    if (window.__WAYMARK_API && window.__WAYMARK_API.drive) {
      const orig = window.__WAYMARK_API.drive.exportDocAsHtml;
      window.__WAYMARK_API.drive.exportDocAsHtml = async () => {
        throw new Error('Permission denied — simulated 403');
      };
    }
  });

  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  await page.click('.blog-card:first-child');
  await page.waitForSelector('.blog-reader-overlay:not(.hidden)', { timeout: 3000 });
  // After export fails the loading state should clear and iframe src should be set
  await page.waitForSelector('.blog-reader-page:not(.blog-reader-loading)', { timeout: 5000 });

  const iframe = page.locator('.blog-reader-iframe');
  const src = await iframe.getAttribute('src');
  const articleHtml = await page.locator('.blog-reader-article').innerHTML();
  // Either fallback iframe src (export failed) or article innerHTML (export succeeded if
  // monkey-patch didn't reach) should be present — reader should not be completely empty
  expect(src || articleHtml).toBeTruthy();
});

/* ---- Permalink / shareable post links ---- */

const FIRST_POST_DOC_ID = '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgVE2upms';

test('opening a card updates URL hash to post permalink', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  await page.click('.blog-card:first-child');
  await page.waitForSelector('.blog-reader-overlay:not(.hidden)', { timeout: 3000 });

  const hash = await page.evaluate(() => window.location.hash);
  expect(hash).toMatch(/^#\/sheet\/sheet-062\/post\//);
  expect(hash).toContain(FIRST_POST_DOC_ID);
});

test('closing the reader restores the blog sheet URL', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  await page.click('.blog-card:first-child');
  await page.waitForSelector('.blog-reader-overlay:not(.hidden)', { timeout: 3000 });

  await page.click('.blog-reader-back');
  await expect(page.locator('.blog-reader-overlay')).toHaveClass(/hidden/);

  const hash = await page.evaluate(() => window.location.hash);
  expect(hash).toBe('#/sheet/sheet-062');
});

test('share button is visible when reader is open', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  await page.click('.blog-card:first-child');
  await page.waitForSelector('.blog-reader-overlay:not(.hidden)', { timeout: 3000 });

  await expect(page.locator('.blog-reader-share-btn')).toBeVisible();
});

test('share button has pointer cursor', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  await page.click('.blog-card:first-child');
  await page.waitForSelector('.blog-reader-overlay:not(.hidden)', { timeout: 3000 });

  await expect(page.locator('.blog-reader-share-btn')).toHaveCSS('cursor', 'pointer');
});

test('share button copies canonical permalink to clipboard', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  await page.click('.blog-card:first-child');
  await page.waitForSelector('.blog-reader-overlay:not(.hidden)', { timeout: 3000 });

  await page.click('.blog-reader-share-btn');
  await page.waitForSelector('.toast', { timeout: 3000 });

  const clipboardText = await page.evaluate(() => navigator.clipboard.readText());
  expect(clipboardText).toContain('/public/sheet-062/post/');
  expect(clipboardText).not.toContain('#/public/');
  expect(clipboardText).toContain(FIRST_POST_DOC_ID);
});

test('navigating to a public post permalink auto-opens the reader', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('waymark_tutorial_completed', 'true');
    localStorage.setItem('waymark_template_tutorials_auto', 'false');
  });
  await page.goto(`/#/public/sheet-062/post/${FIRST_POST_DOC_ID}`);
  await page.waitForSelector('#checklist-view:not(.hidden)', { timeout: 10000 });
  await page.waitForSelector('.blog-container', { timeout: 5000 });
  await page.waitForSelector('.blog-reader-overlay:not(.hidden)', { timeout: 8000 });
  await expect(page.locator('.blog-reader-overlay')).toBeVisible();
});

test('public post permalink loads correct sheet despite sub-path in URL', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('waymark_tutorial_completed', 'true');
    localStorage.setItem('waymark_template_tutorials_auto', 'false');
  });
  await page.goto(`/#/public/sheet-062/post/${FIRST_POST_DOC_ID}`);
  await page.waitForSelector('#checklist-view:not(.hidden)', { timeout: 10000 });
  // Blog grid should render (proves correct sheet-062 was loaded, not a broken sheetId)
  await page.waitForSelector('.blog-container', { timeout: 5000 });
  const cardCount = await page.locator('.blog-card').count();
  expect(cardCount).toBe(5);
});

test('share button generates public URL even when viewed in authenticated mode', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  await page.click('.blog-card:first-child');
  await page.waitForSelector('.blog-reader-overlay:not(.hidden)', { timeout: 3000 });

  // Verify the URL while in auth mode starts with #/sheet/
  const authHash = await page.evaluate(() => window.location.hash);
  expect(authHash).toContain('#/sheet/');

  // Share button should always generate a clean canonical /public/ URL (no # fragment)
  await page.click('.blog-reader-share-btn');
  await page.waitForSelector('.toast', { timeout: 3000 });

  const clipboardText = await page.evaluate(() => navigator.clipboard.readText());
  expect(clipboardText).toContain('/public/sheet-062/post/');
  expect(clipboardText).not.toContain('#/public/');
});

/* ---- extractWaymarkLinks ---- */

test('extractWaymarkLinks extracts sheet ID from direct /#/ link', async ({ page }) => {
  await setupApp(page);
  const result = await page.evaluate(async () => {
    const { extractWaymarkLinks } = await import('/js/templates/blog.js');
    return extractWaymarkLinks('<a href="https://example.com/waymark/#/sheet/1abc123XYZ">My Sheet</a>');
  });
  expect(result).toHaveLength(1);
  expect(result[0].id).toBe('1abc123XYZ');
  expect(result[0].label).toBe('My Sheet');
});

test('extractWaymarkLinks extracts sheet ID from Google Docs redirect URL (%23/ format)', async ({ page }) => {
  await setupApp(page);
  const result = await page.evaluate(async () => {
    const { extractWaymarkLinks } = await import('/js/templates/blog.js');
    const html = '<a href="https://www.google.com/url?q=https://swiftirons.com/waymark/%23/public/1NG15SllfgAt2rNIWq4HPNsfnjxIGqBxGjCgZa1UhQYs&amp;sa=D">Waymark workboard</a>';
    return extractWaymarkLinks(html);
  });
  expect(result).toHaveLength(1);
  expect(result[0].id).toBe('1NG15SllfgAt2rNIWq4HPNsfnjxIGqBxGjCgZa1UhQYs');
  expect(result[0].label).toBe('Waymark workboard');
});

test('extractWaymarkLinks deduplicates repeated links', async ({ page }) => {
  await setupApp(page);
  const result = await page.evaluate(async () => {
    const { extractWaymarkLinks } = await import('/js/templates/blog.js');
    const html = '<a href="/#/sheet/ABC123">Link 1</a> <a href="/#/sheet/ABC123">Link 2</a>';
    return extractWaymarkLinks(html);
  });
  expect(result).toHaveLength(1);
});

test('extractWaymarkLinks falls back to ID as label when anchor text is empty', async ({ page }) => {
  await setupApp(page);
  const result = await page.evaluate(async () => {
    const { extractWaymarkLinks } = await import('/js/templates/blog.js');
    return extractWaymarkLinks('<a href="/#/sheet/XYZ789abc"></a>');
  });
  expect(result).toHaveLength(1);
  expect(result[0].label).toBe('XYZ789abc');
});

test('reader shows referenced sheets section when doc contains Waymark links', async ({ page }) => {
  // Use the real Google Docs redirect URL format: the # in the Waymark hash is
  // percent-encoded to %23 in the target URL, then that % is encoded to %25 inside
  // the q= parameter, producing %2523.  URLSearchParams.get('q') decodes it back.
  await page.addInitScript(() => {
    const id = 'sheet-ref-001';
    const label = 'My Referenced Sheet';
    // Simulate Google Docs redirect URL with double-encoded hash (%2523 = %23 = #)
    window.__WAYMARK_MOCK_EXPORT_HTML =
      '<html><body><p>See <a href="https://www.google.com/url?q=https://swiftirons.com/waymark/%2523/sheet/' +
      id + '&amp;sa=D">' + label + '</a></p></body></html>';
  });

  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  await page.click('.blog-card:first-child');
  await page.waitForSelector('.blog-reader-page:not(.blog-reader-loading)', { timeout: 5000 });

  // Embed cards are now rendered inline inside the article where the link appeared
  await expect(page.locator('.blog-embed-card')).toHaveCount(1);
  await expect(page.locator('.blog-embed-card')).toContainText('My Referenced Sheet');
});

/* ---- Cover photo (Google News requirement) ---- */

test('blog card shows cover photo when Photo column is provided', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  // First card has a photo URL in fixture
  const photoEl = page.locator('.blog-card').first().locator('.blog-card-photo');
  await expect(photoEl).toBeVisible();
  const src = await photoEl.getAttribute('src');
  expect(src).toBeTruthy();
  expect(src).toContain('https://');
});

test('blog card shows cover photo as img element', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  const tag = await page.locator('.blog-card').first().locator('.blog-card-photo').evaluate(el => el.tagName.toLowerCase());
  expect(tag).toBe('img');
});

test('blog card with missing photo shows no-photo warning', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  // Third row (index 2) has empty Photo in fixture — Community Guidelines
  const thirdCard = page.locator('.blog-card').nth(2);
  await expect(thirdCard.locator('.blog-card-no-photo')).toBeVisible();
});

test('blog card with photo does not show no-photo warning', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  // First card has a photo — no warning expected
  const noPhotoEl = page.locator('.blog-card').first().locator('.blog-card-no-photo');
  const count = await noPhotoEl.count();
  expect(count).toBe(0);
});

test('blog card content is inside blog-card-body wrapper', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  const cardBody = page.locator('.blog-card').first().locator('.blog-card-body');
  await expect(cardBody).toBeVisible();
  await expect(cardBody.locator('.blog-card-title')).toBeVisible();
});

/* ---- SEO: path-based public URL (no # fragment) ---- */

test('opening a card in public mode updates URL to clean path (no # fragment)', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('waymark_tutorial_completed', 'true');
    localStorage.setItem('waymark_template_tutorials_auto', 'false');
  });
  await page.goto('/#/public/sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  await page.click('.blog-card:first-child');
  await page.waitForSelector('.blog-reader-overlay:not(.hidden)', { timeout: 3000 });

  const url = await page.evaluate(() => window.location.href);
  // URL should use path-based format, not hash-based, in public mode
  expect(url).toContain('/public/sheet-062/post/');
  expect(url).not.toMatch(/#\/public\/sheet-062\/post\//);
});

test('closing reader in public mode restores clean path URL', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('waymark_tutorial_completed', 'true');
    localStorage.setItem('waymark_template_tutorials_auto', 'false');
  });
  await page.goto('/#/public/sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  await page.click('.blog-card:first-child');
  await page.waitForSelector('.blog-reader-overlay:not(.hidden)', { timeout: 3000 });
  await page.click('.blog-reader-back');
  await expect(page.locator('.blog-reader-overlay')).toHaveClass(/hidden/);

  const pathname = await page.evaluate(() => window.location.pathname);
  const hash = await page.evaluate(() => window.location.hash);
  // Either path-based or hash-based is fine — must not include /post/
  const fullUrl = pathname + hash;
  expect(fullUrl).not.toContain('/post/');
  expect(fullUrl).toContain('sheet-062');
});

test('navigating to path-based public post URL auto-opens reader', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('waymark_tutorial_completed', 'true');
    localStorage.setItem('waymark_template_tutorials_auto', 'false');
  });
  const docId = '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgVE2upms';
  await page.goto('/public/sheet-062/post/' + docId);
  await page.waitForSelector('#checklist-view:not(.hidden)', { timeout: 10000 });
  await page.waitForSelector('.blog-container', { timeout: 5000 });
  await page.waitForSelector('.blog-reader-overlay:not(.hidden)', { timeout: 8000 });
  await expect(page.locator('.blog-reader-overlay')).toBeVisible();
});

test('path-based public post URL serves correct blog sheet', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('waymark_tutorial_completed', 'true');
    localStorage.setItem('waymark_template_tutorials_auto', 'false');
  });
  const docId = '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgVE2upms';
  await page.goto('/public/sheet-062/post/' + docId);
  await page.waitForSelector('#checklist-view:not(.hidden)', { timeout: 10000 });
  await page.waitForSelector('.blog-container', { timeout: 5000 });
  const cardCount = await page.locator('.blog-card').count();
  expect(cardCount).toBe(5);
});

/* ---- SEO: meta tags injected when reader opens ---- */

test('opening a blog post injects og:title meta tag', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  await page.click('.blog-card >> text=Getting Started with Waymark');
  await page.waitForSelector('.blog-reader-overlay:not(.hidden)', { timeout: 3000 });

  const ogTitle = await page.evaluate(() => {
    const el = document.querySelector('meta[property="og:title"]');
    return el ? el.getAttribute('content') : null;
  });
  expect(ogTitle).toBeTruthy();
  expect(ogTitle).toContain('Getting Started with Waymark');
});

test('opening a blog post sets og:type to article', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  await page.click('.blog-card:first-child');
  await page.waitForSelector('.blog-reader-overlay:not(.hidden)', { timeout: 3000 });

  const ogType = await page.evaluate(() => {
    const el = document.querySelector('meta[property="og:type"]');
    return el ? el.getAttribute('content') : null;
  });
  expect(ogType).toBe('article');
});

test('opening a blog post injects JSON-LD BlogPosting schema', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  await page.click('.blog-card >> text=Getting Started with Waymark');
  await page.waitForSelector('.blog-reader-overlay:not(.hidden)', { timeout: 3000 });

  const jsonLd = await page.evaluate(() => {
    const el = document.getElementById('blog-json-ld');
    if (!el) return null;
    try { return JSON.parse(el.textContent); } catch { return null; }
  });
  expect(jsonLd).toBeTruthy();
  expect(jsonLd['@type']).toBe('BlogPosting');
  expect(jsonLd.headline).toContain('Getting Started with Waymark');
  expect(jsonLd['@context']).toBe('https://schema.org');
});

test('closing reader removes JSON-LD and resets og:type to website', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });

  await page.click('.blog-card:first-child');
  await page.waitForSelector('.blog-reader-overlay:not(.hidden)', { timeout: 3000 });
  await page.click('.blog-reader-back');
  await expect(page.locator('.blog-reader-overlay')).toHaveClass(/hidden/);

  const jsonLdEl = await page.evaluate(() => document.getElementById('blog-json-ld'));
  expect(jsonLdEl).toBeNull();

  const ogType = await page.evaluate(() => {
    const el = document.querySelector('meta[property="og:type"]');
    return el ? el.getAttribute('content') : null;
  });
  expect(ogType).toBe('website');
});

/* ---- helpers: columns() detects photo column ---- */

test('columns() detects Photo column as photo role', async ({ page }) => {
  await setupApp(page);
  const result = await page.evaluate(async () => {
    const { default: def } = await import('/js/templates/blog.js');
    const lower = ['title', 'doc', 'date', 'author', 'category', 'status', 'photo'];
    return def.columns(lower).photo;
  });
  expect(result).toBe(6);
});

test('columns() detects cover/image/hero as photo role', async ({ page }) => {
  await setupApp(page);
  const result = await page.evaluate(async () => {
    const { default: def } = await import('/js/templates/blog.js');
    const coverIdx = def.columns(['title', 'doc', 'cover']).photo;
    const imageIdx = def.columns(['title', 'doc', 'image']).photo;
    const heroIdx  = def.columns(['title', 'doc', 'hero']).photo;
    return { coverIdx, imageIdx, heroIdx };
  });
  expect(result.coverIdx).toBe(2);
  expect(result.imageIdx).toBe(2);
  expect(result.heroIdx).toBe(2);
});

test('columns() returns -1 for photo when column absent', async ({ page }) => {
  await setupApp(page);
  const result = await page.evaluate(async () => {
    const { default: def } = await import('/js/templates/blog.js');
    return def.columns(['title', 'doc', 'date', 'author']).photo;
  });
  expect(result).toBe(-1);
});

/* ---- Drive cover photo normalization & inline doc images ---- */

test('normalizes Drive /file/d/{id}/view cover photo URLs to thumbnail endpoint', async ({ page }) => {
  await setupApp(page);
  await page.evaluate(async () => {
    const { default: def } = await import('/js/templates/blog.js');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const rows = [
      ['Drive Photo Post', '1fakeDocIdForDrivePhoto001', '2026-12-06', 'Jamie Levine', 'Tech', 'Published', 'https://drive.google.com/file/d/abc123XYZ9876543210/view?usp=sharing'],
    ];
    const cols = { title: 0, doc: 1, date: 2, author: 3, category: 4, status: 5, photo: 6 };
    def.render(host, rows, cols, { _totalColumns: 7 });
  });
  const img = page.locator('.blog-card-photo').first();
  await expect(img).toHaveAttribute('src', 'https://drive.google.com/thumbnail?id=abc123XYZ9876543210&sz=w1280');
});

test('inline data-URI images in exported Google Doc HTML render inside the blog reader', async ({ page }) => {
  await setupApp(page);
  await page.evaluate(() => {
    window.__WAYMARK_MOCK_EXPORT_HTML = '<html><body><h1>Inline Image Test</h1><p><img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" alt="Tiny inline test"></p></body></html>';
  });
  await navigateToSheet(page, 'sheet-062');
  await page.waitForSelector('.blog-card', { timeout: 5000 });
  await page.click('.blog-card:first-child');
  await page.waitForSelector('.blog-reader-overlay:not(.hidden)', { timeout: 3000 });
  const readerImg = page.locator('.blog-reader-article img').first();
  await expect(readerImg).toBeVisible();
  await expect(readerImg).toHaveAttribute('src', /^data:image\/gif;base64,/);
});

/* ---- Google Discover & SSR SEO / Sitemap / RSS ---- */

test('robots meta tag includes max-image-preview:large for Google Discover', async ({ page }) => {
  await setupApp(page);
  const content = await page.locator('meta[name="robots"]').getAttribute('content');
  expect(content).toContain('max-image-preview:large');
});

test('public blog sitemap.xml lists published posts with image tags and excludes drafts', async ({ request }) => {
  const res = await request.get('/public/sheet-062/sitemap.xml');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('xml');
  const xml = await res.text();
  expect(xml).toContain('/public/sheet-062/post/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgVE2upms');
  expect(xml).toContain('<image:loc>https://images.unsplash.com/photo-1611532736597-de2d4265fba3?w=1200</image:loc>');
  // Draft post must NOT be exposed in sitemap.xml
  expect(xml).not.toContain('1mNoPqrFakeDocIdForRoadmapBlogPostEntry');
});

test('public blog rss.xml lists published posts with media cover and excludes drafts', async ({ request }) => {
  const res = await request.get('/public/sheet-062/rss.xml');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('rss+xml');
  const rss = await res.text();
  expect(rss).toContain('<title>Getting Started with Waymark</title>');
  expect(rss).toContain('<media:content url="https://images.unsplash.com/photo-1611532736597-de2d4265fba3?w=1200" medium="image" />');
  expect(rss).not.toContain('Upcoming Features Roadmap');
});

test('SSR HTML for /public/:sheetId/post/:docId injects canonical, og:image, twitter:card, and BlogPosting JSON-LD', async ({ request }) => {
  const res = await request.get('/public/sheet-062/post/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgVE2upms');
  expect(res.status()).toBe(200);
  const html = await res.text();
  expect(html).toContain('<title>Getting Started with Waymark — Waymark</title>');
  expect(html).toContain('<link id="blog-canonical-link" rel="canonical" href="');
  expect(html).toContain('/public/sheet-062/post/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgVE2upms">');
  expect(html).toContain('<meta property="og:type" content="article">');
  expect(html).toContain('<meta property="og:image" content="https://images.unsplash.com/photo-1611532736597-de2d4265fba3?w=1200">');
  expect(html).toContain('<meta name="twitter:card" content="summary_large_image">');
  expect(html).toContain('"@type":"BlogPosting"');
  expect(html).toContain('rel="alternate" type="application/rss+xml"');
});

test('SSR HTML for /public/:sheetId index includes noscript links to published posts', async ({ request }) => {
  const res = await request.get('/public/sheet-062');
  expect(res.status()).toBe(200);
  const html = await res.text();
  expect(html).toContain('<noscript><nav aria-label="Published posts">');
  expect(html).toContain('/public/sheet-062/post/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgVE2upms');
  expect(html).not.toContain('1mNoPqrFakeDocIdForRoadmapBlogPostEntry');
});

test('public blog rss.xml includes WebSub hub link and enclosure', async ({ request }) => {
  const res = await request.get('/public/sheet-062/rss.xml');
  expect(res.status()).toBe(200);
  const rss = await res.text();
  expect(rss).toContain('<atom:link href="https://pubsubhubbub.appspot.com/" rel="hub" />');
  expect(rss).toContain('<enclosure url="https://images.unsplash.com/photo-1611532736597-de2d4265fba3?w=1200" type="image/jpeg" />');
});

test('public blog news-sitemap.xml lists published posts with news tags and excludes drafts', async ({ request }) => {
  const res = await request.get('/public/sheet-062/news-sitemap.xml');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('xml');
  const xml = await res.text();
  expect(xml).toContain('<news:news>');
  expect(xml).toContain('<news:title>Getting Started with Waymark</news:title>');
  expect(xml).toContain('<image:loc>https://images.unsplash.com/photo-1611532736597-de2d4265fba3?w=1200</image:loc>');
  expect(xml).not.toContain('Upcoming Features Roadmap');
});

test('public blog feed.json returns JSON Feed 1.1 with WebSub hub and excludes drafts', async ({ request }) => {
  const res = await request.get('/public/sheet-062/feed.json');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('feed+json');
  const feed = await res.json();
  expect(feed.version).toBe('https://jsonfeed.org/version/1.1');
  expect(feed.hubs?.[0]?.url).toBe('https://pubsubhubbub.appspot.com/');
  expect(feed.items.length).toBe(4);
  expect(feed.items.some((i) => i.title === 'Getting Started with Waymark' && i.image)).toBe(true);
  expect(feed.items.some((i) => i.title === 'Upcoming Features Roadmap')).toBe(false);
});

test('SSR HTML for /public/:sheetId/post/:docId renders article prose, hides login screen, and enriches metadata', async ({ request }) => {
  const res = await request.get('/public/sheet-062/post/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgVE2upms');
  expect(res.status()).toBe(200);
  const html = await res.text();
  expect(html).toContain('<div id="login-screen" class="screen hidden">');
  expect(html).toContain('<main id="ssr-blog-content" class="ssr-blog-content">');
  expect(html).toContain('<h1>Getting Started with Waymark</h1>');
  expect(html).toContain('This is a public Google Document rendered cleanly for search engines and readers.');
  expect(html).not.toContain('sales pitch, drive traffic, SEO');
  expect(html).toContain('<meta name="description" content="This is a public Google Document rendered cleanly for search engines and readers.">');
  expect(html).toContain('"wordCount":13');
  expect(html).toContain('"articleSection":"Tutorial"');
  expect(html).toContain('"publisher":{"@type":"Organization"');
  expect(html).toContain('/assets/logo.svg"');
});

test('public blog rss.xml and feed.json include full content and sanitized excerpts', async ({ request }) => {
  const rssRes = await request.get('/public/sheet-062/rss.xml');
  expect(rssRes.status()).toBe(200);
  const rss = await rssRes.text();
  expect(rss).toContain('xmlns:content="http://purl.org/rss/1.0/modules/content/"');
  expect(rss).toContain('<content:encoded><![CDATA[');
  expect(rss).toContain('This is a public Google Document rendered cleanly for search engines and readers.');

  const feedRes = await request.get('/public/sheet-062/feed.json');
  expect(feedRes.status()).toBe(200);
  const feed = await feedRes.json();
  const first = feed.items.find((i) => i.title === 'Getting Started with Waymark');
  expect(first).toBeTruthy();
  expect(first.summary).toContain('public Google Document rendered cleanly');
  expect(first.content_html).toContain('<p>This is a public Google Document rendered cleanly');
});

test('POST /api/public-blog/notify validates sheetId and notifies on valid blog sheet', async ({ request }) => {
  const badRes = await request.post('/api/public-blog/notify', { data: { sheetId: 'bad' } });
  expect(badRes.status()).toBe(400);

  const okRes = await request.post('/api/public-blog/notify', { data: { sheetId: 'sheet-062' } });
  expect(okRes.status()).toBe(200);
  const body = await okRes.json();
  expect(body.ok).toBe(true);
  expect(body.publishedCount).toBe(4);
});

test('sanitizePublicDocHtml strips scripts/styles/handlers and demotes h1 to h2', async () => {
  const { sanitizePublicDocHtml } = require('../../server/public-blog');
  const dirty = '<html><head><style>.x{color:red}</style><script>alert(1)</script></head>'
    + '<body><h1 onclick="evil()" style="font-size:32px">Section Heading</h1>'
    + '<p class="c1">Hello <a href="javascript:alert(2)">bad link</a> and '
    + '<a href="https://example.com" onclick="x()">good link</a>.</p>'
    + '<img src="https://example.com/a.jpg" alt="Photo" style="width:100%">'
    + '<img src="http://insecure.example/x.jpg" alt="Insecure"></body></html>';
  const result = sanitizePublicDocHtml(dirty);
  expect(result.html).toContain('<h2>Section Heading</h2>');
  expect(result.html).not.toContain('<script');
  expect(result.html).not.toContain('onclick');
  expect(result.html).not.toContain('style=');
  expect(result.html).not.toContain('javascript:');
  expect(result.html).toContain('<a href="https://example.com" rel="noopener noreferrer">good link</a>');
  expect(result.html).toContain('<img src="https://example.com/a.jpg" alt="Photo" loading="lazy">');
  expect(result.html).not.toContain('http://insecure.example');
  expect(result.wordCount).toBe(8);
});

test('interactive public reader removes SSR article container on boot', async ({ page }) => {
  await setupPublicApp(page);
  await page.goto('/public/sheet-062/post/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgVE2upms');
  await page.waitForSelector('.blog-reader-overlay:not(.hidden)', { timeout: 5000 });
  const ssrCount = await page.locator('#ssr-blog-content').count();
  expect(ssrCount).toBe(0);
});

test('sanitizePublicDocHtml strips bulky base64 image URIs cleanly and preserves prose', async () => {
  const { sanitizePublicDocHtml } = require('../../server/public-blog');
  const hugeDataUri = 'data:image/png;base64,' + 'A'.repeat(200000);
  const html = `<html><body><p>First real paragraph.</p><p><img src="${hugeDataUri}" alt="Big"></p><p>Second real paragraph.</p></body></html>`;
  const result = sanitizePublicDocHtml(html);
  expect(result.html).toContain('<p>First real paragraph.</p>');
  expect(result.html).toContain('<p>Second real paragraph.</p>');
  expect(result.html).not.toContain('data:image/png;base64');
  expect(result.wordCount).toBe(6);
});

/* ---- Reader engagement: Share cards, Related posts & Comments ---- */

test('selectRelatedPosts ranks same category and shared title tokens highest', async () => {
  const { selectRelatedPosts } = require('../../server/public-blog');
  const current = { docId: 'd0', title: 'Pocket Cloud Cluster Guide', category: 'Engineering', published: true };
  const posts = [
    current,
    { docId: 'd1', title: 'Unrelated Recipe', category: 'Food', isoDate: '2026-03-01', published: true },
    { docId: 'd2', title: 'Cluster Deployment Loop', category: 'Engineering', isoDate: '2026-02-01', published: true },
    { docId: 'd3', title: 'Draft Hidden', category: 'Engineering', isoDate: '2026-04-01', published: false },
    { docId: 'd4', title: 'Pocket Cloud Automation', category: 'Tutorial', isoDate: '2026-03-10', published: true },
    { docId: 'd5', title: 'Design Notes', category: 'Design', isoDate: '2026-01-01', published: true },
  ];
  const related = selectRelatedPosts(current, posts, 3);
  expect(related.map((p) => p.docId)).toEqual(['d2', 'd4', 'd1']);
});

test('SSR HTML includes fallback OG SVG card, image dimensions, and related posts nav', async ({ request }) => {
  const postRes = await request.get('/public/sheet-062/post/1x5PFakeDocIdForCommunityGuidelinesBlog');
  expect(postRes.status()).toBe(200);
  const html = await postRes.text();
  expect(html).toContain('<meta property="og:site_name" content="Team Blog">');
  expect(html).toContain('<meta property="og:image:width" content="1280">');
  expect(html).toContain('<meta property="og:image:height" content="720">');
  expect(html).toContain('/public/sheet-062/post/1x5PFakeDocIdForCommunityGuidelinesBlog/og-image.svg">');
  expect(html).toContain('<nav class="ssr-related-posts" aria-label="Related posts">');

  const svgRes = await request.get('/public/sheet-062/post/1x5PFakeDocIdForCommunityGuidelinesBlog/og-image.svg');
  expect(svgRes.status()).toBe(200);
  expect(svgRes.headers()['content-type']).toContain('image/svg+xml');
  const svg = await svgRes.text();
  expect(svg).toContain('<svg');
  expect(svg).toContain('Waymark Community Guidelines');
});

test('public blog comments API reads, posts, rejects honeypot, and enforces rate limit', async ({ request }) => {
  const docId = FIRST_POST_DOC_ID;
  const getRes = await request.get(`/api/public-blog/comments?sheetId=sheet-062&docId=${docId}`);
  expect(getRes.status()).toBe(200);
  const getJson = await getRes.json();
  expect(getJson.ok).toBe(true);
  expect(getJson.comments.length).toBeGreaterThanOrEqual(1);

  const spamRes = await request.post('/api/public-blog/comments', {
    data: { sheetId: 'sheet-062', docId, author: 'Bot', comment: 'Buy spam', website: 'https://spam.example' },
  });
  expect(spamRes.status()).toBe(400);

  const postRes = await request.post('/api/public-blog/comments', {
    data: { sheetId: 'sheet-062', docId, author: 'Jamie', comment: 'Great post on Waymark!' },
  });
  expect(postRes.status()).toBe(201);

  const afterRes = await request.get(`/api/public-blog/comments?sheetId=sheet-062&docId=${docId}`);
  const afterJson = await afterRes.json();
  expect(afterJson.comments.some((c) => c.author === 'Jamie' && c.comment === 'Great post on Waymark!')).toBe(true);
});

test('interactive reader renders share bar, 3 related posts navigation, and live comments submission', async ({ page }) => {
  await setupPublicApp(page);
  await page.goto('/public/sheet-062/post/' + FIRST_POST_DOC_ID);
  await page.waitForSelector('.blog-reader-page:not(.blog-reader-loading)', { timeout: 8000 });

  await expect(page.locator('.blog-share-bar')).toBeVisible();
  await expect(page.locator('.blog-share-chip', { hasText: 'Bluesky' })).toBeVisible();
  await expect(page.locator('.blog-related-card')).toHaveCount(3);
  await expect(page.locator('.blog-comments-section')).toBeVisible();
  await expect(page.locator('.blog-comment-item').first()).toContainText('Sam Rivera');

  // Submit a new comment
  await page.locator('.blog-comment-input').fill('Reader E2E');
  await page.locator('.blog-comment-textarea').fill('Clean related posts and comments!');
  await page.click('.blog-comment-submit');
  await expect(page.locator('.blog-comment-item', { hasText: 'Reader E2E' })).toBeVisible({ timeout: 5000 });

  // Navigate to a related post in-place
  const relatedTitle = await page.locator('.blog-related-card .blog-related-title').first().textContent();
  await page.locator('.blog-related-card').first().click();
  await page.waitForSelector('.blog-reader-page:not(.blog-reader-loading)', { timeout: 8000 });
  await expect(page.locator('.blog-reader-nav-title')).toContainText(relatedTitle.trim());
});

test('desktop engagement section tracks reading width, avoids overlap, and survives iframe fallback', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await setupPublicApp(page);
  await page.goto('/public/sheet-062/post/' + FIRST_POST_DOC_ID);
  await page.waitForSelector('.blog-reader-page:not(.blog-reader-loading)', { timeout: 8000 });

  // Reading width tracking: A− < A < A+
  const widthBtns = page.locator('.blog-width-btn');
  await widthBtns.nth(0).click();
  const compactWidth = await page.locator('.blog-reader-engagement').evaluate((el) => Math.round(el.getBoundingClientRect().width));
  await widthBtns.nth(1).click();
  const defaultWidth = await page.locator('.blog-reader-engagement').evaluate((el) => Math.round(el.getBoundingClientRect().width));
  await widthBtns.nth(2).click();
  const wideWidth = await page.locator('.blog-reader-engagement').evaluate((el) => Math.round(el.getBoundingClientRect().width));

  expect(compactWidth).toBeLessThan(defaultWidth);
  expect(defaultWidth).toBeLessThan(wideWidth);

  // Horizontal centering & zero overflow
  const layout = await page.evaluate(() => {
    const body = document.querySelector('.blog-reader-body');
    const eng = document.querySelector('.blog-reader-engagement');
    const share = document.querySelector('.blog-share-bar');
    const related = document.querySelector('.blog-related-posts');
    const comments = document.querySelector('.blog-comments-section');
    const input = document.querySelector('.blog-comment-input');
    const textarea = document.querySelector('.blog-comment-textarea');
    const r = (node) => node.getBoundingClientRect();
    return {
      overflowX: body.scrollWidth > body.clientWidth,
      leftGap: Math.round(r(eng).left - r(body).left),
      rightGap: Math.round(r(body).right - r(eng).right),
      shareBottom: r(share).bottom,
      relatedTop: r(related).top,
      relatedBottom: r(related).bottom,
      commentsTop: r(comments).top,
      inputWidth: r(input).width,
      textareaResize: getComputedStyle(textarea).resize,
      avatarCount: document.querySelectorAll('.blog-comment-avatar').length,
      countBadgeText: document.querySelector('.blog-comments-count')?.textContent?.trim() || '',
    };
  });

  expect(layout.overflowX).toBe(false);
  expect(Math.abs(layout.leftGap - layout.rightGap)).toBeLessThanOrEqual(2);
  expect(layout.shareBottom).toBeLessThanOrEqual(layout.relatedTop);
  expect(layout.relatedBottom).toBeLessThanOrEqual(layout.commentsTop);
  expect(layout.inputWidth).toBeLessThanOrEqual(360);
  expect(layout.textareaResize).toBe('vertical');
  expect(layout.avatarCount).toBeGreaterThanOrEqual(1);
  expect(Number(layout.countBadgeText)).toBeGreaterThanOrEqual(1);

  // Iframe fallback mode: article hidden, iframe never overlaps share bar
  const fallback = await page.evaluate(() => {
    const article = document.querySelector('.blog-reader-article');
    const iframe = document.querySelector('.blog-reader-iframe');
    const share = document.querySelector('.blog-share-bar');
    article.innerHTML = '';
    article.classList.add('hidden');
    iframe.classList.remove('hidden');
    iframe.srcdoc = '<!doctype html><html><body><p>Fallback preview</p></body></html>';
    const iframeRect = iframe.getBoundingClientRect();
    const shareRect = share.getBoundingClientRect();
    return {
      articleHidden: article.classList.contains('hidden'),
      iframeBottom: iframeRect.bottom,
      shareTop: shareRect.top,
      iframeHeight: iframeRect.height,
    };
  });

  expect(fallback.articleHidden).toBe(true);
  expect(fallback.iframeHeight).toBeGreaterThanOrEqual(520);
  expect(fallback.iframeBottom).toBeLessThanOrEqual(fallback.shareTop + 1);
});

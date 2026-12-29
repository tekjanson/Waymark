/* ============================================================
   templates/blog.js — Blog template
   Renders a Google Sheet of blog posts (linked to Google Docs)
   as a card grid. Clicking a card opens an embedded reader
   using the Google Docs publish URL in a sandboxed iframe.
   ============================================================ */

import { getRaw, setRaw, el, cell, registerTemplate, delegateEvent, showToast, getUserName, createGoogleDoc, exportDocAsHtml, exportDocAsHtmlPublic, copyToClipboard, extractDriveFileId, loadDriveImage, getSheetData, appendSheetRows } from './shared.js';

/* ---------- Helpers ---------- */

/** Google Doc ID pattern (20-44 alphanumeric + underscores/hyphens) */
const DOC_ID_RE = /[a-zA-Z0-9_-]{20,44}/;

/**
 * Extract a Google Doc ID from a URL or bare ID.
 * Supports:
 *   - docs.google.com/document/d/{id}/...
 *   - drive.google.com/file/d/{id}/...
 *   - Bare IDs (20-44 chars)
 * @param {string} raw
 * @returns {string|null}
 */
export function extractDocId(raw) {
  if (!raw) return null;
  const trimmed = raw.trim();
  // Extract from /d/{id}/ URL pattern
  const slashD = trimmed.match(/\/d\/([a-zA-Z0-9_-]{20,44})/);
  if (slashD) return slashD[1];
  // Bare ID
  if (DOC_ID_RE.test(trimmed) && !/[\s/]/.test(trimmed)) return trimmed;
  return null;
}

/**
 * Build the preview URL for a Google Doc — works for published docs,
 * link-shared docs, and private docs accessible via the user's browser session.
 * This replaces the old /pub?embedded=true URL which required explicit web publishing.
 * @param {string} docId
 * @returns {string}
 */
export function docEmbedUrl(docId) {
  return `https://docs.google.com/document/d/${docId}/preview`;
}

/**
 * Build the direct Google Docs edit URL for the "Open in Google Docs" fallback.
 * @param {string} docId
 * @returns {string}
 */
export function docOpenUrl(docId) {
  return `https://docs.google.com/document/d/${docId}/edit`;
}

/**
 * Normalize a blog cover photo URL so Google Drive sharing links
 * (e.g. drive.google.com/file/d/{id}/view, /open?id=, /uc?id=)
 * resolve directly to the Drive image thumbnail endpoint.
 * @param {string} rawUrl
 * @returns {string}
 */
export function normalizeBlogPhotoUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  const fileId = extractDriveFileId(trimmed);
  if (fileId) return `https://drive.google.com/thumbnail?id=${fileId}&sz=w1280`;
  return trimmed;
}

/**
 * Classify a Status cell value.
 * @param {string} v
 * @returns {'published'|'draft'}
 */
export function blogStatus(v) {
  if (!v) return 'draft';
  return /^(published|public|live|yes|true|done)$/i.test(v.trim())
    ? 'published'
    : 'draft';
}

/**
 * Format a date string as "Month DD, YYYY".
 * @param {string} v
 * @returns {string}
 */
export function formatPostDate(v) {
  if (!v) return '';
  try {
    const d = new Date(v);
    if (isNaN(d.getTime())) return v;
    return d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  } catch (_) { return v; }
}

/* ---------- SEO meta helpers ---------- */

/**
 * Find or create a `<meta property="{prop}">` element and set its content.
 * Passing null/empty removes the content attribute.
 * @param {string} prop
 * @param {string|null} content
 */
function setMetaProp(prop, content) {
  let el = document.querySelector(`meta[property="${prop}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute('property', prop);
    document.head.appendChild(el);
  }
  if (content) el.setAttribute('content', content);
  else el.removeAttribute('content');
}

/** Saved page title so we can restore it when the reader closes. */
let _originalTitle = '';

/**
 * Inject Open Graph + JSON-LD meta for the current blog post.
 * Called by showReader() when a post opens.
 * @param {{ title:string, date:string, author:string, photo:string, sheetId:string, docId:string }} post
 */
function injectPostMeta(post) {
  if (!_originalTitle) _originalTitle = document.title;
  const base = window.__WAYMARK_BASE || '';
  const canonicalUrl = window.location.origin + base +
    '/public/' + post.sheetId + '/post/' + post.docId;

  document.title = post.title ? post.title + ' — Waymark' : document.title;
  setMetaProp('og:title', post.title || null);
  setMetaProp('og:type', 'article');
  setMetaProp('og:url', canonicalUrl);
  setMetaProp('og:image', post.photo || null);
  setMetaProp('article:author', post.author || null);
  if (post.date) {
    // Store ISO date (YYYY-MM-DD) as article:published_time
    try {
      const d = new Date(post.date);
      if (!isNaN(d.getTime())) {
        setMetaProp('article:published_time', d.toISOString());
      }
    } catch (_) { /* ignore */ }
  }

  // Canonical link
  let canon = document.getElementById('blog-canonical-link');
  if (!canon) {
    canon = document.createElement('link');
    canon.id = 'blog-canonical-link';
    canon.rel = 'canonical';
    document.head.appendChild(canon);
  }
  canon.href = canonicalUrl;

  // JSON-LD BlogPosting structured data
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: post.title || '',
    description: post.summary || undefined,
    datePublished: post.date || undefined,
    author: post.author
      ? {
          '@type': 'Person',
          name: post.author,
          ...(/^https?:\/\//i.test(post.authorUrl || '') ? { url: post.authorUrl } : {}),
        }
      : undefined,
    image: post.photo || undefined,
    url: canonicalUrl,
    publisher: {
      '@type': 'Organization',
      name: 'Waymark',
      logo: {
        '@type': 'ImageObject',
        url: window.location.origin + base + '/assets/logo.svg',
      },
    },
  };
  // Remove undefined keys (clean JSON)
  Object.keys(jsonLd).forEach(k => { if (jsonLd[k] === undefined) delete jsonLd[k]; });

  let script = document.getElementById('blog-json-ld');
  if (!script) {
    script = document.createElement('script');
    script.id = 'blog-json-ld';
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(jsonLd);
}

/**
 * Restore page title and remove post-specific meta/canonical/JSON-LD.
 * Called by hideReader().
 */
function clearPostMeta() {
  if (_originalTitle) { document.title = _originalTitle; _originalTitle = ''; }
  setMetaProp('og:title', null);
  setMetaProp('og:type', 'website');
  setMetaProp('og:url', null);
  setMetaProp('og:image', null);
  setMetaProp('article:author', null);
  setMetaProp('article:published_time', null);
  const canon = document.getElementById('blog-canonical-link');
  if (canon) canon.remove();
  const script = document.getElementById('blog-json-ld');
  if (script) script.remove();
}


/**
 * Sanitize Google Docs HTML for safe inline rendering.
 * Strips scripts, styles, event handlers, and Google-specific class/id attributes.
 * Extracts body content only.
 * @param {string} rawHtml
 * @returns {string}
 */
function sanitizeDocHtml(rawHtml) {
  let html = rawHtml
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<link\b[^>]*>/gi, '')
    .replace(/\son\w+="[^"]*"/gi, '')
    .replace(/\son\w+='[^']*'/gi, '')
    .replace(/ style="[^"]*"/gi, '')
    .replace(/ class="[^"]*"/gi, '')
    .replace(/ id="[^"]*"/gi, '');
  const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  return bodyMatch ? bodyMatch[1] : html;
}

/**
 * Walk the rendered article DOM and replace any Waymark links with inline embed cards.
 * Called after setting article.innerHTML so we can work with real DOM nodes.
 * @param {HTMLElement} articleEl
 * @param {boolean} isPublic
 */
function inlineEmbeds(articleEl, isPublic) {
  // Leading / is optional: handles /#/public/ID, #/public/ID, %23/public/ID
  const WAYMARK_HREF_RE = /(?:\/)?(#|%23)\/(sheet|public)\/([a-zA-Z0-9_-]+)/;

  /**
   * Return the best URL string to run the regex against, or null to skip.
   *
   * Handles three cases:
   *  1. Google redirect  https://www.google.com/url?q=ENCODED  → decode q= param
   *  2. Relative hash    #/public/ID or #/sheet/ID             → use anchor.href (browser resolves to absolute)
   *  3. Absolute URL     https://swiftirons.com/waymark/#/…    → use as-is
   *
   * Intentionally returns null for empty hrefs, document-internal anchors (#heading),
   * and other relative paths — using anchor.href for those would resolve to the current
   * page URL (which contains the blog template sheet ID in its hash), causing false matches.
   */
  function resolveHref(anchor) {
    const raw = anchor.getAttribute('href') || '';
    if (!raw) return null;

    // Case 1: Google Docs wraps external links in a google.com/url redirect
    if (raw.includes('google.com/url')) {
      try {
        const q = new URL(raw).searchParams.get('q');
        if (q) return q;
      } catch { /* fall through */ }
      const qm = raw.match(/[?&]q=([^&]+)/);
      if (qm) {
        try { return decodeURIComponent(qm[1]); } catch { return qm[1]; }
      }
      return null;
    }

    // Case 2: href starts with # — a real Waymark hash link like #/public/ID
    // anchor.href is the browser-resolved absolute URL (safe to use here because
    // we know it's a hash-relative link, not an empty/path-relative one).
    if (raw.startsWith('#')) return anchor.href || raw;

    // Case 3: absolute URL (http/https) — use as-is
    if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;

    // Anything else (path-relative, protocol-relative, etc.) — skip
    return null;
  }

  const seen = new Set();
  for (const a of [...articleEl.querySelectorAll('a[href]')]) {
    const href = resolveHref(a);
    if (!href) continue;
    const m = WAYMARK_HREF_RE.exec(href);
    if (!m) continue;
    const linkType = m[2]; // 'sheet' or 'public'  (group 1 is the # char)
    const id = m[3];
    if (seen.has(id)) {
      // Duplicate link to same sheet — silently remove it
      a.parentNode.removeChild(a);
      continue;
    }
    seen.add(id);
    // A /#/public/ link is always fetched publicly regardless of viewer mode.
    // A /#/sheet/ link uses the viewer's current auth context.
    const embedIsPublic = linkType === 'public' || isPublic;
    const label = a.textContent.trim() || id;
    const embedBody = el('div', { className: 'blog-embed-body' });
    const openHash = (embedIsPublic ? '/public/' : '/sheet/') + id;
    const header = el('div', { className: 'blog-embed-header' }, [
      el('span', { className: 'blog-embed-title' }, ['\u{1F4CA} ', label]),
      el('a', {
        className: 'blog-embed-open-link',
        href: '/#' + openHash,
        on: { click(e) { e.preventDefault(); hideReader(); window.location.hash = openHash; } },
      }, ['Open full view \u2192']),
    ]);
    const card = el('div', { className: 'blog-embed-card' }, [header, embedBody]);
    a.parentNode.replaceChild(card, a);
    // Extract card out of any inline container (e.g. <p>) to be a direct article child.
    // This lets the CSS grid full-bleed rule (grid-column: 1 / -1) apply.
    const cardParent = card.parentNode;
    if (cardParent !== articleEl) {
      const after = cardParent.cloneNode(false);
      let n = card.nextSibling;
      while (n) { const nx = n.nextSibling; after.appendChild(n); n = nx; }
      cardParent.after(card);
      if (after.hasChildNodes()) card.after(after);
      if (!cardParent.hasChildNodes() || cardParent.textContent.trim() === '') cardParent.remove();
    }
    if (window.__waymarkEmbedSheet) {
      window.__waymarkEmbedSheet(id, embedBody, { isPublic: embedIsPublic });
    }
  }
}

/**
 * Extract /#/sheet/{id} links from the exported HTML.
 * These are rendered as "Referenced Sheets" cards below the article.
 */
export function extractWaymarkLinks(html) {
  // Match anchors whose href contains /#/ (direct) or %23/ (URL-encoded, from Google Docs redirect)
  // before sheet/{id} or public/{id}. Returns [{id, label}] so cards can show the link text.
  const ANCHOR_RE = /<a\s[^>]*href=["'][^"']*(?:\/#|%23)\/(?:sheet|public)\/([a-zA-Z0-9_-]+)[^>]*>([\s\S]*?)<\/a>/gi;
  const seen = new Set();
  const results = [];
  let m;
  while ((m = ANCHOR_RE.exec(html)) !== null) {
    const id = m[1];
    if (seen.has(id)) continue;
    seen.add(id);
    const label = m[2].replace(/<[^>]+>/g, '').trim() || id;
    results.push({ id, label });
  }
  return results;
}

/**
 * Build the clean SEO canonical URL for a public blog post (no hash fragment).
 * @param {string} sheetId
 * @param {string} docId
 * @returns {string}
 */
export function buildCanonicalPostUrl(sheetId, docId) {
  const base = window.__WAYMARK_BASE || '';
  return `${window.location.origin}${base}/public/${encodeURIComponent(sheetId)}/post/${encodeURIComponent(docId)}`;
}

const CLIENT_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'how', 'from', 'that', 'this', 'your', 'into', 'our',
  'why', 'what', 'when', 'where', 'are', 'was', 'were', 'been', 'have', 'has', 'had',
  'not', 'but', 'you', 'all', 'can', 'about', 'using', 'via', 'new',
]);

function clientTitleTokens(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !CLIENT_STOP_WORDS.has(w));
}

/**
 * Select up to `limit` related published posts by category, title overlap, and recency.
 * @param {string} currentDocId
 * @param {Object} currentPost
 * @param {Array<Object>} allPosts
 * @param {number} [limit]
 * @returns {Array<Object>}
 */
export function selectRelatedPostsClient(currentDocId, currentPost, allPosts = [], limit = 3) {
  const curCat = String(currentPost?.category || '').trim().toLowerCase();
  const curTokens = new Set(clientTitleTokens(currentPost?.title || ''));
  return (allPosts || [])
    .filter((p) => p && p.docId && p.docId !== currentDocId && p.status === 'published')
    .map((p) => {
      let score = 0;
      const pCat = String(p.category || '').trim().toLowerCase();
      if (curCat && pCat && curCat === pCat) score += 4;
      for (const t of clientTitleTokens(p.title)) {
        if (curTokens.has(t)) score += 1;
      }
      return { post: p, score, dateKey: String(p.date || '') };
    })
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : b.dateKey.localeCompare(a.dateKey)))
    .slice(0, limit)
    .map((item) => item.post);
}

/* ---------- Full-page reader ---------- */

let _reader = null;
let _showCount = 0;     // incremented on showReader/hideReader to cancel stale async loads
let _currentSheetId = null;
let _currentDocId = null;
let _blogReturnHash = null;
let _currentBlogPosts = [];
let _sheetCommentsId = '';

// Reading width + font size presets. Stored as index in localStorage.
const READING_MODES = [
  { col: '520px',               font: '14px', label: 'A−', hint: 'Compact' },
  { col: '700px',               font: '16px', label: 'A',  hint: 'Comfortable' },
  { col: '940px',               font: '18px', label: 'A+', hint: 'Wide' },
  { col: 'calc(100% - 64px)',   font: '18px', label: '⊞',  hint: 'Full width' },
];
const BLOG_WIDTH_KEY = 'waymark-blog-width';

function getReadingModeIdx() {
  const v = parseInt(getRaw(BLOG_WIDTH_KEY) || '1', 10);
  return isNaN(v) ? 1 : Math.min(Math.max(v, 0), READING_MODES.length - 1);
}

function applyReadingMode(article, idx, btns) {
  const mode = READING_MODES[idx];
  article.style.setProperty('--blog-col', mode.col);
  article.style.setProperty('--blog-font', mode.font);
  if (article.parentElement) {
    article.parentElement.style.setProperty('--blog-col', mode.col);
  }
  setRaw(BLOG_WIDTH_KEY, String(idx));
  btns.forEach((b, i) => b.classList.toggle('blog-width-btn-active', i === idx));
}

/** Build or retrieve the singleton full-page reader. */
function getReader() {
  if (!_reader) {
    // Article: shows sanitized Google Docs content inline
    const article = el('div', { className: 'blog-reader-article' });

    // Fallback iframe: shown only when OAuth export fails.
    // Always loads https://docs.google.com/document/d/{id}/preview — a fixed
    // cross-origin URL.  Do NOT sandbox: sandboxing sets origin to null, which
    // breaks Google's own scripts (font cache, confirm(), frame access) without
    // providing any real security gain since the URL is never user-controlled to
    // a same-origin path.
    const iframe = el('iframe', {
      className: 'blog-reader-iframe hidden',
      referrerpolicy: 'no-referrer',
      title: 'Blog post reader',
    });

    const navTitle = el('div', { className: 'blog-reader-nav-title' });

    const openLink = el('a', {
      className: 'blog-reader-open-link',
      target: '_blank',
      rel: 'noopener noreferrer',
      title: 'Open in Google Docs',
    }, ['↗ Open in Docs']);

    const shareBtn = el('button', {
      type: 'button',
      className: 'blog-reader-share-btn',
      title: 'Copy canonical link',
      on: {
        async click() {
          if (!_currentSheetId || !_currentDocId) return;
          const shareUrl = buildCanonicalPostUrl(_currentSheetId, _currentDocId);
          const ok = await copyToClipboard(shareUrl);
          showToast(ok ? 'Link copied!' : 'Could not copy link', ok ? 'success' : 'error');
        },
      },
    }, ['🔗 Share']);

    const backBtn = el('button', {
      type: 'button',
      className: 'blog-reader-back',
      on: { click: () => hideReader() },
    }, ['← All Posts']);

    // Reading width controls
    const widthBtns = READING_MODES.map((mode, idx) =>
      el('button', {
        type: 'button',
        className: 'blog-width-btn',
        title: mode.hint,
        on: { click: () => applyReadingMode(article, idx, widthBtns) },
      }, [mode.label]),
    );
    const widthGroup = el('div', { className: 'blog-width-group' }, widthBtns);

    const nav = el('nav', { className: 'blog-reader-nav' }, [backBtn, navTitle, widthGroup, shareBtn, openLink]);

    const engagement = el('div', { className: 'blog-reader-engagement' });
    const body = el('div', { className: 'blog-reader-body' }, [article, iframe, engagement]);
    const page = el('div', { className: 'blog-reader-page' }, [nav, body]);
    const overlay = el('div', { className: 'blog-reader-overlay hidden' }, [page]);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !overlay.classList.contains('hidden')) hideReader();
    });

    document.body.appendChild(overlay);
    _reader = { overlay, iframe, article, engagement, navTitle, openLink, body, page, widthBtns };
  }
  return _reader;
}

function buildSocialShareBar(sheetId, docId, titleText) {
  const canonicalUrl = buildCanonicalPostUrl(sheetId, docId);
  const base = window.__WAYMARK_BASE || '';
  const rssUrl = `${window.location.origin}${base}/public/${encodeURIComponent(sheetId)}/rss.xml`;
  const u = encodeURIComponent(canonicalUrl);
  const t = encodeURIComponent(titleText || 'Waymark Blog');
  const bskyText = encodeURIComponent(`${titleText || 'Waymark Blog'} — ${canonicalUrl}`);

  const copyBtn = el('button', {
    type: 'button',
    className: 'blog-share-chip blog-share-chip-primary',
    on: {
      async click() {
        const ok = await copyToClipboard(canonicalUrl);
        showToast(ok ? 'Canonical link copied!' : 'Could not copy link', ok ? 'success' : 'error');
      },
    },
  }, ['Copy Link']);

  const shareItems = [
    { label: 'Bluesky', href: `https://bsky.app/intent/compose?text=${bskyText}` },
    { label: 'X / Twitter', href: `https://twitter.com/intent/tweet?text=${t}&url=${u}` },
    { label: 'Reddit', href: `https://www.reddit.com/submit?url=${u}&title=${t}` },
    { label: 'LinkedIn', href: `https://www.linkedin.com/sharing/share-offsite/?url=${u}` },
    { label: 'Hacker News', href: `https://news.ycombinator.com/submitlink?u=${u}&t=${t}` },
    { label: 'RSS', href: rssUrl },
  ];

  const chips = el('div', { className: 'blog-share-chips' }, [
    copyBtn,
    ...shareItems.map((item) =>
      el('a', {
        className: 'blog-share-chip',
        href: item.href,
        target: '_blank',
        rel: 'noopener noreferrer',
      }, [item.label])
    ),
  ]);

  return el('nav', { className: 'blog-share-bar', 'aria-label': 'Share this post' }, [
    el('span', { className: 'blog-share-label' }, ['Share']),
    chips,
  ]);
}

function buildRelatedPostsSection(currentDocId, postData, sheetId) {
  const related = selectRelatedPostsClient(currentDocId, postData, _currentBlogPosts, 3);
  if (!related.length) return null;

  const cards = related.map((rp) => {
    const metaParts = [rp.author, formatPostDate(rp.date)].filter(Boolean).join(' · ');
    return el('button', {
      type: 'button',
      className: 'blog-related-card',
      on: {
        click() {
          showReader(rp.docId, rp.title, metaParts, sheetId, rp);
        },
      },
    }, [
      rp.category ? el('span', { className: 'blog-category-badge' }, [rp.category]) : null,
      el('span', { className: 'blog-related-title' }, [rp.title]),
      metaParts ? el('span', { className: 'blog-related-meta' }, [metaParts]) : null,
    ].filter(Boolean));
  });

  return el('section', { className: 'blog-related-posts', 'aria-label': 'Related posts' }, [
    el('h2', { className: 'blog-section-heading' }, ['Related Posts']),
    el('div', { className: 'blog-related-grid' }, cards),
  ]);
}

function resolveBskyAtUri(raw) {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (val.startsWith('at://')) return val;
  const m = val.match(/bsky\.app\/profile\/([^/]+)\/post\/([a-zA-Z0-9]+)/);
  if (m) return `at://${m[1]}/app.bsky.feed.post/${m[2]}`;
  return '';
}

function buildCommentsSection(sheetId, docId, postData, myCount) {
  const base = window.__WAYMARK_BASE || '';
  const isPublic = document.body.classList.contains('waymark-public');
  const commentsSheetId = postData?.commentsSheet || _sheetCommentsId || '';
  const bskyUri = resolveBskyAtUri(postData?.blueskyThread || '');

  const section = el('section', { className: 'blog-comments-section', 'aria-label': 'Comments' });
  const countEl = el('span', { className: 'blog-comments-count hidden' });
  const titleGroup = el('div', { className: 'blog-comments-title-group' }, [
    el('h2', { className: 'blog-section-heading' }, ['Discussion']),
    countEl,
  ]);
  const headingRow = el('div', { className: 'blog-comments-header' }, [titleGroup]);
  const waymarkPane = el('div', { className: 'blog-comments-pane' });
  const bskyPane = el('div', { className: 'blog-comments-pane hidden' });

  if (bskyUri) {
    const wmTab = el('button', { type: 'button', className: 'blog-comments-tab blog-comments-tab-active' }, ['Waymark Comments']);
    const bskyTab = el('button', { type: 'button', className: 'blog-comments-tab' }, ['Bluesky Replies']);
    wmTab.addEventListener('click', () => {
      wmTab.classList.add('blog-comments-tab-active');
      bskyTab.classList.remove('blog-comments-tab-active');
      waymarkPane.classList.remove('hidden');
      bskyPane.classList.add('hidden');
    });
    bskyTab.addEventListener('click', () => {
      bskyTab.classList.add('blog-comments-tab-active');
      wmTab.classList.remove('blog-comments-tab-active');
      bskyPane.classList.remove('hidden');
      waymarkPane.classList.add('hidden');
    });
    headingRow.appendChild(el('div', { className: 'blog-comments-tabs' }, [wmTab, bskyTab]));
  }

  section.append(headingRow, waymarkPane);
  if (bskyUri) section.appendChild(bskyPane);

  const listEl = el('div', { className: 'blog-comments-list' }, [
    el('p', { className: 'blog-comments-status' }, ['Loading comments…']),
  ]);

  const nameInput = el('input', {
    type: 'text',
    className: 'blog-comment-input',
    placeholder: 'Your name',
    'aria-label': 'Comment author name',
    value: (!isPublic && getUserName()) || '',
    maxLength: 80,
    required: true,
  });
  const textInput = el('textarea', {
    className: 'blog-comment-textarea',
    placeholder: 'Share a thought or question…',
    'aria-label': 'Comment text',
    rows: 3,
    maxLength: 2000,
    required: true,
  });
  const hpInput = el('input', {
    type: 'text',
    className: 'blog-comment-honeypot',
    name: 'website',
    tabIndex: -1,
    autocomplete: 'off',
    'aria-hidden': 'true',
    'aria-label': 'Leave blank',
  });
  const submitBtn = el('button', { type: 'submit', className: 'blog-comment-submit' }, ['Post Comment']);
  const formStatusEl = el('div', { className: 'blog-comments-status' });
  const formEl = el('form', { className: 'blog-comment-form' }, [
    hpInput,
    nameInput,
    textInput,
    el('div', { className: 'blog-comment-actions' }, [submitBtn, formStatusEl]),
  ]);

  waymarkPane.append(listEl, formEl);

  function renderCommentsList(comments) {
    listEl.innerHTML = '';
    if (comments && comments.length > 0) {
      countEl.textContent = String(comments.length);
      countEl.classList.remove('hidden');
    } else {
      countEl.classList.add('hidden');
    }
    if (!comments || comments.length === 0) {
      listEl.appendChild(el('p', { className: 'blog-comments-empty' }, ['No comments yet. Start the conversation below.']));
      return;
    }
    for (const c of comments) {
      const initial = (c.author || 'R').trim().charAt(0).toUpperCase() || 'R';
      listEl.appendChild(
        el('article', { className: 'blog-comment-item' }, [
          el('div', { className: 'blog-comment-meta' }, [
            el('span', { className: 'blog-comment-avatar', 'aria-hidden': 'true' }, [initial]),
            el('strong', { className: 'blog-comment-author' }, [c.author || 'Reader']),
            c.date ? el('span', { className: 'blog-comment-date' }, [c.date]) : null,
          ].filter(Boolean)),
          el('p', { className: 'blog-comment-body' }, [c.comment || '']),
        ])
      );
    }
  }

  let activeSheetMeta = null;

  async function loadComments() {
    try {
      if (!isPublic && commentsSheetId) {
        const sheetData = await getSheetData(commentsSheetId);
        if (myCount !== _showCount) return;
        activeSheetMeta = sheetData;
        const rows = sheetData?.values || [];
        const headers = (rows[0] || []).map((h) => String(h || '').trim().toLowerCase());
        const docCol = headers.findIndex((h) => /^(doc.?id|doc|post.?id|article)$/.test(h));
        const authorCol = Math.max(0, headers.findIndex((h) => /^(author|name|by|user)$/.test(h)));
        const commentCol = Math.max(1, headers.findIndex((h) => /^(comment|message|body|text)$/.test(h)));
        const dateCol = headers.findIndex((h) => /^(date|created|when|timestamp)$/.test(h));
        const parsed = [];
        for (const r of rows.slice(1)) {
          if (docCol >= 0 && String(r[docCol] || '').trim() !== docId) continue;
          const author = String(r[authorCol] || '').trim();
          const comment = String(r[commentCol] || '').trim();
          if (author && comment) {
            parsed.push({ author, comment, date: dateCol >= 0 ? String(r[dateCol] || '').trim() : '' });
          }
        }
        renderCommentsList(parsed);
        return;
      }

      const qs = new URLSearchParams({ sheetId, docId });
      if (commentsSheetId) qs.set('commentsSheetId', commentsSheetId);
      const res = await fetch(`${base}/api/public-blog/comments?${qs.toString()}`);
      if (myCount !== _showCount) return;
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        listEl.innerHTML = '';
        listEl.appendChild(el('p', { className: 'blog-comments-empty' }, ['Comments unavailable right now.']));
        return;
      }
      renderCommentsList(data.comments || []);
    } catch {
      if (myCount !== _showCount) return;
      listEl.innerHTML = '';
      listEl.appendChild(el('p', { className: 'blog-comments-empty' }, ['Comments unavailable right now.']));
    }
  }

  formEl.addEventListener('submit', async (e) => {
    e.preventDefault();
    const author = nameInput.value.trim();
    const comment = textInput.value.trim();
    if (!author || !comment) return;
    submitBtn.disabled = true;
    formStatusEl.textContent = 'Posting…';
    try {
      if (!isPublic && commentsSheetId && activeSheetMeta) {
        const today = new Date().toISOString().slice(0, 10);
        const headers = (activeSheetMeta.values?.[0] || []).map((h) => String(h || '').trim().toLowerCase());
        const hasDocCol = headers.some((h) => /^(doc.?id|doc|post.?id|article)$/.test(h));
        const row = hasDocCol ? [docId, author, comment, today, 'Published'] : [author, comment, today];
        await appendSheetRows(commentsSheetId, activeSheetMeta.sheetTitle || 'Sheet1', [row]);
        textInput.value = '';
        formStatusEl.textContent = 'Comment added.';
        await loadComments();
        return;
      }

      const res = await fetch(`${base}/api/public-blog/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sheetId,
          commentsSheetId,
          docId,
          author,
          comment,
          website: hpInput.value,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        formStatusEl.textContent = data.error || `Could not post comment (HTTP ${res.status})`;
        return;
      }
      textInput.value = '';
      formStatusEl.textContent = 'Comment posted.';
      await loadComments();
    } catch (err) {
      formStatusEl.textContent = err.message || 'Could not post comment.';
    } finally {
      submitBtn.disabled = false;
    }
  });

  loadComments();

  if (bskyUri) {
    bskyPane.appendChild(el('p', { className: 'blog-comments-status' }, ['Loading Bluesky replies…']));
    const bskyPostLink = /^https?:\/\//i.test(postData?.blueskyThread || '')
      ? postData.blueskyThread
      : 'https://bsky.app';
    fetch(`https://public.api.bsky.app/xrpc/app.bsky.feed.getPostThread?uri=${encodeURIComponent(bskyUri)}&depth=2`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (myCount !== _showCount) return;
        bskyPane.innerHTML = '';
        const replies = Array.isArray(data?.thread?.replies) ? data.thread.replies : [];
        if (replies.length === 0) {
          bskyPane.appendChild(el('p', { className: 'blog-comments-empty' }, ['No Bluesky replies yet.']));
        } else {
          const bskyList = el('div', { className: 'blog-comments-list' });
          for (const r of replies.slice(0, 15)) {
            const post = r?.post;
            if (!post?.record?.text) continue;
            const handle = post.author?.displayName || post.author?.handle || 'Bluesky user';
            const initial = String(handle).trim().charAt(0).toUpperCase() || 'B';
            bskyList.appendChild(
              el('article', { className: 'blog-comment-item' }, [
                el('div', { className: 'blog-comment-meta' }, [
                  el('span', { className: 'blog-comment-avatar', 'aria-hidden': 'true' }, [initial]),
                  el('strong', { className: 'blog-comment-author' }, [handle]),
                  post.author?.handle ? el('span', { className: 'blog-comment-date' }, [`@${post.author.handle}`]) : null,
                ].filter(Boolean)),
                el('p', { className: 'blog-comment-body' }, [post.record.text]),
              ])
            );
          }
          bskyPane.appendChild(bskyList);
        }
        bskyPane.appendChild(
          el('div', { className: 'blog-comments-bsky-footer' }, [
            el('a', { className: 'blog-share-chip', href: bskyPostLink, target: '_blank', rel: 'noopener noreferrer' }, ['Reply on Bluesky ↗']),
          ])
        );
      })
      .catch(() => {
        if (myCount !== _showCount) return;
        bskyPane.innerHTML = '';
        bskyPane.appendChild(el('p', { className: 'blog-comments-empty' }, ['Could not load Bluesky replies right now.']));
      });
  }

  return section;
}

async function showReader(docId, titleText, metaText, sheetId, postData) {
  const myCount = ++_showCount;
  const r = getReader();
  r.navTitle.textContent = titleText || '';
  r.openLink.href = docOpenUrl(docId);
  // Restore saved reading width
  applyReadingMode(r.article, getReadingModeIdx(), r.widthBtns);

  // Store for share button and URL management
  _currentDocId = docId;
  if (sheetId) _currentSheetId = sheetId;

  // Update URL to reflect the open post (silent — no hashchange/popstate event)
  if (_currentSheetId) {
    const isPublic = document.body.classList.contains('waymark-public');
    const base = window.__WAYMARK_BASE || '';
    const currentHash = window.location.hash;
    const currentPathname = window.location.pathname.replace(base, '');

    // Save the return URL (where to go when the reader is closed)
    if (!currentHash.includes('/post/') && !currentPathname.includes('/post/')) {
      if (isPublic && currentPathname.startsWith('/public/')) {
        // Came from a clean path URL — preserve path on return
        _blogReturnHash = base + '/public/' + _currentSheetId;
      } else {
        const prefix = isPublic ? '#/public/' : '#/sheet/';
        _blogReturnHash = currentHash || (prefix + _currentSheetId);
      }
    }

    if (isPublic) {
      // Public mode: use clean path-based URL (no # fragment) so search engine
      // bots can crawl individual post URLs.
      history.pushState(null, '', base + '/public/' + _currentSheetId + '/post/' + docId);
    } else {
      // Authenticated mode: keep hash-based URL (existing behaviour)
      history.replaceState(null, '', '#/sheet/' + _currentSheetId + '/post/' + docId);
    }

    // Inject SEO meta tags + JSON-LD for this post
    injectPostMeta({
      title: titleText || '',
      date: postData && postData.date ? postData.date : '',
      author: postData && postData.author ? postData.author : '',
      authorUrl: postData && postData.authorUrl ? postData.authorUrl : '',
      summary: postData && postData.summary ? postData.summary : '',
      photo: postData && postData.photo ? postData.photo : '',
      sheetId: _currentSheetId,
      docId,
    });
  }

  r.overlay.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  if (r.body) r.body.scrollTop = 0;

  // Reset article + iframe + engagement state
  r.article.innerHTML = '';
  r.article.classList.remove('hidden');
  r.iframe.src = '';
  r.iframe.removeAttribute('srcdoc');
  r.iframe.classList.add('hidden');
  if (r.engagement) r.engagement.innerHTML = '';
  r.page.classList.add('blog-reader-loading');

  try {
    const isPublicReader = document.body.classList.contains('waymark-public');
    // Public mode: use server-side proxy to fetch published doc (no OAuth needed).
    // Authenticated mode: use Drive API which works for private docs too.
    const rawHtml = isPublicReader
      ? await exportDocAsHtmlPublic(docId)
      : await exportDocAsHtml(docId);
    if (myCount !== _showCount) return;
    const isPublicRef = isPublicReader;
    r.article.innerHTML = sanitizeDocHtml(rawHtml);
    inlineEmbeds(r.article, isPublicRef);
    // Detect and promote the document title to a styled editorial heading.
    // Google Docs exports the doc title as <h1> (or sometimes <p>) — the first
    // non-empty element that doesn't contain an embed card is the title.
    const firstTitleEl = [...r.article.children].find(
      c => c.textContent.trim() &&
           !c.classList.contains('blog-embed-card') &&
           !c.querySelector('.blog-embed-card'),
    );
    if (firstTitleEl) {
      if (firstTitleEl.tagName !== 'H1') {
        const h1 = document.createElement('h1');
        h1.innerHTML = firstTitleEl.innerHTML;
        firstTitleEl.replaceWith(h1);
        h1.classList.add('blog-doc-title');
      } else {
        firstTitleEl.classList.add('blog-doc-title');
      }
    }
  } catch (_) {
    if (myCount !== _showCount) return;
    // OAuth export failed — fall back to preview iframe
    r.article.innerHTML = '';
    r.article.classList.add('hidden');
    r.iframe.removeAttribute('sandbox');
    r.iframe.src = docEmbedUrl(docId);
    r.iframe.classList.remove('hidden');
  } finally {
    if (myCount === _showCount) {
      r.page.classList.remove('blog-reader-loading');
      if (r.engagement && _currentSheetId && docId) {
        r.engagement.innerHTML = '';
        r.engagement.appendChild(buildSocialShareBar(_currentSheetId, docId, titleText));
        const relatedSec = buildRelatedPostsSection(docId, postData || {}, _currentSheetId);
        if (relatedSec) r.engagement.appendChild(relatedSec);
        r.engagement.appendChild(buildCommentsSection(_currentSheetId, docId, postData || {}, myCount));
      }
    }
  }
}

function hideReader() {
  if (!_reader) return;
  _showCount++; // cancel any in-flight export
  _reader.overlay.classList.add('hidden');
  _reader.article.innerHTML = '';
  if (_reader.engagement) _reader.engagement.innerHTML = '';
  _reader.iframe.src = '';
  _reader.iframe.classList.add('hidden');
  document.body.style.overflow = '';

  // Clear SEO meta tags injected for this post
  clearPostMeta();

  // Restore URL to blog list (silent — no hashchange/popstate event).
  // When arriving via a /post/ permalink, _blogReturnHash may be null —
  // construct the return URL from _currentSheetId so "← All Posts" always
  // navigates correctly, using path-based URLs for public mode.
  const returnUrl = _blogReturnHash || (() => {
    if (!_currentSheetId) return null;
    const isPublic = document.body.classList.contains('waymark-public');
    const base = window.__WAYMARK_BASE || '';
    return isPublic
      ? base + '/public/' + _currentSheetId       // path-based for SEO
      : '#/sheet/' + _currentSheetId;             // hash-based for authenticated
  })();
  if (returnUrl) history.replaceState(null, '', returnUrl);
  _blogReturnHash = null;
  _currentDocId = null;
}

/* ---------- Template definition ---------- */

const definition = {
  name: 'Blog',
  noAutoRefresh: true,
  icon: '✍️',
  color: '#0f766e',
  priority: 20,
  defaultHeaders: ['Title', 'Doc', 'Date', 'Author', 'Category', 'Status', 'Photo'],

  detect(lower) {
    // Requires a title column AND a doc link column
    // Excludes knowledge sheets (which have inline content column)
    const hasTitle   = lower.some(h => /^(title|headline|post|article)$/.test(h));
    const hasDocLink = lower.some(h => /^(doc|document|google.?doc|article.?url|post.?url|doc.?link)$/.test(h));
    const hasInline  = lower.some(h => /^(content|body|text|answer)$/.test(h));
    return hasTitle && hasDocLink && !hasInline;
  },

  columns(lower) {
    const cols = {
      title:         -1,
      doc:           -1,
      date:          -1,
      author:        -1,
      authorUrl:     -1,
      category:      -1,
      status:        -1,
      photo:         -1,
      summary:       -1,
      commentsSheet: -1,
      blueskyThread: -1,
    };
    cols.title         = lower.findIndex(h => /^(title|headline|post|article)$/.test(h));
    cols.doc           = lower.findIndex(h => /^(doc|document|google.?doc|article.?url|post.?url|doc.?link)$/.test(h));
    cols.date          = lower.findIndex(h => /^(date|published.?on|posted|when|timestamp)$/.test(h));
    cols.author        = lower.findIndex(h => /^(author|writer|by|from|creator|name)$/.test(h));
    cols.authorUrl     = lower.findIndex(h => /^(author.?url|author.?link|profile.?url|writer.?url)$/.test(h));
    cols.category      = lower.findIndex(h => /^(category|tag|topic|section|type)$/.test(h));
    cols.status        = lower.findIndex(h => /^(status|state|visibility|published)$/.test(h));
    cols.photo         = lower.findIndex(h => /^(photo|image|cover|hero|thumbnail|img|picture)$/.test(h));
    cols.summary       = lower.findIndex(h => /^(summary|excerpt|description|subtitle|dek)$/.test(h));
    cols.commentsSheet = lower.findIndex(h => /^(comments?.?sheet|comments?.?id|comments?.?url)$/.test(h));
    cols.blueskyThread = lower.findIndex(h => /^(bluesky.?thread|bluesky|bsky.?thread|bsky|at.?uri)$/.test(h));
    return cols;
  },

  render(container, rows, cols, template) {
    container.innerHTML = '';

    // Extract sheet ID from the current URL — supports both:
    //   hash-based:  #/public/{id}/post/{docId}  (legacy)
    //   path-based:  /public/{id}/post/{docId}    (SEO-crawlable, no # fragment)
    const hashAtRender = window.location.hash;
    const base = window.__WAYMARK_BASE || '';
    const pathnameAtRender = window.location.pathname.replace(base, '') || '/';
    // Build a unified route string that both approaches can match against
    const routeAtRender = hashAtRender.startsWith('#/') ? hashAtRender
      : (pathnameAtRender.startsWith('/public/') ? '#' + pathnameAtRender : hashAtRender);
    const sheetIdFromHash = routeAtRender
      .replace(/^#\/(public|sheet)\//, '')
      .split('/')[0] || '';
    if (sheetIdFromHash) _currentSheetId = sheetIdFromHash;

    /* ---- New Post form ---- */
    let creating = false;

    const titleInput = el('input', {
      className: 'blog-new-post-input',
      type: 'text',
      placeholder: 'Post title…',
      'aria-label': 'New post title',
    });

    const categoryInput = el('input', {
      className: 'blog-new-post-category',
      type: 'text',
      placeholder: 'Category (optional)',
      'aria-label': 'Post category',
    });

    const submitBtn = el('button', { className: 'blog-new-post-submit' }, ['Create']);
    submitBtn.disabled = true;

    const cancelBtn = el('button', {
      className: 'blog-new-post-cancel',
      on: { click() { hideNewPostForm(); } },
    }, ['Cancel']);

    const newPostForm = el('div', { className: 'blog-new-post-form hidden' }, [
      titleInput,
      categoryInput,
      el('div', { className: 'blog-new-post-actions' }, [submitBtn, cancelBtn]),
    ]);

    titleInput.addEventListener('input', () => {
      submitBtn.disabled = titleInput.value.trim() === '';
    });

    const newPostBtn = el('button', {
      className: 'blog-new-post-btn',
      on: { click() { showNewPostForm(); } },
    }, ['✍️ New Post']);

    function showNewPostForm() {
      newPostForm.classList.remove('hidden');
      newPostBtn.classList.add('hidden');
      titleInput.value = '';
      categoryInput.value = '';
      submitBtn.disabled = true;
      titleInput.focus();
    }

    function hideNewPostForm() {
      newPostForm.classList.add('hidden');
      newPostBtn.classList.remove('hidden');
      creating = false;
    }

    submitBtn.addEventListener('click', async () => {
      const titleVal = titleInput.value.trim();
      if (!titleVal || creating) return;
      creating = true;
      submitBtn.textContent = 'Creating…';
      submitBtn.disabled = true;
      try {
        const { url } = await createGoogleDoc(titleVal);
        const today = new Date().toISOString().slice(0, 10);
        const author = getUserName() || '';
        const category = categoryInput.value.trim();
        const numCols = (template && template._totalColumns)
          ? template._totalColumns
          : Math.max(6, ...Object.values(cols).filter(v => v >= 0).map(v => v + 1));
        const newRow = Array(numCols).fill('');
        if (cols.title >= 0) newRow[cols.title] = titleVal;
        if (cols.doc >= 0) newRow[cols.doc] = url;
        if (cols.date >= 0) newRow[cols.date] = today;
        if (cols.author >= 0) newRow[cols.author] = author;
        if (cols.category >= 0) newRow[cols.category] = category;
        if (cols.status >= 0) newRow[cols.status] = 'Draft';
        if (template && typeof template._onInsertAfterRow === 'function') {
          await template._onInsertAfterRow(rows.length, [newRow]);
        }
        window.open(url, '_blank');
        hideNewPostForm();
      } catch (err) {
        showToast(`Failed to create post: ${err.message}`, 'error');
        creating = false;
        submitBtn.textContent = 'Create';
        submitBtn.disabled = false;
      }
    });

    /* ---- Toolbar ---- */
    const categories = [...new Set(
      rows.map(r => cell(r, cols.category)).filter(Boolean),
    )];

    let activeFilter = 'All';

    const filterBtns = [
      el('button', {
        className: 'blog-filter-btn blog-filter-active',
        dataset: { filter: 'All' },
        on: { click() { setFilter('All'); } },
      }, ['All']),
      ...categories.map(cat =>
        el('button', {
          className: 'blog-filter-btn',
          dataset: { filter: cat },
          on: { click() { setFilter(cat); } },
        }, [cat]),
      ),
    ];

    const toolbar = el('div', { className: 'blog-toolbar' }, filterBtns);

    /* ---- Post count ---- */
    const publishedCount = rows.filter(r =>
      blogStatus(cell(r, cols.status)) === 'published',
    ).length;

    const header = el('div', { className: 'blog-header' }, [
      el('span', { className: 'blog-post-count' }, [`${publishedCount} post${publishedCount !== 1 ? 's' : ''}`]),
      toolbar,
      newPostBtn,
    ]);

    /* ---- Card grid ---- */
    const grid = el('div', { className: 'blog-grid' });
    _currentBlogPosts = [];
    _sheetCommentsId = '';

    rows.forEach((row, i) => {
      const title         = cell(row, cols.title)    || '(Untitled)';
      const docRaw        = cell(row, cols.doc);
      const date          = cell(row, cols.date);
      const author        = cell(row, cols.author);
      const authorUrl     = cell(row, cols.authorUrl);
      const category      = cell(row, cols.category);
      const status        = blogStatus(cell(row, cols.status));
      const photo         = cell(row, cols.photo);
      const summary       = cell(row, cols.summary);
      const commentsRaw   = cols.commentsSheet >= 0 ? cell(row, cols.commentsSheet) : '';
      const commentsSheet = extractDocId(commentsRaw) || commentsRaw;
      const blueskyThread = cols.blueskyThread >= 0 ? cell(row, cols.blueskyThread) : '';
      const photoSrc      = normalizeBlogPhotoUrl(photo);
      const docId         = extractDocId(docRaw);

      if (commentsSheet && !_sheetCommentsId) _sheetCommentsId = commentsSheet;
      if (docId) {
        _currentBlogPosts.push({
          docId,
          title,
          date,
          author,
          authorUrl,
          category,
          status,
          photo: photoSrc,
          summary,
          commentsSheet,
          blueskyThread,
        });
      }

      const photoEl = photoSrc
        ? el('img', { className: 'blog-card-photo', src: photoSrc, alt: title, loading: 'lazy' })
        : el('div', { className: 'blog-card-no-photo' }, ['⚠ No cover photo — required for Google News']);

      if (photoSrc) {
        const driveId = extractDriveFileId(photo);
        if (driveId) {
          let retried = false;
          photoEl.addEventListener('error', () => {
            if (retried || document.body.classList.contains('waymark-public')) return;
            retried = true;
            loadDriveImage(driveId, photoEl);
          });
        }
      }

      const card = el('div', {
        className: `blog-card blog-card-${status}`,
        dataset: { category: category || '', index: String(i) },
        on: {
          click() {
            if (!docId) return;
            const metaParts = [author, formatPostDate(date)].filter(Boolean);
            showReader(docId, title, metaParts.join(' · '), sheetIdFromHash, { date, author, authorUrl, category, photo: photoSrc, summary, commentsSheet, blueskyThread });
          },
        },
      }, [
        photoEl,
        el('div', { className: 'blog-card-body' }, [
          category
            ? el('span', { className: 'blog-category-badge' }, [category])
            : null,
          el('h3', { className: 'blog-card-title' }, [title]),
          el('div', { className: 'blog-card-meta' }, [
            author ? el('span', { className: 'blog-card-author' }, [author]) : null,
            date   ? el('span', { className: 'blog-card-date'   }, [formatPostDate(date)]) : null,
          ]),
          status === 'draft'
            ? el('span', { className: 'blog-draft-badge' }, ['Draft'])
            : null,
          !docId
            ? el('span', { className: 'blog-no-doc' }, ['No document linked'])
            : null,
        ].filter(Boolean)),
      ]);

      grid.appendChild(card);
    });

    /* ---- Filter logic ---- */
    function setFilter(cat) {
      activeFilter = cat;
      filterBtns.forEach(btn => {
        btn.classList.toggle('blog-filter-active', btn.dataset.filter === cat);
      });
      const cards = grid.querySelectorAll('.blog-card');
      cards.forEach(card => {
        const show = cat === 'All' || card.dataset.category === cat;
        card.classList.toggle('hidden', !show);
      });
    }

    const wrap = el('div', { className: 'blog-container' }, [header, newPostForm, grid]);
    container.appendChild(wrap);

    // Auto-open a post if the URL contains /post/{docId} (e.g. navigating to a shared link)
    const postMatch = routeAtRender.match(/\/post\/([^/]+)$/);
    if (postMatch) {
      const pendingDocId = postMatch[1];
      const matchRow = rows.find(r => extractDocId(cell(r, cols.doc)) === pendingDocId);
      if (matchRow) {
        const pTitle         = cell(matchRow, cols.title)  || '(Untitled)';
        const pAuthor        = cell(matchRow, cols.author);
        const pAuthorUrl     = cell(matchRow, cols.authorUrl);
        const pDate          = cell(matchRow, cols.date);
        const pPhoto         = normalizeBlogPhotoUrl(cell(matchRow, cols.photo));
        const pCategory      = cell(matchRow, cols.category);
        const pSummary       = cell(matchRow, cols.summary);
        const pCommentsRaw   = cols.commentsSheet >= 0 ? cell(matchRow, cols.commentsSheet) : '';
        const pCommentsSheet = extractDocId(pCommentsRaw) || pCommentsRaw;
        const pBlueskyThread = cols.blueskyThread >= 0 ? cell(matchRow, cols.blueskyThread) : '';
        const pMeta          = [pAuthor, formatPostDate(pDate)].filter(Boolean).join(' · ');
        Promise.resolve().then(() => showReader(pendingDocId, pTitle, pMeta, sheetIdFromHash, {
          date: pDate, author: pAuthor, authorUrl: pAuthorUrl, category: pCategory, photo: pPhoto, summary: pSummary, commentsSheet: pCommentsSheet, blueskyThread: pBlueskyThread,
        }));
      } else {
        Promise.resolve().then(() => showReader(pendingDocId, '', '', sheetIdFromHash, {}));
      }
    }
  },
};

registerTemplate('blog', definition);
export default definition;

'use strict';

const https = require('https');

const SAFE_DOC_ID_RE = /^[a-zA-Z0-9_-]{20,64}$/;
const ALLOWED_DOC_HOSTS_RE = /^(?:docs\.google\.com|drive\.google\.com|[a-z0-9-]+\.googleusercontent\.com)$/i;
const SAFE_INDEXNOW_KEY_RE = /^[a-zA-Z0-9-]{8,128}$/;

const PUBLIC_DOC_CACHE_TTL_MS = 5 * 60 * 1000;
const PUBLIC_DOC_NEGATIVE_TTL_MS = 60 * 1000;
const PUBLIC_DOC_CACHE_MAX = 64;
const MAX_DOC_BYTES = 8 * 1024 * 1024;
const HTTP_TIMEOUT_MS = 8000;

const _publicDocCache = new Map();
const _notifiedUrls = new Set();
const NOTIFIED_URLS_MAX = 500;

const ALLOWED_TAGS = new Set([
  'h1', 'h2', 'h3', 'h4', 'p', 'ul', 'ol', 'li',
  'blockquote', 'pre', 'code', 'strong', 'b', 'em', 'i', 'br', 'hr', 'a', 'img',
]);
const VOID_TAGS = new Set(['br', 'hr', 'img']);

/**
 * Escape HTML attribute special characters safely.
 * @param {string} str
 * @returns {string}
 */
function escapeSsrAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Decode common HTML entities back to plain text for excerpts/counts.
 * @param {string} str
 * @returns {string}
 */
function decodeBasicEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    });
}

/**
 * Extract an attribute value from a tag attribute string.
 * @param {string} attrs
 * @param {string} name
 * @returns {string}
 */
function getTagAttr(attrs, name) {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const m = String(attrs || '').match(re);
  return m ? decodeBasicEntities(m[1] ?? m[2] ?? m[3] ?? '') : '';
}

/**
 * Sanitize exported Google Doc HTML into clean semantic markup + excerpt + wordCount.
 * Preserves only safe structural tags and safe http(s) links/images; strips scripts, styles, and handlers.
 * @param {string} rawHtml
 * @returns {{ html: string, excerpt: string, wordCount: number }}
 */
function sanitizePublicDocHtml(rawHtml) {
  const bodyMatch = String(rawHtml || '').match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  let work = bodyMatch ? bodyMatch[1] : String(rawHtml || '');

  // Strip dangerous/non-content blocks and bulky base64 data URIs before token filtering
  work = work
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|iframe|object|embed|svg|form|head|title)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(input|meta|link|base)\b[^>]*>/gi, '')
    .replace(/\bsrc\s*=\s*"data:[^"]*"/gi, '')
    .replace(/\bsrc\s*=\s*'data:[^']*'/gi, '');

  const out = [];
  const tokenRe = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>|([^<]+)/g;
  let inStrippedLink = false;
  let match;
  while ((match = tokenRe.exec(work)) !== null) {
    if (match[4] !== undefined) {
      out.push(match[4]);
      continue;
    }
    const isClose = match[1] === '/';
    let tag = match[2].toLowerCase();
    const attrs = match[3] || '';
    if (!ALLOWED_TAGS.has(tag)) continue;

    // Demote H1 inside doc body to H2 so the page preserves a single <h1>
    if (tag === 'h1') tag = 'h2';

    if (isClose) {
      if (tag === 'a' && inStrippedLink) {
        inStrippedLink = false;
        continue;
      }
      if (!VOID_TAGS.has(tag)) out.push(`</${tag}>`);
      continue;
    }

    if (tag === 'a') {
      const href = getTagAttr(attrs, 'href').trim();
      if (/^https?:\/\//i.test(href)) {
        inStrippedLink = false;
        out.push(`<a href="${escapeSsrAttr(href)}" rel="noopener noreferrer">`);
      } else {
        inStrippedLink = true;
      }
      continue;
    }

    if (tag === 'img') {
      const src = getTagAttr(attrs, 'src').trim();
      if (/^https:\/\//i.test(src)) {
        const alt = getTagAttr(attrs, 'alt').trim();
        out.push(`<img src="${escapeSsrAttr(src)}" alt="${escapeSsrAttr(alt)}" loading="lazy">`);
      }
      continue;
    }

    out.push(`<${tag}>`);
  }

  const html = out
    .join('')
    .replace(/<p>\s*<\/p>/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const plainText = decodeBasicEntities(
    html
      .replace(/<\/(p|h[2-4]|li|blockquote|pre)>/gi, ' ')
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/\s+/g, ' ')
    .trim();

  const words = plainText ? plainText.split(/\s+/).filter(Boolean) : [];
  let excerpt = plainText;
  if (excerpt.length > 160) {
    const clipped = excerpt.slice(0, 159);
    const lastSpace = clipped.lastIndexOf(' ');
    excerpt = (lastSpace > 80 ? clipped.slice(0, lastSpace) : clipped).trimEnd() + '…';
  }

  return {
    html,
    excerpt,
    wordCount: words.length,
  };
}

/**
 * Fetch an HTTPS URL following up to maxRedirects within allowlisted Google Doc hosts.
 * @param {string} targetUrl
 * @param {number} [redirectsLeft]
 * @returns {Promise<string|null>}
 */
function fetchHttpsTextWithRedirects(targetUrl, redirectsLeft = 3) {
  return new Promise((resolve) => {
    let parsed;
    try {
      parsed = new URL(targetUrl);
    } catch {
      return resolve(null);
    }
    if (parsed.protocol !== 'https:' || !ALLOWED_DOC_HOSTS_RE.test(parsed.hostname)) {
      return resolve(null);
    }

    const req = https.get(targetUrl, {
      timeout: HTTP_TIMEOUT_MS,
      headers: { 'User-Agent': 'Waymark-SSR/1.0 (+https://github.com/tekjanson/Waymark)' },
    }, (resp) => {
      if (resp.statusCode >= 300 && resp.statusCode < 400 && resp.headers.location && redirectsLeft > 0) {
        resp.resume();
        let nextUrl;
        try {
          nextUrl = new URL(resp.headers.location, targetUrl).toString();
        } catch {
          return resolve(null);
        }
        return resolve(fetchHttpsTextWithRedirects(nextUrl, redirectsLeft - 1));
      }

      const contentType = String(resp.headers['content-type'] || '');
      if (resp.statusCode !== 200 || !/text\/html/i.test(contentType)) {
        resp.resume();
        return resolve(null);
      }

      const chunks = [];
      let total = 0;
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        resolve(chunks.length ? Buffer.concat(chunks).toString('utf-8') : null);
      };
      resp.on('data', (chunk) => {
        if (settled) return;
        total += chunk.length;
        if (total <= MAX_DOC_BYTES) {
          chunks.push(chunk);
        } else {
          finish();
          req.destroy();
        }
      });
      resp.on('end', finish);
      resp.on('error', finish);
    });
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.on('error', () => { /* handled via resp or resolved if early */ });
  });
}

function setDocCache(docId, data, ttlMs) {
  if (_publicDocCache.size >= PUBLIC_DOC_CACHE_MAX) {
    const oldestKey = _publicDocCache.keys().next().value;
    if (oldestKey) _publicDocCache.delete(oldestKey);
  }
  _publicDocCache.set(docId, {
    fetchedAt: Date.now(),
    ttlMs,
    data,
  });
}

/**
 * Fetch and sanitize a publicly shared Google Doc via `/export?format=html`.
 * Uses a bounded in-memory cache; returns deterministic mock in WAYMARK_LOCAL mode.
 * @param {string} docId
 * @param {{ isLocal?: boolean }} [opts]
 * @returns {Promise<{ html: string, excerpt: string, wordCount: number }|null>}
 */
async function fetchPublicDocContent(docId, { isLocal = false } = {}) {
  const id = String(docId || '').trim();
  if (!SAFE_DOC_ID_RE.test(id)) return null;

  if (isLocal) {
    return {
      html: '<p>This is a public Google Document rendered cleanly for search engines and readers.</p>',
      excerpt: 'This is a public Google Document rendered cleanly for search engines and readers.',
      wordCount: 13,
    };
  }

  const cached = _publicDocCache.get(id);
  if (cached && (Date.now() - cached.fetchedAt) < cached.ttlMs) {
    return cached.data;
  }

  const exportUrl = `https://docs.google.com/document/d/${encodeURIComponent(id)}/export?format=html`;
  const rawHtml = await fetchHttpsTextWithRedirects(exportUrl);
  if (!rawHtml) {
    setDocCache(id, null, PUBLIC_DOC_NEGATIVE_TTL_MS);
    return null;
  }

  const parsed = sanitizePublicDocHtml(rawHtml);
  if (!parsed.html) {
    setDocCache(id, null, PUBLIC_DOC_NEGATIVE_TTL_MS);
    return null;
  }

  setDocCache(id, parsed, PUBLIC_DOC_CACHE_TTL_MS);
  return parsed;
}

/**
 * Render semantic, crawler-friendly SSR HTML for a public blog article.
 * Client boots interactive reader in `#app-screen` and removes `#ssr-blog-content`.
 * @param {{ post: Object, docContent?: { html: string, excerpt: string, wordCount: number }|null, indexUrl: string, blogTitle?: string, formatDate?: Function }} opts
 * @returns {string}
 */
function renderSsrArticleHtml({ post, docContent = null, indexUrl, blogTitle = 'Waymark Blog' }) {
  if (!post) return '';
  const metaSpans = [];
  if (post.category) metaSpans.push(`<span>${escapeSsrAttr(post.category)}</span>`);
  if (post.author) metaSpans.push(`<span>By ${escapeSsrAttr(post.author)}</span>`);
  if (post.isoDate || post.date) {
    const dt = post.isoDate ? post.isoDate.slice(0, 10) : post.date;
    metaSpans.push(`<time datetime="${escapeSsrAttr(dt)}">${escapeSsrAttr(post.date || dt)}</time>`);
  }

  const heroHtml = post.photo
    ? `<img src="${escapeSsrAttr(post.photo)}" alt="${escapeSsrAttr(post.title)}" width="1280" height="720">`
    : '';

  const fallbackBody = `<p>${escapeSsrAttr(post.summary || [post.category, post.author ? `By ${post.author}` : ''].filter(Boolean).join(' · ') || post.title)}</p>`;
  const bodyHtml = (docContent && docContent.html) ? docContent.html : fallbackBody;

  return [
    '<main id="ssr-blog-content" class="ssr-blog-content">',
    '  <article>',
    '    <header class="ssr-blog-header">',
    metaSpans.length ? `      <p class="ssr-blog-meta">${metaSpans.join(' · ')}</p>` : '',
    `      <h1>${escapeSsrAttr(post.title)}</h1>`,
    heroHtml ? `      ${heroHtml}` : '',
    '    </header>',
    `    <div class="ssr-blog-body">${bodyHtml}</div>`,
    `    <footer class="ssr-blog-footer"><a href="${escapeSsrAttr(indexUrl)}">&larr; All posts on ${escapeSsrAttr(blogTitle)}</a></footer>`,
    '  </article>',
    '</main>',
  ].filter(Boolean).join('\n');
}

function postHttpsSilent(urlStr, contentType, body) {
  return new Promise((resolve) => {
    let parsed;
    try {
      parsed = new URL(urlStr);
    } catch {
      return resolve({ ok: false, status: 0 });
    }
    const req = https.request({
      method: 'POST',
      hostname: parsed.hostname,
      port: parsed.port || 443,
      path: `${parsed.pathname}${parsed.search}`,
      timeout: HTTP_TIMEOUT_MS,
      headers: {
        'Content-Type': contentType,
        'Content-Length': Buffer.byteLength(body, 'utf8'),
      },
    }, (resp) => {
      resp.resume();
      resolve({ ok: resp.statusCode >= 200 && resp.statusCode < 300, status: resp.statusCode });
    });
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, status: 0 }); });
    req.on('error', () => resolve({ ok: false, status: 0 }));
    req.end(body);
  });
}

function recordNotifiedKey(key) {
  if (_notifiedUrls.has(key)) return false;
  if (_notifiedUrls.size >= NOTIFIED_URLS_MAX) {
    const first = _notifiedUrls.values().next().value;
    if (first) _notifiedUrls.delete(first);
  }
  _notifiedUrls.add(key);
  return true;
}

/**
 * Notify WebSub hubs + IndexNow when new blog posts appear.
 * Safe no-op in local fixture mode or for localhost origins.
 * @param {{ origin: string, basePath?: string, sheetId: string, newPostUrls?: string[], indexNowKey?: string, isLocal?: boolean, force?: boolean }} opts
 * @returns {Promise<{ skipped?: boolean, websub?: number, indexNow?: number }>}
 */
async function notifyBlogSyndication({
  origin,
  basePath = '',
  sheetId,
  newPostUrls = [],
  indexNowKey = '',
  isLocal = false,
  force = false,
}) {
  if (isLocal || !origin || !/^https:\/\//i.test(origin) || /localhost|127\.0\.0\.1/i.test(origin)) {
    return { skipped: true };
  }

  const indexUrl = `${origin}${basePath}/public/${encodeURIComponent(sheetId)}`;
  const urlsToNotify = force
    ? newPostUrls
    : newPostUrls.filter((u) => recordNotifiedKey(`${sheetId}:${u}`));

  if (urlsToNotify.length === 0 && !force) {
    return { skipped: true };
  }

  const rssUrl = `${indexUrl}/rss.xml`;
  const jsonFeedUrl = `${indexUrl}/feed.json`;
  const hubs = [
    'https://pubsubhubbub.appspot.com/',
    'https://pubsubhubbub.superfeedr.com/',
  ];

  const tasks = [];
  for (const hub of hubs) {
    for (const feed of [rssUrl, jsonFeedUrl]) {
      const formBody = `hub.mode=publish&hub.url=${encodeURIComponent(feed)}`;
      tasks.push(postHttpsSilent(hub, 'application/x-www-form-urlencoded', formBody));
    }
  }

  let indexNowTriggered = 0;
  if (SAFE_INDEXNOW_KEY_RE.test(String(indexNowKey || ''))) {
    const host = new URL(origin).host;
    const payload = JSON.stringify({
      host,
      key: indexNowKey,
      keyLocation: `${origin}/${indexNowKey}.txt`,
      urlList: [indexUrl, ...urlsToNotify].slice(0, 100),
    });
    indexNowTriggered = 1;
    tasks.push(postHttpsSilent('https://api.indexnow.org/indexnow', 'application/json; charset=utf-8', payload));
  }

  const results = await Promise.all(tasks);
  return {
    skipped: false,
    websub: results.slice(0, hubs.length * 2).filter((r) => r.ok).length,
    indexNow: indexNowTriggered && results[results.length - 1]?.ok ? 1 : 0,
  };
}

module.exports = {
  fetchPublicDocContent,
  sanitizePublicDocHtml,
  renderSsrArticleHtml,
  notifyBlogSyndication,
};

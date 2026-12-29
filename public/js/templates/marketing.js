/* ============================================================
   templates/marketing.js — Content Workbench: draft social posts,
   track what resonates, find your voice, grow your audience
   ============================================================ */

import { el, cell, editableCell, emitEdit, registerTemplate, delegateEvent, cycleStatus, buildDirSyncBtn, generateText, showToast, copyToClipboard, formatDateDisplay } from './shared.js';

/* ---------- Helpers ---------- */

/** Parse a numeric string */
function parseNum(raw) {
  return parseInt((raw || '0').replace(/[^-\d]/g, ''), 10) || 0;
}

/** Compact number display */
function fmtNum(n) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

/** Calculate engagement rate: (likes + shares + comments) / views */
function engRate(likes, shares, comments, views) {
  if (!views) return null;
  const total = likes + shares + comments;
  return ((total / views) * 100).toFixed(1);
}

/** Platform emoji + color mapping */
const PLATFORM_META = {
  twitter:   { emoji: '𝕏', label: 'X / Twitter' },
  reddit:    { emoji: '🤖', label: 'Reddit' },
  linkedin:  { emoji: '💼', label: 'LinkedIn' },
  yt_shorts: { emoji: '🎬', label: 'YT Shorts' },
  youtube:   { emoji: '▶️', label: 'YouTube' },
  tiktok:    { emoji: '🎵', label: 'TikTok / Reels' },
  blog:      { emoji: '✍️', label: 'Blog' },
  hn:        { emoji: '🟧', label: 'Hacker News' },
  ph:        { emoji: '🚀', label: 'Product Hunt' },
  email:     { emoji: '📧', label: 'Email' },
  other:     { emoji: '🌐', label: 'Other' },
};

/** Match platform string to key */
function platformKey(raw) {
  const v = (raw || '').toLowerCase().trim();
  if (/twitter|tweet|x\.com/.test(v)) return 'twitter';
  if (/reddit/.test(v)) return 'reddit';
  if (/linkedin/.test(v)) return 'linkedin';
  if (/youtube.*shorts|yt.*shorts/.test(v)) return 'yt_shorts';
  if (/youtube|yt/.test(v)) return 'youtube';
  if (/tiktok|reels|shorts/.test(v)) return 'tiktok';
  if (/blog|post|article|medium|substack|dev\.to/.test(v)) return 'blog';
  if (/hacker.?news|hn/.test(v)) return 'hn';
  if (/product.?hunt|ph/.test(v)) return 'ph';
  if (/email|newsletter|mail/.test(v)) return 'email';
  return 'other';
}

/** Word count */
function wordCount(text) {
  if (!text) return 0;
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/** Truncate text for preview */
function truncate(text, maxLen) {
  if (!text || text.length <= maxLen) return text || '';
  return text.slice(0, maxLen).replace(/\s+\S*$/, '') + '…';
}

const STATUSES = ['Idea', 'Drafting', 'Ready', 'Posted', 'Analyzing'];

const PLATFORM_GUIDANCE = {
  twitter: { limit: '280 characters', style: 'Punchy, conversational. Use line breaks for readability. Hashtags optional.' },
  reddit: { limit: 'Title + body', style: 'Authentic, helpful. Lead with value. No self-promo feel.' },
  linkedin: { limit: '~1300 characters', style: 'Story-driven, professional but human. Use line breaks. Hook in the first line.' },
  youtube: { limit: 'Title + script', style: 'Write a video script with HOOK (first 3 seconds), BODY (main content), and CTA (what to do next). Include a searchable title on the first line. Keep it conversational — written for speaking out loud, not reading.' },
  yt_shorts: { limit: '45-60s Shorts script', style: 'Write a 9:16 YouTube Shorts script with an immediate 2-second hook, fast visual beats, and a crisp closing CTA.' },
  tiktok: { limit: '15-60 second script', style: 'Write a short-form video script. Open with an irresistible hook in the first 2 seconds. Keep it fast-paced, direct-to-camera, and punchy. No filler. Every line earns the next second of attention.' },
  blog: { limit: 'No hard limit', style: 'Informative, scannable. Use headers and short paragraphs.' },
  hn: { limit: 'Title only for Show HN', style: 'Technical, concise. Show HN: prefix for launches.' },
  ph: { limit: 'Tagline + description', style: 'Benefit-driven tagline. Clear description of what it does.' },
  email: { limit: 'Subject + body', style: 'Clear subject line. Conversational body. One CTA.' },
  other: { limit: 'Varies', style: 'Adapt to the platform.' },
};

/* ---------- Metrics modal (module-level singleton) ---------- */

let _metricsOverlay = null;

function _showMetricsModal(sheetId) {
  if (_metricsOverlay) {
    _metricsOverlay.classList.remove('hidden');
    return;
  }

  const configObj = {
    sheetId: sheetId || 'YOUR_CONTENT_WORKBENCH_SHEET_ID',
    youtubeApiKey: '',
    twitterBearerToken: '',
  };

  const configJson = JSON.stringify(configObj, null, 2);

  const copyBtn = el('button', { className: 'marketing-metrics-copy-btn' }, ['Copy Config']);
  const configArea = el('pre', { className: 'marketing-metrics-config' }, [configJson]);

  copyBtn.addEventListener('click', async () => {
    const ok = await copyToClipboard(configJson);
    copyBtn.textContent = ok ? '✓ Copied' : 'Copy failed';
    setTimeout(() => { copyBtn.textContent = 'Copy Config'; }, 2000);
  });

  const modal = el('div', { className: 'marketing-metrics-modal' }, [
    el('div', { className: 'marketing-metrics-modal-header' }, [
      el('span', { className: 'marketing-metrics-modal-title' }, ['📊 Sync Metrics — Worker Config']),
      el('button', {
        className: 'marketing-metrics-modal-close',
        title: 'Close',
        on: { click: () => _metricsOverlay.classList.add('hidden') },
      }, ['✕']),
    ]),
    el('div', { className: 'marketing-metrics-modal-body' }, [
      el('p', { className: 'marketing-metrics-desc' }, [
        'Add this config to a Worker Jobs sheet to automatically fetch engagement metrics (likes, views, comments) from your published posts and write them back to this sheet.',
      ]),
      el('div', { className: 'marketing-metrics-config-header' }, [
        el('span', {}, ['Worker Config JSON']),
        copyBtn,
      ]),
      configArea,
      el('div', { className: 'marketing-metrics-platforms' }, [
        el('div', { className: 'marketing-metrics-platforms-title' }, ['Supported Platforms']),
        el('div', { className: 'marketing-metrics-table-wrap' }, [
          el('table', { className: 'marketing-metrics-platform-table' }, [
            el('thead', {}, [
              el('tr', {}, [
                el('th', {}, ['Platform']),
                el('th', {}, ['What\'s synced']),
                el('th', {}, ['API key required?']),
              ]),
            ]),
            el('tbody', {}, [
              el('tr', {}, [el('td', {}, ['▶️ YouTube']),  el('td', {}, ['Views, Likes, Comments']),      el('td', {}, ['YouTube Data API v3 key → youtubeApiKey'])]),
              el('tr', {}, [el('td', {}, ['🟧 Hacker News']), el('td', {}, ['Points (likes), Comments']),  el('td', {}, ['None — free public API'])]),
              el('tr', {}, [el('td', {}, ['🤖 Reddit']),   el('td', {}, ['Upvotes, Comments']),           el('td', {}, ['None — public JSON API'])]),
              el('tr', {}, [el('td', {}, ['𝕏 Twitter/X']), el('td', {}, ['Likes, Retweets, Replies, Views']), el('td', {}, ['Twitter API v2 Bearer token → twitterBearerToken'])]),
              el('tr', {}, [el('td', {}, ['💼 LinkedIn']),  el('td', {}, ['N/A']),                        el('td', {}, ['Not supported (requires user OAuth)'])]),
              el('tr', {}, [el('td', {}, ['🎵 TikTok']),   el('td', {}, ['N/A']),                        el('td', {}, ['Not supported (requires commercial API access)'])]),
              el('tr', {}, [el('td', {}, ['✍️ Blog']),      el('td', {}, ['N/A']),                        el('td', {}, ['Not supported (no public API)'])]),
              el('tr', {}, [el('td', {}, ['🚀 Product Hunt']), el('td', {}, ['N/A']),                    el('td', {}, ['Not supported'])]),
            ]),
          ]),
        ]),
      ]),
      el('div', { className: 'marketing-metrics-steps' }, [
        el('div', { className: 'marketing-metrics-platforms-title' }, ['How to set it up']),
        el('ol', {}, [
          el('li', {}, ['Copy the JSON config above.']),
          el('li', {}, ['Open or create a Google Sheet with headers: Job, Handler, Config, Status, Schedule, Last Run, Result.']),
          el('li', {}, ['Add a new row: Job = "Content Metrics", Handler = "metrics", Config = (paste JSON).']),
          el('li', {}, ['Fill in API keys inside the Config JSON (youtubeApiKey, twitterBearerToken as needed).']),
          el('li', {}, ['Run the Waymark worker: WORKER_SHEET_ID=<your-worker-sheet-id> node dev-worker/scripts/worker.js']),
          el('li', {}, ['The worker will fetch metrics and update this sheet\'s Likes, Views, Comments columns automatically.']),
        ]),
      ]),
    ]),
  ]);

  const overlay = el('div', {
    className: 'marketing-metrics-overlay',
    on: {
      click(e) {
        if (e.target === overlay) overlay.classList.add('hidden');
      },
    },
  }, [modal]);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && _metricsOverlay && !_metricsOverlay.classList.contains('hidden')) {
      _metricsOverlay.classList.add('hidden');
    }
  });

  document.body.appendChild(overlay);
  _metricsOverlay = overlay;
}

/* ---------- AI Writer (module-scoped state survives re-render) ---------- */

let _writerState = {
  idea: '',
  platform: 'twitter',
  draft: '',
  expanded: true,
  hasDraft: false,
  stageFilter: 'all',
};

/**
 * Build the system prompt with full sheet context.
 * Includes ALL posts grouped by platform, engagement data, takeaways, and topic analysis.
 */
function _buildWriterPrompt(plat, rows, cols, topPosts, topicStats) {
  const guide = PLATFORM_GUIDANCE[plat] || PLATFORM_GUIDANCE.other;
  const parts = [
    'You are a sharp, authentic social media writer. You write like a real founder — not a marketing department.',
    'Your job is to draft ONE ready-to-publish post that matches the user\'s voice. Study their existing posts below to learn their tone, rhythm, and what resonates.',
    '',
    `Target platform: ${(PLATFORM_META[plat] || PLATFORM_META.other).label}`,
    `Format: ${guide.limit}`,
    `Style notes: ${guide.style}`,
  ];

  // --- Full post history, grouped by platform ---
  const byPlatform = {};
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const pk = platformKey(cell(row, cols.platform));
    if (!byPlatform[pk]) byPlatform[pk] = [];
    const status = cell(row, cols.status) || '';
    const text = cell(row, cols.post) || '';
    const takeaway = cell(row, cols.takeaway) || '';
    const likes = parseNum(cell(row, cols.likes));
    const shares = parseNum(cell(row, cols.shares));
    const comments = parseNum(cell(row, cols.comments));
    const views = parseNum(cell(row, cols.views));
    const eng = likes + shares + comments;
    byPlatform[pk].push({ text, status, takeaway, likes, shares, comments, views, eng, idx: i });
  }

  parts.push('', '=== FULL POST HISTORY ===');
  for (const [pk, posts] of Object.entries(byPlatform)) {
    const meta = PLATFORM_META[pk] || PLATFORM_META.other;
    parts.push(``, `--- ${meta.label} (${posts.length} posts) ---`);
    // Sort by engagement descending within each platform
    const sorted = [...posts].sort((a, b) => b.eng - a.eng);
    for (const p of sorted) {
      const engStr = p.eng > 0 ? ` [${p.likes}❤ ${p.shares}🔄 ${p.comments}💬${p.views ? ` ${p.views}👁` : ''}]` : '';
      const statusStr = p.status ? ` (${p.status})` : '';
      parts.push(`${p.text}${statusStr}${engStr}`);
      if (p.takeaway) parts.push(`  💡 Lesson: ${p.takeaway}`);
    }
  }

  // --- Top performers highlight ---
  if (topPosts.length > 0) {
    parts.push('', '=== TOP PERFORMING POSTS (by total engagement) ===');
    for (const tp of topPosts.slice(0, 5)) {
      const row = rows[tp.idx];
      const text = cell(row, cols.post) || '';
      const platform = cell(row, cols.platform) || '';
      const takeaway = cell(row, cols.takeaway) || '';
      parts.push(`#${topPosts.indexOf(tp) + 1} [${platform}] ${text}`);
      parts.push(`  Engagement: ${tp.likes}❤ ${tp.shares}🔄 ${tp.comments}💬${tp.views ? ` ${tp.views}👁` : ''}`);
      if (takeaway) parts.push(`  Key lesson: ${takeaway}`);
    }
  }

  // --- Takeaway/lesson compilation ---
  const allTakeaways = [];
  for (const row of rows) {
    const t = cell(row, cols.takeaway);
    if (t) allTakeaways.push(t);
  }
  if (allTakeaways.length > 0) {
    parts.push('', '=== LESSONS LEARNED (from all posts) ===');
    for (const t of allTakeaways) parts.push(`• ${t}`);
  }

  // --- Topic analysis ---
  const sortedTopics = Object.keys(topicStats).sort((a, b) => topicStats[b].engagement - topicStats[a].engagement);
  if (sortedTopics.length > 0) {
    parts.push('', '=== TOPICS THAT RESONATE (ranked by engagement) ===');
    for (const tk of sortedTopics.slice(0, 8)) {
      const d = topicStats[tk];
      const avg = d.posts > 0 ? Math.round(d.engagement / d.posts) : 0;
      parts.push(`• ${tk}: ${d.posts} posts, ${d.engagement} total eng, ${avg} avg`);
    }
  }

  // --- Platform-specific patterns ---
  const targetPlat = byPlatform[plat];
  if (targetPlat && targetPlat.length > 0) {
    const posted = targetPlat.filter(p => p.eng > 0);
    if (posted.length > 0) {
      const avgEng = Math.round(posted.reduce((s, p) => s + p.eng, 0) / posted.length);
      const bestPost = posted.sort((a, b) => b.eng - a.eng)[0];
      parts.push('', `=== ${(PLATFORM_META[plat] || PLATFORM_META.other).label} PERFORMANCE ===`);
      parts.push(`Average engagement: ${avgEng}`);
      parts.push(`Best post: "${bestPost.text.slice(0, 120)}…" (${bestPost.eng} eng)`);
      if (bestPost.takeaway) parts.push(`Best post lesson: ${bestPost.takeaway}`);
    }
  }

  parts.push(
    '',
    '=== RULES ===',
    '- Write ONLY the post text. No preamble, no "Here\'s a draft:", no "Option 1:", no alternatives, no sign-off like "Best," or "[Your Name]".',
    '- The post MUST be complete. Never end mid-sentence or trail off. Every sentence must be finished. The reader should feel closure.',
    '- Match the voice, tone, and energy of their existing posts — especially the top performers.',
    '- Use their actual patterns: sentence length, punctuation style, emoji usage (or lack of), how they start posts.',
    '- Keep it natural, not corporate or salesy. Avoid AI clichés: "game-changer", "revolutionize", "leverage", "delve", "seamlessly", "In today\'s fast-paced world", "unlock the power".',
    '- Apply the lessons they\'ve learned (from the takeaway notes).',
    '- ONE post only. Ready to copy-paste and publish right now.',
    `- Strictly follow ${(PLATFORM_META[plat] || PLATFORM_META.other).label} format constraints: ${guide.limit}.`,
    `- For Twitter/X: MUST be ≤280 characters total. Count carefully. Shorter is better.`,
    `- For LinkedIn: Use line breaks between paragraphs. Hook the reader in the first line. End with a clear thought, not a trailing ellipsis.`,
    `- For Reddit: Write a clear title on the first line, then a blank line, then the body. Sound like a genuine community member, not a marketer.`,
    `- For HN: Write "Show HN: [concise title]" on the first line, then a blank line, then 2-3 sentences explaining what it does and why.`,
    `- For YouTube: Write a searchable title on the FIRST line, then a blank line, then the video script. Format the script with [HOOK] (attention-grabbing opening, 3-5 seconds), [BODY] (main content, organized as talking points), and [CTA] (clear call to action). Write for speaking — short sentences, natural rhythm, contractions.`,
    `- For TikTok/Reels: Write a short-form video script (15-60 seconds when spoken). First line is the hook — must stop the scroll in 2 seconds. Use direct-to-camera energy. Keep sentences punchy. End with a strong closer or CTA. No fluff.`,
  );

  return parts.join('\n');
}

/**
 * Build the AI writer composer panel.
 * State persists across auto-refresh re-renders.
 */
function _buildWriter(rows, cols, topPosts, topicStats, template) {
  const section = el('div', { className: 'marketing-writer' });

  const header = el('div', { className: 'marketing-writer-header' }, [
    el('span', {}, ['✨ Write a Post']),
    el('button', {
      className: 'marketing-writer-toggle',
      title: 'Toggle writer',
    }, [_writerState.expanded ? '▾' : '▸']),
  ]);

  const body = el('div', { className: `marketing-writer-body${_writerState.expanded ? '' : ' hidden'}` });

  // Platform selector
  const platformSelect = el('select', { className: 'marketing-writer-platform' }, [
    el('option', { value: 'twitter' }, ['X / Twitter']),
    el('option', { value: 'reddit' }, ['Reddit']),
    el('option', { value: 'linkedin' }, ['LinkedIn']),
    el('option', { value: 'youtube' }, ['YouTube']),
    el('option', { value: 'yt_shorts' }, ['YouTube Shorts']),
    el('option', { value: 'tiktok' }, ['TikTok / Reels']),
    el('option', { value: 'blog' }, ['Blog']),
    el('option', { value: 'hn' }, ['Hacker News']),
    el('option', { value: 'ph' }, ['Product Hunt']),
    el('option', { value: 'email' }, ['Email']),
    el('option', { value: 'other' }, ['Other']),
  ]);
  platformSelect.value = _writerState.platform;

  // Idea input — restore saved state
  const ideaInput = el('textarea', {
    className: 'marketing-writer-idea',
    placeholder: 'Drop an idea or ramble (e.g. "Why local AI beats cloud APIs")…',
    rows: 3,
  });
  ideaInput.value = _writerState.idea;

  // Generate button
  const genBtn = el('button', { className: 'marketing-writer-gen-btn' }, ['Generate Draft']);

  // Draft output area — restore if there was a draft
  const draftArea = el('div', { className: `marketing-writer-draft${_writerState.hasDraft ? '' : ' hidden'}` });
  const draftText = el('textarea', {
    className: 'marketing-writer-draft-text',
    rows: 6,
    placeholder: 'Your AI-generated draft will appear here…',
  });
  draftText.value = _writerState.draft;
  const draftActions = el('div', { className: 'marketing-writer-draft-actions' }, [
    el('button', { className: 'marketing-writer-use-btn' }, ['Add to Sheet']),
    el('button', { className: 'marketing-writer-regen-btn' }, ['↻ Try Again']),
  ]);
  draftArea.append(draftText, draftActions);

  // Error/status area
  const statusEl = el('div', { className: 'marketing-writer-status' });

  body.append(
    el('div', { className: 'marketing-writer-row' }, [
      el('label', { className: 'marketing-writer-label' }, ['Platform']),
      platformSelect,
    ]),
    el('div', { className: 'marketing-writer-row' }, [
      el('label', { className: 'marketing-writer-label' }, ['Your idea']),
      ideaInput,
    ]),
    genBtn,
    statusEl,
    draftArea,
  );

  // Persist form state on every change so auto-refresh can restore it
  platformSelect.addEventListener('change', () => { _writerState.platform = platformSelect.value; });
  ideaInput.addEventListener('input', () => { _writerState.idea = ideaInput.value; });
  draftText.addEventListener('input', () => { _writerState.draft = draftText.value; });

  // Toggle collapse
  header.addEventListener('click', () => {
    _writerState.expanded = !_writerState.expanded;
    body.classList.toggle('hidden', !_writerState.expanded);
    header.querySelector('.marketing-writer-toggle').textContent = _writerState.expanded ? '▾' : '▸';
  });

  // Generate handler
  async function _generate() {
    const idea = ideaInput.value.trim();
    if (!idea) {
      showToast('Enter an idea first', 'error');
      ideaInput.focus();
      return;
    }

    const plat = platformSelect.value;
    genBtn.disabled = true;
    genBtn.textContent = 'Generating…';
    statusEl.textContent = '';
    draftArea.classList.add('hidden');
    _writerState.hasDraft = false;

    try {
      const systemPrompt = _buildWriterPrompt(plat, rows, cols, topPosts, topicStats);
      const longForm = ['linkedin', 'reddit', 'blog', 'hn', 'youtube', 'yt_shorts', 'tiktok'].includes(plat);
      const result = await generateText(systemPrompt, idea, {
        temperature: 0.8,
        maxTokens: longForm ? 2048 : 1024,
      });
      draftText.value = result;
      _writerState.draft = result;
      _writerState.hasDraft = true;
      draftArea.classList.remove('hidden');
      draftText.focus();
    } catch (err) {
      statusEl.textContent = err.message;
      statusEl.className = 'marketing-writer-status marketing-writer-error';
    } finally {
      genBtn.disabled = false;
      genBtn.textContent = 'Generate Draft';
    }
  }

  genBtn.addEventListener('click', _generate);
  ideaInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      _generate();
    }
  });

  // "Try Again" — re-generate
  draftActions.querySelector('.marketing-writer-regen-btn').addEventListener('click', _generate);

  // "Add to Sheet" — use _onAddRow (appendRows) for proper persistence
  draftActions.querySelector('.marketing-writer-use-btn').addEventListener('click', () => {
    const draft = draftText.value.trim();
    if (!draft) return;

    const plat = platformSelect.value;
    const platLabel = (PLATFORM_META[plat] || PLATFORM_META.other).label;
    const topic = ideaInput.value.trim().slice(0, 80);

    // Build a complete row array matching the header columns
    const totalCols = template._totalColumns || (template.defaultHeaders || []).length;
    const newRow = new Array(totalCols).fill('');
    if (cols.post >= 0)     newRow[cols.post] = draft;
    if (cols.platform >= 0) newRow[cols.platform] = platLabel;
    if (cols.status >= 0)   newRow[cols.status] = 'Idea';
    if (cols.topic >= 0)    newRow[cols.topic] = topic;

    if (typeof template._onAddRow === 'function') {
      template._onAddRow([newRow]);
    } else {
      // Fallback: emit individual cell edits
      const newRowIdx = rows.length + 1;
      if (cols.post >= 0)     emitEdit(newRowIdx, cols.post, draft);
      if (cols.platform >= 0) emitEdit(newRowIdx, cols.platform, platLabel);
      if (cols.status >= 0)   emitEdit(newRowIdx, cols.status, 'Idea');
      if (cols.topic >= 0)    emitEdit(newRowIdx, cols.topic, topic);
      showToast('Post added as Idea ✓', 'success');
    }

    // Reset the writer state
    _writerState.hasDraft = false;
    _writerState.draft = '';
    _writerState.idea = '';
    draftArea.classList.add('hidden');
    draftText.value = '';
    ideaInput.value = '';
    statusEl.textContent = '';
  });

  section.append(header, body);
  return section;
}

const definition = {
  name: 'Content Workbench',
  icon: '📣',
  color: '#e11d48',
  priority: 24,
  itemNoun: 'Post',
  defaultHeaders: ['Post', 'Platform', 'Status', 'Topic', 'Posted Date', 'Likes', 'Shares', 'Comments', 'Views', 'Link', 'Takeaway'],

  detect(lower) {
    /* Needs post/content column + platform column + at least one engagement metric */
    const hasPost = lower.some(h => /^(post|content|draft|copy|caption|message|tweet|text)/.test(h));
    const hasPlatform = lower.some(h => /^(platform|channel|network|where|site|medium)/.test(h));
    const hasEngagement = lower.some(h => /^(like|share|repost|comment|reply|view|impression|click|engagement|reach)/.test(h));
    const hasTakeaway = lower.some(h => /^(takeaway|lesson|learning|insight|worked|what.?worked|voice|tone)/.test(h));
    return hasPost && hasPlatform && (hasEngagement || hasTakeaway);
  },

  columns(lower) {
    const cols = { post: -1, platform: -1, status: -1, topic: -1, date: -1,
                   likes: -1, shares: -1, comments: -1, views: -1, link: -1, takeaway: -1 };
    cols.post     = lower.findIndex(h => /^(post|content|draft|copy|caption|message|tweet|text)/.test(h));
    if (cols.post === -1) cols.post = 0;
    cols.platform = lower.findIndex((h, i) => i !== cols.post && /^(platform|channel|network|where|site|medium)/.test(h));
    cols.status   = lower.findIndex((h, i) => i !== cols.post && i !== cols.platform && /^(status|stage|state|progress)/.test(h));
    cols.topic    = lower.findIndex((h, i) => !Object.values(cols).includes(i) && /^(topic|category|theme|tag|about|angle|hook)/.test(h));
    cols.date     = lower.findIndex((h, i) => !Object.values(cols).includes(i) && /^(date|posted|published|when|scheduled)/.test(h));
    cols.likes    = lower.findIndex((h, i) => !Object.values(cols).includes(i) && /^(like|heart|upvote|reaction|fav)/.test(h));
    cols.shares   = lower.findIndex((h, i) => !Object.values(cols).includes(i) && /^(share|repost|retweet|forward|boost)/.test(h));
    cols.comments = lower.findIndex((h, i) => !Object.values(cols).includes(i) && /^(comment|reply|response|discuss)/.test(h));
    cols.views    = lower.findIndex((h, i) => !Object.values(cols).includes(i) && /^(view|impression|reach|seen|read)/.test(h));
    cols.link     = lower.findIndex((h, i) => !Object.values(cols).includes(i) && /^(link|url|href|address)/.test(h));
    cols.takeaway = lower.findIndex((h, i) => !Object.values(cols).includes(i) && /^(takeaway|lesson|learning|insight|worked|what.?worked|voice|tone|note)/.test(h));
    return cols;
  },

  addRowFields(cols) {
    return [
      { role: 'post',     label: 'Post',      colIndex: cols.post,     type: 'text', placeholder: 'Write your post content...', required: true },
      { role: 'platform', label: 'Platform',   colIndex: cols.platform, type: 'select', options: ['Twitter', 'Reddit', 'LinkedIn', 'YouTube', 'YouTube Shorts', 'TikTok', 'Blog', 'HN', 'Email', 'Other'], defaultValue: 'YouTube' },
      { role: 'status',   label: 'Status',     colIndex: cols.status,   type: 'select', options: STATUSES, defaultValue: 'Idea' },
      { role: 'topic',    label: 'Topic',      colIndex: cols.topic,    type: 'text', placeholder: 'What is this about?' },
      { role: 'link',     label: 'Link',       colIndex: cols.link,     type: 'text', placeholder: 'https://...' },
      { role: 'takeaway', label: 'Takeaway',   colIndex: cols.takeaway, type: 'text', placeholder: 'What did you learn?' },
    ];
  },

  dealStages: STATUSES,

  stageClass(val) {
    const v = (val || '').toLowerCase().trim();
    if (/^(analyz|review|measur|check|track)/.test(v)) return 'analyzing';
    if (/^(post|publish|sent|live|shared|up)/.test(v)) return 'posted';
    if (/^(ready|final|approved|queued|schedul)/.test(v)) return 'ready';
    if (/^(draft|writing|edit|work)/.test(v)) return 'drafting';
    return 'idea';
  },

  render(container, rows, cols, template) {
    /* ---------- Aggregate stats ---------- */
    let totalLikes = 0, totalShares = 0, totalComments = 0, totalViews = 0;
    let postedCount = 0;
    const platformStats = {};
    const topicStats = {};
    const topPosts = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const likes    = parseNum(cell(row, cols.likes));
      const shares   = parseNum(cell(row, cols.shares));
      const comments = parseNum(cell(row, cols.comments));
      const views    = parseNum(cell(row, cols.views));
      const engagement = likes + shares + comments;
      const plat     = platformKey(cell(row, cols.platform));
      const topic    = (cell(row, cols.topic) || '').trim();
      const status   = template.stageClass(cell(row, cols.status));

      totalLikes    += likes;
      totalShares   += shares;
      totalComments += comments;
      totalViews    += views;

      if (status === 'posted' || status === 'analyzing') postedCount++;

      /* Platform breakdown */
      if (!platformStats[plat]) platformStats[plat] = { posts: 0, likes: 0, shares: 0, comments: 0, views: 0, engagement: 0, posted: 0 };
      platformStats[plat].posts++;
      platformStats[plat].likes    += likes;
      platformStats[plat].shares   += shares;
      platformStats[plat].comments += comments;
      platformStats[plat].views    += views;
      platformStats[plat].engagement += engagement;
      if (status === 'posted' || status === 'analyzing') platformStats[plat].posted++;

      /* Topic breakdown */
      if (topic) {
        if (!topicStats[topic]) topicStats[topic] = { posts: 0, engagement: 0, views: 0 };
        topicStats[topic].posts++;
        topicStats[topic].engagement += engagement;
        topicStats[topic].views += views;
      }

      /* Track all posted/analyzing for top posts */
      if ((status === 'posted' || status === 'analyzing') && engagement > 0) {
        topPosts.push({ idx: i, engagement, likes, shares, comments, views });
      }
    }

    topPosts.sort((a, b) => b.engagement - a.engagement);

    /* ---------- Scoreboard ---------- */
    const totalEng = totalLikes + totalShares + totalComments;
    const avgEng = postedCount > 0 ? Math.round(totalEng / postedCount) : 0;
    const overallEngRate = totalViews > 0 ? ((totalEng / totalViews) * 100).toFixed(1) : '—';

    const scoreboard = el('div', { className: 'marketing-scoreboard' }, [
      el('div', { className: 'marketing-score-item' }, [
        el('span', { className: 'marketing-score-num' }, [String(rows.length)]),
        el('span', { className: 'marketing-score-label' }, ['Total Posts']),
      ]),
      el('div', { className: 'marketing-score-item' }, [
        el('span', { className: 'marketing-score-num' }, [String(postedCount)]),
        el('span', { className: 'marketing-score-label' }, ['Published']),
      ]),
      el('div', { className: 'marketing-score-item' }, [
        el('span', { className: 'marketing-score-num' }, [fmtNum(totalEng)]),
        el('span', { className: 'marketing-score-label' }, ['Engagements']),
      ]),
      el('div', { className: 'marketing-score-item' }, [
        el('span', { className: 'marketing-score-num' }, [String(avgEng)]),
        el('span', { className: 'marketing-score-label' }, ['Avg / Post']),
      ]),
      el('div', { className: 'marketing-score-item' }, [
        el('span', { className: 'marketing-score-num' }, [overallEngRate === '—' ? '—' : `${overallEngRate}%`]),
        el('span', { className: 'marketing-score-label' }, ['Eng. Rate']),
      ]),
      el('button', {
        className: 'marketing-sync-btn',
        title: 'Set up a Worker Job to auto-sync engagement metrics from YouTube, Reddit, HN, Twitter, and more',
        on: { click: () => _showMetricsModal(template._rtcSheetId || '') },
      }, ['📊 Sync Metrics']),
    ]);
    container.append(scoreboard);

    /* ---------- AI Writer ---------- */
    const writerSection = _buildWriter(rows, cols, topPosts, topicStats, template);
    container.append(writerSection);

    /* ---------- What's Working section ---------- */
    if (topPosts.length >= 2) {
      const topN = topPosts.slice(0, 3);
      const whatsWorking = el('div', { className: 'marketing-whats-working' }, [
        el('div', { className: 'marketing-section-title' }, ['🔥 What\'s Working']),
        el('div', { className: 'marketing-top-posts' },
          topN.map((tp, rank) => {
            const row = rows[tp.idx];
            const postText = cell(row, cols.post) || row[0] || '';
            const plat = platformKey(cell(row, cols.platform));
            const meta = PLATFORM_META[plat];
            const takeaway = cell(row, cols.takeaway);
            return el('div', { className: 'marketing-top-post' }, [
              el('span', { className: 'marketing-top-rank' }, [`#${rank + 1}`]),
              el('span', { className: `marketing-top-platform marketing-plat-badge-${plat}` }, [meta.emoji]),
              el('div', { className: 'marketing-top-content' }, [
                el('div', { className: 'marketing-top-text' }, [truncate(postText, 120)]),
                el('div', { className: 'marketing-top-stats' }, [
                  el('span', {}, [`❤️ ${fmtNum(tp.likes)}`]),
                  el('span', {}, [`🔄 ${fmtNum(tp.shares)}`]),
                  el('span', {}, [`💬 ${fmtNum(tp.comments)}`]),
                  tp.views ? el('span', {}, [`👁 ${fmtNum(tp.views)}`]) : null,
                ]),
                takeaway ? el('div', { className: 'marketing-top-takeaway' }, [`💡 ${takeaway}`]) : null,
              ]),
            ]);
          })
        ),
      ]);
      container.append(whatsWorking);
    }

    /* ---------- Platform breakdown ---------- */
    const platKeys = Object.keys(platformStats).sort((a, b) => platformStats[b].engagement - platformStats[a].engagement);
    if (platKeys.length > 0) {
      const bestPlat = platKeys[0];
      const bestMeta = PLATFORM_META[bestPlat];
      const platSection = el('div', { className: 'marketing-platforms' }, [
        el('div', { className: 'marketing-section-title' }, ['📊 Platform Breakdown']),
        el('div', { className: 'marketing-platform-grid' },
          platKeys.map(pk => {
            const d = platformStats[pk];
            const meta = PLATFORM_META[pk];
            const avgEngPlat = d.posted > 0 ? Math.round(d.engagement / d.posted) : 0;
            const isBest = pk === bestPlat && d.engagement > 0;
            return el('div', { className: `marketing-plat-card${isBest ? ' marketing-plat-best' : ''}` }, [
              el('div', { className: 'marketing-plat-header' }, [
                el('span', { className: `marketing-plat-emoji marketing-plat-badge-${pk}` }, [meta.emoji]),
                el('span', { className: 'marketing-plat-name' }, [meta.label]),
                isBest ? el('span', { className: 'marketing-plat-badge' }, ['⭐ Best']) : null,
              ]),
              el('div', { className: 'marketing-plat-stats' }, [
                el('span', {}, [`${d.posts} post${d.posts !== 1 ? 's' : ''}`]),
                el('span', {}, [`${fmtNum(d.engagement)} eng.`]),
                el('span', {}, [`${avgEngPlat} avg`]),
              ]),
              d.views > 0 ? el('div', { className: 'marketing-plat-rate' }, [
                `${((d.engagement / d.views) * 100).toFixed(1)}% eng. rate`,
              ]) : null,
            ]);
          })
        ),
      ]);
      container.append(platSection);
    }

    /* ---------- Topic insights ---------- */
    const topicKeys = Object.keys(topicStats).sort((a, b) => topicStats[b].engagement - topicStats[a].engagement);
    const hasMeaningfulTopics = topicKeys.some((tk) => topicStats[tk].engagement > 0 || topicStats[tk].posts >= 2);
    if (topicKeys.length >= 2 && hasMeaningfulTopics) {
      const topicSection = el('div', { className: 'marketing-topics' }, [
        el('div', { className: 'marketing-section-title' }, ['🏷️ Topics That Resonate']),
        el('div', { className: 'marketing-topic-list' },
          topicKeys.slice(0, 8).map(tk => {
            const d = topicStats[tk];
            const avgEng = d.posts > 0 ? Math.round(d.engagement / d.posts) : 0;
            return el('div', { className: 'marketing-topic-chip', title: tk }, [
              el('span', { className: 'marketing-topic-name' }, [truncate(tk, 48)]),
              el('span', { className: 'marketing-topic-stat' }, [`${d.posts} · ${fmtNum(d.engagement)} eng · ${avgEng} avg`]),
            ]);
          })
        ),
      ]);
      container.append(topicSection);
    }

    /* ---------- Stage filter bar ---------- */
    const stageCounts = { all: rows.length, idea: 0, drafting: 0, ready: 0, posted: 0, analyzing: 0 };
    for (let i = 0; i < rows.length; i++) {
      const cls = template.stageClass(cell(rows[i], cols.status));
      if (stageCounts[cls] !== undefined) stageCounts[cls]++;
    }

    const cardList = el('div', { className: 'marketing-card-list' });

    const applyStageFilter = (stageKey) => {
      _writerState.stageFilter = stageKey;
      for (const btn of filterBar.querySelectorAll('.marketing-filter-btn')) {
        btn.classList.toggle('active', btn.dataset.stage === stageKey);
      }
      for (const card of cardList.querySelectorAll('.marketing-card')) {
        const show = stageKey === 'all' || card.dataset.stage === stageKey;
        card.classList.toggle('hidden', !show);
      }
    };

    const filterBar = el('div', { className: 'marketing-filter-bar', role: 'tablist', 'aria-label': 'Filter by pipeline stage' }, [
      el('button', { type: 'button', className: `marketing-filter-btn${_writerState.stageFilter === 'all' ? ' active' : ''}`, dataset: { stage: 'all' } }, [`All (${stageCounts.all})`]),
      ...STATUSES.map((st) => {
        const key = template.stageClass(st);
        return el('button', {
          type: 'button',
          className: `marketing-filter-btn${_writerState.stageFilter === key ? ' active' : ''}`,
          dataset: { stage: key },
        }, [`${st} (${stageCounts[key] || 0})`]);
      }),
    ]);

    delegateEvent(filterBar, 'click', '.marketing-filter-btn', (_e, btn) => {
      applyStageFilter(btn.dataset.stage || 'all');
    });
    container.append(filterBar);

    /* Delegated status cycling */
    delegateEvent(container, 'click', '.marketing-stage-btn', (e, btn) => {
      const next = cycleStatus(btn, STATUSES, template.stageClass, 'marketing-stage-btn marketing-stage-');
      const card = btn.closest('.marketing-card');
      if (card) {
        const newCls = template.stageClass(next);
        card.className = `marketing-card marketing-card-${newCls}${_writerState.stageFilter !== 'all' && _writerState.stageFilter !== newCls ? ' hidden' : ''}`;
        card.dataset.stage = newCls;
      }
      emitEdit(Number(btn.dataset.rowIdx), cols.status, next);
    });

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const rowIdx = i + 1;
      const postText  = cell(row, cols.post) || row[0] || '';
      const platform  = cell(row, cols.platform);
      const status    = cell(row, cols.status);
      const topic     = cell(row, cols.topic);
      const date      = cell(row, cols.date);
      const formattedDate = date ? formatDateDisplay(date) : '';
      const likes     = parseNum(cell(row, cols.likes));
      const shares    = parseNum(cell(row, cols.shares));
      const comments  = parseNum(cell(row, cols.comments));
      const views     = parseNum(cell(row, cols.views));
      const link      = cell(row, cols.link);
      const takeaway  = cell(row, cols.takeaway);
      const cls       = template.stageClass(status);
      const pk        = platformKey(platform);
      const platMeta  = PLATFORM_META[pk];
      const eng       = likes + shares + comments;
      const rate      = engRate(likes, shares, comments, views);
      const wc        = wordCount(postText);
      const isVideoUrl = /youtu\.?be|youtube\.com/i.test(link);

      const statusBadge = el('button', {
        type: 'button',
        className: `marketing-stage-btn marketing-stage-${cls}`,
        title: 'Click to cycle status',
        dataset: { rowIdx: String(rowIdx) },
      }, [status || 'Idea']);

      const platBadge = el('span', {
        className: `marketing-card-platform marketing-plat-badge-${pk}`,
      }, [`${platMeta.emoji} ${platMeta.label}`]);

      /* Engagement bar — show for posted/analyzing content with engagement or views */
      const engBar = (cls === 'posted' || cls === 'analyzing') && (eng > 0 || views > 0)
        ? el('div', { className: 'marketing-card-eng' }, [
            likes  ? el('span', { className: 'marketing-eng-stat', title: 'Likes' },    [`❤️ ${fmtNum(likes)}`])    : null,
            shares ? el('span', { className: 'marketing-eng-stat', title: 'Shares' },   [`🔄 ${fmtNum(shares)}`])   : null,
            comments ? el('span', { className: 'marketing-eng-stat', title: 'Comments' }, [`💬 ${fmtNum(comments)}`]) : null,
            views  ? el('span', { className: 'marketing-eng-stat', title: 'Views' },    [`👁 ${fmtNum(views)}`])    : null,
            eng > 0 && rate ? el('span', { className: 'marketing-eng-rate', title: 'Engagement rate' }, [`${rate}%`]) : null,
          ])
        : null;

      const cardEl = el('div', {
        className: `marketing-card marketing-card-${cls}${_writerState.stageFilter !== 'all' && _writerState.stageFilter !== cls ? ' hidden' : ''}`,
        dataset: { stage: cls },
      }, [
        el('div', { className: 'marketing-card-header' }, [
          platBadge,
          statusBadge,
          topic ? el('span', { className: 'marketing-card-topic' }, [topic]) : null,
        ]),
        editableCell('div', { className: 'marketing-card-body' }, postText, rowIdx, cols.post),
        el('div', { className: 'marketing-card-meta' }, [
          el('span', { className: 'marketing-card-wc' }, [`${wc} words`]),
          formattedDate ? el('span', { className: 'marketing-card-date' }, [formattedDate]) : null,
          link ? el('a', { className: 'marketing-card-link', href: link, target: '_blank', rel: 'noopener noreferrer' }, [isVideoUrl ? '▶ Watch' : '🔗 Open']) : null,
        ]),
        engBar,
        cols.takeaway >= 0 ? editableCell('div', { className: 'marketing-card-takeaway' }, takeaway ? `💡 ${takeaway}` : '', rowIdx, cols.takeaway, {
          placeholder: 'What did you learn from this post?',
        }) : null,
      ]);

      cardList.append(cardEl);
    }

    container.append(cardList);
  },

  directoryView(container, sheets, navigateFn) {
    const wrapper = el('div', { className: 'marketing-directory tmpl-directory' });
    wrapper.append(el('div', { className: 'marketing-dir-title-bar tmpl-dir-title-bar' }, [
      el('span', { className: 'marketing-dir-icon tmpl-dir-icon' }, ['📣']),
      el('span', { className: 'marketing-dir-title tmpl-dir-title' }, ['Content Workbenches']),
      el('span', { className: 'marketing-dir-count tmpl-dir-count' }, [
        `${sheets.length} workbench${sheets.length !== 1 ? 'es' : ''}`,
      ]),
      buildDirSyncBtn(wrapper),
    ]));

    const grid = el('div', { className: 'marketing-dir-grid tmpl-dir-grid' });
    for (const sheet of sheets) {
      const rows = sheet.rows || [];
      const cols = sheet.cols || {};
      let totalEng = 0;
      let posted = 0;
      for (const row of rows) {
        const likes = parseNum(cell(row, cols.likes));
        const shares = parseNum(cell(row, cols.shares));
        const comments = parseNum(cell(row, cols.comments));
        totalEng += likes + shares + comments;
        const st = (cell(row, cols.status) || '').toLowerCase();
        if (/post|live|sent|publish|analyz/.test(st)) posted++;
      }

      grid.append(el('div', {
        className: 'marketing-dir-card tmpl-dir-card',
        dataset: { entryId: sheet.id, entryName: sheet.name },
      }, [
        el('div', { className: 'marketing-dir-card-name tmpl-dir-card-name' }, [sheet.name]),
        el('div', { className: 'marketing-dir-card-stat tmpl-dir-card-stat' }, [
          `${rows.length} posts · ${posted} published · ${fmtNum(totalEng)} engagements`,
        ]),
      ]));
    }

    delegateEvent(grid, 'click', '.marketing-dir-card', (_e, card) => {
      navigateFn('sheet', card.dataset.entryId, card.dataset.entryName);
    });

    wrapper.append(grid);
    container.append(wrapper);
  },
};

registerTemplate('marketing', definition);
export default definition;

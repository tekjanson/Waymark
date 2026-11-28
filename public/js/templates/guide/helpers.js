/* ============================================================
   templates/guide/helpers.js — Pure helpers for guide decks
   ============================================================ */
const STATUS_STATES = ['draft', 'progress', 'ready', 'done'];

const STATUS_LABELS = {
  draft: 'Draft',
  progress: 'In Progress',
  ready: 'Ready',
  done: 'Done',
};

function safeCell(row, idx) {
  return idx >= 0 && idx < row.length ? (row[idx] || '').trim() : '';
}
function guideStatusKey(raw) {
  const value = (raw || '').toLowerCase().trim();
  if (STATUS_STATES.includes(value)) return value;
  if (/^(done|complete|complete[d]?|delivered|live|published)$/.test(value)) return 'done';
  if (/^(ready|approved|final|finalized|prepped)$/.test(value)) return 'ready';
  if (/^(in.?progress|active|working|rehearsing|building|blocked)$/.test(value)) return 'progress';
  return 'draft';
}
function guideStatusLabel(raw) {
  const key = STATUS_STATES.includes(raw) ? raw : guideStatusKey(raw);
  return STATUS_LABELS[key] || STATUS_LABELS.draft;
}
function parseDurationMinutes(raw) {
  const value = (raw || '').toLowerCase().trim();
  if (!value) return null;

  const hours = value.match(/(\d+(?:\.\d+)?)\s*h(?:ours?)?/);
  const minutes = value.match(/(\d+(?:\.\d+)?)\s*m(?:in(?:ute)?s?)?/);
  if (hours || minutes) {
    const total = (hours ? Number(hours[1]) * 60 : 0) + (minutes ? Number(minutes[1]) : 0);
    return Number.isFinite(total) && total > 0 ? Math.round(total) : null;
  }

  const plain = Number(value.replace(/[^\d.]/g, ''));
  return Number.isFinite(plain) && plain > 0 ? Math.round(plain) : null;
}
function formatDuration(raw) {
  const minutes = parseDurationMinutes(raw);
  if (!minutes) return (raw || '').trim() || 'Flexible';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (!remainder) return `${hours} hr`;
  return `${hours} hr ${remainder} min`;
}
function slideExcerpt(raw, maxLength = 84) {
  const value = (raw || '').trim().replace(/\s+/g, ' ');
  if (!value) return 'Add guidance for this slide.';
  if (value.length <= maxLength) return value;
  return `${value.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}
function clampSlideIndex(index, total) {
  if (!Number.isFinite(index) || total <= 0) return 0;
  return Math.min(Math.max(index, 0), total - 1);
}
function parsePartsList(raw) {
  const value = (raw || '').trim();
  if (!value) return [];
  const sep = /[;|\n]/.test(value) ? /[;|\n]+/ : /,+/;
  return value.split(sep).map(s => s.trim()).filter(Boolean);
}
function parseCheckItems(raw) {
  const value = (raw || '').trim();
  if (!value) return [];
  const sep = /[|\n;]/.test(value) ? /[|\n;]+/ : /\n+/;
  return value.split(sep)
    .map(part => part.trim())
    .filter(Boolean)
    .map((entry) => {
      const doneMatch = entry.match(/^(?:\[[xX]\]|[✓☑])\s*(.*)$/);
      if (doneMatch) {
        return { label: doneMatch[1].trim(), done: true };
      }
      const openMatch = entry.match(/^(?:\[\s*\]|[☐-])\s*(.*)$/);
      if (openMatch) {
        return { label: openMatch[1].trim(), done: false };
      }
      return { label: entry, done: false };
    })
    .filter(item => item.label);
}
function serializeCheckItems(items) {
  if (!Array.isArray(items) || !items.length) return '';
  return items
    .map(item => `${item.done ? '[x]' : '[ ]'} ${String(item.label || '').trim()}`)
    .join(' | ');
}
function normalizeGuideImageUrl(rawUrl) {
  const url = String(rawUrl || '').trim();
  if (!url) return '';
  const fileMatch = url.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i);
  if (fileMatch) return `https://drive.google.com/thumbnail?id=${fileMatch[1]}&sz=w1280`;
  const ucMatch = url.match(/drive\.google\.com\/(?:uc|open)\?(?:[^#]*&)?id=([a-zA-Z0-9_-]+)/i);
  if (ucMatch) return `https://drive.google.com/thumbnail?id=${ucMatch[1]}&sz=w1280`;
  return url;
}
function isGuideImageUrl(rawUrl) {
  const url = String(rawUrl || '').trim();
  if (!url) return false;
  return /\.(png|jpe?g|webp|gif|svg)(?:\?.*)?$/i.test(url)
    || /\/files\/preview\.png/i.test(url)
    || /drive\.google\.com\/(?:thumbnail|uc|file\/d\/|open\?)/i.test(url)
    || /^https?:\/\/lh[0-9]*\.googleusercontent\.com\//i.test(url);
}
function parseVisualCue(raw) {
  const value = (raw || '').trim();
  if (!value) return { text: '', imageUrl: '', linkUrl: '' };
  const parts = value.split('|').map(s => s.trim()).filter(Boolean);
  let imageUrl = '';
  let extLinkUrl = '';
  const textParts = [];
  for (const part of parts) {
    const urlMatch = part.match(/https?:\/\/\S+/i);
    if (urlMatch && part === urlMatch[0]) {
      const candidate = urlMatch[0];
      if (isGuideImageUrl(candidate)) {
        if (!imageUrl) imageUrl = normalizeGuideImageUrl(candidate);
      } else if (!extLinkUrl) {
        extLinkUrl = candidate;
      }
    } else {
      textParts.push(part);
    }
  }
  if (!imageUrl && !extLinkUrl) {
    const inlineMatch = value.match(/https?:\/\/\S+/i);
    if (inlineMatch) {
      const candidate = inlineMatch[0];
      if (isGuideImageUrl(candidate)) imageUrl = normalizeGuideImageUrl(candidate);
      else extLinkUrl = candidate;
    }
  }
  const hasUrl = Boolean(imageUrl || extLinkUrl);
  return {
    text: textParts.join(' · ') || (hasUrl ? 'Reference Diagram' : value),
    imageUrl,
    linkUrl: extLinkUrl || imageUrl || '',
  };
}
function collectDeckParts(slides) {
  const seen = new Set();
  const out = [];
  for (const slide of slides || []) {
    for (const part of slide.parts || []) {
      const norm = part.toLowerCase();
      if (!seen.has(norm)) {
        seen.add(norm);
        out.push(part);
      }
    }
  }
  return out;
}
function deckTotalMinutes(slides) {
  let total = 0;
  let count = 0;
  for (const slide of slides || []) {
    const mins = parseDurationMinutes(slide.duration);
    if (mins) {
      total += mins;
      count++;
    }
  }
  return count > 0 ? total : null;
}
function buildGuideDecks(rows, cols) {
  const decks = [];
  const deckMap = new Map();
  let lastGuideTitle = 'Instruction Guide';

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const explicitGuide = safeCell(row, cols.guide);
    const guideTitle = explicitGuide || (cols.guide >= 0 ? lastGuideTitle : 'Instruction Guide');
    lastGuideTitle = guideTitle || lastGuideTitle;
    const key = guideTitle || 'Instruction Guide';
    if (!deckMap.has(key)) {
      const deck = { id: `guide-${decks.length + 1}`, title: key, slides: [] };
      deckMap.set(key, deck);
      decks.push(deck);
    }

    const deck = deckMap.get(key);
    const statusRaw = safeCell(row, cols.status);
    const partsRaw = safeCell(row, cols.parts ?? -1);
    const checksRaw = safeCell(row, cols.checks ?? cols.checklist ?? -1);
    const warning = safeCell(row, cols.warning ?? -1);
    deck.slides.push({
      row,
      originalIndex: i,
      rowIndex: i + 1,
      guide: key,
      title: safeCell(row, cols.slide) || `Slide ${deck.slides.length + 1}`,
      objective: safeCell(row, cols.objective),
      instruction: safeCell(row, cols.instruction),
      visual: safeCell(row, cols.visual),
      duration: safeCell(row, cols.duration),
      durationLabel: formatDuration(safeCell(row, cols.duration)),
      statusRaw,
      statusKey: guideStatusKey(statusRaw),
      partsRaw,
      parts: parsePartsList(partsRaw),
      checksRaw,
      checks: parseCheckItems(checksRaw),
      warning,
    });
  }

  return decks;
}
function summariseGuideDeck(slides) {
  const counts = { draft: 0, progress: 0, ready: 0, done: 0 };
  for (const slide of slides) counts[guideStatusKey(slide.statusKey || slide.statusRaw)]++;
  const total = slides.length;
  const percent = total ? Math.round((counts.done / total) * 100) : 0;
  const totalMinutes = deckTotalMinutes(slides);
  const totalDurationLabel = totalMinutes ? formatDuration(`${totalMinutes} min`) : '';
  const summaryText = total
    ? `${counts.done} done · ${counts.ready} ready · ${counts.progress} active${totalDurationLabel ? ` · ~${totalDurationLabel}` : ''}`
    : 'No slides yet';
  return { total, percent, counts, totalMinutes, totalDurationLabel, summaryText };
}

export {
  STATUS_STATES,
  buildGuideDecks,
  clampSlideIndex,
  collectDeckParts,
  deckTotalMinutes,
  formatDuration,
  guideStatusKey,
  guideStatusLabel,
  parseCheckItems,
  parseDurationMinutes,
  parsePartsList,
  parseVisualCue,
  serializeCheckItems,
  slideExcerpt,
  summariseGuideDeck,
};

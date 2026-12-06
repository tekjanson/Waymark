/* ============================================================
   templates/weight.js — Weight Tracker

   Renders a weigh-in log (date + weight) as a progress view: a hero with
   latest / change / entry count, a dependency-free inline SVG sparkline, and a
   table of entries. Self-contained so it can never break the template registry.
   ============================================================ */

import { el, registerTemplate, renderSparkline } from './shared.js';

const definition = {
  name: 'Weight Tracker',
  icon: '⚖️',
  color: '#06b6d4',
  priority: 22,
  itemNoun: 'Weigh-in',
  defaultHeaders: ['Date', 'Weight', 'Unit', 'Body Fat %', 'Notes'],

  detect(lower) {
    const hasWeight = lower.some((h) => /\b(weight|weigh-?in|body ?fat|bmi|lbs|kgs?)\b/.test(h));
    const hasDate = lower.some((h) => /\b(date|day|when|logged)\b/.test(h));
    return hasWeight && hasDate;
  },

  columns(lower) {
    return {
      date: lower.findIndex((h) => /\b(date|day|when|logged)\b/.test(h)),
      weight: lower.findIndex((h) => /\b(weight|weigh-?in|lbs|kgs?|mass)\b/.test(h)),
      unit: lower.findIndex((h) => /\bunit\b/.test(h)),
      bodyFat: lower.findIndex((h) => /\b(body ?fat|fat ?%?|bmi)\b/.test(h)),
      notes: lower.findIndex((h) => /\b(notes?|comment|remark)\b/.test(h)),
    };
  },

  render(container, rows, cols) {
    container.innerHTML = '';
    const get = (r, i) => (i >= 0 && r[i] != null ? String(r[i]) : '');

    const entries = rows
      .map((r, i) => ({
        rowIndex: i + 1,
        date: get(r, cols.date) || get(r, 0),
        weight: parseFloat(get(r, cols.weight >= 0 ? cols.weight : 1)) || 0,
        unit: get(r, cols.unit) || 'lbs',
        bodyFat: get(r, cols.bodyFat),
        notes: get(r, cols.notes),
      }))
      .filter((e) => e.weight > 0 || e.date);

    const sorted = [...entries].sort((a, b) => new Date(a.date || 0) - new Date(b.date || 0));
    const latest = sorted[sorted.length - 1] || { weight: 0, unit: 'lbs' };
    const first = sorted[0] || { weight: 0 };
    const diff = latest.weight && first.weight ? Math.round((latest.weight - first.weight) * 10) / 10 : 0;
    const diffLabel = diff === 0 ? '±0' : diff > 0 ? `+${diff}` : `${diff}`;

    container.append(
      el('div', { className: 'weight-hero' }, [
        el('h2', { className: 'weight-hero-title' }, ['⚖️ Weight Tracker']),
        el('div', { className: 'weight-hero-stats' }, [
          _stat(latest.weight ? String(latest.weight) : '—', `Latest (${latest.unit})`),
          _stat(diffLabel, 'Change'),
          _stat(String(sorted.length), 'Entries'),
        ]),
      ])
    );

    const spark = _sparkline(sorted.map((e) => e.weight));
    if (spark) {
      container.append(el('div', { className: 'weight-sparkline' }, [spark]));
    }

    const hasFat = cols.bodyFat >= 0;
    const tbody = el('tbody');
    (sorted.length ? sorted : entries).forEach((e) => {
      tbody.append(
        el('tr', {}, [
          el('td', { className: 'weight-td' }, [e.date || '—']),
          el('td', { className: 'weight-td weight-td-strong' }, [e.weight ? `${e.weight} ${e.unit}` : '—']),
          ...(hasFat ? [el('td', { className: 'weight-td' }, [e.bodyFat || '—'])] : []),
          el('td', { className: 'weight-td' }, [e.notes || '']),
        ])
      );
    });

    const th = (t) => el('th', { className: 'weight-th' }, [t]);
    container.append(
      el('table', { className: 'weight-table' }, [
        el('thead', {}, [el('tr', {}, [th('Date'), th('Weight'), ...(hasFat ? [th('Body Fat')] : []), th('Notes')])]),
        tbody,
      ])
    );
  },
};

function _stat(value, label) {
  return el('div', { className: 'weight-stat' }, [
    el('div', { className: 'weight-stat-value' }, [value]),
    el('div', { className: 'weight-stat-label' }, [label]),
  ]);
}

/** Dependency-free inline SVG sparkline from a numeric series (or null). */
const _sparkline = renderSparkline;

registerTemplate('weight', definition);
export default definition;

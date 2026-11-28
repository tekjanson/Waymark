/* ============================================================
   templates/guide/index.js — Instruction & hardware assembly guide
   ============================================================ */

import {
  el,
  editableCell,
  textareaCell,
  emitEdit,
  registerTemplate,
  delegateEvent,
  buildDirSyncBtn,
} from '../shared.js';
import {
  STATUS_STATES,
  buildGuideDecks,
  clampSlideIndex,
  collectDeckParts,
  guideStatusKey,
  guideStatusLabel,
  parseVisualCue,
  serializeCheckItems,
  slideExcerpt,
  summariseGuideDeck,
} from './helpers.js';

const _activeSlides = new Map();

function openVisualLightbox(src, title) {
  document.querySelector('.guide-lightbox')?.remove();
  const closeBtn = el('button', { type: 'button', className: 'guide-lightbox-close', 'aria-label': 'Close diagram' }, ['✕']);
  const overlay = el('div', { className: 'guide-lightbox', role: 'dialog', 'aria-modal': 'true', 'aria-label': title || 'Assembly diagram' }, [
    el('div', { className: 'guide-lightbox-bar' }, [
      el('span', { className: 'guide-lightbox-title' }, [title || 'Assembly Diagram']),
      closeBtn,
    ]),
    el('img', { className: 'guide-lightbox-img', src, alt: title || 'Assembly Diagram' }),
  ]);
  const close = () => {
    overlay.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (ev) => {
    if (ev.key === 'Escape') close();
  };
  closeBtn.addEventListener('click', close);
  overlay.addEventListener('click', (ev) => {
    if (ev.target === overlay) close();
  });
  document.addEventListener('keydown', onKey);
  document.body.append(overlay);
}

const definition = {
  name: 'Instruction Guide',
  icon: '🪴',
  color: '#15803d',
  priority: 22,
  itemNoun: 'Slide',
  defaultHeaders: ['Guide', 'Slide', 'Objective', 'Instruction', 'Visual', 'Duration', 'Status', 'Parts', 'Checklist', 'Warning'],

  detect(lower) {
    const hasGuide = lower.some(h => /^(guide|deck|playbook|workflow|lesson|module|process|task)/.test(h));
    const hasSlide = lower.some(h => /^(slide|step|screen|page|title|instruction)/.test(h));
    const hasInstruction = lower.some(h => /^(instruction|content|details|script|body|copy|talk.?track|notes?)/.test(h));
    const hasObjective = lower.some(h => /^(objective|goal|outcome|purpose|why)/.test(h));
    const hasVisual = lower.some(h => /^(visual|asset|demo|cue|illustration|media|callout)/.test(h));
    return (hasGuide && hasSlide && (hasInstruction || hasObjective))
      || (hasSlide && hasInstruction && hasVisual);
  },

  columns(lower) {
    const cols = {
      guide: -1,
      slide: -1,
      objective: -1,
      instruction: -1,
      visual: -1,
      duration: -1,
      status: -1,
      parts: -1,
      checks: -1,
      warning: -1,
    };
    const used = () => Object.values(cols).filter(v => v >= 0);

    cols.guide = lower.findIndex(h => /^(guide|deck|playbook|workflow|lesson|module|process|task)/.test(h));
    cols.slide = lower.findIndex((h, i) => !used().includes(i) && /^(slide|step|screen|page|title|instruction)/.test(h));
    cols.objective = lower.findIndex((h, i) => !used().includes(i) && /^(objective|goal|outcome|purpose|why)/.test(h));
    cols.instruction = lower.findIndex((h, i) => !used().includes(i) && /^(instruction|content|details|script|body|copy|talk.?track|notes?)/.test(h));
    cols.visual = lower.findIndex((h, i) => !used().includes(i) && /^(visual|asset|demo|cue|illustration|media|callout)/.test(h));
    cols.duration = lower.findIndex((h, i) => !used().includes(i) && /^(duration|time|minutes|estimate|timing)/.test(h));
    cols.status = lower.findIndex((h, i) => !used().includes(i) && /^(status|state|progress|stage)/.test(h));
    cols.parts = lower.findIndex((h, i) => !used().includes(i) && /^(parts?|materials?|bom|tools?|supplies|components?)/.test(h));
    cols.checks = lower.findIndex((h, i) => !used().includes(i) && /^(check(?:s|list|points?)?|verify|verification|substeps?|tasks?)/.test(h));
    cols.warning = lower.findIndex((h, i) => !used().includes(i) && /^(warn(?:ing)?s?|caution|safety|alert|tip|critical)/.test(h));

    return cols;
  },

  addRowFields(cols) {
    return [
      { role: 'guide', label: 'Guide', colIndex: cols.guide, type: 'text', placeholder: 'Guide or section name' },
      { role: 'slide', label: 'Slide', colIndex: cols.slide, type: 'text', placeholder: 'Step headline', required: true },
      { role: 'objective', label: 'Objective', colIndex: cols.objective, type: 'text', placeholder: 'What should the builder achieve?' },
      { role: 'instruction', label: 'Instruction', colIndex: cols.instruction, type: 'textarea', placeholder: 'Step-by-step instructions or wiring details' },
      { role: 'visual', label: 'Visual', colIndex: cols.visual, type: 'text', placeholder: 'Diagram caption | https://...' },
      { role: 'duration', label: 'Duration', colIndex: cols.duration, type: 'text', placeholder: '5 min' },
      { role: 'status', label: 'Status', colIndex: cols.status, type: 'select', options: ['Draft', 'In Progress', 'Ready', 'Done'], defaultValue: 'Draft' },
      { role: 'parts', label: 'Parts', colIndex: cols.parts, type: 'text', placeholder: 'ESP32 | 2x 100kΩ | 22 AWG' },
      { role: 'checks', label: 'Checklist', colIndex: cols.checks, type: 'text', placeholder: '[ ] Verify 3.3V | [ ] Check polarity' },
      { role: 'warning', label: 'Warning', colIndex: cols.warning, type: 'text', placeholder: 'Safety or polarity callout' },
    ];
  },

  render(container, rows, cols) {
    container.innerHTML = '';
    const decks = buildGuideDecks(rows, cols);

    if (!decks.length) {
      container.append(el('div', { className: 'guide-empty' }, ['Add slides to build an instruction deck.']));
      return;
    }

    for (const deck of decks) {
      const card = el('section', { className: 'guide-card' });
      const summary = summariseGuideDeck(deck.slides);
      const allParts = collectDeckParts(deck.slides);

      const bomToggleBtn = allParts.length
        ? el('button', { type: 'button', className: 'guide-bom-toggle', 'aria-expanded': 'false' }, [`Parts / BOM (${allParts.length})`])
        : null;

      const headerRight = el('div', { className: 'guide-header-right' }, [
        ...(bomToggleBtn ? [bomToggleBtn] : []),
        el('div', { className: 'guide-progress' }, [
          el('div', { className: 'guide-progress-bar' }, [
            el('div', { className: 'guide-progress-fill', style: { width: `${summary.percent}%` } }),
          ]),
          el('span', { className: 'guide-progress-text' }, [`${summary.percent}% complete`]),
        ]),
      ]);

      const header = el('div', { className: 'guide-card-header' }, [
        el('div', { className: 'guide-card-title-wrap' }, [
          el('span', { className: 'guide-card-kicker' }, ['Instruction deck']),
          el('h3', { className: 'guide-card-title' }, [deck.title]),
          el('p', { className: 'guide-card-subtitle' }, [summary.summaryText]),
        ]),
        headerRight,
      ]);

      const bomPanel = allParts.length
        ? el('div', { className: 'guide-bom-panel hidden' }, [
          el('span', { className: 'guide-bom-label' }, ['Required Parts & Tools:']),
          el('div', { className: 'guide-parts-bar' }, allParts.map(p => el('span', { className: 'guide-part-pill' }, [p]))),
        ])
        : null;

      if (bomToggleBtn && bomPanel) {
        bomToggleBtn.addEventListener('click', () => {
          const open = bomPanel.classList.toggle('hidden');
          bomToggleBtn.setAttribute('aria-expanded', String(!open));
        });
      }

      const body = el('div', { className: 'guide-card-body' });
      const rail = el('div', { className: 'guide-rail' });
      const stage = el('div', { className: 'guide-stage' });
      body.append(rail, stage);
      card.append(header, ...(bomPanel ? [bomPanel] : []), body);

      const renderDeck = () => {
        const activeIndex = clampSlideIndex(_activeSlides.get(deck.id) ?? 0, deck.slides.length);
        _activeSlides.set(deck.id, activeIndex);
        const activeSlide = deck.slides[activeIndex];
        const liveSummary = summariseGuideDeck(deck.slides);

        header.querySelector('.guide-card-subtitle').textContent = liveSummary.summaryText;
        header.querySelector('.guide-progress-fill').style.width = `${liveSummary.percent}%`;
        header.querySelector('.guide-progress-text').textContent = `${liveSummary.percent}% complete`;

        rail.innerHTML = '';
        for (let i = 0; i < deck.slides.length; i++) {
          const slide = deck.slides[i];
          const statusKey = guideStatusKey(slide.statusKey);
          const doneCount = (slide.checks || []).filter(c => c.done).length;
          const checkMeta = slide.checks && slide.checks.length ? ` · ${doneCount}/${slide.checks.length}✓` : '';
          rail.append(el('button', {
            type: 'button',
            className: `guide-thumb guide-thumb-${statusKey} ${i === activeIndex ? 'active' : ''}`,
            dataset: { slideIndex: String(i) },
          }, [
            el('span', { className: 'guide-thumb-index' }, [statusKey === 'done' ? '✓' : `${i + 1}`]),
            el('span', { className: 'guide-thumb-copy' }, [
              el('span', { className: 'guide-thumb-title' }, [slide.title]),
              el('span', { className: 'guide-thumb-excerpt' }, [`${slideExcerpt(slide.instruction)}${checkMeta}`]),
            ]),
            el('span', { className: `guide-thumb-status guide-status-${statusKey}` }, [guideStatusLabel(slide.statusKey)]),
          ]));
        }

        stage.innerHTML = '';
        const stageFrame = el('div', { className: `guide-stage-frame guide-stage-${guideStatusKey(activeSlide.statusKey)}` });
        stageFrame.append(
          el('div', { className: 'guide-stage-top' }, [
            el('span', { className: 'guide-stage-kicker' }, [`Slide ${activeIndex + 1} of ${deck.slides.length}`]),
            cols.status >= 0
              ? el('button', {
                type: 'button',
                className: `guide-status guide-status-${guideStatusKey(activeSlide.statusKey)}`,
              }, [guideStatusLabel(activeSlide.statusKey)])
              : el('span', { className: `guide-status guide-status-${guideStatusKey(activeSlide.statusKey)}` }, [guideStatusLabel(activeSlide.statusKey)]),
          ]),
          cols.slide >= 0
            ? editableCell('h4', { className: 'guide-slide-title' }, activeSlide.title, activeSlide.rowIndex, cols.slide)
            : el('h4', { className: 'guide-slide-title' }, [activeSlide.title]),
        );

        const visualInfo = parseVisualCue(activeSlide.visual);
        const hasVisualMedia = Boolean(visualInfo.imageUrl || visualInfo.linkUrl);
        const meta = el('div', { className: 'guide-slide-meta' });
        if (cols.objective >= 0) {
          meta.append(editableCell('span', { className: 'guide-meta-chip guide-objective' }, activeSlide.objective || 'Clarify the desired outcome', activeSlide.rowIndex, cols.objective));
        }
        if (cols.visual >= 0 && !hasVisualMedia) {
          meta.append(editableCell('span', { className: 'guide-meta-chip guide-visual-cue' }, visualInfo.text || 'Add a visual cue', activeSlide.rowIndex, cols.visual));
        }
        if (cols.duration >= 0) {
          meta.append(editableCell('span', { className: 'guide-meta-chip guide-duration' }, activeSlide.durationLabel, activeSlide.rowIndex, cols.duration, {
            onCommit(value, node) {
              activeSlide.duration = value;
              node.textContent = value || 'Flexible';
            },
          }));
        }
        stageFrame.append(meta);

        if (activeSlide.warning) {
          const warnNode = cols.warning >= 0
            ? editableCell('div', { className: 'guide-warning' }, activeSlide.warning, activeSlide.rowIndex, cols.warning, {
              onCommit(value) { activeSlide.warning = value; },
            })
            : el('div', { className: 'guide-warning' }, [activeSlide.warning]);
          stageFrame.append(warnNode);
        }

        if (visualInfo.imageUrl || visualInfo.linkUrl) {
          const vPanel = el('div', { className: 'guide-visual-panel' });
          if (visualInfo.imageUrl) {
            const imgBtn = el('button', {
              type: 'button',
              className: 'guide-visual-zoom-btn',
              'aria-label': `Zoom ${visualInfo.text || activeSlide.title}`,
            }, [
              el('img', { className: 'guide-visual-img', src: visualInfo.imageUrl, alt: visualInfo.text || activeSlide.title, loading: 'lazy' }),
            ]);
            imgBtn.addEventListener('click', () => openVisualLightbox(visualInfo.imageUrl, `${activeSlide.title} — ${visualInfo.text || 'Diagram'}`));
            vPanel.append(el('figure', { className: 'guide-visual-figure' }, [
              imgBtn,
              el('figcaption', { className: 'guide-visual-caption' }, [
                el('span', {}, [visualInfo.text || 'Assembly Diagram']),
                el('span', { className: 'guide-visual-zoom-hint' }, ['Tap to zoom ⤢']),
              ]),
            ]));
          }
          if (visualInfo.linkUrl && (!visualInfo.imageUrl || visualInfo.linkUrl !== visualInfo.imageUrl)) {
            vPanel.append(el('a', {
              className: 'guide-visual-link',
              href: visualInfo.linkUrl,
              target: '_blank',
              rel: 'noopener noreferrer',
            }, [`Open ${visualInfo.text || 'Reference'} ↗`]));
          }
          stageFrame.append(vPanel);
        }

        if (activeSlide.parts && activeSlide.parts.length) {
          stageFrame.append(el('div', { className: 'guide-parts-wrap' }, [
            el('span', { className: 'guide-section-label' }, ['Parts & Tools']),
            el('div', { className: 'guide-parts-bar' }, activeSlide.parts.map(p => el('span', { className: 'guide-part-pill' }, [p]))),
          ]));
        }

        stageFrame.append(el('div', { className: 'guide-section-wrap' }, [
          el('span', { className: 'guide-section-label' }, ['Instructions']),
          cols.instruction >= 0
            ? textareaCell('div', { className: 'guide-instruction' }, activeSlide.instruction || 'Add speaker notes, directions, or detail for this slide.', activeSlide.rowIndex, cols.instruction)
            : el('div', { className: 'guide-instruction' }, [activeSlide.instruction || 'Add speaker notes, directions, or detail for this slide.']),
        ]));

        if (activeSlide.checks && activeSlide.checks.length) {
          const doneChecks = activeSlide.checks.filter(c => c.done).length;
          const checksBox = el('div', { className: 'guide-checklist' }, [
            el('span', { className: 'guide-section-label' }, [`Step Verification · ${doneChecks}/${activeSlide.checks.length}`]),
          ]);
          activeSlide.checks.forEach((chk, idx) => {
            const input = el('input', Object.assign({ type: 'checkbox', className: 'guide-check-input' }, chk.done ? { checked: true } : {}));
            const rowLbl = el('label', { className: `guide-check-item ${chk.done ? 'checked' : ''}` }, [
              input,
              el('span', { className: 'guide-check-text' }, [chk.label]),
            ]);
            input.addEventListener('change', () => {
              activeSlide.checks[idx].done = input.checked;
              rowLbl.classList.toggle('checked', input.checked);
              if (cols.checks >= 0) {
                emitEdit(activeSlide.rowIndex, cols.checks, serializeCheckItems(activeSlide.checks));
              }
              renderDeck();
            });
            checksBox.append(rowLbl);
          });
          stageFrame.append(checksBox);
        }

        const navActions = [
          el('button', Object.assign({
            type: 'button',
            className: 'guide-nav-btn guide-nav-prev',
          }, activeIndex === 0 ? { disabled: true } : {}), ['Previous']),
          el('span', { className: 'guide-counter' }, [`${activeIndex + 1} / ${deck.slides.length}`]),
        ];
        if (cols.status >= 0) {
          const nextLabel = activeIndex < deck.slides.length - 1 ? 'Complete & Next' : 'Mark Done';
          navActions.push(el('button', { type: 'button', className: 'guide-nav-btn guide-complete-btn' }, [nextLabel]));
        }
        navActions.push(
          el('button', Object.assign({
            type: 'button',
            className: 'guide-nav-btn guide-nav-next',
          }, activeIndex === deck.slides.length - 1 ? { disabled: true } : {}), ['Next']),
        );
        const nav = el('div', { className: 'guide-nav' }, navActions);
        stageFrame.append(nav);
        stage.append(stageFrame);

        const statusButton = stageFrame.querySelector('.guide-status');
        if (cols.status >= 0 && statusButton?.tagName === 'BUTTON') {
          statusButton.addEventListener('click', () => {
            const current = guideStatusKey(activeSlide.statusKey);
            const next = STATUS_STATES[(STATUS_STATES.indexOf(current) + 1) % STATUS_STATES.length];
            activeSlide.statusKey = next;
            activeSlide.statusRaw = guideStatusLabel(next);
            emitEdit(activeSlide.rowIndex, cols.status, guideStatusLabel(next));
            renderDeck();
          });
        }

        stageFrame.querySelector('.guide-complete-btn')?.addEventListener('click', () => {
          activeSlide.statusKey = 'done';
          activeSlide.statusRaw = 'Done';
          if (cols.status >= 0) emitEdit(activeSlide.rowIndex, cols.status, 'Done');
          if (activeIndex < deck.slides.length - 1) {
            _activeSlides.set(deck.id, activeIndex + 1);
          }
          renderDeck();
        });

        stageFrame.querySelector('.guide-nav-prev')?.addEventListener('click', () => {
          _activeSlides.set(deck.id, Math.max(activeIndex - 1, 0));
          renderDeck();
        });
        stageFrame.querySelector('.guide-nav-next')?.addEventListener('click', () => {
          _activeSlides.set(deck.id, Math.min(activeIndex + 1, deck.slides.length - 1));
          renderDeck();
        });
      };

      delegateEvent(rail, 'click', '.guide-thumb', (_event, thumb) => {
        _activeSlides.set(deck.id, Number(thumb.dataset.slideIndex || 0));
        renderDeck();
      });

      renderDeck();
      container.append(card);
    }
  },

  directoryView(container, sheets, navigateFn) {
    const wrapper = el('div', { className: 'guide-directory tmpl-directory' });
    wrapper.append(el('div', { className: 'guide-dir-title-bar tmpl-dir-title-bar' }, [
      el('span', { className: 'guide-dir-icon tmpl-dir-icon' }, ['\uD83E\uDEB4']),
      el('span', { className: 'guide-dir-title tmpl-dir-title' }, ['Instruction Guides']),
      el('span', { className: 'guide-dir-count tmpl-dir-count' }, [
        `${sheets.length} guide${sheets.length !== 1 ? 's' : ''}`,
      ]),
      buildDirSyncBtn(wrapper),
    ]));

    const grid = el('div', { className: 'guide-dir-grid tmpl-dir-grid' });
    for (const sheet of sheets) {
      const rows = sheet.rows || [];
      grid.append(el('div', {
        className: 'guide-dir-card tmpl-dir-card',
        dataset: { entryId: sheet.id, entryName: sheet.name },
      }, [
        el('div', { className: 'guide-dir-card-name tmpl-dir-card-name' }, [sheet.name]),
        el('div', { className: 'guide-dir-card-stat tmpl-dir-card-stat' }, [
          `${rows.length} slide${rows.length !== 1 ? 's' : ''}`,
        ]),
      ]));
    }

    delegateEvent(grid, 'click', '.guide-dir-card', (_e, card) => {
      navigateFn('sheet', card.dataset.entryId, card.dataset.entryName);
    });

    wrapper.append(grid);
    container.append(wrapper);
  },
};

registerTemplate('guide', definition);
export default definition;

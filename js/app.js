/**
 * 剧情文本检索与阅读
 */
import { t, getLang, setLang, eventTypeLabel } from './i18n.js';

const PAGE_SIZE = 50;

const state = {
  data: null,
  mode: 'plot',
  currentChapterId: null,
  currentSceneId: null,
  evidenceChapterId: null,
  highlightKeyword: null,
  index: null,
  search: { results: [], title: '', keyword: null, page: 1 },
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

/* ── i18n UI ── */

function applyI18n() {
  $$('[data-i18n]').forEach((el) => {
    const key = el.dataset.i18n;
    if (key) el.textContent = t(key);
  });
  $$('[data-i18n-placeholder]').forEach((el) => {
    el.placeholder = t(el.dataset.i18nPlaceholder);
  });
  $('#btn-lang').textContent = t('langSwitch');
  document.title = t('title');
  updateDataStatus();
}

/* ── 数据加载 ── */

async function loadJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function ingestData(data) {
  state.data = data;
  state.data.timeline = sortTimeline(data.timeline || []);
  if (!data.evidenceIndex) {
    state.data.evidenceIndex = buildEvidenceIndexClient(data.chapters);
  }
  state.currentChapterId = data.chapters[0]?.id ?? null;
  state.evidenceChapterId = state.currentChapterId;
  buildIndex(data);
  populateSelectors();
  updateDataStatus();
  updateViewsVisibility();
  renderCurrentView();
}

function updateViewsVisibility() {
  const hasData = !!state.data;
  $('#no-data-view').hidden = hasData;
  if (!hasData) {
    $('#reader-view').hidden = true;
    $('#search-results-view').hidden = true;
    $('#evidence-view').hidden = true;
    return;
  }
  $('#reader-view').hidden = state.mode === 'search' || state.mode === 'evidence';
  $('#evidence-view').hidden = state.mode !== 'evidence';
  if (state.mode !== 'search') $('#search-results-view').hidden = true;
}

function inferStoryYear(item) {
  if (item.storyYear) return item.storyYear;
  const title = (item.chapterTitle || '').toLowerCase();
  if (/^chapter\s+1\b/.test(title) || /^dlc1\b/.test(title)) return 1;
  return 2;
}

function timelineSortKey(item) {
  const sk = item.timeSortKey || {};
  return [
    inferStoryYear(item),
    sk.month ?? 99,
    sk.day ?? 99,
    sk.hour ?? 99,
    sk.minute ?? 99,
    item.chapterOrder ?? 0,
    item.sceneIndex ?? 0,
  ];
}

function sortTimeline(items) {
  return [...items].sort((a, b) => {
    const ka = timelineSortKey(a);
    const kb = timelineSortKey(b);
    for (let i = 0; i < ka.length; i++) {
      if (ka[i] !== kb[i]) return ka[i] - kb[i];
    }
    return 0;
  });
}

function updateDataStatus() {
  const meta = state.data?.meta;
  if (!meta) {
    $('#data-status').textContent = t('dataStatus');
    return;
  }
  const ev = state.data.evidenceIndex
    ? state.data.evidenceIndex.reduce((n, c) => n + c.items.length, 0)
    : 0;
  $('#data-status').textContent = t('dataLoaded', {
    chapters: meta.chapterCount,
    characters: meta.characterCount,
    scenes: state.data.timeline.length,
    evidence: ev,
  });
}

/* ── 证物索引（客户端回退）── */

const SKIP_EVIDENCE = new Set([
  'anything else', 'anyone else', 'anywhere else',
  'yes ryunosuke', 'better not', 'wait and see',
  'nothing in particular', 'hold it ryunosuke',
]);

function buildEvidenceIndexClient(chapters) {
  const result = [];
  for (const ch of chapters) {
    const itemsMap = new Map();
    const record = (name, type, entry, scene) => {
      if (!name || SKIP_EVIDENCE.has(name.toLowerCase().trim())) return;
      const key = name.toLowerCase().trim();
      if (!itemsMap.has(key)) itemsMap.set(key, { name, events: [] });
      itemsMap.get(key).events.push({
        type,
        entryId: entry.id,
        sceneId: scene.id,
        time: scene.time,
        location: scene.location,
        rawText: entry.text || '',
      });
    };
    for (const scene of ch.scenes) {
      for (const entry of scene.entries) {
        if (entry.type !== 'prop_event') continue;
        const sub = entry.subtype;
        const name = entry.evidenceName;
        if (sub === 'examine' && name) record(name, 'inventory', entry, scene);
        else if (sub === 'court_record_add' && name) record(name, 'added', entry, scene);
        else if (sub === 'court_record_update' && name) record(name, 'updated', entry, scene);
        else if (sub === 'present' && name) record(name, 'used', entry, scene);
      }
    }
    result.push({
      chapterId: ch.id,
      chapterTitle: ch.title,
      items: [...itemsMap.values()].sort((a, b) => a.name.localeCompare(b.name)),
    });
  }
  return result;
}

/* ── 索引构建 ── */

function buildIndex(data) {
  const dialogues = [];
  const props = [];
  for (const ch of data.chapters) {
    for (const scene of ch.scenes) {
      const ctx = {
        chapterId: ch.id,
        chapterTitle: ch.title,
        sceneId: scene.id,
        time: scene.time,
        location: scene.location,
      };
      for (const entry of scene.entries) {
        const ref = { ...ctx, entryId: entry.id, entry };
        if (entry.type === 'dialogue' && entry.text?.trim()) {
          dialogues.push({ ...ref, speaker: entry.speaker, text: entry.text });
        }
        if (entry.type === 'prop_event') {
          props.push({ ...ref, text: entry.text });
        }
        if (entry.type === 'dialogue' && entry.text) {
          const lower = entry.text.toLowerCase();
          if (lower.includes('present ') || lower.includes('court record')) {
            props.push({ ...ref, text: entry.text, viaDialogue: true });
          }
        }
      }
    }
  }
  state.index = { dialogues, props };
}

/* ── UI 填充 ── */

function populateSelectors() {
  const fillChapter = (sel, selected) => {
    sel.innerHTML = '';
    for (const ch of state.data.chapters) {
      const opt = document.createElement('option');
      opt.value = ch.id;
      opt.textContent = ch.title;
      sel.appendChild(opt);
    }
    if (selected) sel.value = selected;
  };

  fillChapter($('#chapter-select'), state.currentChapterId);
  fillChapter($('#evidence-chapter-select'), state.evidenceChapterId);

  const charSel = $('#character-select');
  const cur = charSel.value;
  charSel.innerHTML = '';
  const allOpt = document.createElement('option');
  allOpt.value = '';
  allOpt.textContent = t('allCharacters');
  charSel.appendChild(allOpt);
  for (const name of state.data.characters) {
    const opt = document.createElement('option');
    opt.value = name;
    opt.textContent = name;
    charSel.appendChild(opt);
  }
  if (cur) charSel.value = cur;

  renderTimelineList();
}

function renderTimelineList() {
  const container = $('#timeline-list');
  container.innerHTML = '';
  if (!state.data) return;
  const frag = document.createDocumentFragment();
  for (const item of state.data.timeline) {
    const el = document.createElement('div');
    el.className = 'timeline-item';
    const yearLabel = inferStoryYear(item) === 1 ? t('year1') : t('year2');
    el.innerHTML = `
      <span class="time">${esc(item.time)} <span class="year-tag">${yearLabel}</span></span>
      <span class="location">${esc(item.location || '—')}</span>
      <span class="chapter-tag">${esc(item.chapterTitle)}</span>
    `;
    el.addEventListener('click', () => jumpToScene(item.chapterId, item.sceneId));
    frag.appendChild(el);
  }
  container.appendChild(frag);
}

/* ── 证物列表 ── */

function renderEvidenceView() {
  const list = $('#evidence-list');
  list.innerHTML = '';
  if (!state.data?.evidenceIndex) {
    list.innerHTML = `<p class="panel-hint">${t('evidenceNone')}</p>`;
    return;
  }
  const chapterData = state.data.evidenceIndex.find(
    (c) => c.chapterId === state.evidenceChapterId,
  );
  if (!chapterData?.items?.length) {
    list.innerHTML = `<p class="panel-hint">${t('evidenceEmpty')}</p>`;
    return;
  }

  const frag = document.createDocumentFragment();
  for (const item of chapterData.items) {
    const card = document.createElement('div');
    card.className = 'evidence-card';
    const eventsHtml = item.events
      .map((ev) => {
        const src = [ev.time, ev.location].filter(Boolean).join(' · ') || t('scene');
        return `
          <li class="evidence-event evidence-event--${ev.type}">
            <span class="evidence-event-type">${esc(eventTypeLabel(ev.type))}</span>
            <span class="evidence-event-source">${esc(src)}</span>
            <button class="btn btn-ghost btn-jump evidence-jump" data-entry="${ev.entryId}" data-scene="${ev.sceneId}" data-chapter="${chapterData.chapterId}">${t('jumpToSource')}</button>
          </li>`;
      })
      .join('');
    card.innerHTML = `
      <h3 class="evidence-name">${esc(item.name)}</h3>
      <p class="evidence-meta">${t('evidenceEvents')} · ${item.events.length}</p>
      <ul class="evidence-events">${eventsHtml}</ul>
    `;
    card.querySelectorAll('.evidence-jump').forEach((btn) => {
      btn.addEventListener('click', () => {
        jumpToScene(btn.dataset.chapter, btn.dataset.scene, btn.dataset.entry, item.name);
      });
    });
    frag.appendChild(card);
  }
  list.appendChild(frag);
}

/* ── 阅读视图 ── */

function renderCurrentView() {
  if (!state.data) return;
  if (state.mode === 'evidence') {
    renderEvidenceView();
    return;
  }
  if (state.mode === 'timeline' && state.currentSceneId) {
    renderScene(state.currentChapterId, state.currentSceneId);
  } else {
    renderChapter(state.currentChapterId);
  }
}

function renderChapter(chapterId) {
  const ch = state.data.chapters.find((c) => c.id === chapterId);
  if (!ch) return;
  $('#scene-header').innerHTML = `<div class="chapter-name">${esc(ch.title)}</div>`;
  const area = $('#content-area');
  area.innerHTML = '';
  const BATCH = 80;
  let sceneIdx = 0;
  let entryIdx = 0;
  const scenes = ch.scenes;
  function renderBatch() {
    let count = 0;
    while (sceneIdx < scenes.length && count < BATCH) {
      const scene = scenes[sceneIdx];
      if (entryIdx === 0) area.appendChild(createSceneDivider(scene));
      while (entryIdx < scene.entries.length && count < BATCH) {
        area.appendChild(createEntryEl(scene.entries[entryIdx], scene, ch));
        entryIdx++;
        count++;
      }
      if (entryIdx >= scene.entries.length) { sceneIdx++; entryIdx = 0; }
    }
    if (sceneIdx < scenes.length) requestAnimationFrame(renderBatch);
  }
  renderBatch();
}

function renderScene(chapterId, sceneId) {
  const ch = state.data.chapters.find((c) => c.id === chapterId);
  const scene = ch?.scenes.find((s) => s.id === sceneId);
  if (!ch || !scene) return;
  $('#scene-header').innerHTML = `
    <div class="time">${esc(scene.time || '—')}</div>
    <div class="location">${esc(scene.location || '')}</div>
    <div class="chapter-name">${esc(ch.title)}</div>`;
  const area = $('#content-area');
  area.innerHTML = '';
  const frag = document.createDocumentFragment();
  for (const entry of scene.entries) frag.appendChild(createEntryEl(entry, scene, ch));
  area.appendChild(frag);
}

function createSceneDivider(scene) {
  const div = document.createElement('div');
  div.className = 'scene-divider';
  div.id = `scene-${scene.id}`;
  div.textContent = [scene.time, scene.location].filter(Boolean).join(' · ') || t('scene');
  return div;
}

function createEntryEl(entry) {
  const wrap = document.createElement('div');
  wrap.className = 'entry';
  wrap.id = `entry-${entry.id}`;
  const kw = state.highlightKeyword;
  switch (entry.type) {
    case 'dialogue': {
      const dlg = document.createElement('div');
      dlg.className = 'dialogue';
      const plate = document.createElement('div');
      plate.className = 'speaker-plate' +
        (entry.speaker === '???' ? ' unknown' : '') +
        (entry.isMonologue ? ' monologue-plate' : '');
      plate.textContent = entry.speaker;
      const bubble = document.createElement('div');
      bubble.className = 'bubble' + (entry.isMonologue ? ' monologue' : '');
      bubble.innerHTML = kw ? highlightText(entry.text, kw) : esc(entry.text);
      dlg.append(plate, bubble);
      wrap.appendChild(dlg);
      break;
    }
    case 'narration':
      wrap.innerHTML = `<div class="entry-narration">${kw ? highlightText(entry.text, kw) : esc(entry.text)}</div>`;
      break;
    case 'prop_event':
      wrap.innerHTML = `<div class="entry-prop">📋 ${kw ? highlightText(entry.text, kw) : esc(entry.text)}</div>`;
      break;
    case 'branch_choice':
    case 'branch_result':
      wrap.innerHTML = `<div class="entry-branch">➤ ${esc(entry.type === 'branch_result' ? `→ ${entry.text}` : entry.text)}</div>`;
      break;
    default:
      wrap.textContent = entry.text || '';
  }
  return wrap;
}

/* ── 检索 ── */

function searchCombined(character, keyword) {
  const kw = keyword?.trim().toLowerCase() || '';
  const hasChar = !!character;
  const hasKw = !!kw;
  if (!hasChar && !hasKw) return [];
  const results = [];
  const seen = new Set();
  const add = (item, matchType) => {
    const key = `${matchType}-${item.entryId}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push({ ...item, matchType });
  };
  if (hasChar && hasKw) {
    for (const d of state.index.dialogues) {
      if (d.speaker === character && d.text.toLowerCase().includes(kw)) add(d, 'dialogue');
    }
  } else if (hasChar) {
    for (const d of state.index.dialogues) {
      if (d.speaker === character) add(d, 'dialogue');
    }
  } else {
    for (const d of state.index.dialogues) {
      if (d.text.toLowerCase().includes(kw)) add(d, 'dialogue');
    }
    for (const p of state.index.props) {
      if (p.text.toLowerCase().includes(kw)) add(p, 'prop');
    }
  }
  return results;
}

function buildSearchTitle(character, keyword) {
  const parts = [];
  if (character) parts.push(character);
  if (keyword?.trim()) parts.push(`「${keyword.trim()}」`);
  return parts.length ? parts.join(' + ') : t('search');
}

function formatSource(ctx) {
  const parts = [ctx.chapterTitle];
  if (ctx.time) parts.push(ctx.time);
  if (ctx.location) parts.push(ctx.location);
  return parts.join(' · ');
}

function showSearchResults(title, results, keyword, page = 1) {
  state.search = { results, title, keyword: keyword || null, page };
  state.highlightKeyword = keyword || null;
  $('#reader-view').hidden = true;
  $('#evidence-view').hidden = true;
  $('#search-results-view').hidden = false;
  renderSearchPage();
}

function renderSearchPage() {
  const { results, title, keyword, page } = state.search;
  const total = results.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const currentPage = Math.min(Math.max(1, page), totalPages);
  state.search.page = currentPage;
  $('#results-title').textContent = `${title}（${t('totalResults', { n: total })}）`;
  const list = $('#results-list');
  list.innerHTML = '';
  if (total === 0) {
    list.innerHTML = `<p class="panel-hint">${t('noResults')}</p>`;
    $('#results-pagination').hidden = true;
    return;
  }
  const start = (currentPage - 1) * PAGE_SIZE;
  const slice = results.slice(start, start + PAGE_SIZE);
  const frag = document.createDocumentFragment();
  for (const r of slice) {
    const card = document.createElement('div');
    card.className = 'result-card';
    const speaker = r.speaker || (r.matchType === 'prop' ? t('propEvent') : '');
    const text = r.text || r.entry?.text || '';
    card.innerHTML = `
      ${speaker ? `<div class="result-speaker">${esc(speaker)}</div>` : ''}
      <div class="result-text">${keyword ? highlightText(text, keyword) : esc(text)}</div>
      <div class="result-source">${esc(formatSource(r))}</div>`;
    const btn = document.createElement('button');
    btn.className = 'btn btn-ghost btn-jump';
    btn.textContent = t('jumpToSource');
    btn.addEventListener('click', () => {
      hideSearchResults();
      jumpToScene(r.chapterId, r.sceneId, r.entryId, keyword);
    });
    card.appendChild(btn);
    frag.appendChild(card);
  }
  list.appendChild(frag);
  renderPagination(currentPage, totalPages, total, start + 1, start + slice.length);
}

function renderPagination(currentPage, totalPages, total, rangeStart, rangeEnd) {
  const container = $('#results-pagination');
  if (totalPages <= 1) { container.hidden = true; return; }
  container.hidden = false;
  container.innerHTML = `
    <span class="pagination-info">${t('paginationRange', { start: rangeStart, end: rangeEnd, total })}</span>
    <div class="pagination-controls">
      <button class="btn btn-ghost btn-page" data-page="1" ${currentPage === 1 ? 'disabled' : ''}>${t('firstPage')}</button>
      <button class="btn btn-ghost btn-page" data-page="${currentPage - 1}" ${currentPage === 1 ? 'disabled' : ''}>${t('prevPage')}</button>
      <span class="pagination-current">${currentPage} / ${totalPages}</span>
      <button class="btn btn-ghost btn-page" data-page="${currentPage + 1}" ${currentPage === totalPages ? 'disabled' : ''}>${t('nextPage')}</button>
      <button class="btn btn-ghost btn-page" data-page="${totalPages}" ${currentPage === totalPages ? 'disabled' : ''}>${t('lastPage')}</button>
    </div>`;
  container.querySelectorAll('.btn-page').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = Number(btn.dataset.page);
      if (!btn.disabled && p >= 1 && p <= totalPages) {
        state.search.page = p;
        renderSearchPage();
        $('#search-results-view').scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  });
}

function hideSearchResults() {
  $('#search-results-view').hidden = true;
  updateViewsVisibility();
}

function jumpToScene(chapterId, sceneId, entryId, keyword) {
  state.currentChapterId = chapterId;
  state.currentSceneId = sceneId;
  state.highlightKeyword = keyword || null;
  state.mode = 'plot';
  $$('.tab').forEach((tab) => tab.classList.toggle('active', tab.dataset.mode === 'plot'));
  $('#panel-plot').hidden = false;
  $('#panel-timeline').hidden = true;
  $('#panel-search').hidden = true;
  $('#panel-evidence').hidden = true;
  $('#chapter-select').value = chapterId;
  $('#reader-view').hidden = false;
  $('#evidence-view').hidden = true;
  $('#search-results-view').hidden = true;
  renderChapter(chapterId);
  requestAnimationFrame(() => {
    const target = entryId
      ? document.getElementById(`entry-${entryId}`)
      : document.getElementById(`scene-${sceneId}`);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target.classList.add('flash-target');
      setTimeout(() => target.classList.remove('flash-target'), 1000);
    }
  });
}

function esc(str) {
  const d = document.createElement('div');
  d.textContent = str ?? '';
  return d.innerHTML;
}

function highlightText(text, keyword) {
  if (!keyword) return esc(text);
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return esc(text).replace(new RegExp(`(${escaped})`, 'gi'), '<mark class="highlight">$1</mark>');
}

function setMode(mode) {
  state.mode = mode;
  $$('.tab').forEach((tab) => tab.classList.toggle('active', tab.dataset.mode === mode));
  $('#panel-plot').hidden = mode !== 'plot';
  $('#panel-timeline').hidden = mode !== 'timeline';
  $('#panel-search').hidden = mode !== 'search';
  $('#panel-evidence').hidden = mode !== 'evidence';
  hideSearchResults();
  state.highlightKeyword = null;

  if (!state.data) {
    updateViewsVisibility();
    return;
  }

  $('#reader-view').hidden = mode === 'search' || mode === 'evidence';
  $('#evidence-view').hidden = mode !== 'evidence';

  if (mode === 'timeline' && state.data.timeline.length > 0) {
    const first = state.data.timeline[0];
    if (!state.currentSceneId) {
      state.currentChapterId = first.chapterId;
      state.currentSceneId = first.sceneId;
    }
    renderScene(state.currentChapterId, state.currentSceneId);
  } else if (mode === 'evidence') {
    renderEvidenceView();
  } else {
    state.currentSceneId = null;
    renderChapter(state.currentChapterId);
  }
}

/* ── 事件绑定 ── */

function bindEvents() {
  $('#btn-load-default').addEventListener('click', async () => {
    try {
      ingestData(await loadJSON('data/transcripts.json'));
    } catch {
      alert(t('loadFailed'));
    }
  });

  $('#import-json').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      ingestData(JSON.parse(await file.text()));
    } catch {
      alert(t('parseFailed'));
    }
    e.target.value = '';
  });

  $('#btn-lang').addEventListener('click', () => {
    setLang(getLang() === 'zh' ? 'en' : 'zh');
    applyI18n();
    populateSelectors();
    if (state.mode === 'evidence') renderEvidenceView();
    if (!$('#search-results-view').hidden) renderSearchPage();
  });

  $$('.tab').forEach((tab) => tab.addEventListener('click', () => setMode(tab.dataset.mode)));

  $('#chapter-select').addEventListener('change', (e) => {
    state.currentChapterId = e.target.value;
    state.currentSceneId = null;
    state.highlightKeyword = null;
    hideSearchResults();
    renderChapter(state.currentChapterId);
  });

  $('#evidence-chapter-select').addEventListener('change', (e) => {
    state.evidenceChapterId = e.target.value;
    renderEvidenceView();
  });

  function runSearch() {
    if (!state.data) return;
    const character = $('#character-select').value;
    const keyword = $('#prop-keyword').value;
    if (!character && !keyword.trim()) {
      alert(t('needSearchInput'));
      return;
    }
    showSearchResults(
      buildSearchTitle(character, keyword),
      searchCombined(character, keyword),
      keyword.trim() || null,
      1,
    );
  }

  $('#btn-search').addEventListener('click', runSearch);
  $('#prop-keyword').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') runSearch();
  });

  $('#btn-back-reader').addEventListener('click', () => {
    state.highlightKeyword = null;
    hideSearchResults();
    renderCurrentView();
  });
}

/* ── 启动 ── */

setLang(getLang());
bindEvents();
applyI18n();
updateViewsVisibility();

loadJSON('data/transcripts.json')
  .then(ingestData)
  .catch(() => { /* 等待手动加载 */ });

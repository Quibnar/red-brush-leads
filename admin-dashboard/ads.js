// ads.js — Google Ad design/editor tool for the Ads page.
// Requires data.js (PHOTOS) and app.js (loadSelectionState, isSelected, escapeHtml,
// imgTagHtml, PLACEHOLDER_IMG) to be loaded first.
//
// v3 placement model:
//   • POSITION is scoped to one of three FORMAT GROUPS, each edited independently:
//       box       (300x250, 336x280, 250x250, 200x200) — free X/Y, proportional
//                   fractions measured from the borders (a corner stays a corner).
//       landscape (970x250, 970x90, 728x90, 320x100, 320x50) — vertically CENTERED,
//                   free horizontal drag.
//       portrait  (300x600, 160x600) — horizontally CENTERED, free vertical drag.
//     The 'details' text element is exempt: it drags freely in X AND Y in every group.
//   • SIZE (element width/height, and text font size) is scoped to each INDIVIDUAL
//     RESOLUTION — resizing the 300x250 does not affect any other size.
//   • Each group has its own background-image zoom.
//   • Text elements can carry a background fill (color / opacity / radius / padding).
//
// All design state lives in localStorage under ADS_DRAFTS_KEY.

const ADS_DRAFTS_KEY = 'rb_ads_drafts_v1';

const AD_SIZES = [
  { key: '300x250', w: 300, h: 250, label: 'Medium Rectangle' },
  { key: '336x280', w: 336, h: 280, label: 'Large Rectangle' },
  { key: '250x250', w: 250, h: 250, label: 'Square' },
  { key: '200x200', w: 200, h: 200, label: 'Small Square' },
  { key: '970x250', w: 970, h: 250, label: 'Billboard' },
  { key: '970x90', w: 970, h: 90, label: 'Large Leaderboard' },
  { key: '728x90', w: 728, h: 90, label: 'Leaderboard' },
  { key: '320x100', w: 320, h: 100, label: 'Large Mobile Banner' },
  { key: '320x50', w: 320, h: 50, label: 'Mobile Banner' },
  { key: '300x600', w: 300, h: 600, label: 'Half Page' },
  { key: '160x600', w: 160, h: 600, label: 'Wide Skyscraper' },
];

const SIZE_GROUP = {
  '300x250': 'box', '336x280': 'box', '250x250': 'box', '200x200': 'box',
  '970x250': 'landscape', '970x90': 'landscape', '728x90': 'landscape', '320x100': 'landscape', '320x50': 'landscape',
  '300x600': 'portrait', '160x600': 'portrait',
};
const GROUPS = ['box', 'landscape', 'portrait'];
function groupOf(sizeKey) { return SIZE_GROUP[sizeKey] || 'box'; }
function activeGroup() { return groupOf(design.activeSizeKey); }

const GOOGLE_FONTS = [
  'Roboto', 'Open Sans', 'Montserrat', 'Oswald', 'Poppins', 'Lato',
  'Playfair Display', 'Bebas Neue', 'Anton', 'Raleway', 'Merriweather',
  'Nunito', 'Inter', 'Work Sans', 'Archivo Black', 'Rubik', 'DM Sans',
  'Barlow', 'Teko', 'Righteous',
];

const LOGO_SOURCES = {
  brand: 'red-brush-logo.png',
  icon: 'red-brush-icon-logo.svg',
};

const TEXT_KINDS = ['hook', 'tag', 'details'];
const LOGO_KINDS = ['brand', 'icon'];

// Display names (the 'details' element is labelled "Action" in the UI; its
// internal key stays 'details' so existing saved drafts keep working).
const KIND_LABELS = { hook: 'Hook', tag: 'Tag', details: 'Action', brand: 'Brand', icon: 'Icon' };
function labelFor(kind) { return KIND_LABELS[kind] || cap(kind); }

// Per-group default SIZE (fractions of that ad's own w/h; font size = fraction of height).
const SIZE_DEFAULTS = {
  hook:    { box: { wFrac: 0.84, hFrac: 0.18, fontSizeFrac: 0.11 }, landscape: { wFrac: 0.5, hFrac: 0.5, fontSizeFrac: 0.42 }, portrait: { wFrac: 0.84, hFrac: 0.14, fontSizeFrac: 0.07 } },
  tag:     { box: { wFrac: 0.84, hFrac: 0.18, fontSizeFrac: 0.07 }, landscape: { wFrac: 0.5, hFrac: 0.5, fontSizeFrac: 0.28 }, portrait: { wFrac: 0.84, hFrac: 0.14, fontSizeFrac: 0.05 } },
  details: { box: { wFrac: 0.84, hFrac: 0.12, fontSizeFrac: 0.05 }, landscape: { wFrac: 0.4, hFrac: 0.4, fontSizeFrac: 0.20 }, portrait: { wFrac: 0.84, hFrac: 0.10, fontSizeFrac: 0.04 } },
  brand:   { box: { wFrac: 0.44, hFrac: 0.16 }, landscape: { wFrac: 0.28, hFrac: 0.6 }, portrait: { wFrac: 0.6, hFrac: 0.14 } },
  icon:    { box: { wFrac: 0.20, hFrac: 0.20 }, landscape: { wFrac: 0.14, hFrac: 0.7 }, portrait: { wFrac: 0.3, hFrac: 0.12 } },
};
// Per-group default POSITION. The locked axis (landscape Y / portrait X) is ignored
// at render for non-free elements, but stored anyway for simplicity.
const POS_DEFAULTS = {
  hook:    { box: { xFrac: 0.08, yFrac: 0.10 }, landscape: { xFrac: 0.04, yFrac: 0.25 }, portrait: { xFrac: 0.08, yFrac: 0.10 } },
  tag:     { box: { xFrac: 0.08, yFrac: 0.72 }, landscape: { xFrac: 0.52, yFrac: 0.25 }, portrait: { xFrac: 0.08, yFrac: 0.80 } },
  details: { box: { xFrac: 0.08, yFrac: 0.45 }, landscape: { xFrac: 0.30, yFrac: 0.55 }, portrait: { xFrac: 0.08, yFrac: 0.50 } },
  brand:   { box: { xFrac: 0.28, yFrac: 0.54 }, landscape: { xFrac: 0.04, yFrac: 0.20 }, portrait: { xFrac: 0.20, yFrac: 0.40 } },
  icon:    { box: { xFrac: 0.40, yFrac: 0.32 }, landscape: { xFrac: 0.82, yFrac: 0.15 }, portrait: { xFrac: 0.35, yFrac: 0.60 } },
};

let design = freshDesign();
let selectedLayerKey = null; // 'hook' | 'tag' | 'details' | 'brand' | 'icon' | null
const loadedFonts = new Set();

function freshDesign() {
  return {
    id: null,
    activeSizeKey: '300x250',
    image: null, // { photoId, url, offsetXFrac, offsetYFrac, zoomByGroup:{box,landscape,portrait}, naturalW, naturalH }
    texts: { hook: null, tag: null, details: null },
    logos: { brand: null, icon: null },
  };
}

function clamp01(v) { return Math.min(1, Math.max(0, v)); }
function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

function hexToRgba(hex, opacity) {
  let h = (hex || '#000000').replace('#', '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const r = parseInt(h.slice(0, 2), 16) || 0;
  const g = parseInt(h.slice(2, 4), 16) || 0;
  const b = parseInt(h.slice(4, 6), 16) || 0;
  return 'rgba(' + r + ',' + g + ',' + b + ',' + opacity + ')';
}

/* ---------------- Element construction ---------------- */

function newTextEl(kind, text) {
  return {
    kind: kind,
    text: text,
    font: 'Montserrat',
    color: '#ffffff',
    bold: kind === 'hook',
    italic: false,
    underline: false,
    align: 'center', // paragraph alignment: 'left' | 'center' | 'right'
    bg: { on: false, color: '#1a0a0a', opacity: 0.6, radiusFrac: 0.04, padFrac: 0.03 },
    freeXY: kind === 'details',
    freeY: kind === 'tag', // Tag can be repositioned vertically in every group (like Details' vertical control)
    pos: {}, // per-resolution, seeded lazily (mirrors sizes)
    sizes: {}, // per-resolution, seeded lazily
  };
}
function newLogoEl(kind) {
  return { kind: kind, freeXY: false, pos: {}, sizes: {} };
}
function clonePos(d) {
  return { box: { ...d.box }, landscape: { ...d.landscape }, portrait: { ...d.portrait } };
}

// The SIZE for a given resolution — seeded from the group default the first time
// that resolution is touched, then edited independently per resolution.
function getSize(el, sizeKey) {
  if (!el.sizes) el.sizes = {};
  if (!el.sizes[sizeKey]) el.sizes[sizeKey] = { ...SIZE_DEFAULTS[el.kind][groupOf(sizeKey)] };
  return el.sizes[sizeKey];
}

// The POSITION for a given resolution — seeded from the group default the first
// time that resolution is touched, then edited independently per resolution
// (mirrors getSize, so position and size are both fully per-resolution and never
// disturb the other sizes in the same group).
function getPos(el, sizeKey) {
  if (!el.pos) el.pos = {};
  if (!el.pos[sizeKey]) el.pos[sizeKey] = { ...POS_DEFAULTS[el.kind][groupOf(sizeKey)] };
  return el.pos[sizeKey];
}

// Which axes are user-positionable for this element in this group.
//   freeXY → both axes free everywhere (Details)
//   freeY  → vertical free everywhere (Tag), horizontal keeps the group rule
//   freeX  → horizontal free everywhere, vertical keeps the group rule
function axisFree(el, group) {
  return {
    x: el.freeXY || el.freeX || group !== 'portrait',
    y: el.freeXY || el.freeY || group !== 'landscape',
  };
}

// Resolve on-screen placement (position + size) for a given ad size.
function placeForSize(el, sizeKey) {
  const g = groupOf(sizeKey);
  const sz = getSize(el, sizeKey);
  const p = getPos(el, sizeKey);
  const af = axisFree(el, g);
  // A locked axis is centered; a free axis uses the stored position.
  let x = af.x ? p.xFrac : (1 - sz.wFrac) / 2;
  let y = af.y ? p.yFrac : (1 - sz.hFrac) / 2;
  x = Math.min(Math.max(0, x), Math.max(0, 1 - sz.wFrac));
  y = Math.min(Math.max(0, y), Math.max(0, 1 - sz.hFrac));
  return { xFrac: x, yFrac: y, wFrac: sz.wFrac, hFrac: sz.hFrac, fontSizeFrac: sz.fontSizeFrac };
}
function effPlace(el) { return placeForSize(el, design.activeSizeKey); }

// Upgrade older drafts (v1 flat, or v2 grouped) to the v3 pos+per-size model.
function migrateDesign(d) {
  if (!d) return freshDesign();
  if (!d.texts) d.texts = {};
  if (d.texts.details === undefined) d.texts.details = null;
  ['hook', 'tag', 'details'].forEach(k => { if (d.texts[k] === undefined) d.texts[k] = null; });
  if (!d.logos) d.logos = { brand: null, icon: null };

  // image zoom → per-group
  if (d.image) {
    if (!d.image.zoomByGroup) {
      const z = d.image.zoom || 1;
      d.image.zoomByGroup = { box: z, landscape: z, portrait: z };
    }
    delete d.image.zoom;
  }

  const expandSizes = (kind, srcByGroup) => {
    const sizes = {};
    AD_SIZES.forEach(s => {
      const g = groupOf(s.key);
      const src = srcByGroup[g] || {};
      const base = SIZE_DEFAULTS[kind][g];
      sizes[s.key] = {
        wFrac: src.wFrac ?? base.wFrac,
        hFrac: src.hFrac ?? base.hFrac,
        ...(base.fontSizeFrac !== undefined ? { fontSizeFrac: src.fontSizeFrac ?? base.fontSizeFrac } : {}),
      };
    });
    return sizes;
  };

  TEXT_KINDS.forEach(kind => {
    const t = d.texts[kind];
    if (!t) return;
    if (t.pos && t.sizes) return; // already v3
    const el = newTextEl(kind, t.text || '');
    el.font = t.font || 'Montserrat';
    el.color = t.color || '#ffffff';
    el.bold = !!t.bold; el.italic = !!t.italic; el.underline = !!t.underline;
    if (t.bg) el.bg = { ...el.bg, ...t.bg };
    if (t.placement) { // v2 grouped
      GROUPS.forEach(g => {
        el.pos[g] = { xFrac: t.placement[g].xFrac, yFrac: t.placement[g].yFrac };
      });
      el.sizes = expandSizes(kind, t.placement);
    } else { // v1 flat
      const flat = { box: t, landscape: t, portrait: t };
      GROUPS.forEach(g => { el.pos[g] = { xFrac: t.xFrac ?? el.pos[g].xFrac, yFrac: t.yFrac ?? el.pos[g].yFrac }; });
      el.sizes = expandSizes(kind, flat);
    }
    d.texts[kind] = el;
  });

  LOGO_KINDS.forEach(kind => {
    const l = d.logos[kind];
    if (!l) return;
    if (l.pos && l.sizes) return;
    const el = newLogoEl(kind);
    if (l.placement) {
      GROUPS.forEach(g => { el.pos[g] = { xFrac: l.placement[g].xFrac, yFrac: l.placement[g].yFrac }; });
      el.sizes = expandSizes(kind, l.placement);
    } else {
      const flat = { box: l, landscape: l, portrait: l };
      GROUPS.forEach(g => { el.pos[g] = { xFrac: l.xFrac ?? el.pos[g].xFrac, yFrac: l.yFrac ?? el.pos[g].yFrac }; });
      el.sizes = expandSizes(kind, flat);
    }
    d.logos[kind] = el;
  });

  // Per-group position -> per-resolution position. Seed every ad size from its old
  // group position so existing drafts render unchanged, then each size edits alone.
  const toPerResPos = (el) => {
    if (!el) return;
    if (!el.pos) { el.pos = {}; return; }
    if (el.pos.box || el.pos.landscape || el.pos.portrait) {
      const oldPos = el.pos;
      const np = {};
      AD_SIZES.forEach(s => {
        const src = oldPos[groupOf(s.key)] || POS_DEFAULTS[el.kind][groupOf(s.key)];
        np[s.key] = { xFrac: src.xFrac, yFrac: src.yFrac };
      });
      el.pos = np;
    }
  };
  TEXT_KINDS.forEach(k => toPerResPos(d.texts[k]));
  LOGO_KINDS.forEach(k => toPerResPos(d.logos[k]));

  return d;
}

/* ---------------- Google Fonts loading ---------------- */

function loadGoogleFont(family) {
  if (loadedFonts.has(family)) return;
  loadedFonts.add(family);
  const q = family.replace(/ /g, '+');
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'https://fonts.googleapis.com/css2?family=' + q + ':ital,wght@0,400;0,700;1,400;1,700&display=swap';
  document.head.appendChild(link);
}

/* ---------------- Stage sizing ---------------- */

function currentSize() { return AD_SIZES.find(s => s.key === design.activeSizeKey) || AD_SIZES[0]; }

function getStageBounds() {
  const wrap = document.querySelector('.stage-wrap');
  const cs = window.getComputedStyle(wrap);
  const padX = parseFloat(cs.paddingLeft || '0') + parseFloat(cs.paddingRight || '0');
  const padY = parseFloat(cs.paddingTop || '0') + parseFloat(cs.paddingBottom || '0');
  return { w: Math.max(160, wrap.clientWidth - padX), h: Math.max(120, wrap.clientHeight - padY) };
}

function applyStageSize() {
  const size = currentSize();
  const stage = document.getElementById('ad-stage');
  if (!stage) return;
  const bounds = getStageBounds();
  const scale = Math.min(bounds.w / size.w, bounds.h / size.h, 4);
  const dispW = Math.round(size.w * scale);
  const dispH = Math.round(size.h * scale);
  stage.style.width = dispW + 'px';
  stage.style.height = dispH + 'px';
  stage.style.setProperty('--stage-h', dispH + 'px');
  stage.style.setProperty('--stage-w', dispW + 'px');
  layoutBgImage();
}

function renderSizePicker() {
  const el = document.getElementById('size-picker');
  el.innerHTML = AD_SIZES.map(s =>
    '<button type="button" class="size-chip' + (s.key === design.activeSizeKey ? ' active' : '') + '" data-size="' + s.key + '" data-group="' + groupOf(s.key) + '">' +
      s.w + '&times;' + s.h + '</button>'
  ).join('');
  el.querySelectorAll('.size-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      design.activeSizeKey = btn.dataset.size;
      el.querySelectorAll('.size-chip').forEach(b => b.classList.toggle('active', b === btn));
      applyStageSize();
      syncZoomSlider();
      renderLogoLayers();
      renderTextLayers();
      if (selectedLayerKey && design.texts[selectedLayerKey]) showStylePanel(selectedLayerKey);
    });
  });
}

/* ---------------- Background image (per-group zoom) ---------------- */

function groupZoom() {
  if (!design.image) return 1;
  if (!design.image.zoomByGroup) design.image.zoomByGroup = { box: 1, landscape: 1, portrait: 1 };
  return design.image.zoomByGroup[activeGroup()] || 1;
}
function syncZoomSlider() {
  const zoomInput = document.getElementById('zoom-input');
  if (zoomInput) zoomInput.value = Math.round(groupZoom() * 100);
}

function renderThumbGallery() {
  const el = document.getElementById('ad-thumb-gallery');
  const state = loadSelectionState();
  const selected = PHOTOS.filter(p => isSelected(p, state));
  if (selected.length === 0) {
    el.innerHTML = '<div class="empty-hint-small">No photos selected yet — go to Imagery &rarr; Selections and check some off first.</div>';
    return;
  }
  el.innerHTML = selected.map(p =>
    '<div class="ad-thumb' + (design.image && design.image.photoId === p.id ? ' active' : '') + '" data-id="' + p.id + '">' +
      imgTagHtml(p) + '</div>'
  ).join('');
  el.querySelectorAll('.ad-thumb').forEach(t => {
    t.addEventListener('click', () => {
      const photo = PHOTOS.find(p => p.id === t.dataset.id);
      if (photo) setBackgroundImage(photo);
      el.querySelectorAll('.ad-thumb').forEach(x => x.classList.toggle('active', x === t));
    });
  });
}

function setBackgroundImage(photo) {
  design.image = {
    photoId: photo.id,
    url: photo.thumbUrl || PLACEHOLDER_IMG,
    offsetXFrac: 0.5,
    offsetYFrac: 0.5,
    zoomByGroup: { box: 1, landscape: 1, portrait: 1 },
    naturalW: 0,
    naturalH: 0,
  };
  syncZoomSlider();
  renderStageBackground();
}

function renderStageBackground() {
  const bgWrap = document.getElementById('stage-bg');
  if (!design.image) {
    bgWrap.innerHTML = '<div class="stage-bg-empty">Click a photo on the right to set a background</div>';
    return;
  }
  bgWrap.innerHTML = '<img id="bg-img" src="' + design.image.url + '" alt="" draggable="false" ' +
    'onerror="this.onerror=null; this.src=\'' + PLACEHOLDER_IMG + '\';">';
  const img = document.getElementById('bg-img');
  const positionImg = () => {
    if (img.naturalWidth) { design.image.naturalW = img.naturalWidth; design.image.naturalH = img.naturalHeight; }
    layoutBgImage();
  };
  if (img.complete && img.naturalWidth) positionImg();
  else img.addEventListener('load', positionImg);
  initBgDrag(img);
}

function layoutBgImage() {
  const img = document.getElementById('bg-img');
  if (!img || !design.image || !design.image.naturalW) return;
  const stage = document.getElementById('ad-stage');
  const stageW = stage.clientWidth, stageH = stage.clientHeight;
  if (!stageW || !stageH) return;
  const baseScale = Math.max(stageW / design.image.naturalW, stageH / design.image.naturalH);
  const scale = baseScale * groupZoom();
  const dispW = design.image.naturalW * scale;
  const dispH = design.image.naturalH * scale;
  const left = -Math.max(0, dispW - stageW) * design.image.offsetXFrac;
  const top = -Math.max(0, dispH - stageH) * design.image.offsetYFrac;
  img.style.width = dispW + 'px';
  img.style.height = dispH + 'px';
  img.style.left = left + 'px';
  img.style.top = top + 'px';
}

function initBgDrag(img) {
  let dragging = false, startX, startY, startOffX, startOffY, panRangeX, panRangeY;
  img.addEventListener('pointerdown', (e) => {
    if (!design.image) return;
    dragging = true;
    img.setPointerCapture(e.pointerId);
    startX = e.clientX; startY = e.clientY;
    startOffX = design.image.offsetXFrac; startOffY = design.image.offsetYFrac;
    const stage = document.getElementById('ad-stage');
    const baseScale = Math.max(stage.clientWidth / design.image.naturalW, stage.clientHeight / design.image.naturalH);
    const scale = baseScale * groupZoom();
    panRangeX = Math.max(1, design.image.naturalW * scale - stage.clientWidth);
    panRangeY = Math.max(1, design.image.naturalH * scale - stage.clientHeight);
    e.preventDefault();
  });
  img.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    design.image.offsetXFrac = clamp01(startOffX - (e.clientX - startX) / panRangeX);
    design.image.offsetYFrac = clamp01(startOffY - (e.clientY - startY) / panRangeY);
    layoutBgImage();
  });
  img.addEventListener('pointerup', () => { dragging = false; });
  img.addEventListener('pointercancel', () => { dragging = false; });
}

/* ---------------- Shared drag / resize ---------------- */

function applyBoxStyle(div, el) {
  const eff = effPlace(el);
  div.style.left = (eff.xFrac * 100) + '%';
  div.style.top = (eff.yFrac * 100) + '%';
  div.style.width = (eff.wFrac * 100) + '%';
  div.style.height = (eff.hFrac * 100) + '%';
}

function initDrag(div, el, kind) {
  let dragging = false, startX, startY, startXFrac, startYFrac, g;
  div.addEventListener('pointerdown', (e) => {
    if (e.target.classList.contains('resize-handle')) return;
    dragging = true;
    div.setPointerCapture(e.pointerId);
    startX = e.clientX; startY = e.clientY;
    g = activeGroup();
    const p = getPos(el, design.activeSizeKey);
    startXFrac = p.xFrac; startYFrac = p.yFrac;
    e.preventDefault();
  });
  div.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const stage = document.getElementById('ad-stage');
    const dx = (e.clientX - startX) / stage.clientWidth;
    const dy = (e.clientY - startY) / stage.clientHeight;
    const af = axisFree(el, g);
    const sz = getSize(el, design.activeSizeKey);
    const p = getPos(el, design.activeSizeKey);
    if (af.x) p.xFrac = Math.min(Math.max(0, startXFrac + dx), Math.max(0, 1 - sz.wFrac));
    if (af.y) p.yFrac = Math.min(Math.max(0, startYFrac + dy), Math.max(0, 1 - sz.hFrac));
    const eff = effPlace(el);
    div.style.left = (eff.xFrac * 100) + '%';
    div.style.top = (eff.yFrac * 100) + '%';
  });
  div.addEventListener('pointerup', () => { dragging = false; });
  div.addEventListener('pointercancel', () => { dragging = false; });
}

function initResize(handle, el, kind) {
  let dragging = false, startX, startY, startW, startH, g;
  handle.addEventListener('pointerdown', (e) => {
    dragging = true;
    handle.setPointerCapture(e.pointerId);
    startX = e.clientX; startY = e.clientY;
    g = activeGroup();
    const sz = getSize(el, design.activeSizeKey);
    startW = sz.wFrac; startH = sz.hFrac;
    selectLayer(kind);
    e.stopPropagation(); e.preventDefault();
  });
  handle.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const stage = document.getElementById('ad-stage');
    const dx = (e.clientX - startX) / stage.clientWidth;
    const dy = (e.clientY - startY) / stage.clientHeight;
    const af = axisFree(el, g);
    const sz = getSize(el, design.activeSizeKey);
    const rp = getPos(el, design.activeSizeKey);
    const maxW = af.x ? Math.max(0.06, 1 - rp.xFrac) : 1;
    const maxH = af.y ? Math.max(0.04, 1 - rp.yFrac) : 1;
    sz.wFrac = Math.min(maxW, Math.max(0.06, startW + dx));
    sz.hFrac = Math.min(maxH, Math.max(0.04, startH + dy));
    applyBoxStyle(handle.parentElement, el);
    e.stopPropagation();
  });
  handle.addEventListener('pointerup', (e) => { dragging = false; e.stopPropagation(); });
  handle.addEventListener('pointercancel', () => { dragging = false; });
}

/* ---------------- Text layers ---------------- */

function renderTextLayers() {
  const stage = document.getElementById('ad-stage');
  stage.querySelectorAll('.text-layer').forEach(el => el.remove());
  TEXT_KINDS.forEach(kind => {
    const layer = design.texts[kind];
    if (!layer) return;
    const eff = effPlace(layer);
    const div = document.createElement('div');
    div.className = 'overlay-layer text-layer' + (selectedLayerKey === kind ? ' selected' : '');
    div.dataset.kind = kind;
    div.style.left = (eff.xFrac * 100) + '%';
    div.style.top = (eff.yFrac * 100) + '%';
    div.style.width = (eff.wFrac * 100) + '%';
    div.style.height = (eff.hFrac * 100) + '%';
    const bgHtml = (layer.bg && layer.bg.on)
      ? '<div class="text-layer-bg" style="background:' + hexToRgba(layer.bg.color, layer.bg.opacity) +
        ';border-radius:calc(var(--stage-h) * ' + layer.bg.radiusFrac + ');"></div>'
      : '';
    div.innerHTML =
      bgHtml +
      '<div class="text-layer-inner" style="' + textInnerStyle(layer, eff) + '">' +
        '<div class="text-para" style="text-align:' + (layer.align || 'center') + ';">' + escapeHtml(layer.text) + '</div>' +
      '</div>' +
      '<div class="resize-handle" data-kind="' + kind + '"></div>';
    stage.appendChild(div);
    loadGoogleFont(layer.font);
    div.addEventListener('pointerdown', (e) => {
      if (e.target.classList.contains('resize-handle')) return;
      selectLayer(kind);
    });
    initDrag(div, layer, kind);
    initResize(div.querySelector('.resize-handle'), layer, kind);
  });
}

function textInnerStyle(layer, eff) {
  const pad = (layer.bg && layer.bg.on) ? 'calc(var(--stage-h) * ' + layer.bg.padFrac + ')' : '2px';
  return [
    "font-family:'" + layer.font + "', sans-serif",
    'color:' + layer.color,
    'font-weight:' + (layer.bold ? '700' : '400'),
    'font-style:' + (layer.italic ? 'italic' : 'normal'),
    'text-decoration:' + (layer.underline ? 'underline' : 'none'),
    'font-size:calc(var(--stage-h) * ' + eff.fontSizeFrac + ')',
    'padding:' + pad,
  ].join(';');
}

function selectLayer(kind) {
  selectedLayerKey = kind;
  document.querySelectorAll('.overlay-layer').forEach(el => el.classList.toggle('selected', el.dataset.kind === kind));
  showStylePanel(kind);
}
function deselectLayer() {
  selectedLayerKey = null;
  document.querySelectorAll('.overlay-layer').forEach(el => el.classList.remove('selected'));
  const block = document.getElementById('text-style-block');
  if (block) block.hidden = true;
}

/* ---------------- Logo layers ---------------- */

function renderLogoLayers() {
  const stage = document.getElementById('ad-stage');
  stage.querySelectorAll('.logo-layer').forEach(el => el.remove());
  const firstTextLayer = stage.querySelector('.text-layer');
  LOGO_KINDS.forEach(kind => {
    const layer = design.logos[kind];
    if (!layer) return;
    const eff = effPlace(layer);
    const div = document.createElement('div');
    div.className = 'overlay-layer logo-layer' + (selectedLayerKey === kind ? ' selected' : '');
    div.dataset.kind = kind;
    div.style.left = (eff.xFrac * 100) + '%';
    div.style.top = (eff.yFrac * 100) + '%';
    div.style.width = (eff.wFrac * 100) + '%';
    div.style.height = (eff.hFrac * 100) + '%';
    div.innerHTML =
      '<img class="logo-layer-img" src="' + LOGO_SOURCES[kind] + '" alt="">' +
      '<div class="resize-handle" data-kind="' + kind + '"></div>';
    if (firstTextLayer) stage.insertBefore(div, firstTextLayer); else stage.appendChild(div);
    div.addEventListener('pointerdown', (e) => {
      if (e.target.classList.contains('resize-handle')) return;
      selectLayer(kind);
    });
    initDrag(div, layer, kind);
    initResize(div.querySelector('.resize-handle'), layer, kind);
  });
}

function bindBrandCheckboxes() {
  document.getElementById('brand-logo-checkbox').addEventListener('change', (e) => {
    design.logos.brand = e.target.checked ? newLogoEl('brand') : null;
    if (!e.target.checked && selectedLayerKey === 'brand') deselectLayer();
    renderLogoLayers();
  });
  document.getElementById('icon-logo-checkbox').addEventListener('change', (e) => {
    design.logos.icon = e.target.checked ? newLogoEl('icon') : null;
    if (!e.target.checked && selectedLayerKey === 'icon') deselectLayer();
    renderLogoLayers();
  });
}

/* ---------------- Style panel ---------------- */

function showStylePanel(kind) {
  const block = document.getElementById('text-style-block');
  const layer = design.texts[kind];
  if (!layer) { block.hidden = true; return; }
  block.hidden = false;
  document.getElementById('editing-label').textContent = '— ' + labelFor(kind) + ' · ' + design.activeSizeKey;
  document.getElementById('font-select').value = layer.font;
  document.getElementById('color-input').value = layer.color;
  document.getElementById('font-size-input').value = Math.round(getSize(layer, design.activeSizeKey).fontSizeFrac * 1000);
  document.getElementById('toggle-bold').classList.toggle('active', layer.bold);
  document.getElementById('toggle-italic').classList.toggle('active', layer.italic);
  document.getElementById('toggle-underline').classList.toggle('active', layer.underline);
  ['left', 'center', 'right'].forEach(a =>
    document.getElementById('align-' + a).classList.toggle('active', (layer.align || 'center') === a));
  document.getElementById('bg-fill-checkbox').checked = !!layer.bg.on;
  document.getElementById('bg-color-input').value = layer.bg.color;
  document.getElementById('bg-opacity-input').value = Math.round(layer.bg.opacity * 100);
  document.getElementById('bg-radius-input').value = Math.round(layer.bg.radiusFrac * 1000);
  document.getElementById('bg-pad-input').value = Math.round(layer.bg.padFrac * 1000);
}

function currentText() { return selectedLayerKey ? design.texts[selectedLayerKey] : null; }

function updateTextStyle(patch) {
  const layer = currentText();
  if (!layer) return;
  Object.assign(layer, patch);
  renderTextLayers();
  showStylePanel(selectedLayerKey);
}
function setFontSize(frac) {
  const layer = currentText();
  if (!layer) return;
  getSize(layer, design.activeSizeKey).fontSizeFrac = frac; // per-resolution
  renderTextLayers();
}
function updateBg(patch) {
  const layer = currentText();
  if (!layer) return;
  Object.assign(layer.bg, patch);
  renderTextLayers();
}

/* ---------------- Bindings ---------------- */

function bindTextInputs() {
  const wire = (inputId, kind) => {
    const input = document.getElementById(inputId);
    input.addEventListener('input', () => {
      const val = input.value;
      if (!val) { if (selectedLayerKey === kind) deselectLayer(); design.texts[kind] = null; }
      else if (!design.texts[kind]) { design.texts[kind] = newTextEl(kind, val); }
      else { design.texts[kind].text = val; }
      renderTextLayers();
    });
  };
  wire('hook-input', 'hook');
  wire('tag-input', 'tag');
  wire('details-input', 'details');
}

function renderFontSelect() {
  document.getElementById('font-select').innerHTML = GOOGLE_FONTS.map(f => '<option value="' + f + '">' + f + '</option>').join('');
}

function bindStylePanel() {
  document.getElementById('font-select').addEventListener('change', (e) => updateTextStyle({ font: e.target.value }));
  document.getElementById('color-input').addEventListener('input', (e) => updateTextStyle({ color: e.target.value }));
  document.getElementById('font-size-input').addEventListener('input', (e) => setFontSize(Number(e.target.value) / 1000));
  ['bold', 'italic', 'underline'].forEach(prop => {
    document.getElementById('toggle-' + prop).addEventListener('click', () => {
      const layer = currentText();
      if (!layer) return;
      const patch = {}; patch[prop] = !layer[prop];
      updateTextStyle(patch);
    });
  });
  ['left', 'center', 'right'].forEach(a => {
    document.getElementById('align-' + a).addEventListener('click', () => {
      if (!currentText()) return;
      updateTextStyle({ align: a });
    });
  });
  // Background fill controls
  document.getElementById('bg-fill-checkbox').addEventListener('change', (e) => updateBg({ on: e.target.checked }));
  document.getElementById('bg-color-input').addEventListener('input', (e) => updateBg({ color: e.target.value }));
  document.getElementById('bg-opacity-input').addEventListener('input', (e) => updateBg({ opacity: Number(e.target.value) / 100 }));
  document.getElementById('bg-radius-input').addEventListener('input', (e) => updateBg({ radiusFrac: Number(e.target.value) / 1000 }));
  document.getElementById('bg-pad-input').addEventListener('input', (e) => updateBg({ padFrac: Number(e.target.value) / 1000 }));
  // Per-group background image zoom
  document.getElementById('zoom-input').addEventListener('input', (e) => {
    if (!design.image) return;
    if (!design.image.zoomByGroup) design.image.zoomByGroup = { box: 1, landscape: 1, portrait: 1 };
    design.image.zoomByGroup[activeGroup()] = Number(e.target.value) / 100;
    layoutBgImage();
  });
}

/* ---------------- Drafts (localStorage) ---------------- */

// Drafts now live in Firestore (shared team library), hydrated live by store.js
// into window.RB_DRAFTS. Reads return that shared cache; writes go via window.RBStore.
function loadDrafts() { return window.RB_DRAFTS || (window.RB_DRAFTS = []); }

function renderDraftsList() {
  const el = document.getElementById('drafts-list');
  const drafts = loadDrafts();
  if (drafts.length === 0) {
    el.innerHTML = '<div class="empty-hint-small">No saved designs yet — build an ad above and click &ldquo;Save Design&rdquo;.</div>';
    return;
  }
  el.innerHTML = drafts.slice().reverse().map(d =>
    '<div class="draft-card" data-id="' + d.id + '">' +
      '<div class="draft-thumb">' + (d.snapshot ? '<img src="' + d.snapshot + '" alt="">' : '') + '</div>' +
      '<div class="draft-body"><div class="draft-name">' + escapeHtml(d.name) + '</div>' +
        '<div class="draft-meta">' + new Date(d.savedAt).toLocaleString() + '</div></div>' +
      '<div class="draft-actions">' +
        '<button type="button" class="btn btn-tiny" data-action="load">Load</button>' +
        '<button type="button" class="btn btn-tiny btn-danger" data-action="delete">Delete</button>' +
      '</div></div>'
  ).join('');
  el.querySelectorAll('.draft-card').forEach(card => {
    const id = card.dataset.id;
    card.querySelector('[data-action="load"]').addEventListener('click', () => loadDraft(id));
    card.querySelector('[data-action="delete"]').addEventListener('click', () => deleteDraft(id));
  });
}

function loadDraft(id) {
  const drafts = loadDrafts();
  const d = drafts.find(x => x.id === id);
  if (!d) return;
  design = migrateDesign(JSON.parse(JSON.stringify(d.design)));
  selectedLayerKey = null;
  document.getElementById('hook-input').value = design.texts.hook ? design.texts.hook.text : '';
  document.getElementById('tag-input').value = design.texts.tag ? design.texts.tag.text : '';
  document.getElementById('details-input').value = design.texts.details ? design.texts.details.text : '';
  document.getElementById('brand-logo-checkbox').checked = !!design.logos.brand;
  document.getElementById('icon-logo-checkbox').checked = !!design.logos.icon;
  document.getElementById('design-name-input').value = d.name || '';
  document.getElementById('text-style-block').hidden = true;
  renderSizePicker();
  applyStageSize();
  syncZoomSlider();
  renderThumbGallery();
  renderStageBackground();
  renderLogoLayers();
  renderTextLayers();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function deleteDraft(id) { if (window.RBStore) window.RBStore.deleteDraft(id); }
function genId() { return 'draft_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36); }

function handleSaveDesign() {
  const nameInput = document.getElementById('design-name-input');
  const name = (nameInput.value || '').trim() || 'Untitled ad — ' + new Date().toLocaleDateString();
  const size = currentSize();
  const thumbW = 220;
  const thumbH = Math.max(1, Math.round(thumbW * size.h / size.w));
  const btn = document.getElementById('btn-save-design');
  btn.disabled = true;
  const originalLabel = btn.textContent;
  btn.textContent = 'Saving…';
  renderDesignToCanvas(design, thumbW, thumbH, design.activeSizeKey).then(canvas => {
    let snapshot = '';
    try { snapshot = canvas.toDataURL('image/png'); } catch (e) { snapshot = ''; }
    const id = design.id || genId();
    design.id = id;
    const record = { id: id, name: name, savedAt: Date.now(), snapshot: snapshot, design: JSON.parse(JSON.stringify(design)) };
    if (window.RBStore) window.RBStore.saveDraft(record); // renders via snapshot hook
  }).catch(err => {
    console.error('Save design failed', err);
    alert('Could not generate a preview thumbnail (the background photo’s source may block cross-origin export), but Download may still work.');
  }).finally(() => { btn.disabled = false; btn.textContent = originalLabel; });
}

/* ---------------- Canvas rendering (export) ---------------- */

function loadImageEl(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image failed to load: ' + src));
    img.src = src;
  });
}
async function ensureFontReady(family, weight, italic) {
  try { await document.fonts.load((italic ? 'italic ' : '') + weight + ' 40px "' + family + '"'); } catch (e) { /* best effort */ }
}
function wrapCanvasText(ctx, text, maxWidth) {
  const words = text.split(/\s+/); const lines = []; let line = '';
  words.forEach(word => {
    const test = line ? line + ' ' + word : word;
    if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = word; } else { line = test; }
  });
  if (line) lines.push(line);
  return lines;
}
function roundRectPath(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, Math.min(w, h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

async function renderDesignToCanvas(designObj, outW, outH, sizeKeyOverride) {
  const sizeKey = sizeKeyOverride || designObj.activeSizeKey;
  const canvas = document.createElement('canvas');
  canvas.width = outW; canvas.height = outH;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#efe8dd';
  ctx.fillRect(0, 0, outW, outH);

  if (designObj.image && designObj.image.url) {
    try {
      const img = await loadImageEl(designObj.image.url);
      const natW = img.naturalWidth || img.width, natH = img.naturalHeight || img.height;
      const zbg = designObj.image.zoomByGroup || { box: designObj.image.zoom || 1 };
      const zoom = zbg[groupOf(sizeKey)] || 1;
      const scale = Math.max(outW / natW, outH / natH) * zoom;
      const dispW = natW * scale, dispH = natH * scale;
      const dx = -Math.max(0, dispW - outW) * designObj.image.offsetXFrac;
      const dy = -Math.max(0, dispH - outH) * designObj.image.offsetYFrac;
      ctx.drawImage(img, dx, dy, dispW, dispH);
    } catch (e) { console.warn('Background image export skipped:', e.message); }
  }

  if (designObj.logos) {
    for (const key of LOGO_KINDS) {
      const logo = designObj.logos[key];
      if (!logo) continue;
      try {
        const p = placeForSize(logo, sizeKey);
        const img = await loadImageEl(LOGO_SOURCES[key]);
        const natW = img.naturalWidth || img.width || 1, natH = img.naturalHeight || img.height || 1;
        const boxX = p.xFrac * outW, boxY = p.yFrac * outH, boxW = p.wFrac * outW, boxH = p.hFrac * outH;
        const scale = Math.min(boxW / natW, boxH / natH);
        const dw = natW * scale, dh = natH * scale;
        ctx.drawImage(img, boxX + (boxW - dw) / 2, boxY + (boxH - dh) / 2, dw, dh);
      } catch (e) { console.warn('Logo export skipped:', key, e.message); }
    }
  }

  for (const kind of TEXT_KINDS) {
    const layer = designObj.texts[kind];
    if (!layer || !layer.text) continue;
    const p = placeForSize(layer, sizeKey);
    const boxX = p.xFrac * outW, boxY = p.yFrac * outH, boxW = p.wFrac * outW, boxH = p.hFrac * outH;
    // Background fill
    if (layer.bg && layer.bg.on) {
      ctx.fillStyle = hexToRgba(layer.bg.color, layer.bg.opacity);
      roundRectPath(ctx, boxX, boxY, boxW, boxH, layer.bg.radiusFrac * outH);
      ctx.fill();
    }
    const pad = (layer.bg && layer.bg.on) ? layer.bg.padFrac * outH : 0;
    const innerX = boxX + pad, innerY = boxY + pad, innerW = Math.max(1, boxW - pad * 2), innerH = Math.max(1, boxH - pad * 2);
    const fontSize = Math.max(6, p.fontSizeFrac * outH);
    const weight = layer.bold ? '700' : '400';
    await ensureFontReady(layer.font, weight, layer.italic);
    ctx.font = (layer.italic ? 'italic ' : '') + weight + ' ' + fontSize + 'px "' + layer.font + '", sans-serif';
    ctx.fillStyle = layer.color;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    const lineHeight = fontSize * 1.2;
    // Honor explicit line breaks (Enter), then word-wrap each line to the box.
    const lines = [];
    layer.text.split('\n').forEach(rl => {
      if (rl === '') { lines.push(''); return; }
      wrapCanvasText(ctx, rl, innerW).forEach(l => lines.push(l));
    });
    const totalH = lines.length * lineHeight;
    const startY = innerY + Math.max(0, (innerH - totalH) / 2);
    const align = layer.align || 'center';
    lines.forEach((ln, i) => {
      const ly = startY + i * lineHeight;
      const lnWidth = ctx.measureText(ln).width;
      let lx;
      if (align === 'left') lx = innerX;
      else if (align === 'right') lx = innerX + Math.max(0, innerW - lnWidth);
      else lx = innerX + Math.max(0, (innerW - lnWidth) / 2);
      ctx.fillText(ln, lx, ly);
      if (layer.underline) ctx.fillRect(lx, ly + fontSize * 1.02, lnWidth, Math.max(1, fontSize * 0.05));
    });
  }

  return canvas;
}

/* ---------------- Download ---------------- */

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => { if (blob) resolve(blob); else reject(new Error('canvas export blocked (cross-origin image)')); }, type, quality);
  });
}
function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

async function handleDownload() {
  const hasLogo = design.logos && (design.logos.brand || design.logos.icon);
  const hasText = design.texts.hook || design.texts.tag || design.texts.details;
  if (!design.image && !hasText && !hasLogo) {
    alert('Add a background photo, a logo, or some ad copy before downloading.');
    return;
  }
  if (typeof JSZip === 'undefined') { alert('The zip library did not load (check your connection) — please try again.'); return; }
  const btn = document.getElementById('btn-download');
  const originalLabel = btn.textContent;
  btn.disabled = true; btn.textContent = 'Building ad set…';
  try {
    const zip = new JSZip();
    const folder = zip.folder('redbrush-ad-set');
    for (const size of AD_SIZES) {
      const canvas = await renderDesignToCanvas(design, size.w, size.h, size.key);
      folder.file('redbrush-ad-' + size.key + '.png', await canvasToBlob(canvas, 'image/png'));
      folder.file('redbrush-ad-' + size.key + '.jpg', await canvasToBlob(canvas, 'image/jpeg', 0.92));
    }
    triggerBlobDownload(await zip.generateAsync({ type: 'blob' }), 'redbrush-ad-set.zip');
  } catch (e) {
    console.error(e);
    alert('Could not build the download — the background photo’s source may block cross-origin export. Try a different background photo, then download again.');
  } finally { btn.disabled = false; btn.textContent = originalLabel; }
}

/* ---------------- Init ---------------- */

function initAdsEditor() {
  renderSizePicker();
  applyStageSize();
  renderFontSelect();
  renderThumbGallery();
  renderStageBackground();
  renderLogoLayers();
  renderTextLayers();
  bindTextInputs();
  bindStylePanel();
  bindBrandCheckboxes();
  renderDraftsList();
  window.RB_onDraftsChange = renderDraftsList; // live re-render on cross-device changes
  window.RB_onSelectionsChange = renderThumbGallery; // bg picker reflects live image selections

  document.getElementById('btn-save-design').addEventListener('click', handleSaveDesign);
  document.getElementById('btn-download').addEventListener('click', handleDownload);

  const stage = document.getElementById('ad-stage');
  stage.addEventListener('pointerdown', (e) => {
    if (e.target === stage || e.target.id === 'stage-bg' || e.target.classList.contains('stage-bg-empty')) deselectLayer();
  });

  window.addEventListener('resize', () => { applyStageSize(); });
}

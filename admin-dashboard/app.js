// Red Brush Marketing Dashboard — shared logic for Proposals & Selections pages.
// Requires data.js (PHOTOS array) to be loaded first.

const STORAGE_KEY = 'rb_marketing_dashboard_selections_v2';
const PLACEHOLDER_IMG = 'images/placeholder.jpg';

const CATEGORY_ORDER = [
  "Finished Homes (Exterior)",
  "Finished Homes (Interior)",
  "Painting in Progress (Exterior)",
  "Painting in Progress (Interior)",
  "Color selection & consultation",
  "Paint materials & tools",
  "Before/after transformations",
  "Close-up textures & details",
  "Homeowner Lifestyle",
];

// Turn a category name into a stable anchor id, e.g. "Finished Homes (Exterior)" -> "cat-finished-homes-exterior".
function categorySlug(cat) {
  return 'cat-' + cat.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

// Selection state now lives in Firestore (shared team library), hydrated live by
// store.js into window.RB_SELECTIONS. Return that shared cache so reads see the
// latest synced data; store.js mutates it in place so captured refs stay valid.
function loadSelectionState() {
  if (!window.RB_SELECTIONS) window.RB_SELECTIONS = {};
  return window.RB_SELECTIONS;
}

function saveSelectionState(state) {
  // No-op: persistence is handled per-change through store.js (Firestore).
}

// Resolve whether a photo is currently selected: explicit state wins, otherwise its default.
function isSelected(photo, state) {
  if (Object.prototype.hasOwnProperty.call(state, photo.id)) {
    return !!state[photo.id];
  }
  return !!photo.defaultSelected;
}

function setSelected(photo, state, value) {
  state[photo.id] = value; // optimistic local update; snapshot will confirm
  if (window.RBStore) window.RBStore.setSelection(photo.id, value);
}

function money(n) {
  return '$' + n.toFixed(2);
}

function escapeHtml(s) {
  const div = document.createElement('div');
  div.textContent = s == null ? '' : s;
  return div.innerHTML;
}

function imgTagHtml(photo, extraAttrs) {
  const src = photo.thumbUrl || PLACEHOLDER_IMG;
  return '<img src="' + src + '" alt="" loading="lazy" ' + (extraAttrs || '') +
    ' onerror="this.onerror=null; this.src=\'' + PLACEHOLDER_IMG + '\';">';
}

function renderBudgetBar(state) {
  const totalEl = document.getElementById('budget-total');
  const countEl = document.getElementById('budget-count');
  const paidCountEl = document.getElementById('budget-paid-count');
  const subsEl = document.getElementById('subscriptions-list');
  if (!totalEl) return;

  let selectedCount = 0, paidCount = 0, total = 0;
  const bySource = {}; // source -> { count, subtotal }

  PHOTOS.forEach(p => {
    if (isSelected(p, state)) {
      selectedCount++;
      if (!p.isFree) {
        paidCount++;
        total += p.price;
        if (!bySource[p.source]) bySource[p.source] = { count: 0, subtotal: 0 };
        bySource[p.source].count++;
        bySource[p.source].subtotal += p.price;
      }
    }
  });

  totalEl.innerHTML = money(total) + ' <small>estimated licensing</small>';
  countEl.textContent = selectedCount + ' of ' + PHOTOS.length;
  paidCountEl.textContent = paidCount;

  if (subsEl) {
    const sources = Object.keys(bySource).sort();
    if (sources.length === 0) {
      subsEl.innerHTML = '<span class="sub-empty">None yet — select a paid photo to see what\'s needed</span>';
    } else {
      subsEl.innerHTML = sources.map(src => {
        const info = bySource[src];
        return '<span class="sub-pill"><span class="sub-name">' + escapeHtml(src) + '</span>' +
          '<span class="sub-detail">' + info.count + ' photo' + (info.count === 1 ? '' : 's') + ' &middot; ' + money(info.subtotal) + '</span></span>';
      }).join('');
    }
  }
}

/* ---------------- Preview box (hidden / expanded / collapsed) ---------------- */

// Module-level UI state — intentionally NOT persisted; every fresh page load starts
// with the preview box hidden until the visitor clicks a photo.
let previewState = 'hidden';

function setPreviewState(newState) {
  previewState = newState;
  const box = document.getElementById('preview-box');
  if (box) box.dataset.state = newState;
}

function fillPreview(photo) {
  const thumbEl = document.getElementById('preview-thumb');
  const infoEl = document.getElementById('preview-info');
  if (!thumbEl || !infoEl) return;

  thumbEl.innerHTML = imgTagHtml(photo);

  const licenseClass = photo.isFree ? 'free' : 'paid';
  const licenseLabel = photo.isFree ? 'Free' : 'Paid';
  infoEl.innerHTML =
    '<h2>' + escapeHtml(photo.title) + '</h2>' +
    '<div class="meta-row">' +
      '<span class="badge ' + licenseClass + '">' + licenseLabel + '</span>' +
      '<span>' + escapeHtml(photo.source) + '</span>' +
      '<span>' + escapeHtml(photo.license) + '</span>' +
    '</div>' +
    '<a class="view-link" href="' + photo.pageUrl + '" target="_blank" rel="noopener noreferrer">View original listing &rarr;</a>';

  // First selection of the session reveals the box (expanded). If it's already
  // visible (expanded or collapsed), just swap the content and leave the
  // visitor's expand/collapse choice alone.
  if (previewState === 'hidden') {
    setPreviewState('expanded');
  }
}

function initPreviewToggle() {
  const toggleBtn = document.getElementById('preview-toggle');
  if (!toggleBtn) return;
  toggleBtn.addEventListener('click', () => {
    if (previewState === 'expanded') {
      setPreviewState('collapsed');
    } else if (previewState === 'collapsed') {
      setPreviewState('expanded');
    }
  });
}

/* ---------------- Category "scroll to" dropdown (Proposals only) ---------------- */

function initCategoryDropdown() {
  const nav = document.getElementById('category-nav');
  const toggleBtn = document.getElementById('cat-nav-toggle');
  const menuEl = document.getElementById('cat-nav-menu');
  if (!nav || !toggleBtn || !menuEl) return;

  function close() {
    nav.classList.remove('open');
  }
  function toggle() {
    nav.classList.toggle('open');
  }

  toggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggle();
  });
  menuEl.addEventListener('click', (e) => {
    if (e.target.closest('a')) close();
  });
  document.addEventListener('click', (e) => {
    if (!nav.contains(e.target)) close();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });
}

/* ---------------- Proposals page ---------------- */

function cardHtml(photo, selected) {
  const licenseClass = photo.isFree ? 'free' : 'paid';
  const licenseLabel = photo.isFree ? 'Free' : 'Paid';
  const priceRow = photo.isFree ? '' : '<div class="price-tag">' + money(photo.price) + ' <small>est. license</small></div>';
  return (
    '<figure class="card' + (selected ? ' is-selected' : '') + '" data-id="' + photo.id + '">' +
      '<div class="thumb-wrap" data-role="thumb">' +
        imgTagHtml(photo) +
        '<span class="badge-corner ' + licenseClass + '">' + licenseLabel + '</span>' +
        '<label class="select-toggle">' +
          '<input type="checkbox" data-role="select" ' + (selected ? 'checked' : '') + '>' +
          '<span class="mark"></span>' +
        '</label>' +
      '</div>' +
      '<figcaption>' +
        '<p class="title">' + escapeHtml(photo.title) + '</p>' +
        '<div class="meta"><span class="src">' + escapeHtml(photo.source) + '</span><span>' + escapeHtml(photo.license) + '</span></div>' +
        priceRow +
        '<a class="view" href="' + photo.pageUrl + '" target="_blank" rel="noopener noreferrer">View source &rarr;</a>' +
      '</figcaption>' +
    '</figure>'
  );
}

function renderProposals() {
  const mainEl = document.getElementById('main');
  if (!mainEl) return;
  let state = loadSelectionState();

  function draw() {
    mainEl.innerHTML = '';
    const menuEl = document.getElementById('cat-nav-menu');
    const menuLinks = [];
    CATEGORY_ORDER.forEach(cat => {
      const items = PHOTOS.filter(p => p.category === cat);
      if (items.length === 0) return;
      const anchorId = categorySlug(cat);
      const section = document.createElement('section');
      section.className = 'category';
      section.id = anchorId;
      section.innerHTML =
        '<h2>' + escapeHtml(cat) + ' <span class="n">' + items.length + '</span></h2>' +
        '<div class="rule"></div>' +
        '<div class="grid">' + items.map(p => cardHtml(p, isSelected(p, state))).join('') + '</div>';
      mainEl.appendChild(section);
      menuLinks.push('<a href="#' + anchorId + '">' + escapeHtml(cat) + ' <span class="n">' + items.length + '</span></a>');
    });
    if (menuEl) menuEl.innerHTML = menuLinks.join('');
    renderBudgetBar(state);
  }

  draw();
  window.RB_onSelectionsChange = draw; // live re-render on cross-device changes
  initCategoryDropdown();

  mainEl.addEventListener('click', (e) => {
    const thumbWrap = e.target.closest('[data-role="thumb"]');
    if (thumbWrap && !e.target.closest('.select-toggle')) {
      const card = e.target.closest('figure.card');
      const photo = PHOTOS.find(p => p.id === card.dataset.id);
      if (photo) fillPreview(photo);
    }
  });

  mainEl.addEventListener('change', (e) => {
    if (e.target.matches('[data-role="select"]')) {
      const card = e.target.closest('figure.card');
      const photo = PHOTOS.find(p => p.id === card.dataset.id);
      if (!photo) return;
      setSelected(photo, state, e.target.checked);
      card.classList.toggle('is-selected', e.target.checked);
      renderBudgetBar(state);
    }
  });

  setPreviewState('hidden');
  initPreviewToggle();
}

/* ---------------- Selections page ---------------- */

function starkTileHtml(photo) {
  return (
    '<div class="stark-tile" data-id="' + photo.id + '">' +
      imgTagHtml(photo) +
    '</div>'
  );
}

function renderSelections() {
  const mainEl = document.getElementById('main');
  if (!mainEl) return;
  let state = loadSelectionState();

  function draw() {
    const selected = PHOTOS.filter(p => isSelected(p, state));
    if (selected.length === 0) {
      mainEl.innerHTML = '<div class="empty-state">No photos selected yet — check some off in Proposals to see them here.</div>';
    } else {
      mainEl.innerHTML = '<div class="stark-grid">' + selected.map(starkTileHtml).join('') + '</div>';
    }
    renderBudgetBar(state);
  }

  draw();
  window.RB_onSelectionsChange = draw; // live re-render on cross-device changes

  mainEl.addEventListener('click', (e) => {
    const tile = e.target.closest('.stark-tile');
    if (!tile) return;
    const photo = PHOTOS.find(p => p.id === tile.dataset.id);
    if (photo) fillPreview(photo);
  });

  setPreviewState('hidden');
  initPreviewToggle();
}

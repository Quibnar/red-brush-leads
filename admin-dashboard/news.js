// Red Brush Admin Dashboard — News editor.
// CRUD on the `articles` Firestore collection under the admin custom claim
// (importing auth-gate.js runs the whole-dashboard sign-in gate). Published
// articles are rendered server-side by the `news` Cloud Function at /news/<slug>.
import { whenAdmin } from './auth-gate.js';
import { app, db } from './firebase-init.js';
import {
  collection, onSnapshot, doc, addDoc, updateDoc, deleteDoc, setDoc, deleteField,
  getDocs, query, where, orderBy, limit,
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';
import { initAssistant } from './news-assistant.js';
import { initPublishing } from './news-publishing.js';
import { initIdeas } from './news-ideas.js';
import { pubState, fmtDay } from './news-shared.js';
import { prepareHeroImage, HeroImageError, fmtBytes } from './hero-image.js';
import {
  getStorage, ref as storageRef, uploadBytes, getDownloadURL,
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-storage.js';

const SITE = 'https://redbrushpainting.com';
const storage = getStorage(app);

// ── State ────────────────────────────────────────────────────────────────────
let ALL = [];
let currentId = null;     // null = new article
let slugEdited = false;   // has the user hand-edited the slug?
let ADMIN_EMAIL = 'admin';
// Deep-link: /news.html?edit=<articleId> opens that article (also used when the
// assistant or an idea creates a draft that hasn't reached the list yet).
let PENDING_EDIT = new URLSearchParams(location.search).get('edit');

// Workflow fields owned by the publishing timer (news-schedule.ts). Never copied
// when restoring an old version, so a restore can't re-schedule anything.
const WORKFLOW_FIELDS = ['approval', 'scheduledForISO', 'publishBlocked', 'approvalCleared', 'publishedBy'];

// ── Page API for the assistant / publishing / ideas modules ─────────────────
const FIELD_INPUT = { title: 'f-title', slug: 'f-slug', metaDescription: 'f-meta', body: 'f-body', category: 'f-category', tags: 'f-tags', heroAlt: 'f-heroalt' };
const listeners = new Set();
function emit(type) { listeners.forEach((fn) => { try { fn(type); } catch (e) { console.error(e); } }); }
const pageApi = {
  on: (fn) => listeners.add(fn),
  all: () => ALL,
  view: () => ($('view-edit').hidden ? 'list' : 'edit'),
  currentId: () => currentId,
  current: () => (currentId ? ALL.find((a) => a.id === currentId) || null : null),
  getField: (f) => (FIELD_INPUT[f] ? $(FIELD_INPUT[f]).value : ''),
  setField(f, value) {
    const el = FIELD_INPUT[f] && $(FIELD_INPUT[f]);
    if (!el) return;
    el.value = value;
    if (f === 'slug') slugEdited = true;
    updatePreviews();
    if (f === 'body' && !$('body-preview').hidden) renderBodyPreview();
    emit('form');
  },
  /** The open article as the editor shows it right now (unsaved edits included). */
  openPayload() {
    if (pageApi.view() !== 'edit') return null;
    const f = collectForm();
    const saved = pageApi.current();
    return {
      id: currentId,
      status: saved ? saved.status : 'draft',
      fields: { title: f.title, slug: f.slug, metaDescription: f.metaDescription, body: f.body, category: f.category, tags: f.tags, heroAlt: f.heroAlt },
    };
  },
  isDirty,
  markAssisted() { $('assist-banner').hidden = false; },
  openEditor(id) {
    if (ALL.some((a) => a.id === id)) openEditor(id);
    else PENDING_EDIT = id; // opens as soon as the new draft reaches the list
  },
};

const $ = (id) => document.getElementById(id);

// ── Helpers ──────────────────────────────────────────────────────────────────
function esc(s) { const d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; }
function slugify(s) {
  return String(s || '').toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
}
function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return isNaN(d) ? '—' : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}
function sortKey(a) { return a.updatedAtISO || a.publishedAtISO || a.createdAtISO || ''; }

// Lazy-load the markdown renderer only when preview is first used, so a CDN
// hiccup can never break the editor's core CRUD.
let _md = null;
async function ensureMd() {
  if (_md) return _md;
  const [mk, dp] = await Promise.all([
    import('https://cdn.jsdelivr.net/npm/marked@12.0.2/lib/marked.esm.js'),
    import('https://cdn.jsdelivr.net/npm/dompurify@3.1.6/dist/purify.es.mjs'),
  ]);
  _md = { marked: mk.marked, DOMPurify: dp.default };
  return _md;
}

// ── Boot ─────────────────────────────────────────────────────────────────────
whenAdmin.then((user) => {
  ADMIN_EMAIL = (user && user.email) || 'admin';
  wireEvents();
  subscribe();
  initAssistant(pageApi);
  initPublishing(pageApi);
  initIdeas(pageApi);
});

function subscribe() {
  onSnapshot(collection(db, 'articles'), (snap) => {
    ALL = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    ALL.sort((a, b) => (sortKey(a) < sortKey(b) ? 1 : -1));
    renderList();
    emit('articles');
    // Open a requested article (deep link, assistant draft, restore) once it exists.
    if (PENDING_EDIT && ALL.some((a) => a.id === PENDING_EDIT)) {
      const id = PENDING_EDIT; PENDING_EDIT = null;
      openEditor(id);
    }
  }, (err) => {
    const empty = $('news-empty');
    empty.hidden = false;
    empty.textContent = 'Could not load articles: ' + err.message;
  });
}

// ── List view ────────────────────────────────────────────────────────────────
function statusPill(a) {
  const st = pubState(a);
  const when = st.key === 'scheduled' ? ' · ' + fmtDay(st.when) : '';
  return `<span class="status-pill nw-${st.key}">${st.label}${when}</span>`;
}

function renderList() {
  const tbody = $('news-rows');
  const empty = $('news-empty');
  if (!ALL.length) {
    tbody.innerHTML = '';
    empty.hidden = false;
    empty.textContent = 'No articles yet. Click “New article” to write your first post.';
    return;
  }
  empty.hidden = true;
  tbody.innerHTML = ALL.map((a) => {
    const pub = a.status === 'published';
    const live = pub ? `<a class="nw-link" href="${SITE}/news/${esc(a.slug)}" target="_blank" rel="noopener">View ↗</a>` : '';
    return `<tr data-id="${esc(a.id)}">
      <td>
        <div class="news-title-cell" data-act="edit">${esc(a.title || '(untitled)')}</div>
        <div class="news-slug">/news/${esc(a.slug || '')}</div>
      </td>
      <td class="hide-sm">${esc(a.category || '—')}</td>
      <td class="hide-sm">${esc(fmtDate(a.publishedAtISO))}</td>
      <td>${statusPill(a)}</td>
      <td><div class="row-actions">
        ${live}
        <button class="nw-link" data-act="toggle">${pub ? 'Unpublish' : 'Publish'}</button>
        <button class="nw-link" data-act="edit">Edit</button>
      </div></td>
    </tr>`;
  }).join('');

  tbody.querySelectorAll('tr').forEach((tr) => {
    const id = tr.getAttribute('data-id');
    tr.querySelectorAll('[data-act="edit"]').forEach((el) => el.addEventListener('click', () => openEditor(id)));
    const tg = tr.querySelector('[data-act="toggle"]');
    if (tg) tg.addEventListener('click', (e) => { e.stopPropagation(); quickToggle(id); });
  });
}

async function quickToggle(id) {
  const a = ALL.find((x) => x.id === id);
  if (!a) return;
  const now = new Date().toISOString();
  try {
    if (a.status === 'published') {
      await updateDoc(doc(db, 'articles', id), { status: 'draft', updatedAtISO: now });
    } else {
      const patch = { status: 'published', updatedAtISO: now, scheduledForISO: deleteField(), publishBlocked: deleteField() };
      if (!a.publishedAtISO) patch.publishedAtISO = now;
      await updateDoc(doc(db, 'articles', id), patch);
    }
  } catch (err) { alert('Could not update: ' + err.message); }
}

// ── Editor view ──────────────────────────────────────────────────────────────
function showView(which) {
  $('view-list').hidden = which !== 'list';
  $('view-edit').hidden = which !== 'edit';
  emit('view');
}

function openEditor(id) {
  const a = id ? ALL.find((x) => x.id === id) : null;
  currentId = a ? a.id : null;
  slugEdited = !!a;

  $('f-title').value = a?.title || '';
  $('f-slug').value = a?.slug || '';
  $('f-meta').value = a?.metaDescription || '';
  $('f-body').value = a?.body || '';
  $('f-category').value = a?.category || '';
  $('f-tags').value = Array.isArray(a?.tags) ? a.tags.join(', ') : '';
  $('f-author').value = a?.author || 'Red Brush Painting';
  $('f-hero').value = a?.heroImage || '';
  $('f-heroalt').value = a?.heroAlt || '';

  $('btn-delete').hidden = !a;
  $('history-card').hidden = !a;
  $('history-list').innerHTML = '';
  $('btn-history').textContent = 'Show versions';
  $('restore-banner').hidden = true;
  $('assist-banner').hidden = true;
  setStatusBadge(a?.status || 'draft', a?.publishedAtISO);
  setWriteTab(true);
  updateHeroPreview();
  updatePreviews();
  $('upload-status').textContent = '';
  showView('edit');
  emit('editor');
  window.scrollTo(0, 0);
}

function setStatusBadge(status, publishedAtISO) {
  const badge = $('status-badge');
  const pub = status === 'published';
  badge.className = 'status-pill ' + (pub ? 'nw-published' : 'nw-draft');
  badge.textContent = pub ? 'Published' : 'Draft';
  $('status-note').textContent = pub
    ? 'Live at /news/' + ($('f-slug').value || '…') + (publishedAtISO ? ' · ' + fmtDate(publishedAtISO) : '')
    : 'Not published yet.';
  const live = $('btn-view-live');
  if (pub && $('f-slug').value) { live.hidden = false; live.href = SITE + '/news/' + $('f-slug').value; }
  else live.hidden = true;
}

function setWriteTab(write) {
  $('tab-write').classList.toggle('active', write);
  $('tab-preview').classList.toggle('active', !write);
  $('f-body').hidden = !write;
  $('body-preview').hidden = write;
}

// ── Live previews ────────────────────────────────────────────────────────────
function updateMetaCount() {
  const n = $('f-meta').value.length;
  const el = $('meta-count');
  el.textContent = n + ' chars';
  el.className = 'fld-hint ' + (n >= 70 && n <= 158 ? 'meta-ok' : (n > 0 ? 'meta-warn' : ''));
}

function updatePreviews() {
  const title = $('f-title').value.trim();
  const meta = $('f-meta').value.trim();
  const slug = $('f-slug').value.trim();
  const hero = $('f-hero').value.trim();

  $('slug-preview').textContent = slug || '…';
  $('serp-slug').textContent = slug || 'your-article';
  $('serp-title').textContent = (title || 'Article title') + ' | Red Brush Painting';
  $('serp-desc').textContent = meta || 'Your meta description appears here.';
  $('og-title').textContent = title || 'Article title';
  $('og-desc').textContent = meta || 'Your meta description appears here.';
  $('og-img').style.backgroundImage = hero ? `url("${hero}")` : '';
  updateMetaCount();
}

function updateHeroPreview() {
  const hero = $('f-hero').value.trim();
  const wrap = $('hero-preview');
  if (hero) { $('hero-img').src = hero; wrap.hidden = false; } else { wrap.hidden = true; }
}

async function renderBodyPreview() {
  const el = $('body-preview');
  try {
    const { marked, DOMPurify } = await ensureMd();
    el.innerHTML = DOMPurify.sanitize(marked.parse($('f-body').value || '', { async: false }));
  } catch (e) {
    el.innerHTML = '<p style="color:var(--ink-muted)">Preview unavailable (renderer failed to load). Your content is still saved.</p>';
  }
}

// ── Save / publish / delete ──────────────────────────────────────────────────
function collectForm() {
  return {
    title: $('f-title').value.trim(),
    slug: slugify($('f-slug').value),
    metaDescription: $('f-meta').value.trim(),
    body: $('f-body').value,
    category: $('f-category').value.trim(),
    tags: $('f-tags').value.split(',').map((t) => t.trim()).filter(Boolean),
    author: $('f-author').value.trim() || 'Red Brush Painting',
    heroImage: $('f-hero').value.trim(),
    heroAlt: $('f-heroalt').value.trim(),
  };
}

/** Does the editor hold changes that aren't saved yet? */
function isDirty() {
  if (pageApi.view() !== 'edit') return false;
  const f = collectForm();
  const a = pageApi.current();
  if (!a) return !!(f.title || f.body.trim() || f.metaDescription);
  const norm = (v) => (Array.isArray(v) ? v.join(',') : String(v ?? '').trim());
  return f.title !== norm(a.title) || f.slug !== norm(a.slug) || f.metaDescription !== norm(a.metaDescription) ||
    f.body !== String(a.body ?? '') || f.category !== norm(a.category) || norm(f.tags) !== norm(a.tags) ||
    f.author !== (norm(a.author) || 'Red Brush Painting') || f.heroImage !== norm(a.heroImage) || f.heroAlt !== norm(a.heroAlt);
}

function validate(f) {
  if (!f.title) return 'Please add a title.';
  if (!f.slug) return 'Please add a URL slug.';
  if (!f.metaDescription) return 'Please add a meta description (it shows in Google and social cards).';
  if (!f.body.trim()) return 'The article body is empty.';
  const dupe = ALL.find((a) => a.slug === f.slug && a.id !== currentId);
  if (dupe) return 'That slug is already used by “' + (dupe.title || dupe.slug) + '”. Pick a unique slug.';
  return null;
}

async function save(publish) {
  const f = collectForm();
  const err = validate(f);
  if (err) { alert(err); return; }

  const now = new Date().toISOString();
  const existing = currentId ? ALL.find((a) => a.id === currentId) : null;
  const data = { ...f, ogImage: f.heroImage || '', updatedAtISO: now };

  if (publish) {
    data.status = 'published';
    data.publishedAtISO = existing?.publishedAtISO || now;
  } else {
    data.status = existing?.status === 'published' && !publish ? 'draft' : (existing?.status || 'draft');
    if (existing?.publishedAtISO) data.publishedAtISO = existing.publishedAtISO;
  }

  const btnP = $('btn-publish'); const btnD = $('btn-save-draft');
  btnP.disabled = true; btnD.disabled = true;
  try {
    if (currentId) {
      // Publishing by hand takes the article off the timer.
      if (publish) { data.scheduledForISO = deleteField(); data.publishBlocked = deleteField(); }
      await updateDoc(doc(db, 'articles', currentId), data);
    } else {
      data.createdAtISO = now;
      const refDoc = await addDoc(collection(db, 'articles'), data);
      currentId = refDoc.id;
      $('btn-delete').hidden = false;
      $('history-card').hidden = false; // it exists now, so it has a history
    }
    setStatusBadge(data.status, data.publishedAtISO);
    $('assist-banner').hidden = true;
    emit('form');
    $('upload-status').textContent = publish ? 'Published.' : 'Saved.';
    setTimeout(() => { $('upload-status').textContent = ''; }, 2500);
  } catch (e) {
    alert('Could not save: ' + e.message);
  } finally {
    btnP.disabled = false; btnD.disabled = false;
  }
}

async function removeArticle() {
  if (!currentId) return;
  const a = ALL.find((x) => x.id === currentId);
  if (!confirm('Delete “' + (a?.title || 'this article') + '”? You can bring it back from “Recently deleted” on the News page.')) return;
  try {
    await deleteDoc(doc(db, 'articles', currentId));
    currentId = null;
    showView('list');
  } catch (e) { alert('Could not delete: ' + e.message); }
}

// ── Version history ──────────────────────────────────────────────────────────
// `articleRevisions` is written only by the articleHistory Cloud Function: every
// time an article is changed or deleted, the version that was replaced is saved
// there. This page can read it but not write it. Loading an old version only
// fills the editor — nothing changes until Save draft / Publish, and that save
// is itself recorded, so a restore can always be undone too.
const FIELD_LABELS = {
  title: 'title', slug: 'URL', metaDescription: 'meta description', body: 'article text',
  category: 'category', tags: 'tags', author: 'author', heroImage: 'hero image',
  heroAlt: 'image alt text', ogImage: 'social image', status: 'status', publishedAtISO: 'publish date',
};
let HISTORY = [];
let DELETED = [];

function fmtWhen(iso) {
  const d = new Date(iso);
  return isNaN(d) ? '—' : d.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function describeRev(r) {
  const words = (r.summary && r.summary.words) || 0;
  const was = r.summary && r.summary.status === 'published' ? 'was live' : 'was a draft';
  if (r.changeType === 'delete') return 'The article as it was when deleted · ' + was + ' · ' + words + ' words';
  const f = (r.changedFields || []).map((k) => FIELD_LABELS[k] || k);
  return 'Before the ' + (f.length ? f.join(', ') : 'article') + ' changed · ' + was + ' · ' + words + ' words';
}

async function loadHistory() {
  const box = $('history-list');
  const btn = $('btn-history');
  if (btn.textContent === 'Hide versions') { box.innerHTML = ''; btn.textContent = 'Show versions'; return; }
  if (!currentId) return;
  btn.textContent = 'Hide versions';
  box.innerHTML = '<div class="nw-rev-empty">Loading…</div>';
  try {
    const snap = await getDocs(query(collection(db, 'articleRevisions'),
      where('articleId', '==', currentId), orderBy('savedAtISO', 'desc'), limit(30)));
    HISTORY = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (e) {
    box.innerHTML = '<div class="nw-rev-empty">Could not load history: ' + esc(e.message) + '</div>';
    return;
  }
  if (!HISTORY.length) {
    box.innerHTML = '<div class="nw-rev-empty">No earlier versions yet — the first is saved automatically the next time this article changes.</div>';
    return;
  }
  box.innerHTML = HISTORY.map((r) => `<div class="nw-rev">
      <div class="nw-rev-when">Replaced ${esc(fmtWhen(r.savedAtISO))}</div>
      <div class="nw-rev-what">${esc(describeRev(r))}</div>
      <div class="nw-rev-actions"><button type="button" class="nw-btn small" data-load="${esc(r.id)}">Load into editor</button></div>
    </div>`).join('');
  box.querySelectorAll('[data-load]').forEach((b) => b.addEventListener('click', () => loadRevision(b.getAttribute('data-load'))));
}

function loadRevision(revId) {
  const r = HISTORY.find((x) => x.id === revId);
  if (!r || !r.before) return;
  const v = r.before;
  $('f-title').value = v.title || '';
  $('f-slug').value = v.slug || '';
  $('f-meta').value = v.metaDescription || '';
  $('f-body').value = v.body || '';
  $('f-category').value = v.category || '';
  $('f-tags').value = Array.isArray(v.tags) ? v.tags.join(', ') : '';
  $('f-author').value = v.author || 'Red Brush Painting';
  $('f-hero').value = v.heroImage || '';
  $('f-heroalt').value = v.heroAlt || '';
  slugEdited = true;
  updateHeroPreview();
  updatePreviews();
  if (!$('body-preview').hidden) renderBodyPreview();
  const banner = $('restore-banner');
  banner.innerHTML = '<span>You’re looking at the version replaced on <strong>' + esc(fmtWhen(r.savedAtISO)) +
    '</strong>. Nothing has changed yet — <strong>Save draft</strong> or <strong>Publish</strong> to make it the current version.</span>' +
    '<button type="button" class="nw-btn small" id="btn-discard-restore">Discard and go back</button>';
  banner.hidden = false;
  $('btn-discard-restore').addEventListener('click', () => openEditor(currentId));
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function toggleDeleted() {
  const wrap = $('deleted-wrap');
  if (!wrap.hidden) { wrap.hidden = true; return; }
  wrap.hidden = false;
  const list = $('deleted-list');
  list.innerHTML = '<div class="nw-rev-empty">Loading…</div>';
  try {
    const snap = await getDocs(query(collection(db, 'articleRevisions'),
      where('changeType', '==', 'delete'), orderBy('savedAtISO', 'desc'), limit(50)));
    const live = new Set(ALL.map((a) => a.id));
    const seen = new Set();
    DELETED = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
      // Only articles that are still gone, newest deletion of each.
      .filter((r) => !live.has(r.articleId) && !seen.has(r.articleId) && seen.add(r.articleId));
  } catch (e) {
    list.innerHTML = '<div class="nw-rev-empty">Could not load deleted articles: ' + esc(e.message) + '</div>';
    return;
  }
  if (!DELETED.length) {
    list.innerHTML = '<div class="nw-rev-empty">Nothing deleted since version history was switched on.</div>';
    return;
  }
  list.innerHTML = DELETED.map((r) => `<div class="nw-rev">
      <div class="nw-rev-when">${esc((r.before && r.before.title) || '(untitled)')}</div>
      <div class="nw-rev-what">Deleted ${esc(fmtWhen(r.savedAtISO))} · ${esc(describeRev(r))}</div>
      <div class="nw-rev-actions"><button type="button" class="nw-btn small" data-restore="${esc(r.id)}">Restore as draft</button></div>
    </div>`).join('');
  list.querySelectorAll('[data-restore]').forEach((b) => b.addEventListener('click', () => restoreDeleted(b)));
}

async function restoreDeleted(btn) {
  const r = DELETED.find((x) => x.id === btn.getAttribute('data-restore'));
  if (!r || !r.before) return;
  // Two-step click instead of a browser dialog.
  if (btn.dataset.armed !== '1') {
    btn.dataset.armed = '1';
    btn.textContent = 'Click again to restore';
    setTimeout(() => { if (btn.isConnected) { btn.dataset.armed = ''; btn.textContent = 'Restore as draft'; } }, 4000);
    return;
  }
  if (ALL.some((a) => a.id === r.articleId)) { alert('This article already exists again — open it from the list.'); return; }
  btn.disabled = true;
  btn.textContent = 'Restoring…';
  let slug = r.before.slug || slugify(r.before.title) || 'restored-article';
  if (ALL.some((a) => a.slug === slug)) slug += '-restored'; // never collide with a live URL
  try {
    // Set before writing: the article list updates the instant the write is
    // made locally, before setDoc resolves, and opens PENDING_EDIT if set.
    PENDING_EDIT = r.articleId;
    // Same document id as before, so links to /news/<slug> work again once it's republished.
    const restored = { ...r.before, slug, status: 'draft', updatedAtISO: new Date().toISOString() };
    WORKFLOW_FIELDS.forEach((k) => delete restored[k]); // a restore never brings back an approval or schedule
    await setDoc(doc(db, 'articles', r.articleId), restored);
    $('deleted-wrap').hidden = true;
    if (PENDING_EDIT === r.articleId && ALL.some((a) => a.id === r.articleId)) {
      PENDING_EDIT = null;
      openEditor(r.articleId);
    }
  } catch (e) {
    PENDING_EDIT = null;
    btn.disabled = false;
    btn.textContent = 'Restore as draft';
    alert('Could not restore: ' + e.message);
  }
}

// ── Hero upload ──────────────────────────────────────────────────────────────
// The photo is shrunk to web size in the browser first (hero-image.js), so big
// phone/stock photos fit Storage's 8 MB image rule and the page stays fast.
async function uploadHero(file) {
  if (!file) return;
  const status = $('upload-status');
  const btn = $('btn-upload');
  btn.disabled = true;
  status.textContent = 'Preparing image…';
  try {
    const prep = await prepareHeroImage(file);
    const what = prep.resized
      ? 'Resized ' + prep.from.w + '×' + prep.from.h + ' (' + fmtBytes(prep.from.bytes) + ') to ' +
        prep.to.w + '×' + prep.to.h + ' (' + fmtBytes(prep.to.bytes) + ')'
      : prep.reencoded
        ? 'Saved as a web JPG, ' + fmtBytes(prep.to.bytes) + ', camera/location info removed'
        : fmtBytes(prep.to.bytes);
    status.textContent = what + '. Uploading…';
    const safe = prep.file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const path = 'articles/' + Date.now() + '_' + safe;
    const snap = await uploadBytes(storageRef(storage, path), prep.file, {
      contentType: prep.file.type,
      cacheControl: 'public, max-age=31536000',
    });
    const url = await getDownloadURL(snap.ref);
    $('f-hero').value = url;
    updateHeroPreview();
    updatePreviews();
    status.textContent = 'Uploaded — ' + what + '. Save the article to keep it.';
  } catch (e) {
    if (e instanceof HeroImageError) status.textContent = e.message;
    else if (e && e.code === 'storage/unauthorized') status.textContent = 'Storage refused the upload (storage/unauthorized). Check you are signed in as an admin, or paste an image URL instead.';
    else status.textContent = 'Upload failed (' + ((e && (e.code || e.message)) || 'unknown error') + '). Paste an image URL instead.';
  } finally {
    btn.disabled = false;
  }
}

// ── Wiring ───────────────────────────────────────────────────────────────────
function wireEvents() {
  $('btn-new').addEventListener('click', () => openEditor(null));
  $('btn-back').addEventListener('click', () => showView('list'));
  $('btn-save-draft').addEventListener('click', () => save(false));
  $('btn-publish').addEventListener('click', () => save(true));
  $('btn-delete').addEventListener('click', removeArticle);
  $('btn-history').addEventListener('click', loadHistory);
  $('btn-deleted').addEventListener('click', toggleDeleted);

  $('f-title').addEventListener('input', () => {
    if (!slugEdited) $('f-slug').value = slugify($('f-title').value);
    updatePreviews();
  });
  $('f-slug').addEventListener('input', () => { slugEdited = true; updatePreviews(); });
  $('f-meta').addEventListener('input', updatePreviews);
  $('f-hero').addEventListener('input', () => { updateHeroPreview(); updatePreviews(); });
  $('f-body').addEventListener('input', () => { if (!$('body-preview').hidden) renderBodyPreview(); });

  $('btn-discard-assist').addEventListener('click', () => openEditor(currentId));
  let formTimer = null;
  Object.values(FIELD_INPUT).concat(['f-author', 'f-hero']).forEach((id) => $(id).addEventListener('input', () => {
    clearTimeout(formTimer);
    formTimer = setTimeout(() => emit('form'), 300);
  }));

  $('tab-write').addEventListener('click', () => setWriteTab(true));
  $('tab-preview').addEventListener('click', () => { setWriteTab(false); renderBodyPreview(); });

  $('btn-upload').addEventListener('click', () => $('f-file').click());
  $('f-file').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = ''; // so choosing the same file again still fires
    uploadHero(f);
  });
}

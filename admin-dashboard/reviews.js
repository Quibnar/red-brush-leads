// Reviews moderation — publish / unpublish / redact / delete, recomputing the
// painter's rating on every change. Reviews are always tied to a completed job.
import { whenAdmin } from './auth-gate.js';
import { db } from './firebase-init.js';
import { $, esc, stars, fmtDate, recomputePainterRating } from './catalog.js';
import {
  collection, onSnapshot, doc, updateDoc, deleteDoc, getDocs,
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';

let REVIEWS = [];
let PAINTERS = {};   // id → name
let filter = 'pending';
let modalSave = null;

whenAdmin.then(async () => {
  wire();
  try {
    const psnap = await getDocs(collection(db, 'painters'));
    psnap.docs.forEach((d) => { PAINTERS[d.id] = d.data().name || d.id; });
  } catch (e) { console.error('painters load', e); }
  onSnapshot(collection(db, 'reviews'), (snap) => {
    REVIEWS = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => String(b.createdAtISO || '').localeCompare(String(a.createdAtISO || '')));
    $('loading').hidden = true;
    render();
  }, (err) => { $('loading').textContent = 'Could not load reviews: ' + err.message; });
});

function wire() {
  $('tab-pending').addEventListener('click', () => setFilter('pending'));
  $('tab-published').addEventListener('click', () => setFilter('published'));
  $('tab-all').addEventListener('click', () => setFilter('all'));
  $('sx-modal-cancel').addEventListener('click', hideModal);
  $('sx-modal').addEventListener('click', (e) => { if (e.target === $('sx-modal')) hideModal(); });
  $('sx-modal-save').addEventListener('click', () => { if (modalSave) modalSave(); });
}
function setFilter(f) {
  filter = f;
  ['pending', 'published', 'all'].forEach((k) => $('tab-' + k).classList.toggle('active', k === f));
  render();
}

function statusPill(s) {
  if (s === 'published') return '<span class="pill published">Published</span>';
  if (s === 'redacted') return '<span class="pill redacted">Redacted</span>';
  return '<span class="pill pending">Pending</span>';
}
function short(t, n = 90) { t = String(t || ''); return t.length > n ? t.slice(0, n) + '…' : t; }

function render() {
  const list = filter === 'all' ? REVIEWS : REVIEWS.filter((r) => (r.status || 'pending') === filter);
  const tb = $('rows'); const empty = $('empty');
  if (!list.length) {
    tb.innerHTML = ''; empty.hidden = false;
    empty.textContent = filter === 'pending' ? 'No reviews awaiting moderation.' : 'No reviews here yet.';
    return;
  }
  empty.hidden = true;
  tb.innerHTML = list.map((r) => `<tr>
    <td><strong>${esc(PAINTERS[r.painterId] || r.painterId || '—')}</strong><div class="sx-muted">${esc(r.customerDisplayName || '')}</div></td>
    <td><span class="sx-starline">${stars(r.rating)}</span></td>
    <td>${esc(short(r.displayText || r.text))}</td>
    <td class="hide-sm sx-muted">${esc(r.jobServiceSlug || '—')}<br>${esc(r.jobCitySlug || '—')} · ${esc(fmtDate(r.datePublished))}</td>
    <td>${statusPill(r.status)}</td>
    <td><div class="row-actions">
      <button class="sx-btn small" data-view="${esc(r.id)}">View</button>
      ${r.status !== 'published' ? `<button class="sx-btn small" data-pub="${esc(r.id)}">Publish</button>` : `<button class="sx-btn small" data-unpub="${esc(r.id)}">Unpublish</button>`}
      <button class="sx-btn small danger" data-del="${esc(r.id)}">Delete</button>
    </div></td>
  </tr>`).join('');
  tb.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => viewReview(b.getAttribute('data-view'))));
  tb.querySelectorAll('[data-pub]').forEach((b) => b.addEventListener('click', () => setStatus(b.getAttribute('data-pub'), 'published')));
  tb.querySelectorAll('[data-unpub]').forEach((b) => b.addEventListener('click', () => setStatus(b.getAttribute('data-unpub'), 'pending')));
  tb.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => removeReview(b.getAttribute('data-del'))));
}

async function setStatus(id, status) {
  const r = REVIEWS.find((x) => x.id === id);
  if (!r) return;
  try {
    await updateDoc(doc(db, 'reviews', id), { status });
    if (r.painterId) await recomputePainterRating(r.painterId);
  } catch (e) { alert('Update failed: ' + e.message); }
}

async function removeReview(id) {
  const r = REVIEWS.find((x) => x.id === id);
  if (!r) return;
  if (!confirm('Delete this review permanently? This cannot be undone.')) return;
  try {
    await deleteDoc(doc(db, 'reviews', id));
    if (r.painterId) await recomputePainterRating(r.painterId);
  } catch (e) { alert('Delete failed: ' + e.message); }
}

function viewReview(id) {
  const r = REVIEWS.find((x) => x.id === id);
  if (!r) return;
  $('sx-modal-title').textContent = `${PAINTERS[r.painterId] || 'Review'} — ${r.customerDisplayName || ''}`;
  $('sx-modal-body').innerHTML = `
    <p><span class="sx-starline">${stars(r.rating)}</span> &nbsp; <span class="sx-muted">${esc(r.jobServiceSlug || '')} · ${esc(r.jobCitySlug || '')} · submitted ${esc(fmtDate(r.datePublished))}${r.workPerformedOn ? ' · work done ' + esc(fmtDate(r.workPerformedOn)) : ''}</span></p>
    <div class="fld"><span class="fld-lbl">Displayed text <span class="fld-hint">edit only to redact profanity/PII — raw original is preserved</span></span>
      <textarea id="r-display" rows="6">${esc(r.displayText || r.text || '')}</textarea></div>
    ${r.displayText && r.displayText !== r.text ? `<div class="fld"><span class="fld-lbl">Raw original</span><div class="sx-muted" style="white-space:pre-wrap;">${esc(r.text)}</div></div>` : ''}
  `;
  $('sx-modal-err').hidden = true;
  $('sx-modal-save').hidden = false;
  modalSave = async () => {
    const display = $('r-display').value.trim();
    try {
      // Raw `text` is never overwritten; redaction only sets the displayed copy.
      const patch = { displayText: display, redacted: display !== (r.text || '') };
      await updateDoc(doc(db, 'reviews', id), patch);
      hideModal();
    } catch (e) { const e2 = $('sx-modal-err'); e2.hidden = false; e2.textContent = 'Save failed: ' + e.message; }
  };
  $('sx-modal').hidden = false;
}
function hideModal() { $('sx-modal').hidden = true; $('sx-modal-save').hidden = true; modalSave = null; }

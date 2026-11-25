// Painters admin — CRUD for the marketplace's pros, plus the seed-review tool
// (creates a completed job + published review to ignite a profile).
import { whenAdmin } from './auth-gate.js';
import { db } from './firebase-init.js';
import { $, esc, slugify, stars, loadCities, loadServices, recomputePainterRating } from './catalog.js';
import {
  collection, onSnapshot, doc, addDoc, updateDoc, deleteDoc, setDoc,
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';

let PAINTERS = [];
let SERVICES = [];
let CITIES = [];
let currentId = null;
let slugEdited = false;
let modalSave = null;

whenAdmin.then(async () => {
  [SERVICES, CITIES] = await Promise.all([loadServices(), loadCities()]);
  wire();
  onSnapshot(collection(db, 'painters'), (snap) => {
    PAINTERS = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));
    renderList();
    if (currentId) { const p = PAINTERS.find((x) => x.id === currentId); if (p) $('f-rating').value = ratingText(p); }
  }, (err) => { const e = $('empty'); e.hidden = false; e.textContent = 'Could not load painters: ' + err.message; });
});

function ratingText(p) {
  return p.reviewCount ? `${(p.avgRating || 0).toFixed(1)} ★ (${p.reviewCount})` : 'No reviews yet';
}

// ── List ─────────────────────────────────────────────────────────────────────
function renderList() {
  const tb = $('rows'); const empty = $('empty');
  if (!PAINTERS.length) { tb.innerHTML = ''; empty.hidden = false; empty.textContent = 'No painters yet. Add the family crew first — that profile is the ignition for the whole matrix.'; return; }
  empty.hidden = true;
  tb.innerHTML = PAINTERS.map((p) => `<tr>
    <td><strong>${esc(p.name || '(unnamed)')}</strong><div class="sx-muted">/painters/${esc(p.slug || '')}</div></td>
    <td>${p.status === 'vetted' ? '<span class="pill vetted">Vetted</span>' : (p.onboarding && p.onboarding.stage && p.onboarding.stage !== 'approved')
      ? `<a class="pill pending" href="applications.html#${esc(p.id)}" title="Portal application">Applicant · ${esc(String(p.onboarding.stage).replace('_', ' '))}</a>`
      : '<span class="pill pending">Pending</span>'}${p.ownerUid ? ' <span class="sx-muted" title="Has a painter-portal login">· portal</span>' : ''}</td>
    <td class="hide-sm sx-muted">${(p.services || []).length}</td>
    <td class="hide-sm sx-muted">${(p.serviceAreas || []).length}</td>
    <td>${p.reviewCount ? `<span class="sx-starline">${stars(p.avgRating)}</span> <span class="sx-muted">(${p.reviewCount})</span>` : '<span class="sx-muted">—</span>'}</td>
    <td><div class="row-actions"><button class="sx-btn small" data-edit="${esc(p.id)}">Edit</button></div></td>
  </tr>`).join('');
  tb.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => openEditor(b.getAttribute('data-edit'))));
}

// ── Editor ───────────────────────────────────────────────────────────────────
function showView(which) { $('view-list').hidden = which !== 'list'; $('view-edit').hidden = which !== 'edit'; }

function checkboxGrid(gridId, items, selected) {
  const set = new Set(selected || []);
  $(gridId).innerHTML = items.map((it) => `<label class="chk"><input type="checkbox" value="${esc(it.slug)}" ${set.has(it.slug) ? 'checked' : ''}> ${esc(it.name)}</label>`).join('')
    || '<span class="sx-muted">None in taxonomy yet — add some under Taxonomy.</span>';
}
function gridValues(gridId) {
  return [...$(gridId).querySelectorAll('input:checked')].map((i) => i.value);
}

function openEditor(id) {
  const p = id ? PAINTERS.find((x) => x.id === id) : null;
  currentId = p ? p.id : null;
  slugEdited = !!p;
  $('f-name').value = p?.name || '';
  $('f-slug').value = p?.slug || '';
  $('f-bio').value = p?.bio || '';
  $('f-photos').value = (p?.photos || []).join('\n');
  $('f-status').value = p?.status || 'pending';
  $('f-rating').value = p ? ratingText(p) : 'No reviews yet';
  $('f-contactemail').value = p?.contactEmail || '';
  $('f-contactphone').value = p?.contactPhone || '';
  $('f-license').value = p?.badges?.licenseNo || '';
  $('f-vetdate').value = p?.badges?.vettingDate || '';
  $('f-insurance').checked = !!p?.badges?.insurance;
  $('f-bgcheck').checked = !!p?.badges?.backgroundCheck;
  $('f-active').checked = p ? p.active !== false : true;
  checkboxGrid('services-grid', SERVICES, p?.services);
  checkboxGrid('cities-grid', CITIES, p?.serviceAreas);
  $('btn-del').hidden = !p;
  $('btn-seed').hidden = !p;
  $('edit-msg').hidden = true;
  showView('edit');
  window.scrollTo(0, 0);
}

function collect() {
  return {
    name: $('f-name').value.trim(),
    slug: slugify($('f-slug').value) || slugify($('f-name').value),
    bio: $('f-bio').value.trim(),
    contactEmail: $('f-contactemail').value.trim(),
    contactPhone: $('f-contactphone').value.trim(),
    photos: $('f-photos').value.split('\n').map((s) => s.trim()).filter(Boolean),
    status: $('f-status').value,
    badges: {
      licenseNo: $('f-license').value.trim(),
      vettingDate: $('f-vetdate').value || '',
      insurance: $('f-insurance').checked,
      backgroundCheck: $('f-bgcheck').checked,
    },
    services: gridValues('services-grid'),
    serviceAreas: gridValues('cities-grid'),
    active: $('f-active').checked,
  };
}

async function save() {
  const d = collect();
  if (!d.name) return msg('Name is required.', true);
  if (!d.slug) return msg('Could not derive a slug.', true);
  const dupe = PAINTERS.find((p) => p.slug === d.slug && p.id !== currentId);
  if (dupe) return msg('That slug is already used by another painter.', true);
  if (d.status === 'vetted' && (!d.services.length || !d.serviceAreas.length)) {
    return msg('A vetted painter needs at least one service and one service area, or its pages can never publish.', true);
  }
  const btn = $('btn-save'); btn.disabled = true;
  try {
    if (currentId) {
      await updateDoc(doc(db, 'painters', currentId), { ...d, updatedAtISO: new Date().toISOString() });
    } else {
      const ref = await addDoc(collection(db, 'painters'), {
        ...d, reviewCount: 0, avgRating: 0, createdAtISO: new Date().toISOString(),
      });
      currentId = ref.id;
      $('btn-del').hidden = false; $('btn-seed').hidden = false;
    }
    msg('Saved.', false);
  } catch (e) { msg('Save failed: ' + e.message, true); }
  finally { btn.disabled = false; }
}

function msg(text, isErr) {
  const el = $('edit-msg');
  el.hidden = false; el.textContent = text;
  el.className = isErr ? 'sx-err' : 'sx-ok';
  if (!isErr) setTimeout(() => { el.hidden = true; }, 2500);
}

async function removePainter() {
  const p = PAINTERS.find((x) => x.id === currentId);
  if (!p) return;
  if (!confirm(`Delete "${p.name}"? Their profile and their appearance on city pages will disappear. (Reviews/jobs are not auto-deleted.)`)) return;
  try { await deleteDoc(doc(db, 'painters', currentId)); currentId = null; showView('list'); }
  catch (e) { alert('Delete failed: ' + e.message); }
}

// ── Seed review (creates completed job + published review) ────────────────────
function seedReviewForm() {
  const p = PAINTERS.find((x) => x.id === currentId);
  if (!p) return;
  const svcOpts = (p.services || []).map((s) => { const m = SERVICES.find((x) => x.slug === s); return `<option value="${esc(s)}">${esc(m?.name || s)}</option>`; }).join('');
  const cityOpts = (p.serviceAreas || []).map((c) => { const m = CITIES.find((x) => x.slug === c); return `<option value="${esc(c)}">${esc(m?.name || c)}</option>`; }).join('');
  if (!svcOpts || !cityOpts) { alert('Add at least one service and one service area to this painter first, then save.'); return; }
  $('sx-modal-title').textContent = `Seed review for ${p.name}`;
  $('sx-modal-body').innerHTML = `
    <p class="sx-muted" style="margin-top:0;">For real past customers writing a fresh review. Creates a completed job + a published review, then updates the painter's rating. Never fabricate reviews.</p>
    <div class="fld"><span class="fld-lbl">Customer display name</span><input type="text" id="r-name" placeholder="e.g. Sarah M."></div>
    <div class="fld-row">
      <div class="fld"><span class="fld-lbl">Rating</span><select id="r-rating"><option>5</option><option>4</option><option>3</option><option>2</option><option>1</option></select></div>
      <div class="fld"><span class="fld-lbl">Work performed on <span class="fld-hint">optional</span></span><input type="date" id="r-when"></div>
    </div>
    <div class="fld-row">
      <div class="fld"><span class="fld-lbl">Job service</span><select id="r-service">${svcOpts}</select></div>
      <div class="fld"><span class="fld-lbl">Job city</span><select id="r-city">${cityOpts}</select></div>
    </div>
    <div class="fld"><span class="fld-lbl">Scope <span class="fld-hint">e.g. "3BR interior repaint"</span></span><input type="text" id="r-scope" placeholder="Short scope descriptor"></div>
    <div class="fld"><span class="fld-lbl">Review text</span><textarea id="r-text" rows="4" placeholder="The customer's own words."></textarea></div>
  `;
  $('sx-modal-err').hidden = true;
  modalSave = async () => {
    const name = $('r-name').value.trim();
    const text = $('r-text').value.trim();
    const rating = parseInt($('r-rating').value, 10);
    const serviceSlug = $('r-service').value;
    const citySlug = $('r-city').value;
    const scope = $('r-scope').value.trim();
    const when = $('r-when').value || '';
    if (!name || !text) { modalErr('Customer name and review text are required.'); return; }
    const nowISO = new Date().toISOString();
    try {
      const job = await addDoc(collection(db, 'jobs'), {
        painterId: p.id, leadId: null, serviceSlug, citySlug, scope,
        status: 'completed', completedAt: when ? new Date(when).toISOString() : nowISO,
        createdAtISO: nowISO, source: 'seed',
      });
      await addDoc(collection(db, 'reviews'), {
        jobId: job.id, painterId: p.id, rating, text, customerDisplayName: name,
        jobCitySlug: citySlug, jobServiceSlug: serviceSlug, scope,
        datePublished: nowISO, workPerformedOn: when || null,
        status: 'published', createdAtISO: nowISO, source: 'seed',
      });
      await recomputePainterRating(p.id);
      hideModal();
    } catch (e) { modalErr('Failed: ' + e.message); }
  };
  $('sx-modal').hidden = false;
}
function modalErr(m) { const e = $('sx-modal-err'); e.hidden = false; e.textContent = m; }
function hideModal() { $('sx-modal').hidden = true; modalSave = null; }

function wire() {
  $('btn-new').addEventListener('click', () => openEditor(null));
  $('btn-back').addEventListener('click', () => showView('list'));
  $('btn-save').addEventListener('click', save);
  $('btn-del').addEventListener('click', removePainter);
  $('btn-seed').addEventListener('click', seedReviewForm);
  $('f-name').addEventListener('input', () => { if (!slugEdited) $('f-slug').value = slugify($('f-name').value); });
  $('f-slug').addEventListener('input', () => { slugEdited = true; });
  $('sx-modal-cancel').addEventListener('click', hideModal);
  $('sx-modal').addEventListener('click', (e) => { if (e.target === $('sx-modal')) hideModal(); });
  $('sx-modal-save').addEventListener('click', () => { if (modalSave) modalSave(); });
}

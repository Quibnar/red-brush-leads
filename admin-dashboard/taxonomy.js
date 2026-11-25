// Taxonomy admin — manage the `cities` and `services` controlled vocabularies.
import { whenAdmin } from './auth-gate.js';
import { db } from './firebase-init.js';
import { $, esc, slugify, LEAD_PROJECT_TYPES } from './catalog.js';
import {
  collection, onSnapshot, doc, setDoc, deleteDoc, writeBatch,
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';
import { DEFAULT_CITIES, DEFAULT_SERVICES } from './taxonomy-defaults.js';

let CITIES = [];
let SERVICES = [];
let saveHandler = null;

whenAdmin.then(() => {
  wireTabs();
  subscribe('cities', (rows) => { CITIES = rows; renderCities(); });
  subscribe('services', (rows) => { SERVICES = rows; renderServices(); });
  $('add-city').addEventListener('click', () => cityForm(null));
  $('add-service').addEventListener('click', () => serviceForm(null));
  $('sx-modal-cancel').addEventListener('click', hideModal);
  $('sx-modal').addEventListener('click', (e) => { if (e.target === $('sx-modal')) hideModal(); });
  $('sx-modal-save').addEventListener('click', () => { if (saveHandler) saveHandler(); });
  $('import-defaults').addEventListener('click', importDefaults);
});

async function importDefaults() {
  const total = DEFAULT_CITIES.length + DEFAULT_SERVICES.length;
  if (!confirm(`Import the default taxonomy (${DEFAULT_CITIES.length} cities + ${DEFAULT_SERVICES.length} services)?\n\nExisting entries with the same slug are updated; your edits to other entries are untouched.`)) return;
  const btn = $('import-defaults');
  btn.disabled = true; const label = btn.textContent; btn.textContent = 'Importing…';
  try {
    const nowISO = new Date().toISOString();
    let batch = writeBatch(db); let n = 0;
    const flush = async () => { await batch.commit(); batch = writeBatch(db); };
    for (const c of DEFAULT_CITIES) {
      batch.set(doc(db, 'cities', c.slug), { ...c, updatedAtISO: nowISO }, { merge: true });
      if (++n % 400 === 0) await flush();
    }
    for (const s of DEFAULT_SERVICES) {
      batch.set(doc(db, 'services', s.slug), { ...s, updatedAtISO: nowISO }, { merge: true });
      if (++n % 400 === 0) await flush();
    }
    await batch.commit();
    btn.textContent = `Imported ${total} ✓`;
    setTimeout(() => { btn.textContent = label; btn.disabled = false; }, 2500);
  } catch (e) {
    btn.disabled = false; btn.textContent = label;
    alert('Import failed: ' + e.message);
  }
}

function wireTabs() {
  $('tab-cities').addEventListener('click', () => switchTab('cities'));
  $('tab-services').addEventListener('click', () => switchTab('services'));
}
function switchTab(which) {
  $('tab-cities').classList.toggle('active', which === 'cities');
  $('tab-services').classList.toggle('active', which === 'services');
  $('view-cities').hidden = which !== 'cities';
  $('view-services').hidden = which !== 'services';
}

function subscribe(coll, cb) {
  onSnapshot(collection(db, coll), (snap) => {
    const rows = snap.docs.map((d) => ({ slug: d.id, ...d.data() }))
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));
    cb(rows);
  }, (err) => console.error(coll, err));
}

// ── Modal plumbing ─────────────────────────────────────────────────────────
function showModal(title, bodyHtml, onSave) {
  $('sx-modal-title').textContent = title;
  $('sx-modal-body').innerHTML = bodyHtml;
  $('sx-modal-err').hidden = true;
  saveHandler = onSave;
  $('sx-modal').hidden = false;
}
function hideModal() { $('sx-modal').hidden = true; saveHandler = null; }
function modalErr(msg) { const e = $('sx-modal-err'); e.hidden = false; e.textContent = msg; }

// ── Cities ─────────────────────────────────────────────────────────────────
function renderCities() {
  $('cities-count').textContent = CITIES.length;
  const tb = $('cities-rows'); const empty = $('cities-empty');
  if (!CITIES.length) { tb.innerHTML = ''; empty.hidden = false; empty.textContent = 'No cities yet — add one, or run the taxonomy seed script.'; return; }
  empty.hidden = true;
  tb.innerHTML = CITIES.map((c) => `<tr>
    <td><strong>${esc(c.name)}</strong></td>
    <td class="sx-muted">${esc(c.slug)}</td>
    <td class="hide-sm">${esc(c.county || '—')}</td>
    <td class="hide-sm sx-muted">${esc((c.neighbors || []).join(', ') || '—')}</td>
    <td>${c.active === false ? '<span class="pill off">Off</span>' : '<span class="pill on">On</span>'}</td>
    <td><div class="row-actions">
      <button class="sx-btn small" data-edit="${esc(c.slug)}">Edit</button>
      <button class="sx-btn small danger" data-del="${esc(c.slug)}">Delete</button>
    </div></td></tr>`).join('');
  tb.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => cityForm(CITIES.find((x) => x.slug === b.getAttribute('data-edit')))));
  tb.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => delDoc('cities', b.getAttribute('data-del'))));
}

function cityForm(city) {
  const editing = !!city;
  showModal(editing ? `Edit ${city.name}` : 'Add city', `
    <div class="fld"><span class="fld-lbl">City name</span><input type="text" id="f-name" value="${esc(city?.name || '')}"></div>
    <div class="fld"><span class="fld-lbl">Slug ${editing ? '<span class="fld-hint">(permanent)</span>' : '<span class="fld-hint">auto from name</span>'}</span><input type="text" id="f-slug" value="${esc(city?.slug || '')}" ${editing ? 'disabled' : ''}></div>
    <div class="fld"><span class="fld-lbl">County</span><input type="text" id="f-county" value="${esc(city?.county || '')}"></div>
    <div class="fld"><span class="fld-lbl">Neighbor slugs <span class="fld-hint">comma-separated, for sideways links</span></span><input type="text" id="f-neighbors" value="${esc((city?.neighbors || []).join(', '))}"></div>
    <label class="chk"><input type="checkbox" id="f-active" ${city?.active === false ? '' : 'checked'}> Active</label>
  `, async () => {
    const name = $('f-name').value.trim();
    if (!name) return modalErr('Name is required.');
    const slug = editing ? city.slug : (slugify($('f-slug').value) || slugify(name));
    if (!slug) return modalErr('Could not derive a slug.');
    if (!editing && CITIES.some((c) => c.slug === slug)) return modalErr('That slug already exists.');
    const data = {
      name, county: $('f-county').value.trim(),
      neighbors: $('f-neighbors').value.split(',').map((s) => s.trim()).filter(Boolean),
      active: $('f-active').checked, updatedAtISO: new Date().toISOString(),
    };
    try { await setDoc(doc(db, 'cities', slug), data, { merge: true }); hideModal(); }
    catch (e) { modalErr('Save failed: ' + e.message); }
  });
  if (!editing) $('f-name').addEventListener('input', () => { $('f-slug').value = slugify($('f-name').value); });
}

// ── Services ───────────────────────────────────────────────────────────────
function renderServices() {
  $('services-count').textContent = SERVICES.length;
  const tb = $('services-rows'); const empty = $('services-empty');
  if (!SERVICES.length) { tb.innerHTML = ''; empty.hidden = false; empty.textContent = 'No services yet — add one, or run the taxonomy seed script.'; return; }
  empty.hidden = true;
  tb.innerHTML = SERVICES.map((s) => `<tr>
    <td><strong>${esc(s.name)}</strong>${s.shortName ? ` <span class="sx-muted">(${esc(s.shortName)})</span>` : ''}</td>
    <td class="sx-muted">${esc(s.slug)}</td>
    <td class="hide-sm sx-muted">${esc(s.leadProjectType || '—')}</td>
    <td class="hide-sm sx-muted">${(s.faqSeed || []).length}</td>
    <td>${s.active === false ? '<span class="pill off">Off</span>' : '<span class="pill on">On</span>'}</td>
    <td><div class="row-actions">
      <button class="sx-btn small" data-edit="${esc(s.slug)}">Edit</button>
      <button class="sx-btn small danger" data-del="${esc(s.slug)}">Delete</button>
    </div></td></tr>`).join('');
  tb.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => serviceForm(SERVICES.find((x) => x.slug === b.getAttribute('data-edit')))));
  tb.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => delDoc('services', b.getAttribute('data-del'))));
}

function serviceForm(svc) {
  const editing = !!svc;
  const faqText = (svc?.faqSeed || []).map((f) => `${f.q} :: ${f.a}`).join('\n');
  const opts = LEAD_PROJECT_TYPES.map((t) => `<option value="${t}" ${svc?.leadProjectType === t ? 'selected' : ''}>${t}</option>`).join('');
  showModal(editing ? `Edit ${svc.name}` : 'Add service', `
    <div class="fld"><span class="fld-lbl">Service name</span><input type="text" id="f-name" value="${esc(svc?.name || '')}"></div>
    <div class="fld-row">
      <div class="fld"><span class="fld-lbl">Short name</span><input type="text" id="f-short" value="${esc(svc?.shortName || '')}"></div>
      <div class="fld"><span class="fld-lbl">Slug ${editing ? '<span class="fld-hint">(permanent)</span>' : ''}</span><input type="text" id="f-slug" value="${esc(svc?.slug || '')}" ${editing ? 'disabled' : ''}></div>
    </div>
    <div class="fld"><span class="fld-lbl">Lead project type <span class="fld-hint">maps to the ads/lead funnel</span></span><select id="f-lead">${opts}</select></div>
    <div class="fld"><span class="fld-lbl">FAQ seed <span class="fld-hint">one per line, format: Question :: Answer</span></span><textarea id="f-faq" rows="5">${esc(faqText)}</textarea></div>
    <label class="chk"><input type="checkbox" id="f-active" ${svc?.active === false ? '' : 'checked'}> Active</label>
  `, async () => {
    const name = $('f-name').value.trim();
    if (!name) return modalErr('Name is required.');
    const slug = editing ? svc.slug : (slugify($('f-slug').value) || slugify(name));
    if (!slug) return modalErr('Could not derive a slug.');
    if (!editing && SERVICES.some((s) => s.slug === slug)) return modalErr('That slug already exists.');
    const faqSeed = $('f-faq').value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
      const i = l.indexOf('::');
      return i === -1 ? { q: l, a: '' } : { q: l.slice(0, i).trim(), a: l.slice(i + 2).trim() };
    });
    const data = {
      name, shortName: $('f-short').value.trim(), leadProjectType: $('f-lead').value,
      faqSeed, active: $('f-active').checked, updatedAtISO: new Date().toISOString(),
    };
    try { await setDoc(doc(db, 'services', slug), data, { merge: true }); hideModal(); }
    catch (e) { modalErr('Save failed: ' + e.message); }
  });
  if (!editing) $('f-name').addEventListener('input', () => { $('f-slug').value = slugify($('f-name').value); });
}

async function delDoc(coll, slug) {
  if (!confirm(`Delete "${slug}" from ${coll}? Pages generated from it will stop publishing.`)) return;
  try { await deleteDoc(doc(db, coll, slug)); } catch (e) { alert('Delete failed: ' + e.message); }
}

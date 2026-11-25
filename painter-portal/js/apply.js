// Painter application wizard. Every "Save & continue" persists the current
// section through the painterSaveApplication callable; files go straight to
// Storage under painters/{painterId}/… (rules scope them to this painter).
import { db, functions, storage } from './firebase.js';
import { requirePainter, esc, toast, callErr } from './session.js';
import { doc, getDoc, collection, getDocs } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';
import { httpsCallable } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-functions.js';
import { ref, uploadBytesResumable, getDownloadURL, deleteObject } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-storage.js';

const root = document.getElementById('root');
const saveCall = httpsCallable(functions, 'painterSaveApplication');

const STEPS = [
  { key: 'business', title: 'Your business', sections: ['business'] },
  { key: 'credentials', title: 'License & insurance', sections: ['license', 'insurance'] },
  { key: 'coverage', title: 'Services & areas', sections: ['services', 'serviceAreas'] },
  { key: 'references', title: 'References', sections: ['references'] },
  { key: 'portfolio', title: 'Portfolio', sections: ['portfolio'] },
  { key: 'review', title: 'Review & submit', sections: ['agreements'] },
];

let PID = null;
let USER = null;
let STAGE = 'draft';
let NOTE = '';
let APP = {};
let SERVICES = [];
let CITIES = [];
let cur = 0;
let saving = false;

const digits = (v) => String(v || '').replace(/\D/g, '');
const today = () => new Date().toISOString().slice(0, 10);
const url = (x) => (x && !/^https?:\/\//i.test(x) ? 'https://' + x : x);

// Mirrors functions/src/portal.ts → missingForSubmit (the server is authoritative).
function missing(a) {
  const m = []; const b = a.business || {}; const l = a.license || {}; const i = a.insurance || {};
  const now = today();
  if (!b.displayName) m.push([0, 'Business name (shown to homeowners)']);
  if (!b.legalName) m.push([0, 'Legal business name']);
  if (!b.contactName) m.push([0, 'Primary contact name']);
  if (digits(b.phone).length < 10) m.push([0, 'Business phone']);
  if (!b.bio || b.bio.length < 40) m.push([0, 'About your business (at least 40 characters)']);
  if (!/^\d{5,8}$/.test(l.number || '')) m.push([1, 'CSLB license number']);
  if (!l.expires || l.expires < now) m.push([1, 'License expiration date (must be current)']);
  if (!l.doc || !l.doc.path) m.push([1, 'License document upload']);
  if (!i.carrier) m.push([1, 'Insurance carrier']);
  if (!i.policyNumber) m.push([1, 'Insurance policy number']);
  if (!i.expires || i.expires < now) m.push([1, 'Insurance expiration date (must be current)']);
  if (!i.doc || !i.doc.path) m.push([1, 'Certificate of insurance upload']);
  if (!(a.services || []).length) m.push([2, 'At least one service']);
  if (!(a.serviceAreas || []).length) m.push([2, 'At least one service area']);
  if ((a.references || []).filter((r) => r.name && digits(r.phone).length >= 10).length < 2) m.push([3, 'Two references with name and phone']);
  if (((a.portfolio || {}).photos || []).length < 3) m.push([4, 'At least 3 portfolio photos']);
  return m;
}
function stepDone(i) { return i < 5 && !missing(APP).some(([s]) => s === i); }

// ── Boot ─────────────────────────────────────────────────────────────────────
(async () => {
  let ctx;
  try { ctx = await requirePainter(); }
  catch (e) { root.innerHTML = `<div class="alert err">Could not open your application: ${esc(callErr(e))}</div>`; return; }
  PID = ctx.painterId; USER = ctx.user;
  const [pSnap, aSnap, sSnap, cSnap] = await Promise.all([
    getDoc(doc(db, 'painters', PID)),
    getDoc(doc(db, 'painters', PID, 'private', 'application')),
    getDocs(collection(db, 'services')),
    getDocs(collection(db, 'cities')),
  ]);
  const p = pSnap.exists() ? pSnap.data() : {};
  STAGE = (p.onboarding && p.onboarding.stage) || 'approved';
  NOTE = (p.onboarding && p.onboarding.decisionNote) || '';
  if (!['draft', 'changes_requested'].includes(STAGE)) { location.replace('/dashboard'); return; }
  APP = aSnap.exists() ? aSnap.data() : {};
  APP.business = APP.business || { contactName: USER.displayName || '' };
  SERVICES = sSnap.docs.map((d) => ({ slug: d.id, ...d.data() })).filter((x) => x.active !== false)
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  CITIES = cSnap.docs.map((d) => ({ slug: d.id, ...d.data() })).filter((x) => x.active !== false)
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const firstOpen = STEPS.findIndex((_, i) => i < 5 && !stepDone(i));
  cur = firstOpen === -1 ? 5 : firstOpen;
  if (STAGE === 'changes_requested') cur = 5;
  render();
})();

// ── Rendering ────────────────────────────────────────────────────────────────
function render() {
  root.innerHTML = `
  ${STAGE === 'changes_requested' && NOTE ? `<div class="alert warn"><strong>Changes requested by our team:</strong><div style="white-space:pre-line;margin-top:6px">${esc(NOTE)}</div></div>` : ''}
  <div class="wizard">
    <ol class="stepper">${STEPS.map((s, i) => `
      <li class="${i === cur ? 'cur' : ''} ${stepDone(i) ? 'done' : ''}"><button data-go="${i}"><span class="n">${stepDone(i) ? '✓' : i + 1}</span><span class="t">${esc(s.title)}</span></button></li>`).join('')}
    </ol>
    <section class="card panel" id="panel">${[stepBusiness, stepCredentials, stepCoverage, stepReferences, stepPortfolio, stepReview][cur]()}
      <div class="actions">
        ${cur > 0 ? '<button class="btn ghost" id="back">Back</button>' : '<span></span>'}
        <span class="save-state" id="save-state"></span>
        ${cur < 5 ? '<button class="btn primary" id="next">Save &amp; continue</button>' : `<button class="btn primary" id="submit">${STAGE === 'changes_requested' ? 'Resubmit application' : 'Submit application'}</button>`}
      </div>
    </section>
  </div>`;
  root.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); goTo(Number(b.dataset.go)); }));
  root.querySelector('#back')?.addEventListener('click', () => goTo(cur - 1));
  root.querySelector('#next')?.addEventListener('click', () => goTo(cur + 1));
  root.querySelector('#submit')?.addEventListener('click', submit);
  wireStep();
}

const v = (x) => esc(x == null ? '' : x);
const field = (id, label, value, attrs = '', hint = '') =>
  `<div class="field"><label for="${id}">${label}${hint ? ` <span class="hint">· ${hint}</span>` : ''}</label><input id="${id}" value="${v(value)}" ${attrs}></div>`;

function stepBusiness() {
  const b = APP.business || {};
  return `<h2>Your business</h2><p class="desc">This is how homeowners will see you. Your contact details are private — they’re only used to send you leads.</p>
  <div class="row2">
    ${field('b-display', 'Business name', b.displayName, 'maxlength="80" autocomplete="organization"', 'shown on your profile')}
    ${field('b-legal', 'Legal business name', b.legalName, 'maxlength="120"', 'as on your CSLB license')}
  </div>
  <div class="row2">
    ${field('b-contact', 'Primary contact', b.contactName, 'maxlength="80" autocomplete="name"')}
    ${field('b-phone', 'Business phone', b.phone, 'type="tel" maxlength="30" autocomplete="tel" placeholder="(916) 555-0123"', 'for lead alerts')}
  </div>
  <div class="row3">
    ${field('b-web', 'Website', b.website, 'type="url" maxlength="200" placeholder="https://"', 'optional')}
    ${field('b-years', 'Years in business', b.yearsInBusiness, 'type="number" min="0" max="100" inputmode="numeric"')}
    ${field('b-crew', 'Crew size', b.crewSize, 'type="number" min="1" max="500" inputmode="numeric"', 'incl. you')}
  </div>
  <div class="field"><label for="b-bio">About your business <span class="hint">· shown on your profile, 40–1500 characters</span></label>
    <textarea id="b-bio" maxlength="1500" placeholder="Tell homeowners about your experience, specialties and what makes your work stand out.">${v(b.bio)}</textarea></div>
  <p class="small muted" style="margin:0">Account email: <strong>${esc(USER.email)}</strong> — lead alerts go here.</p>`;
}

function uploadBox(kind, label, fileRef, accept) {
  const has = fileRef && fileRef.path;
  return `<div class="upload ${has ? 'has' : ''}" data-upload="${kind}">
    <div class="meta"><b>${label}</b><span class="muted small">${has ? `✓ ${esc(fileRef.name || 'Uploaded')}` : 'PDF or photo, up to 10 MB'}</span></div>
    <div style="display:flex;align-items:center;gap:12px">
      <div class="progress" hidden><i></i></div>
      <label class="btn ghost small" style="cursor:pointer">${has ? 'Replace' : 'Upload'}<input type="file" accept="${accept}" data-file="${kind}"></label>
    </div></div>`;
}

function stepCredentials() {
  const l = APP.license || {}; const i = APP.insurance || {};
  return `<h2>License &amp; insurance</h2><p class="desc">We verify every painter with the California Contractors State License Board and your insurer. Documents are private to you and the Red Brush team.</p>
  <h3>CSLB license</h3>
  <div class="row3">
    ${field('l-num', 'License number', l.number, 'inputmode="numeric" maxlength="8" placeholder="1234567"')}
    <div class="field"><label for="l-class">Classification</label><select id="l-class">
      ${['C-33 Painting & Decorating', 'B General Building', 'C-61/D-49 Specialty', 'Other'].map((o) => `<option ${(l.classification || 'C-33 Painting & Decorating') === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}
    </select></div>
    ${field('l-exp', 'Expiration date', l.expires, `type="date" min="${today()}"`)}
  </div>
  ${uploadBox('license', 'Copy of your license (pocket card or CSLB printout)', l.doc, 'application/pdf,image/*')}
  <h3>General liability insurance</h3>
  <div class="row2">
    ${field('i-carrier', 'Insurance carrier', i.carrier, 'maxlength="100"')}
    ${field('i-policy', 'Policy number', i.policyNumber, 'maxlength="60"')}
  </div>
  <div class="row2">
    ${field('i-cov', 'Coverage per occurrence', i.coverage, 'maxlength="40" placeholder="$1,000,000"', 'optional')}
    ${field('i-exp', 'Policy expiration date', i.expires, `type="date" min="${today()}"`)}
  </div>
  ${uploadBox('insurance', 'Certificate of insurance (COI)', i.doc, 'application/pdf,image/*')}
  <h3>Workers’ compensation</h3>
  <div class="row2">
    <div class="field"><label for="i-wc">Status</label><select id="i-wc">
      <option value="" ${!i.workersComp ? 'selected' : ''}>Select…</option>
      <option value="policy" ${i.workersComp === 'policy' ? 'selected' : ''}>I carry a workers’ comp policy</option>
      <option value="exempt" ${i.workersComp === 'exempt' ? 'selected' : ''}>Exempt — no employees</option>
    </select></div>
    ${field('i-wcp', 'Workers’ comp policy #', i.workersCompPolicy, 'maxlength="60"', 'if applicable')}
  </div>`;
}

function stepCoverage() {
  const sel = new Set(APP.services || []); const areas = new Set(APP.serviceAreas || []);
  const byCounty = {};
  CITIES.forEach((c) => { const k = c.county ? `${c.county} County` : 'Other areas'; (byCounty[k] = byCounty[k] || []).push(c); });
  const chips = (items, set, name) => items.map((x) => `<label><input type="checkbox" name="${name}" value="${esc(x.slug)}" ${set.has(x.slug) ? 'checked' : ''}> ${esc(x.name)}</label>`).join('');
  return `<h2>Services &amp; areas</h2><p class="desc">You’ll only be matched with homeowners for the services and cities you choose. You can change these later.</p>
  <h3>Services you offer</h3>
  <div class="chips">${chips(SERVICES, sel, 'svc') || '<span class="muted">No services available yet.</span>'}</div>
  <h3 style="display:flex;justify-content:space-between;align-items:center">Cities you serve <button class="btn ghost small" id="all-cities" type="button">Select all</button></h3>
  ${Object.keys(byCounty).sort().map((k) => `<p class="lbl" style="margin:16px 0 8px">${esc(k)}</p><div class="chips">${chips(byCounty[k], areas, 'city')}</div>`).join('') || '<span class="muted">No cities available yet.</span>'}`;
}

function stepReferences() {
  const refs = [...(APP.references || [])]; while (refs.length < 3) refs.push({});
  return `<h2>References</h2><p class="desc">Two required, three preferred — past clients, general contractors or suppliers who know your work. We may contact them during verification.</p>
  ${refs.slice(0, 3).map((r, n) => `<div class="ref-card" data-ref="${n}">
    <span class="lbl">Reference ${n + 1}${n === 2 ? ' · optional' : ''}</span>
    <div class="row2">${field(`r${n}-name`, 'Name', r.name, 'maxlength="80"')}${field(`r${n}-phone`, 'Phone', r.phone, 'type="tel" maxlength="30"')}</div>
    <div class="row2">${field(`r${n}-email`, 'Email', r.email, 'type="email" maxlength="120"', 'optional')}
      <div class="field"><label for="r${n}-rel">Relationship</label><select id="r${n}-rel">
        ${['', 'Past client', 'General contractor', 'Supplier', 'Property manager', 'Other'].map((o) => `<option value="${o}" ${r.relationship === o ? 'selected' : ''}>${o || 'Select…'}</option>`).join('')}
      </select></div></div>
    ${field(`r${n}-proj`, 'Project you did for them', r.project, 'maxlength="300" placeholder="e.g. Full exterior repaint, 2025"', 'optional')}
  </div>`).join('')}`;
}

function stepPortfolio() {
  const pf = APP.portfolio || {}; const photos = pf.photos || []; const links = pf.links || [];
  return `<h2>Portfolio</h2><p class="desc">Upload at least 3 photos of completed work — these become the gallery on your public profile once you’re approved.</p>
  <div class="upload" data-upload="portfolio">
    <div class="meta"><b>Project photos</b><span class="muted small">${photos.length} of 20 · JPG, PNG or HEIC-converted images, up to 10 MB each</span></div>
    <label class="btn ghost small" style="cursor:pointer">Add photos<input type="file" accept="image/*" multiple data-file="portfolio"></label>
  </div>
  <div class="photos" id="photos">${photos.map((ph, n) => `<div class="photo"><img src="${esc(ph.url || '')}" alt="Portfolio photo ${n + 1}" loading="lazy"><button type="button" data-rm="${n}" aria-label="Remove photo">×</button></div>`).join('')}</div>
  <h3>Links <span class="hint">· optional — website gallery, Google, Yelp, Houzz, Instagram, Thumbtack</span></h3>
  ${[0, 1, 2].map((n) => field(`pl-${n}`, `Link ${n + 1}`, links[n] || '', 'type="url" maxlength="300" placeholder="https://"')).join('')}`;
}

function stepReview() {
  const b = APP.business || {}; const l = APP.license || {}; const i = APP.insurance || {}; const ag = APP.agreements || {};
  const miss = missing(APP);
  const nameOf = (list, slug) => (list.find((x) => x.slug === slug) || {}).name || slug;
  const block = (title, step, rows) => `<div class="summary"><h4>${esc(title)}<button type="button" data-go="${step}">Edit</button></h4><dl>${rows.map(([k, val]) => `<dt>${esc(k)}</dt><dd>${val ? esc(val) : '<span class="muted">—</span>'}</dd>`).join('')}</dl></div>`;
  return `<h2>Review &amp; submit</h2><p class="desc">Check your details, accept the agreements and submit for verification.</p>
  ${miss.length ? `<div class="alert warn"><strong>Still needed before you can submit:</strong><ul>${miss.map(([s, t]) => `<li><a href="#" data-go="${s}">${esc(t)}</a></li>`).join('')}</ul></div>` : '<div class="alert ok">Everything’s in place — ready to submit.</div>'}
  ${block('Business', 0, [['Business name', b.displayName], ['Legal name', b.legalName], ['Contact', b.contactName], ['Phone', b.phone], ['Website', b.website], ['Years in business', b.yearsInBusiness], ['Crew size', b.crewSize]])}
  ${block('License & insurance', 1, [['CSLB license', l.number && `#${l.number} · ${l.classification || ''}`], ['License expires', l.expires], ['License document', l.doc && l.doc.name], ['Insurance', i.carrier && `${i.carrier} · ${i.policyNumber || ''}`], ['Insurance expires', i.expires], ['Certificate', i.doc && i.doc.name], ['Workers’ comp', i.workersComp === 'exempt' ? 'Exempt' : i.workersComp === 'policy' ? `Policy ${i.workersCompPolicy || ''}` : '']])}
  ${block('Services & areas', 2, [['Services', (APP.services || []).map((x) => nameOf(SERVICES, x)).join(', ')], ['Cities', (APP.serviceAreas || []).map((x) => nameOf(CITIES, x)).join(', ')]])}
  ${block('References', 3, (APP.references || []).filter((r) => r.name).map((r, n) => [`Reference ${n + 1}`, `${r.name} · ${r.phone || ''}${r.relationship ? ' · ' + r.relationship : ''}`]))}
  ${block('Portfolio', 4, [['Photos', String(((APP.portfolio || {}).photos || []).length)], ['Links', ((APP.portfolio || {}).links || []).filter(Boolean).join(', ')]])}
  <h3>Agreements</h3>
  <label class="chk"><input type="checkbox" id="ag-terms" ${ag.terms ? 'checked' : ''}> <span>I agree to the <a href="https://redbrushpainting.com/legal/contractor-terms" target="_blank" rel="noopener">Red Brush Contractor Terms</a> and <a href="https://redbrushpainting.com/legal/lead-quality-standards" target="_blank" rel="noopener">Lead Quality Standards</a>.</span></label>
  <label class="chk"><input type="checkbox" id="ag-acc" ${ag.accuracy ? 'checked' : ''}> <span>The information and documents I’ve provided are accurate and current.</span></label>
  <label class="chk"><input type="checkbox" id="ag-ver" ${ag.verification ? 'checked' : ''}> <span>I authorize Red Brush to verify my license and insurance and to contact my references.</span></label>
  <div id="submit-err"></div>`;
}

// ── Collect current step into APP ────────────────────────────────────────────
const g = (id) => { const el = document.getElementById(id); return el ? el.value.trim() : ''; };
const num = (id) => { const x = g(id); return x === '' ? null : Math.max(0, Math.round(Number(x))) || (x === '0' ? 0 : null); };
function collect() {
  if (cur === 0) {
    const crew = num('b-crew');
    APP.business = {
      displayName: g('b-display'), legalName: g('b-legal'), contactName: g('b-contact'), phone: g('b-phone'),
      website: url(g('b-web')), yearsInBusiness: num('b-years'), crewSize: crew === 0 ? null : crew, bio: g('b-bio'),
    };
  } else if (cur === 1) {
    APP.license = { ...(APP.license || {}), number: digits(g('l-num')), classification: g('l-class'), expires: g('l-exp') };
    APP.insurance = { ...(APP.insurance || {}), carrier: g('i-carrier'), policyNumber: g('i-policy'), coverage: g('i-cov'), expires: g('i-exp'), workersComp: g('i-wc'), workersCompPolicy: g('i-wcp') };
    if (!APP.license.doc) APP.license.doc = null;
    if (!APP.insurance.doc) APP.insurance.doc = null;
  } else if (cur === 2) {
    APP.services = [...root.querySelectorAll('input[name=svc]:checked')].map((x) => x.value);
    APP.serviceAreas = [...root.querySelectorAll('input[name=city]:checked')].map((x) => x.value);
  } else if (cur === 3) {
    APP.references = [0, 1, 2].map((n) => ({ name: g(`r${n}-name`), phone: g(`r${n}-phone`), email: g(`r${n}-email`), relationship: g(`r${n}-rel`), project: g(`r${n}-proj`) }))
      .filter((r) => r.name || r.phone || r.email);
  } else if (cur === 4) {
    APP.portfolio = { photos: (APP.portfolio || {}).photos || [], links: [0, 1, 2].map((n) => url(g(`pl-${n}`))).filter(Boolean) };
  } else if (cur === 5) {
    APP.agreements = {
      terms: !!document.getElementById('ag-terms')?.checked,
      accuracy: !!document.getElementById('ag-acc')?.checked,
      verification: !!document.getElementById('ag-ver')?.checked,
    };
  }
}

function payload(sections) {
  const out = {};
  sections.forEach((k) => { if (APP[k] !== undefined) out[k] = clean(k, APP[k]); });
  return out;
}
// Only send fields the server schema knows.
function clean(k, val) {
  if (k === 'license' || k === 'insurance') {
    const o = { ...val };
    if (o.doc) o.doc = { path: o.doc.path, name: o.doc.name, contentType: o.doc.contentType, size: o.doc.size };
    return o;
  }
  return val;
}

async function persist(sections) {
  const st = document.getElementById('save-state');
  if (st) st.textContent = 'Saving…';
  saving = true;
  try {
    await saveCall({ application: payload(sections) });
    if (st) st.textContent = 'Saved';
    return true;
  } catch (e) {
    if (st) st.textContent = '';
    toast(callErr(e), 4000);
    return false;
  } finally { saving = false; }
}

async function goTo(i) {
  if (saving || i < 0 || i > 5) return;
  collect();
  const ok = await persist(STEPS[cur].sections);
  if (!ok) return;
  cur = i; render(); window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function submit() {
  if (saving) return;
  collect();
  const box = document.getElementById('submit-err');
  const miss = missing(APP);
  const ag = APP.agreements || {};
  if (miss.length) { box.innerHTML = '<div class="alert err" style="margin-top:16px">Please complete the items listed at the top first.</div>'; window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  if (!ag.terms || !ag.accuracy || !ag.verification) { box.innerHTML = '<div class="alert err" style="margin-top:16px">Please accept all three agreements.</div>'; return; }
  const btn = document.getElementById('submit'); btn.disabled = true; btn.textContent = 'Submitting…';
  saving = true;
  try {
    await saveCall({ application: payload(['agreements']), submit: true });
    location.replace('/dashboard');
  } catch (e) {
    const list = e && e.details && e.details.missing;
    box.innerHTML = `<div class="alert err" style="margin-top:16px">${esc(callErr(e))}${Array.isArray(list) ? `<ul>${list.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div>`;
    btn.disabled = false; btn.textContent = 'Submit application';
  } finally { saving = false; }
}

// ── Step wiring (uploads etc.) ───────────────────────────────────────────────
function wireStep() {
  root.querySelector('#all-cities')?.addEventListener('click', () => {
    const boxes = [...root.querySelectorAll('input[name=city]')]; const all = boxes.every((b) => b.checked);
    boxes.forEach((b) => { b.checked = !all; });
  });
  root.querySelectorAll('input[data-file]').forEach((inp) => inp.addEventListener('change', () => onFiles(inp.dataset.file, [...inp.files])));
  root.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => removePhoto(Number(b.dataset.rm))));
}

const safeName = (n) => String(n || 'file').toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/^-+|-+$/g, '').slice(-60) || 'file';

function upload(path, blob, contentType, bar) {
  return new Promise((resolve, reject) => {
    const task = uploadBytesResumable(ref(storage, path), blob, { contentType });
    task.on('state_changed', (s) => { if (bar) bar.style.width = `${Math.round((s.bytesTransferred / s.totalBytes) * 100)}%`; }, reject, () => resolve(task.snapshot));
  });
}

// Shrink big phone photos before upload (keeps storage + profile pages fast).
async function downscale(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 1.2 * 1024 * 1024 || !window.createImageBitmap) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.86));
    return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
  } catch { return file; }
}

async function onFiles(kind, files) {
  if (!files.length) return;
  collect(); // keep typed values
  if (kind === 'license' || kind === 'insurance') {
    const f = files[0];
    if (!(f.type === 'application/pdf' || f.type.startsWith('image/'))) return toast('Please upload a PDF or an image.');
    if (f.size > 10 * 1024 * 1024) return toast('That file is over 10 MB.');
    const box = root.querySelector(`[data-upload="${kind}"]`); const prog = box.querySelector('.progress');
    prog.hidden = false;
    try {
      const path = `painters/${PID}/documents/${kind}-${Date.now()}-${safeName(f.name)}`;
      await upload(path, f, f.type, prog.querySelector('i'));
      const refObj = { path, name: f.name.slice(0, 200), contentType: f.type, size: f.size };
      if (kind === 'license') APP.license = { ...(APP.license || {}), doc: refObj };
      else APP.insurance = { ...(APP.insurance || {}), doc: refObj };
      await persist(['license', 'insurance']);
      render();
    } catch (e) { prog.hidden = true; toast('Upload failed: ' + callErr(e), 4000); }
    return;
  }
  // Portfolio
  const pf = APP.portfolio = APP.portfolio || { photos: [], links: [] };
  pf.photos = pf.photos || [];
  const room = 20 - pf.photos.length;
  if (room <= 0) return toast('You can upload up to 20 photos.');
  const grid = document.getElementById('photos');
  for (const raw of files.slice(0, room)) {
    if (!raw.type.startsWith('image/')) { toast(`${raw.name} isn’t an image.`); continue; }
    const f = await downscale(raw);
    if (f.size > 10 * 1024 * 1024) { toast(`${raw.name} is over 10 MB.`); continue; }
    const tile = document.createElement('div'); tile.className = 'photo loading'; grid.appendChild(tile);
    try {
      const path = `painters/${PID}/portfolio/${Date.now()}-${safeName(f.name)}`;
      const snap = await upload(path, f, f.type);
      const url = await getDownloadURL(snap.ref);
      pf.photos.push({ path, url, name: f.name.slice(0, 200), contentType: f.type, size: f.size });
    } catch (e) { toast('Upload failed: ' + callErr(e), 4000); }
    tile.remove();
  }
  await persist(['portfolio']);
  render();
}

async function removePhoto(n) {
  collect();
  const pf = APP.portfolio || {}; const ph = (pf.photos || [])[n];
  if (!ph) return;
  pf.photos.splice(n, 1);
  await persist(['portfolio']);
  deleteObject(ref(storage, ph.path)).catch(() => {});
  render();
}

// Shared helpers for the SEO/marketplace admin panels (painters, reviews, taxonomy).
import { db } from './firebase-init.js';
import {
  collection, getDocs, query, where, doc, updateDoc,
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';

export const $ = (id) => document.getElementById(id);

export function esc(s) {
  const d = document.createElement('div');
  d.textContent = s == null ? '' : String(s);
  return d.innerHTML;
}

export function slugify(s) {
  return String(s || '').toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
}

// Lead-schema project types, so services stay aligned with the ads/lead funnel.
export const LEAD_PROJECT_TYPES = [
  'interior', 'exterior', 'interior-exterior', 'cabinets', 'deck-fence', 'commercial', 'other',
];

export async function loadCities() {
  const snap = await getDocs(collection(db, 'cities'));
  return snap.docs.map((d) => ({ slug: d.id, ...d.data() }))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

export async function loadServices() {
  const snap = await getDocs(collection(db, 'services'));
  return snap.docs.map((d) => ({ slug: d.id, ...d.data() }))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

/**
 * Recompute a painter's denormalized reviewCount + avgRating from its PUBLISHED
 * reviews. Call after any review publish/unpublish/delete.
 */
export async function recomputePainterRating(painterId) {
  const snap = await getDocs(query(
    collection(db, 'reviews'),
    where('painterId', '==', painterId),
    where('status', '==', 'published'),
  ));
  const rs = snap.docs.map((d) => d.data());
  const count = rs.length;
  const avg = count ? Math.round((rs.reduce((s, r) => s + (Number(r.rating) || 0), 0) / count) * 10) / 10 : 0;
  await updateDoc(doc(db, 'painters', painterId), { reviewCount: count, avgRating: avg });
  return { count, avg };
}

export function stars(rating) {
  const r = Math.round(Number(rating) || 0);
  return '★★★★★'.slice(0, r) + '☆☆☆☆☆'.slice(0, 5 - r);
}

export function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return isNaN(d) ? '—' : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

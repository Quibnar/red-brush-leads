// store.js — Firestore-backed persistence for image selections and ad drafts.
//
// Shared team library (org-wide): every admin reads/writes the same records, so
// selections and drafts follow you across computers and sessions. This module
// bridges the classic (non-module) scripts app.js and ads.js to Firestore:
//   - window.RB_SELECTIONS : live {photoId: bool} cache (read by app.js)
//   - window.RB_DRAFTS     : live array of draft records (read by ads.js)
//   - window.RBStore       : async writers (setSelection / saveDraft / deleteDraft)
//   - window.RB_onSelectionsChange / window.RB_onDraftsChange : re-render hooks
//     the classic scripts register; called whenever a snapshot arrives.
// Caches are mutated IN PLACE so references captured by the classic code stay live.
import { whenAdmin } from './auth-gate.js';
import { db, auth } from './firebase-init.js';
import {
  doc, collection, getDoc, getDocs, onSnapshot, setDoc, deleteDoc,
  query, orderBy, serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';

const SELECTIONS_LOCAL_KEY = 'rb_marketing_dashboard_selections_v2';
const DRAFTS_LOCAL_KEY = 'rb_ads_drafts_v1';

const selectionsRef = doc(db, 'imagerySelections', 'current');
const draftsCol = collection(db, 'adDrafts');

window.RB_SELECTIONS = window.RB_SELECTIONS || {};
window.RB_DRAFTS = window.RB_DRAFTS || [];

function who() { return (auth.currentUser && auth.currentUser.email) || 'unknown'; }

function applySelections(map) {
  const c = window.RB_SELECTIONS;
  Object.keys(c).forEach(k => delete c[k]);
  Object.assign(c, map || {});
  if (typeof window.RB_onSelectionsChange === 'function') window.RB_onSelectionsChange();
}
function applyDrafts(list) {
  const c = window.RB_DRAFTS;
  c.length = 0;
  (list || []).forEach(d => c.push(d));
  if (typeof window.RB_onDraftsChange === 'function') window.RB_onDraftsChange();
}

window.RBStore = {
  async setSelection(photoId, value) {
    try {
      // merge:true with a nested map does a deep merge, so toggling one photo
      // never clobbers another admin's concurrent toggle of a different photo.
      await setDoc(selectionsRef, {
        selections: { [photoId]: !!value },
        updatedAt: serverTimestamp(), updatedBy: who(),
      }, { merge: true });
    } catch (e) { console.error('setSelection failed', e); }
  },
  async saveDraft(record) {
    try {
      await setDoc(doc(draftsCol, record.id), {
        ...record, updatedAt: serverTimestamp(), updatedBy: who(),
      });
    } catch (e) {
      console.error('saveDraft failed', e);
      alert('Could not save the design to the cloud: ' + (e && e.message ? e.message : e));
    }
  },
  async deleteDraft(id) {
    try { await deleteDoc(doc(draftsCol, id)); }
    catch (e) { console.error('deleteDraft failed', e); }
  },
};

whenAdmin.then(async () => {
  // One-time migration: if the cloud is empty, import whatever is already saved
  // in this browser's localStorage so nothing built so far is lost.
  try {
    const selSnap = await getDoc(selectionsRef);
    if (!selSnap.exists()) {
      let local = {};
      try { local = JSON.parse(localStorage.getItem(SELECTIONS_LOCAL_KEY) || '{}'); } catch (e) {}
      if (local && Object.keys(local).length) {
        await setDoc(selectionsRef, {
          selections: local, updatedAt: serverTimestamp(), updatedBy: who(), migratedFromLocal: true,
        }, { merge: true });
      }
    }
  } catch (e) { console.error('selection migration failed', e); }

  try {
    const dSnap = await getDocs(draftsCol);
    if (dSnap.empty) {
      let localD = [];
      try { localD = JSON.parse(localStorage.getItem(DRAFTS_LOCAL_KEY) || '[]'); } catch (e) {}
      for (const rec of localD) {
        if (rec && rec.id) {
          await setDoc(doc(draftsCol, rec.id), { ...rec, migratedFromLocal: true });
        }
      }
    }
  } catch (e) { console.error('drafts migration failed', e); }

  // Live subscriptions — changes on any computer propagate here within seconds.
  onSnapshot(selectionsRef, (snap) => {
    const data = snap.exists() ? snap.data() : {};
    applySelections(data.selections || {});
  }, (err) => console.error('selections subscription error', err));

  onSnapshot(query(draftsCol, orderBy('savedAt', 'asc')), (snap) => {
    applyDrafts(snap.docs.map(d => d.data()));
  }, (err) => console.error('drafts subscription error', err));
});

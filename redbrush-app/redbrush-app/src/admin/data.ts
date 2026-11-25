import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
  setDoc,
  arrayUnion,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from './firebase';
import type { LeadDoc, LeadNote, LeadStatus } from './labels';

/** Live subscription to all leads, newest first. */
export function useLeads() {
  const [leads, setLeads] = useState<LeadDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const q = query(collection(db, 'leads'), orderBy('createdAt', 'desc'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setLeads(snap.docs.map((d) => ({ id: d.id, ...(d.data() as object) }) as LeadDoc));
        setLoading(false);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      },
    );
    return unsub;
  }, []);

  return { leads, loading, error };
}

/** Live subscription to a single lead. */
export function useLead(id: string | undefined) {
  const [lead, setLead] = useState<LeadDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    const unsub = onSnapshot(
      doc(db, 'leads', id),
      (snap) => {
        setLead(snap.exists() ? ({ id: snap.id, ...(snap.data() as object) } as LeadDoc) : null);
        setLoading(false);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      },
    );
    return unsub;
  }, [id]);

  return { lead, loading, error };
}

export async function updateLeadStatus(id: string, status: LeadStatus) {
  await updateDoc(doc(db, 'leads', id), {
    status,
    updatedAtISO: new Date().toISOString(),
    updatedAt: serverTimestamp(),
  });
}

export async function addLeadNote(id: string, note: LeadNote) {
  await updateDoc(doc(db, 'leads', id), {
    notes: arrayUnion(note),
    updatedAtISO: new Date().toISOString(),
    updatedAt: serverTimestamp(),
  });
}

// ── Notification settings (settings/notifications) ──────────────────────────

export interface NotifySettings {
  emailTo: string[];
  smsTo: string[];
  sendHomeownerConfirmation: boolean;
}

export function useSettings() {
  const [settings, setSettings] = useState<NotifySettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'settings', 'notifications'),
      (snap) => {
        const d = (snap.data() ?? {}) as Partial<NotifySettings>;
        setSettings({
          emailTo: Array.isArray(d.emailTo) ? d.emailTo : [],
          smsTo: Array.isArray(d.smsTo) ? d.smsTo : [],
          sendHomeownerConfirmation: d.sendHomeownerConfirmation !== false,
        });
        setLoading(false);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      },
    );
    return unsub;
  }, []);

  return { settings, loading, error };
}

export async function saveSettings(next: NotifySettings) {
  await setDoc(
    doc(db, 'settings', 'notifications'),
    { ...next, updatedAt: serverTimestamp() },
    { merge: true },
  );
}


// ── Phone line settings (settings/phone) — read by the `phone` function ─────
export interface PhoneSettings { repNumber: string; openHour: number; closeHour: number; }
export const PHONE_DEFAULTS: PhoneSettings = { repNumber: '', openHour: 8, closeHour: 20 };

export async function loadPhoneSettings(): Promise<PhoneSettings> {
  const snap = await getDoc(doc(db, 'settings', 'phone'));
  const d = (snap.data() || {}) as Partial<PhoneSettings>;
  return {
    repNumber: typeof d.repNumber === 'string' ? d.repNumber : '',
    openHour: Number.isFinite(d.openHour) ? Number(d.openHour) : PHONE_DEFAULTS.openHour,
    closeHour: Number.isFinite(d.closeHour) ? Number(d.closeHour) : PHONE_DEFAULTS.closeHour,
  };
}

export async function savePhoneSettings(next: PhoneSettings) {
  await setDoc(doc(db, 'settings', 'phone'), { ...next, updatedAt: serverTimestamp() }, { merge: true });
}

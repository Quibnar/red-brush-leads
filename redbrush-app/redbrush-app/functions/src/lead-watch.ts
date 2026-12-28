import { onSchedule } from 'firebase-functions/v2/scheduler';
import { getFirestore } from 'firebase-admin/firestore';

import { loadSettings } from './lead-pipeline';
import { notifyTelegramTeam, telegramBotToken } from './telegram';
import { escapeHtml } from './util';
import { dueAlerts, isBusinessHours, humanWait, type WatchedLead } from './lead-watch-lib';

/**
 * Uncontacted-lead alarm. Every 30 minutes, find leads still marked 'new' in the
 * admin dashboard after 2 hours (and again after 24 hours), and send the team
 * ONE digest by email + Telegram. Each lead is alerted at most twice; marking it
 * contacted (or any other status) in the dashboard stops the alerts.
 *
 * Built after Nov 2026, when 12 Meta leads sat unseen for up to 8 days.
 *
 * Can be paused from Firestore: settings/leadWatch { enabled: false }.
 */

const db = () => getFirestore();
const ADMIN_URL = process.env.PUBLIC_URL || 'https://redbrushpainting.com';

export async function runLeadWatch(nowMs = Date.now()): Promise<{ alerted: number }> {
  // Watch only leads created after the alarm first ran, so a first deploy
  // doesn't page the team about every old lead still marked 'new'.
  const stateRef = db().doc('settings/leadWatch');
  const state = (await stateRef.get()).data() as { startAtISO?: string; enabled?: boolean } | undefined;
  // Off switch (Dec 2026): set settings/leadWatch.enabled = false in Firestore
  // to stop these alerts without a deploy; delete it or set true to resume.
  // While paused, startAtISO keeps moving forward, so resuming never pages the
  // team about leads that arrived during the pause.
  if (state?.enabled === false) {
    await stateRef.set({ startAtISO: new Date(nowMs).toISOString() }, { merge: true });
    return { alerted: 0 };
  }
  if (!state?.startAtISO) {
    await stateRef.set({ startAtISO: new Date(nowMs).toISOString() }, { merge: true });
    return { alerted: 0 };
  }
  if (!isBusinessHours(nowMs)) return { alerted: 0 };
  const snap = await db().collection('leads').where('status', '==', 'new').limit(200).get();
  const leads = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WatchedLead, 'id'> & Record<string, unknown>) }));
  const due = dueAlerts(leads, nowMs, { sinceMs: Date.parse(state.startAtISO) });
  if (!due.length) return { alerted: 0 };

  const line = (x: (typeof due)[number]) => {
    const l = x.lead as WatchedLead & { firstName?: string; lastName?: string; phone?: string; projectType?: string; channel?: string };
    const who = `${l.firstName ?? ''} ${l.lastName ?? ''}`.trim() || 'Unknown';
    const src = l.channel === 'meta' ? 'Facebook/Instagram' : 'Website';
    return { who, phone: l.phone ?? '', project: l.projectType ?? '', src, wait: humanWait(x.waitedMs), reminder: x.kind === 'reminder', id: l.id };
  };
  const rows = due.map(line);
  const n = rows.length;
  const subject = `${n} lead${n === 1 ? '' : 's'} not contacted yet`;

  const text = `${subject}. Call now, then mark each lead Contacted in the admin dashboard to stop these alerts.\n\n` +
    rows.map((r) => `- ${r.who} · ${r.phone} · ${r.project} · ${r.src} · waiting ${r.wait}${r.reminder ? ' (2nd alert)' : ''}\n  ${ADMIN_URL}/admin/leads/${r.id}`).join('\n');
  const html = `<b>${escapeHtml(subject)}</b>\nCall now, then mark each lead Contacted in the dashboard.\n\n` +
    rows.map((r) => `• ${escapeHtml(r.who)} · ${escapeHtml(r.phone)} · ${escapeHtml(r.project)} · ${escapeHtml(r.src)} · <b>${escapeHtml(r.wait)}</b>${r.reminder ? ' (2nd alert)' : ''}`).join('\n');

  try {
    const settings = await loadSettings();
    if (settings.emailTo.length) {
      await db().collection('mail').doc().set({
        to: settings.emailTo,
        message: { subject, text, html: text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>') },
        kind: 'lead-watch',
      });
    }
  } catch (err) { console.error('leadwatch.email.error', err); }
  try {
    await notifyTelegramTeam(html, { text: 'Open leads', url: `${ADMIN_URL}/admin` });
  } catch (err) { console.error('leadwatch.telegram.error', err); }

  const nowISO = new Date(nowMs).toISOString();
  const batch = db().batch();
  for (const x of due) {
    batch.update(db().collection('leads').doc(x.lead.id), x.kind === 'first' ? { staleAlertAtISO: nowISO } : { staleReminderAtISO: nowISO });
  }
  await batch.commit();
  console.log('leadwatch.alerted', { count: n });
  return { alerted: n };
}

export const leadWatch = onSchedule(
  { schedule: 'every 30 minutes', timeZone: 'America/Los_Angeles', region: 'us-central1', timeoutSeconds: 120, secrets: [telegramBotToken] },
  async () => {
    try { await runLeadWatch(); } catch (err) { console.error('leadwatch.error', err); }
  },
);

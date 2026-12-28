import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { DB, firestore, FieldValue, reset } from '../test/fake-admin';

vi.mock('firebase-admin/firestore', () => ({ getFirestore: () => firestore, FieldValue }));
// No real email/Telegram: capture what would be sent.
const sent: string[] = [];
vi.mock('./telegram', () => ({ telegramBotToken: {}, notifyTelegramTeam: async (html: string) => { sent.push(html); return []; } }));
vi.mock('./lead-pipeline', () => ({ loadSettings: async () => ({ emailTo: ['team@test'], smsTo: [], sendHomeownerConfirmation: true }) }));

let lw: { runLeadWatch: (nowMs?: number) => Promise<{ alerted: number }> };
beforeAll(async () => { lw = (await import('./lead-watch')) as unknown as typeof lw; });

const NOON_PT = Date.parse('2026-12-28T20:00:00Z'); // Mon Dec 28, noon PST
const lead = (hoursAgo: number) => ({ status: 'new', firstName: 'Pat', createdAtISO: new Date(NOON_PT - hoursAgo * 3600e3).toISOString() });

beforeEach(() => { reset(); sent.length = 0; });

describe('leadWatch off switch', () => {
  it('alerts on a lead still new after 2 h when enabled (baseline)', async () => {
    DB.settings = { leadWatch: { startAtISO: '2026-12-01T00:00:00Z' } };
    DB.leads = { L1: lead(3) };
    expect((await lw.runLeadWatch(NOON_PT)).alerted).toBe(1);
    expect(sent.length).toBe(1);
  });

  it('sends nothing while settings/leadWatch.enabled is false', async () => {
    DB.settings = { leadWatch: { startAtISO: '2026-12-01T00:00:00Z', enabled: false } };
    DB.leads = { L1: lead(3), L2: lead(30) };
    expect((await lw.runLeadWatch(NOON_PT)).alerted).toBe(0);
    expect(sent.length).toBe(0);
    expect(DB.mail ? Object.keys(DB.mail).length : 0).toBe(0);
  });

  it('resuming does not page about leads that arrived during the pause', async () => {
    DB.settings = { leadWatch: { startAtISO: '2026-12-01T00:00:00Z', enabled: false } };
    DB.leads = { L1: lead(3) };
    await lw.runLeadWatch(NOON_PT);                       // paused run moves startAtISO to now
    (DB.settings.leadWatch as Record<string, unknown>).enabled = true;
    DB.leads.L2 = lead(-3);                               // arrives after the pause ends
    expect((await lw.runLeadWatch(NOON_PT + 6 * 3600e3 - 60e3)).alerted).toBe(1); // only L2, ~3 h later
    expect(sent.join('')).not.toContain('L1');
  });
});

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { defineSecret } from 'firebase-functions/params';
import { onCall, HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import type { Request, Response } from 'express';
import { isAdminToken, type ClaimToken } from './roles';

/**
 * Telegram team alerts — free push notifications for new leads.
 *
 * Setup (once): create a bot with @BotFather, then
 *   firebase functions:secrets:set TELEGRAM_BOT_TOKEN
 * and press "Connect bot" in Admin → Settings (calls telegramAdmin 'setup',
 * which registers the webhook and creates the private invite link).
 *
 * Who receives alerts: ONLY chats that opened the private invite link
 * (t.me/<bot>?start=<joinCode>). Anyone else who finds the bot gets a polite
 * refusal. Rotating the link in Settings stops new joins via the old link;
 * admins can remove any connected chat. A member can send /stop at any time.
 *
 * Firestore: settings/telegram { joinCode, botUsername }, telegramChats/{chatId}.
 */

export const telegramBotToken = defineSecret('TELEGRAM_BOT_TOKEN');
const db = () => getFirestore();
const WEBHOOK_URL = (process.env.PUBLIC_URL || 'https://redbrushpainting.com').replace(/\/+$/, '') + '/api/telegram/webhook';

function botToken(): string {
  try { return telegramBotToken.value() || ''; } catch { return ''; }
}

/** Webhook secret derived from the bot token (no extra secret to manage). */
function webhookSecret(token: string): string {
  return createHash('sha256').update(`rb-telegram-webhook:${token}`).digest('hex').slice(0, 48);
}

type TgResult<T> = { ok: boolean; result?: T; description?: string; error_code?: number };

async function tg<T = unknown>(method: string, payload: Record<string, unknown>, token = botToken()): Promise<TgResult<T>> {
  if (!token) return { ok: false, description: 'telegram-not-configured' };
  try {
    const resp = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return (await resp.json().catch(() => ({ ok: false, description: `HTTP ${resp.status}` }))) as TgResult<T>;
  } catch (err) {
    return { ok: false, description: err instanceof Error ? err.message : String(err) };
  }
}

const newJoinCode = () => randomBytes(18).toString('base64url'); // 24 chars, [A-Za-z0-9_-]

async function getConfig(): Promise<{ joinCode: string; botUsername: string }> {
  const d = (await db().doc('settings/telegram').get()).data() || {};
  return { joinCode: String(d.joinCode || ''), botUsername: String(d.botUsername || '') };
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a); const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// ── Sending ──────────────────────────────────────────────────────────────────
export interface TgSendResult { chatId: string; ok: boolean; messageId?: string; error?: string }

/** Send an HTML message (+ optional link button) to every active team chat. */
export async function notifyTelegramTeam(html: string, button?: { text: string; url: string }): Promise<TgSendResult[]> {
  if (!botToken()) return [];
  const snap = await db().collection('telegramChats').where('active', '==', true).get();
  const out: TgSendResult[] = [];
  for (const doc of snap.docs) {
    const chatId = doc.id;
    const r = await tg<{ message_id: number }>('sendMessage', {
      chat_id: chatId,
      text: html,
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      ...(button ? { reply_markup: { inline_keyboard: [[{ text: button.text, url: button.url }]] } } : {}),
    });
    if (r.ok) {
      out.push({ chatId, ok: true, messageId: String(r.result?.message_id ?? '') });
    } else {
      out.push({ chatId, ok: false, error: `${r.error_code ?? ''} ${r.description ?? 'send failed'}`.trim() });
      // 403 = the person blocked the bot or deleted the chat → stop trying.
      if (r.error_code === 403) await doc.ref.update({ active: false, deactivatedReason: 'blocked', updatedAt: FieldValue.serverTimestamp() });
    }
  }
  return out;
}

// ── Webhook: /start <code>, /stop ────────────────────────────────────────────
interface TgUpdate {
  message?: { chat?: { id?: number; type?: string; first_name?: string; last_name?: string; username?: string }; text?: string };
}

export async function telegramWebhook(req: Request, res: Response): Promise<void> {
  const token = botToken();
  const header = String(req.header('X-Telegram-Bot-Api-Secret-Token') || '');
  if (!token || !safeEqual(header, webhookSecret(token))) { res.status(403).end(); return; }
  res.status(200).end(); // ack fast; Telegram retries on non-2xx

  const msg = (req.body as TgUpdate | undefined)?.message;
  const chat = msg?.chat;
  if (!chat?.id || chat.type !== 'private') return;
  const chatId = String(chat.id);
  const text = String(msg?.text || '').trim();
  const reply = (t: string) => tg('sendMessage', { chat_id: chatId, text: t });

  try {
    if (text.startsWith('/start')) {
      const code = text.split(/\s+/)[1] || '';
      const { joinCode } = await getConfig();
      if (!joinCode || !code || !safeEqual(code, joinCode)) {
        await reply('This bot sends private alerts to the Red Brush team. Ask a Red Brush admin for your invite link.');
        return;
      }
      const name = [chat.first_name, chat.last_name].filter(Boolean).join(' ') || 'Telegram user';
      await db().collection('telegramChats').doc(chatId).set({
        chatId, name, username: chat.username || null, active: true,
        joinedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      await reply("You're connected to Red Brush lead alerts. You'll get a message here for every new quote request. Send /stop to turn alerts off.");
      return;
    }
    if (text === '/stop') {
      const ref = db().collection('telegramChats').doc(chatId);
      if ((await ref.get()).exists) await ref.update({ active: false, deactivatedReason: 'stopped', updatedAt: FieldValue.serverTimestamp() });
      await reply('Red Brush lead alerts are off. Open your invite link again to turn them back on.');
    }
  } catch (err) {
    console.error('telegram.webhook.error', err);
  }
}

// ── Admin callable ───────────────────────────────────────────────────────────
function assertAdmin(req: CallableRequest): void {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  if (!isAdminToken(req.auth.token as ClaimToken)) throw new HttpsError('permission-denied', 'Admin access is required.');
}

async function status() {
  const token = botToken();
  if (!token) return { configured: false };
  const me = await tg<{ username: string }>('getMe', {}, token);
  if (!me.ok) return { configured: true, tokenValid: false, error: me.description || 'getMe failed' };
  const hook = await tg<{ url: string; last_error_message?: string }>('getWebhookInfo', {}, token);
  const { joinCode } = await getConfig();
  const chats = (await db().collection('telegramChats').orderBy('joinedAt', 'desc').get()).docs.map((d) => {
    const x = d.data();
    return { chatId: d.id, name: String(x.name || ''), username: x.username ? String(x.username) : null, active: x.active === true };
  });
  const username = me.result?.username || '';
  return {
    configured: true,
    tokenValid: true,
    botUsername: username,
    connected: hook.ok && hook.result?.url === WEBHOOK_URL,
    webhookError: hook.result?.last_error_message || null,
    inviteLink: joinCode && username ? `https://t.me/${username}?start=${joinCode}` : null,
    chats,
  };
}

export const telegramAdmin = onCall({ secrets: [telegramBotToken] }, async (req) => {
  assertAdmin(req);
  const action = String((req.data as { action?: string })?.action || 'status');
  const token = botToken();
  if (action !== 'status' && !token) {
    throw new HttpsError('failed-precondition', 'TELEGRAM_BOT_TOKEN is not set. Run: firebase functions:secrets:set TELEGRAM_BOT_TOKEN, then redeploy.');
  }

  if (action === 'setup') {
    const me = await tg<{ username: string }>('getMe', {}, token);
    if (!me.ok) throw new HttpsError('failed-precondition', `Bot token rejected by Telegram: ${me.description}`);
    const hook = await tg('setWebhook', { url: WEBHOOK_URL, secret_token: webhookSecret(token), allowed_updates: ['message'], drop_pending_updates: true }, token);
    if (!hook.ok) throw new HttpsError('internal', `setWebhook failed: ${hook.description}`);
    const cfg = await getConfig();
    await db().doc('settings/telegram').set({
      botUsername: me.result?.username || '',
      joinCode: cfg.joinCode || newJoinCode(),
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
  } else if (action === 'rotateCode') {
    await db().doc('settings/telegram').set({ joinCode: newJoinCode(), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  } else if (action === 'removeChat') {
    const chatId = String((req.data as { chatId?: string })?.chatId || '');
    if (!/^-?\d+$/.test(chatId)) throw new HttpsError('invalid-argument', 'Bad chat id.');
    await db().collection('telegramChats').doc(chatId).delete();
  } else if (action === 'test') {
    const results = await notifyTelegramTeam('<b>Red Brush test alert</b>\nIf you can read this, new-lead alerts will reach you here.');
    return { ...(await status()), testResults: results };
  } else if (action !== 'status') {
    throw new HttpsError('invalid-argument', 'Unknown action.');
  }
  return status();
});

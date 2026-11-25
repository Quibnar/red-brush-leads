import {
  PROJECT_TYPE_LABELS,
  TIMELINE_LABELS,
  BUDGET_LABELS,
  label,
  type LeadInput,
} from './lead-schema';
import { escapeHtml, headerSafe, smsSafe } from './util';

/**
 * Notification builders. All user-supplied values are HTML-escaped in email
 * bodies and header-sanitized in the subject (audit H3), and truncated/cleaned
 * for SMS (C-SMS-03).
 *
 * BRAND NOTE: the accent colour below is a placeholder Red-Brush red. Once the
 * client approves one of the three style versions, set BRAND to that version's
 * exact hex (v1 #c0392b · v2 #d0453a · v3 #e2111a). Nothing else here changes.
 */
const BRAND = '#c0392b';
const INK = '#1a0a0a';

export interface LeadRecord extends LeadInput {
  id: string;
  createdAtISO: string;
}

/** Internal notification email sent to the Red Brush team. */
export function buildLeadEmail(lead: LeadRecord): { subject: string; html: string; text: string } {
  const name = `${lead.firstName} ${lead.lastName}`;
  const proj = label(PROJECT_TYPE_LABELS, lead.projectType);
  const subject = headerSafe(`New Lead: ${name} — ${proj} in ${lead.zipCode}`);

  const row = (k: string, v: string, alt = false) =>
    `<tr${alt ? ' style="background:#fdf6f6;"' : ''}><td style="padding:8px 0;font-weight:600;width:40%;color:#3a2020;">${escapeHtml(k)}</td><td style="padding:8px 0;color:${INK};">${escapeHtml(v)}</td></tr>`;

  const html = `
  <div style="font-family:sans-serif;max-width:600px;margin:0 auto;color:${INK};">
    <div style="background:${BRAND};padding:24px 32px;border-radius:8px 8px 0 0;">
      <h1 style="color:#fff;margin:0;font-size:22px;">New Homeowner Lead</h1>
      <p style="color:rgba(255,255,255,0.85);margin:6px 0 0;font-size:14px;">Submitted via redbrushpainting.com</p>
    </div>
    <div style="background:#fff;border:1px solid #f5eaea;border-top:none;padding:32px;border-radius:0 0 8px 8px;">
      <h2 style="font-size:15px;margin:0 0 16px;color:${BRAND};text-transform:uppercase;letter-spacing:0.5px;">Contact</h2>
      <table style="width:100%;border-collapse:collapse;margin-bottom:24px;">
        ${row('Name', name)}
        ${row('Phone', lead.phone, true)}
        ${row('Email', lead.email)}
        ${row('ZIP Code', lead.zipCode, true)}
      </table>
      <h2 style="font-size:15px;margin:0 0 16px;color:${BRAND};text-transform:uppercase;letter-spacing:0.5px;">Project</h2>
      <table style="width:100%;border-collapse:collapse;margin-bottom:24px;">
        ${row('Type', proj)}
        ${row('Timeline', label(TIMELINE_LABELS, lead.timeline || undefined), true)}
        ${row('Budget', label(BUDGET_LABELS, lead.budget || undefined))}
      </table>
      ${
        lead.description
          ? `<h2 style="font-size:15px;margin:0 0 12px;color:${BRAND};text-transform:uppercase;letter-spacing:0.5px;">Notes</h2>
             <div style="background:#fdf6f6;border-left:3px solid ${BRAND};padding:14px 18px;border-radius:4px;font-size:15px;line-height:1.7;color:#3a2020;">${escapeHtml(lead.description)}</div>`
          : ''
      }
      <div style="margin-top:28px;padding-top:18px;border-top:1px solid #f5eaea;font-size:13px;color:#888;">
        Lead ID ${escapeHtml(lead.id)} · ${escapeHtml(lead.createdAtISO)}
      </div>
    </div>
  </div>`;

  const text =
    `New homeowner lead\n\n` +
    `Name: ${name}\nPhone: ${lead.phone}\nEmail: ${lead.email}\nZIP: ${lead.zipCode}\n` +
    `Project: ${proj}\nTimeline: ${label(TIMELINE_LABELS, lead.timeline || undefined)}\n` +
    `Budget: ${label(BUDGET_LABELS, lead.budget || undefined)}\n` +
    (lead.description ? `Notes: ${lead.description}\n` : '') +
    `\nLead ID ${lead.id} · ${lead.createdAtISO}`;

  return { subject, html, text };
}

/** Confirmation email sent to the homeowner who submitted the request. */
export function buildConfirmationEmail(lead: LeadRecord): { subject: string; html: string; text: string } {
  const subject = headerSafe("We've got your request — Red Brush");
  const html = `
  <div style="font-family:sans-serif;max-width:600px;margin:0 auto;color:${INK};">
    <div style="background:${BRAND};padding:24px 32px;border-radius:8px 8px 0 0;">
      <h1 style="color:#fff;margin:0;font-size:22px;">Request received</h1>
    </div>
    <div style="background:#fff;border:1px solid #f5eaea;border-top:none;padding:32px;border-radius:0 0 8px 8px;font-size:15px;line-height:1.7;color:#3a2020;">
      <p>Hi ${escapeHtml(lead.firstName)},</p>
      <p>Thanks for your ${escapeHtml(label(PROJECT_TYPE_LABELS, lead.projectType))} request. Here's what happens next:</p>
      <ul style="padding-left:18px;">
        <li>We review and qualify your project — usually within the hour during business hours.</li>
        <li>Up to 3–4 vetted local painters are matched to your request.</li>
        <li>Each reaches out directly with a quote — most homeowners hear back within hours.</li>
      </ul>
      <p>There's no obligation to hire anyone, and your details are never sold. Questions? Just reply to this email.</p>
      <p style="margin-top:24px;">— The Red Brush team</p>
    </div>
  </div>`;
  const text =
    `Hi ${lead.firstName},\n\nThanks for your ${label(PROJECT_TYPE_LABELS, lead.projectType)} request. ` +
    `We'll qualify it and match up to 3–4 vetted local painters, who will reach out directly with quotes — ` +
    `usually within hours. No obligation, and your details are never sold.\n\n— The Red Brush team`;
  return { subject, html, text };
}

/**
 * Instant alert to the MATCHED painter (rapid-response v1). The speed-to-lead
 * bet: one qualified match reaching out first beats broadcasting to five pros.
 */
export function buildPainterAlert(
  lead: LeadRecord,
  painter: { name?: string; contactName?: string },
  areaLabel?: string,
): { subject: string; html: string; text: string } {
  const homeowner = `${lead.firstName} ${lead.lastName}`;
  const proj = label(PROJECT_TYPE_LABELS, lead.projectType);
  const where = areaLabel || lead.zipCode;
  const subject = headerSafe(`New match: ${proj} in ${where} — respond now`);
  const row = (k: string, v: string, alt = false) =>
    `<tr${alt ? ' style="background:#fdf6f6;"' : ''}><td style="padding:8px 0;font-weight:600;width:40%;color:#3a2020;">${escapeHtml(k)}</td><td style="padding:8px 0;color:${INK};">${escapeHtml(v)}</td></tr>`;
  const html = `
  <div style="font-family:sans-serif;max-width:600px;margin:0 auto;color:${INK};">
    <div style="background:${BRAND};padding:24px 32px;border-radius:8px 8px 0 0;">
      <h1 style="color:#fff;margin:0;font-size:22px;">You've been matched to a new lead</h1>
      <p style="color:rgba(255,255,255,0.9);margin:6px 0 0;font-size:14px;">Homeowners hire the first pro to respond — reach out right away.</p>
    </div>
    <div style="background:#fff;border:1px solid #f5eaea;border-top:none;padding:32px;border-radius:0 0 8px 8px;">
      <p style="margin:0 0 16px;">Hi ${escapeHtml(painter.contactName || painter.name || 'there')}, Red Brush matched you with this homeowner:</p>
      <table style="width:100%;border-collapse:collapse;margin-bottom:24px;">
        ${row('Homeowner', homeowner)}
        ${row('Phone', lead.phone, true)}
        ${row('Email', lead.email)}
        ${row('Project', proj, true)}
        ${row('Area', where)}
        ${row('Timeline', label(TIMELINE_LABELS, lead.timeline || undefined))}
        ${row('Budget', label(BUDGET_LABELS, lead.budget || undefined), true)}
      </table>
      ${lead.description ? `<div style="background:#fdf6f6;border-left:3px solid ${BRAND};padding:14px 18px;border-radius:4px;font-size:15px;line-height:1.7;color:#3a2020;margin-bottom:20px;">${escapeHtml(lead.description)}</div>` : ''}
      <a href="tel:${escapeHtml(lead.phone)}" style="display:inline-block;background:${BRAND};color:#fff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:8px;">Call ${escapeHtml(lead.firstName)} now</a>
      <p style="margin-top:20px;font-size:13px;color:#888;">Please respond within the hour. If you can't take this job, let Red Brush know so we can rematch. Lead ID ${escapeHtml(lead.id)}.</p>
    </div>
  </div>`;
  const text =
    `You've been matched to a new Red Brush lead — respond fast (first to reply usually wins).\n\n` +
    `Homeowner: ${homeowner}\nPhone: ${lead.phone}\nEmail: ${lead.email}\n` +
    `Project: ${proj}\nArea: ${where}\nTimeline: ${label(TIMELINE_LABELS, lead.timeline || undefined)}\n` +
    `Budget: ${label(BUDGET_LABELS, lead.budget || undefined)}\n` +
    (lead.description ? `Notes: ${lead.description}\n` : '') +
    `\nCall ${lead.firstName} at ${lead.phone}. Lead ID ${lead.id}.`;
  return { subject, html, text };
}

/**
 * Team SMS alert (admin + staff painter) with the full quote request.
 * Every user-supplied value goes through smsSafe (newlines collapsed, length
 * capped) so a homeowner can't inject extra lines or bloat the message.
 * Multi-segment by design: ~3–4 segments.
 */
export function buildLeadSms(lead: LeadRecord, adminBaseUrl: string): string {
  const name = smsSafe(`${lead.firstName} ${lead.lastName}`, 60);
  const phone = smsSafe(lead.phone, 24);
  const email = smsSafe(lead.email, 80);
  const zip = smsSafe(lead.zipCode, 10);
  const proj = label(PROJECT_TYPE_LABELS, lead.projectType);
  const timeline = label(TIMELINE_LABELS, lead.timeline || undefined);
  const budget = label(BUDGET_LABELS, lead.budget || undefined);
  const notes = lead.description ? smsSafe(lead.description, 200) : '';
  const link = `${adminBaseUrl.replace(/\/+$/, '')}/admin/leads/${lead.id}`;
  return [
    'Red Brush alert: New quote request',
    `${name} · ${phone}`,
    `${email} · ZIP ${zip}`,
    `${proj} · ${timeline} · ${budget}`,
    ...(notes ? [`Notes: ${notes}`] : []),
    link,
    'Reply STOP to opt out',
  ].join('\n');
}

/**
 * Homeowner confirmation text. Sent ONLY when the homeowner ticked the
 * optional SMS opt-in (smsConsent === true). Must carry the brand name and
 * opt-out language (A2P 10DLC).
 */
export function buildHomeownerSms(lead: LeadRecord): string {
  const first = smsSafe(lead.firstName, 30);
  return `Red Brush: Thanks, ${first}! We got your painting quote request and are matching you with local painters now. `
    + 'Expect a call or text shortly. Msg frequency varies. Msg & data rates may apply. Reply HELP for help, STOP to opt out.';
}


/**
 * Team Telegram alert for a new quote request (HTML parse mode). Goes only to
 * Red Brush team chats that joined via the private invite link, so it carries
 * the same details as the team email. Every user value is HTML-escaped.
 */
export function buildLeadTelegram(lead: LeadRecord, adminBaseUrl: string): { html: string; url: string } {
  const e = (v: unknown, max: number) => escapeHtml(smsSafe(v, max));
  const proj = label(PROJECT_TYPE_LABELS, lead.projectType);
  const timeline = label(TIMELINE_LABELS, lead.timeline || undefined);
  const budget = label(BUDGET_LABELS, lead.budget || undefined);
  const lines = [
    `<b>New quote request: ${escapeHtml(proj)}</b>`,
    `${e(`${lead.firstName} ${lead.lastName}`, 60)} · ${e(lead.phone, 24)}`,
    ...(lead.email ? [e(lead.email, 80)] : []),
    `ZIP ${e(lead.zipCode, 10)} · ${escapeHtml(timeline)} · ${escapeHtml(budget)}`,
    ...(lead.description ? [`Notes: ${e(lead.description, 300)}`] : []),
  ];
  return {
    html: lines.join('\n'),
    url: `${adminBaseUrl.replace(/\/+$/, '')}/admin/leads/${lead.id}`,
  };
}

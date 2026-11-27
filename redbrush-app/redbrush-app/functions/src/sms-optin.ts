/**
 * Staff SMS alert opt-in (public form on /legal/sms-alerts): the exact consent
 * and confirmation wording. Shared by the /api/sms-optin handler; keep it in
 * step with the page (src/components/rb/SmsOptInForm.tsx) and the registered
 * A2P 10DLC campaign.
 */

export const SMS_OPTIN_CONSENT_TEXT =
  'By checking this box and submitting, I agree to receive recurring automated text message alerts from Red Brush ' +
  'about new quote requests at the mobile number provided. Msg frequency varies. Msg & data rates may apply. ' +
  'Reply HELP for help, STOP to opt out. Consent is not a condition of any purchase or employment.';

export const SMS_OPTIN_CONFIRMATION =
  "Red Brush staff alerts: You're subscribed to new quote request alerts. Msg frequency varies. " +
  'Msg & data rates may apply. Reply HELP for help, STOP to opt out.';

/** One confirmation text per number in this window, however often it's submitted. */
export const OPTIN_CONFIRM_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

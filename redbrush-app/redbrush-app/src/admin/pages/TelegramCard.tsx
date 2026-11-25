import { useCallback, useEffect, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { Copy, Link2, Loader2, RefreshCw, Send, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { functions } from '../firebase';
import { Button } from '@/components/ui/button';

interface Chat { chatId: string; name: string; username: string | null; active: boolean }
interface Status {
  configured: boolean;
  tokenValid?: boolean;
  error?: string;
  botUsername?: string;
  connected?: boolean;
  webhookError?: string | null;
  inviteLink?: string | null;
  chats?: Chat[];
  testResults?: { chatId: string; ok: boolean; error?: string }[];
}

const call = httpsCallable<{ action: string; chatId?: string }, Status>(functions, 'telegramAdmin');

/** Admin → Settings: Telegram bot that pushes every new lead to the team's phones. */
export function TelegramCard() {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const run = useCallback(async (action: string, extra: { chatId?: string } = {}, ok?: string) => {
    setBusy(action);
    try {
      const res = await call({ action, ...extra });
      setStatus(res.data);
      if (action === 'test') {
        const r = res.data.testResults || [];
        if (!r.length) toast.error('Nobody is connected yet — share the invite link first.');
        else if (r.every((x) => x.ok)) toast.success(`Test alert sent to ${r.length} ${r.length === 1 ? 'person' : 'people'}.`);
        else toast.error(`Some test alerts failed: ${r.filter((x) => !x.ok).map((x) => x.error).join('; ')}`);
      } else if (ok) toast.success(ok);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Telegram request failed.');
    } finally {
      setBusy(null);
    }
  }, []);

  useEffect(() => { void run('status'); }, [run]);

  const header = (
    <div>
      <h2 className="text-lg font-semibold text-foreground">Telegram lead alerts</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Free, instant phone notifications for every new quote request (website and Facebook/Instagram leads).
        Only people who open the private invite link below receive them.
      </p>
    </div>
  );

  if (!status) {
    return <div className="space-y-4">{header}<Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>;
  }

  if (!status.configured || status.tokenValid === false) {
    return (
      <div className="space-y-4">
        {header}
        <section className="rounded-lg border bg-background p-6 text-sm">
          {status.tokenValid === false && <p className="mb-3 text-red-600">Telegram rejected the bot token: {status.error}</p>}
          <p className="font-semibold">One-time setup</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
            <li>In Telegram, message <b>@BotFather</b>, send <code>/newbot</code>, and follow the prompts. Copy the token it gives you.</li>
            <li>On your computer, run <code>firebase functions:secrets:set TELEGRAM_BOT_TOKEN</code> and paste the token.</li>
            <li>Redeploy the functions, then come back here and press <b>Connect bot</b>.</li>
          </ol>
        </section>
      </div>
    );
  }

  const chats = status.chats || [];
  return (
    <div className="space-y-4">
      {header}
      <section className="space-y-5 rounded-lg border bg-background p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm">
            <span className="font-semibold">Bot:</span> @{status.botUsername}{' '}
            {status.connected
              ? <span className="ml-2 rounded bg-green-100 px-2 py-0.5 text-xs text-green-800">Connected</span>
              : <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800">Not connected</span>}
            {status.webhookError && <p className="mt-1 text-xs text-red-600">Last delivery error: {status.webhookError}</p>}
          </div>
          <Button variant={status.connected ? 'outline' : 'default'} disabled={!!busy}
            onClick={() => void run('setup', {}, 'Bot connected')}>
            {busy === 'setup' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />}
            {status.connected ? 'Reconnect bot' : 'Connect bot'}
          </Button>
        </div>

        {status.inviteLink && (
          <div>
            <h3 className="text-sm font-semibold text-foreground">Team invite link</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Send this to each team member. They open it on their phone (Telegram installed) and tap <b>Start</b>.
              Keep it private — anyone with the link can join. Rotate it to stop new joins through the old link.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <code className="flex-1 truncate rounded-md border bg-muted/30 px-3 py-2 text-xs">{status.inviteLink}</code>
              <Button variant="outline" onClick={() => { void navigator.clipboard.writeText(status.inviteLink || ''); toast.success('Invite link copied'); }}>
                <Copy className="h-4 w-4" /> Copy
              </Button>
              <Button variant="outline" disabled={!!busy} onClick={() => void run('rotateCode', {}, 'New invite link created')}>
                {busy === 'rotateCode' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Rotate
              </Button>
            </div>
          </div>
        )}

        <div>
          <h3 className="text-sm font-semibold text-foreground">Receiving alerts</h3>
          <ul className="mt-2 space-y-2">
            {chats.length === 0 && <li className="text-sm text-muted-foreground">Nobody yet.</li>}
            {chats.map((c) => (
              <li key={c.chatId} className="flex items-center justify-between rounded-md border bg-muted/30 px-3 py-1.5 text-sm">
                <span>
                  {c.name}{c.username ? <span className="text-muted-foreground"> @{c.username}</span> : null}
                  {!c.active && <span className="ml-2 text-xs text-muted-foreground">(alerts off)</span>}
                </span>
                <button type="button" className="text-muted-foreground hover:text-red-600" aria-label={`Remove ${c.name}`}
                  disabled={!!busy} onClick={() => void run('removeChat', { chatId: c.chatId }, 'Removed')}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        </div>

        <Button variant="outline" disabled={!!busy || !status.connected} onClick={() => void run('test')}>
          {busy === 'test' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send test alert
        </Button>
      </section>
    </div>
  );
}

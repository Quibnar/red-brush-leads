import { useEffect, useState } from 'react';
import { Loader2, Plus, X, Save } from 'lucide-react';
import { toast } from 'sonner';
import { useSettings, saveSettings, type NotifySettings } from '../data';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { PhoneSettingsCard } from './PhoneSettingsCard';
import { TelegramCard } from './TelegramCard';

function ListEditor({
  label,
  hint,
  placeholder,
  values,
  onChange,
  type = 'text',
}: {
  label: string;
  hint: string;
  placeholder: string;
  values: string[];
  onChange: (next: string[]) => void;
  type?: string;
}) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const v = draft.trim();
    if (!v || values.includes(v)) {
      setDraft('');
      return;
    }
    onChange([...values, v]);
    setDraft('');
  };
  return (
    <div>
      <h3 className="text-sm font-semibold text-foreground">{label}</h3>
      <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
      <ul className="mt-3 space-y-2">
        {values.map((v) => (
          <li
            key={v}
            className="flex items-center justify-between rounded-md border bg-muted/30 px-3 py-1.5 text-sm"
          >
            <span className="text-foreground">{v}</span>
            <button
              type="button"
              onClick={() => onChange(values.filter((x) => x !== v))}
              className="text-muted-foreground hover:text-red-600"
              aria-label={`Remove ${v}`}
            >
              <X className="h-4 w-4" />
            </button>
          </li>
        ))}
        {values.length === 0 && (
          <li className="text-sm text-muted-foreground">None configured.</li>
        )}
      </ul>
      <div className="mt-2 flex gap-2">
        <Input
          type={type}
          value={draft}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
        />
        <Button type="button" variant="outline" onClick={add} disabled={!draft.trim()}>
          <Plus className="h-4 w-4" /> Add
        </Button>
      </div>
    </div>
  );
}

export function SettingsPage() {
  const { settings, loading, error } = useSettings();
  const [draft, setDraft] = useState<NotifySettings | null>(null);
  const [saving, setSaving] = useState(false);

  // Seed the editable draft once settings first load.
  useEffect(() => {
    if (settings && !draft) setDraft(settings);
  }, [settings, draft]);

  if (loading || !draft) {
    return (
      <div className="grid place-items-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        Could not load settings: {error}
      </div>
    );
  }

  const dirty = JSON.stringify(draft) !== JSON.stringify(settings);

  async function onSave() {
    if (!draft) return;
    setSaving(true);
    try {
      await saveSettings(draft);
      toast.success('Settings saved');
    } catch {
      toast.error('Could not save settings.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Notification settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Controls who is alerted when a new lead comes in. Changes take effect on the next
          submitted lead.
        </p>
      </div>

      <section className="space-y-6 rounded-lg border bg-background p-6">
        <ListEditor
          label="Team notification emails"
          hint="Every address here receives an email for each new lead."
          placeholder="team@redbrushpainting.com"
          type="email"
          values={draft.emailTo}
          onChange={(emailTo) => setDraft({ ...draft, emailTo })}
        />

        <ListEditor
          label="SMS alert numbers"
          hint="Text alerts for each new lead. On hold until a texting registration is approved. Use E.164 format, e.g. +19165550100."
          placeholder="+19165550100"
          type="tel"
          values={draft.smsTo}
          onChange={(smsTo) => setDraft({ ...draft, smsTo })}
        />

        <div className="flex items-center justify-between rounded-md border p-3">
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              Send homeowner confirmation email
            </h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Emails the homeowner a “we got your request” confirmation after they submit.
            </p>
          </div>
          <Switch
            checked={draft.sendHomeownerConfirmation}
            onCheckedChange={(sendHomeownerConfirmation) =>
              setDraft({ ...draft, sendHomeownerConfirmation })
            }
          />
        </div>
      </section>

      <div className="flex items-center gap-3">
        <Button onClick={() => void onSave()} disabled={!dirty || saving}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Save changes
        </Button>
        {dirty && <span className="text-sm text-muted-foreground">Unsaved changes</span>}
      </div>

      <div className="border-t pt-6">
        <TelegramCard />
      </div>

      <div className="border-t pt-6">
        <PhoneSettingsCard />
      </div>
    </div>
  );
}

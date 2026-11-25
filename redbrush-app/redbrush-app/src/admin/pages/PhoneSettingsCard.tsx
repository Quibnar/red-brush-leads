import { useEffect, useState } from 'react';
import { Loader2, Save } from 'lucide-react';
import { toast } from 'sonner';
import { loadPhoneSettings, savePhoneSettings, type PhoneSettings } from '../data';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

/** Normalize a US number to E.164 (+1XXXXXXXXXX); '' if blank, null if invalid. */
function toE164(raw: string): string | null {
  const s = raw.trim();
  if (!s) return '';
  const digits = s.replace(/\D/g, '');
  if (digits.length === 10) return '+1' + digits;
  if (digits.length === 11 && digits.startsWith('1')) return '+' + digits;
  return null;
}

const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 || h === 24 ? 'AM' : 'PM'}`;

export function PhoneSettingsCard() {
  const [saved, setSaved] = useState<PhoneSettings | null>(null);
  const [draft, setDraft] = useState<PhoneSettings | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    loadPhoneSettings()
      .then((s) => { setSaved(s); setDraft(s); })
      .catch(() => toast.error('Could not load phone settings.'));
  }, []);

  if (!draft || !saved) {
    return <div className="grid place-items-center py-10"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>;
  }

  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);

  async function onSave() {
    if (!draft) return;
    const rep = toE164(draft.repNumber);
    if (rep === null) { toast.error('Enter a valid 10-digit US phone number.'); return; }
    if (draft.openHour >= draft.closeHour) { toast.error('Closing time must be after opening time.'); return; }
    const next = { ...draft, repNumber: rep };
    setSaving(true);
    try {
      await savePhoneSettings(next);
      setSaved(next); setDraft(next);
      toast.success('Phone settings saved');
    } catch {
      toast.error('Could not save phone settings.');
    } finally {
      setSaving(false);
    }
  }

  const hours = Array.from({ length: 25 }, (_, h) => h);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-foreground">Phone line — (839) 888-2388</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Callers who press 1 to book an estimate are forwarded to this number during business hours.
          No answer, after hours, or no number set → they leave a voicemail, which is emailed to the team.
        </p>
      </div>
      <section className="space-y-4 rounded-lg border bg-background p-6">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Forward estimate calls to</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">US mobile or office number. Leave blank to send every call to voicemail.</p>
          <Input className="mt-2" type="tel" placeholder="(916) 555-0100" value={draft.repNumber}
            onChange={(e) => setDraft({ ...draft, repNumber: e.target.value })} />
        </div>
        <div className="flex flex-wrap gap-4">
          <label className="text-sm">
            <span className="block font-semibold text-foreground">Opens (Pacific)</span>
            <select className="mt-1 rounded-md border bg-background px-2 py-1.5" value={draft.openHour}
              onChange={(e) => setDraft({ ...draft, openHour: Number(e.target.value) })}>
              {hours.slice(0, 24).map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
            </select>
          </label>
          <label className="text-sm">
            <span className="block font-semibold text-foreground">Closes (Pacific)</span>
            <select className="mt-1 rounded-md border bg-background px-2 py-1.5" value={draft.closeHour}
              onChange={(e) => setDraft({ ...draft, closeHour: Number(e.target.value) })}>
              {hours.slice(1).map((h) => <option key={h} value={h}>{h === 24 ? 'Midnight' : hourLabel(h)}</option>)}
            </select>
          </label>
        </div>
      </section>
      <div className="flex items-center gap-3">
        <Button onClick={() => void onSave()} disabled={!dirty || saving}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Save phone settings
        </Button>
        {dirty && <span className="text-sm text-muted-foreground">Unsaved changes</span>}
      </div>
    </div>
  );
}

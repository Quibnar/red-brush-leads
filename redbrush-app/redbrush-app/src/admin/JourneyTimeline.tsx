import {
  type LucideIcon,
  Play,
  Eye,
  MousePointerClick,
  AlertTriangle,
  MoveVertical,
  PencilLine,
  LogOut,
  CheckCircle2,
  Circle,
} from 'lucide-react';
import { describeEvent, formatDuration, type SessionEvent } from './journeys';

interface Meta {
  Icon: LucideIcon;
  cls: string;
}

/** Icon + color per event type (color also encodes severity: red = friction). */
function metaFor(type: string): Meta {
  switch (type) {
    case 'session_start':
      return { Icon: Play, cls: 'border-slate-200 bg-slate-50 text-slate-600' };
    case 'page_view':
      return { Icon: Eye, cls: 'border-blue-200 bg-blue-50 text-blue-700' };
    case 'click':
      return { Icon: MousePointerClick, cls: 'border-slate-200 bg-slate-50 text-slate-600' };
    case 'rage_click':
      return { Icon: AlertTriangle, cls: 'border-red-200 bg-red-50 text-red-700' };
    case 'scroll':
      return { Icon: MoveVertical, cls: 'border-slate-200 bg-slate-50 text-slate-500' };
    case 'form_start':
      return { Icon: PencilLine, cls: 'border-violet-200 bg-violet-50 text-violet-700' };
    case 'form_field':
      return { Icon: PencilLine, cls: 'border-slate-200 bg-slate-50 text-slate-600' };
    case 'form_abandon':
      return { Icon: LogOut, cls: 'border-amber-200 bg-amber-50 text-amber-700' };
    case 'form_submit':
      return { Icon: CheckCircle2, cls: 'border-green-200 bg-green-50 text-green-700' };
    case 'form_error':
      return { Icon: AlertTriangle, cls: 'border-red-200 bg-red-50 text-red-700' };
    default:
      return { Icon: Circle, cls: 'border-slate-200 bg-slate-50 text-slate-500' };
  }
}

/**
 * Renders a session's events as a vertical timeline. Shared by the Journey
 * detail page and the compact panel on a Lead. Events are assumed pre-sorted
 * by capture order (seq asc).
 */
export function JourneyTimeline({ events }: { events: SessionEvent[] }) {
  if (events.length === 0) {
    return <p className="text-sm text-muted-foreground">No events recorded for this session.</p>;
  }
  const firstTs = events[0]?.ts ?? 0;

  return (
    <ol className="relative">
      {events.map((e, i) => {
        const { Icon, cls } = metaFor(e.type);
        const t = new Date(e.ts);
        const offset = e.ts - firstTs;
        const isLast = i === events.length - 1;
        return (
          <li key={e.id} className="flex gap-3">
            <div className="flex flex-col items-center">
              <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full border ${cls}`}>
                <Icon className="h-3.5 w-3.5" />
              </span>
              {!isLast && <span className="my-1 w-px flex-1 bg-border" />}
            </div>
            <div className={`pt-1 ${isLast ? '' : 'pb-4'}`}>
              <div className="text-sm text-foreground">{describeEvent(e)}</div>
              <div className="text-xs text-muted-foreground">
                {isNaN(t.getTime()) ? '' : t.toLocaleTimeString()}
                {offset > 0 ? ` · +${formatDuration(offset)}` : ''}
                {e.path ? ` · ${e.path}` : ''}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

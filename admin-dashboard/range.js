// range.js — the page-level filters for the analytics page: date range, and
// whether crawler traffic is counted.
//
// ONE row of controls scopes every tile, chart and table on the page, so the
// numbers always agree with each other. Charts subscribe with onRangeChange()
// (fired for either control) and re-render against the same slice.

export const RANGES = [
  { key: '7d',  label: 'Last 7 days',  days: 7 },
  { key: '30d', label: 'Last 30 days', days: 30 },
  { key: '90d', label: 'Last 90 days', days: 90 },
  { key: 'all', label: 'All time',     days: null },
];

// Visitor classes are shown/hidden independently — the spectrum the beacon now
// captures (see classifyVisitor in functions/src/bots.ts). "Humans" covers the
// engaged + passive-unknown classes, "Agents" is browser automation, "Crawlers"
// is a known bot user-agent.
const CLASS_FILTERS = [
  { key: 'human',   label: 'Humans' },
  { key: 'agent',   label: 'Agents' },
  { key: 'crawler', label: 'Crawlers' },
];

let current = '30d';
// Default to humans only: two thirds of recorded sessions are crawlers (mostly
// AdsBot-Google), and every funnel figure is meaningless with them in. The other
// classes are a click away.
let classes = new Set(['human']);
const subs = new Set();

export function rangeKey() { return current; }

/** Start of the selected window, or null for all time. */
export function rangeStart() {
  const r = RANGES.find((x) => x.key === current);
  return r && r.days ? new Date(Date.now() - r.days * 864e5) : null;
}

export function rangeLabel() {
  const r = RANGES.find((x) => x.key === current);
  return r ? r.label.toLowerCase() : '';
}

/** Which visitor classes are currently shown. */
export function visibleClasses() { return [...classes]; }
export function classVisible(cat) { return classes.has(cat); }

// Derived for the server-counted tiles, which query on isBot and so can only
// split human-vs-not: any non-human class being shown means "include bots" for
// those totals. The client-side charts filter by exact class regardless.
export function includeBots() { return classes.has('agent') || classes.has('crawler'); }
export function trafficLabel() {
  if (classes.size === 3) return 'all visitor types';
  const names = { human: 'humans', agent: 'agents', crawler: 'crawlers' };
  return [...classes].map((c) => names[c]).join(' + ') || 'nothing';
}

/** Fires on ANY filter change — range or traffic. */
export function onRangeChange(fn) {
  subs.add(fn);
  return () => subs.delete(fn);
}

function notify() {
  subs.forEach((fn) => { try { fn(); } catch (_) { /* one bad subscriber must not stop the rest */ } });
}

function segmented(host, items, getActive, setActive) {
  const draw = () => {
    host.innerHTML = '';
    items.forEach((it) => {
      const b = document.createElement('button');
      b.type = 'button';
      const on = it.key === getActive();
      b.className = 'sg-btn' + (on ? ' active' : '');
      b.textContent = it.label;
      b.setAttribute('aria-pressed', String(on));
      b.addEventListener('click', () => {
        if (it.key === getActive()) return;
        setActive(it.key);
        draw();
        notify();
      });
      host.appendChild(b);
    });
  };
  draw();
}

export function mountRangePicker(hostId) {
  const host = document.getElementById(hostId);
  if (host) segmented(host, RANGES, () => current, (k) => { current = k; });
}

// Multi-select variant of segmented(): each item toggles independently, and at
// least one class must stay on (an all-off dashboard would just read empty).
function multiToggle(host, items, isOn, toggle) {
  const draw = () => {
    host.innerHTML = '';
    items.forEach((it) => {
      const b = document.createElement('button');
      b.type = 'button';
      const on = isOn(it.key);
      b.className = 'sg-btn' + (on ? ' active' : '');
      b.textContent = it.label;
      b.setAttribute('aria-pressed', String(on));
      b.addEventListener('click', () => { toggle(it.key); draw(); notify(); });
      host.appendChild(b);
    });
  };
  draw();
}

export function mountBotToggle(hostId) {
  const host = document.getElementById(hostId);
  if (!host) return;
  multiToggle(host, CLASS_FILTERS, (k) => classes.has(k), (k) => {
    if (classes.has(k)) { if (classes.size > 1) classes.delete(k); } // keep ≥1 on
    else classes.add(k);
  });
}

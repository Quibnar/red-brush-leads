// timeline.js — the "Demand over time" card on the analytics page.
//
// Three views over the same two series, switched by the toggle on the card:
//
//   combo       Visits and leads as columns in TWO STACKED PANELS sharing one
//               date axis. Deliberately not a dual-axis chart: the two measures
//               differ by two orders of magnitude, and putting them on one
//               y-scale invites a spurious "they move together" reading. Two
//               panels, one x-axis, one crosshair, one tooltip.
//   cumulative  Running totals as step lines. At founding-stage volume a line
//               that only climbs reads as progress where daily columns read as
//               a field of zeros — and the campaign going live should show up
//               here as a visible inflection.
//   heatmap     Visits by weekday × hour of day, single-hue sequential. The most
//               actionable view we can draw today: it says when Google Ads
//               should bid up and when someone needs to be ready to call back.
//   navigation  How far visitors travel through the site, in TWO PANELS on one
//               date axis: the average pages viewed per visit (line), and the
//               depth mix — share of visits that saw 1 page, 2–3, or 4+ (100%
//               stacked columns). The mix shows whether a rising average is
//               broad-based or a few very long visits. Every page view counts,
//               repeats included (the per-session pageCount from /api/events).
//
// Colour: visits #2f6fd6, leads #b3261e (brand red). Validated as a categorical
// pair against the #ffffff card surface — worst-case CVD separation ΔE 27.5
// (deutan), 31.3 (tritan), 32.1 normal vision; both clear 3:1 on the surface.
// The heatmap ramp is ONE hue, monotonically darkening (OKLab L 0.977 → 0.501),
// never a rainbow. Series colour lives on the marks only; all text uses the
// dashboard's ink tokens.
//
// Every value the hover tooltip shows is also reachable in the "Show the numbers"
// table under each chart, so nothing is gated behind a pointer.

const C_VISITS = '#2f6fd6';
const C_LEADS = '#b3261e';
const RAMP = ['#faf7f2', '#f8ddd6', '#f0b7ab', '#e28a7b', '#cd5c4c', '#b3261e'];
// Depth mix: an ORDINAL ramp — one hue (blue), lightness strictly increasing
// with depth, the light end still 2.06:1 on the surface. Validated with the
// dataviz palette checker (--ordinal, light): monotone L, visible step gaps,
// hue spread 3°. Shallow visits read light, deep visits read dark.
const DEPTH = [
  { key: 'one', label: '1 page', color: '#86b6ef' },
  { key: 'few', label: '2–3 pages', color: '#2a78d6' },
  { key: 'deep', label: '4+ pages', color: '#104281' },
];
const GRID = '#e8e0d6';
const MUTED = '#8a8078';
const SURFACE = '#ffffff';

const VIEWS = [
  { key: 'combo', label: 'Visits & leads', sub: 'Visits and new leads per {grain}, on one shared timeline' },
  { key: 'cumulative', label: 'Cumulative', sub: 'Running totals — every visit and lead counted to date' },
  { key: 'heatmap', label: 'When they visit', sub: 'Visits by day of the week and hour of the day (your local time)' },
  { key: 'navigation', label: 'Navigation', sub: 'Pages viewed per visit, and how deep visits went, per {grain}' },
];
const GRAINS = [
  { key: 'day', label: 'Day' },
  { key: 'week', label: 'Week' },
  { key: 'month', label: 'Month' },
];
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

let VIEW = 'combo';
let GRAIN = 'day';
let DATA = { visits: [], leads: [], navigation: [] };   // visits/leads: Date[]; navigation: {t: Date, pages: number}[]
let ctx = { rangeStart: () => null, rangeLabel: () => '' };

// ── date helpers ─────────────────────────────────────────────────────────────
function startOfDay(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
function startOfWeek(d) { const x = startOfDay(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }
function startOfMonth(d) { const x = startOfDay(d); x.setDate(1); return x; }

function bucketStart(d, grain) {
  if (grain === 'month') return startOfMonth(d);
  if (grain === 'week') return startOfWeek(d);
  return startOfDay(d);
}
function stepBucket(d, grain) {
  const x = new Date(d);
  if (grain === 'month') x.setMonth(x.getMonth() + 1);
  else if (grain === 'week') x.setDate(x.getDate() + 7);
  else x.setDate(x.getDate() + 1);
  return x;
}
function bucketLabel(d, grain) {
  if (grain === 'month') return d.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
  const s = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return grain === 'week' ? 'Week of ' + s : s;
}

/** Inclusive list of buckets covering the selected range (or all the data). */
function buildBuckets() {
  const all = DATA.visits.concat(DATA.leads);
  const since = ctx.rangeStart();
  let from;
  if (since) from = bucketStart(since, GRAIN);
  else if (all.length) from = bucketStart(new Date(Math.min.apply(null, all.map((d) => d.getTime()))), GRAIN);
  else from = bucketStart(new Date(), GRAIN);

  const to = bucketStart(new Date(), GRAIN);
  const out = [];
  let cur = from;
  // Hard stop so one corrupt timestamp can never spin this loop.
  while (cur <= to && out.length < 800) {
    out.push({ start: cur, key: cur.getTime(), label: bucketLabel(cur, GRAIN), visits: 0, leads: 0 });
    cur = stepBucket(cur, GRAIN);
  }
  const idx = new Map(out.map((b, i) => [b.key, i]));
  const place = (dates, field) => dates.forEach((d) => {
    const i = idx.get(bucketStart(d, GRAIN).getTime());
    if (i != null) out[i][field]++;
  });
  place(DATA.visits, 'visits');
  place(DATA.leads, 'leads');
  return out;
}

function inRange(d) {
  const since = ctx.rangeStart();
  return !since || d >= since;
}

// ── small numeric helpers ────────────────────────────────────────────────────
function niceMax(v) {
  if (v <= 1) return 1;
  if (v <= 2) return 2;
  if (v <= 5) return 5;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (v <= m * p) return m * p;
  return 10 * p;
}
/** An average count: one decimal below 10 ("0.4", "3.7"), whole numbers above. */
function fmtRate(v) {
  if (v == null || !isFinite(v)) return '—';
  return v >= 10 ? Math.round(v).toLocaleString() : (Math.round(v * 10) / 10).toFixed(1);
}
function esc(s) { const d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; }

/** Column with a 4px rounded cap and a square foot on the baseline. */
function barPath(x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h));
  return 'M' + x + ' ' + (y + h) + 'L' + x + ' ' + (y + rr) +
    'Q' + x + ' ' + y + ' ' + (x + rr) + ' ' + y +
    'L' + (x + w - rr) + ' ' + y +
    'Q' + (x + w) + ' ' + y + ' ' + (x + w) + ' ' + (y + rr) +
    'L' + (x + w) + ' ' + (y + h) + 'Z';
}

// ── panel renderers ──────────────────────────────────────────────────────────
const VB_W = 1000;
const GUTTER = 38;
const PAD_R = 10;

/**
 * One measure, one y-scale, one panel. `mode` is 'bars' | 'line' | 'step'.
 * Returns an SVG fragment; the caller stacks panels on a shared x-axis.
 */
function panelSvg(o) {
  const buckets = o.buckets, field = o.field, color = o.color, max = o.max;
  const capUnits = o.capUnits || 24;
  const plotW = VB_W - GUTTER - PAD_R;
  const band = plotW / Math.max(1, buckets.length);
  const top = o.y0;
  const base = o.y0 + o.h;
  const yOf = (v) => base - (max ? (v / max) * o.h : 0);

  let s = '';
  // Recessive frame: hairline, solid, one step off the surface.
  s += '<line x1="' + GUTTER + '" y1="' + base + '" x2="' + (VB_W - PAD_R) + '" y2="' + base + '" stroke="' + GRID + '" stroke-width="1"/>';
  s += '<line x1="' + GUTTER + '" y1="' + top + '" x2="' + (VB_W - PAD_R) + '" y2="' + top + '" stroke="' + GRID + '" stroke-width="1"/>';
  s += '<text x="' + (GUTTER - 6) + '" y="' + (base + 4) + '" text-anchor="end" font-size="11" fill="' + MUTED + '">0</text>';
  s += '<text x="' + (GUTTER - 6) + '" y="' + (top + 4) + '" text-anchor="end" font-size="11" fill="' + MUTED + '">' + max.toLocaleString() + '</text>';

  if (o.ref != null && max) {
    // Period average for the range: a quiet dashed reference line. Its value is
    // labelled in the panel header (never on the plot, where it would sit on
    // top of the bars), and named "Range average" in the legend.
    const yr = yOf(o.ref);
    s += '<line x1="' + GUTTER + '" y1="' + yr + '" x2="' + (VB_W - PAD_R) + '" y2="' + yr + '" stroke="' + MUTED + '" stroke-width="1" stroke-dasharray="4 4" opacity="0.8"/>';
  }

  if (o.mode === 'bars') {
    // 2px of surface between neighbours; cap the mark at 24px so wide bands
    // keep their air instead of turning into blocks.
    const w = Math.max(1.5, Math.min(capUnits, band - 2));
    buckets.forEach((b, i) => {
      const v = b[field];
      if (!v) return;
      const x = GUTTER + i * band + (band - w) / 2;
      const y = yOf(v);
      s += '<path d="' + barPath(x, y, w, base - y, 4) + '" fill="' + color + '"/>';
    });
  } else {
    const pts = buckets.map((b, i) => [GUTTER + i * band + band / 2, yOf(b[field])]);
    if (pts.length) {
      let d;
      if (o.mode === 'step') {
        d = 'M' + pts[0][0] + ' ' + pts[0][1];
        for (let i = 1; i < pts.length; i++) d += 'H' + pts[i][0] + 'V' + pts[i][1];
      } else {
        d = 'M' + pts.map((p) => p[0] + ' ' + p[1]).join('L');
      }
      // Area wash at ~10% — never a saturated block.
      s += '<path d="' + d + 'V' + base + 'H' + pts[0][0] + 'Z" fill="' + color + '" fill-opacity="0.1"/>';
      s += '<path d="' + d + '" fill="none" stroke="' + color + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
      const last = pts[pts.length - 1];
      // End marker: ≥8px across, ringed in the surface colour so it stays legible.
      s += '<circle cx="' + last[0] + '" cy="' + last[1] + '" r="4.5" fill="' + color + '" stroke="' + SURFACE + '" stroke-width="2"/>';
      if (o.endLabel != null) {
        const flip = last[1] < top + 16;
        s += '<text x="' + (last[0] - 8) + '" y="' + (last[1] + (flip ? 16 : -9)) +
          '" text-anchor="end" font-size="12" font-weight="700" fill="#262220">' + esc(o.endLabel) + '</text>';
      }
    }
  }
  return s;
}

function xAxisSvg(buckets, y) {
  if (!buckets.length) return '';
  const plotW = VB_W - GUTTER - PAD_R;
  const band = plotW / buckets.length;
  // Aim for ~8 ticks; never label every column.
  const every = Math.max(1, Math.ceil(buckets.length / 8));
  let s = '';
  buckets.forEach((b, i) => {
    const isLast = i === buckets.length - 1;
    // The last bucket is always labelled; drop a scheduled tick that would
    // crowd it rather than letting the two labels overlap.
    if (!isLast && (i % every !== 0 || buckets.length - 1 - i < every * 0.75)) return;
    const x = GUTTER + i * band + band / 2;
    const anchor = i === 0 ? 'start' : (i === buckets.length - 1 ? 'end' : 'middle');
    const opts = GRAIN === 'month' ? { month: 'short', year: '2-digit' } : { month: 'short', day: 'numeric' };
    s += '<text x="' + x + '" y="' + y + '" text-anchor="' + anchor + '" font-size="11" fill="' + MUTED + '">' +
      esc(b.start.toLocaleDateString(undefined, opts)) + '</text>';
  });
  return s;
}

function legendHtml(items) {
  return '<div class="tl-legend">' + items.map((it) =>
    '<span class="tl-key">' + (it.dashed
      ? '<span class="tl-dash" aria-hidden="true"></span>'
      : '<span class="tl-swatch" style="background:' + it.color + '"></span>') + esc(it.label) + '</span>'
  ).join('') + '</div>';
}

// ── views ────────────────────────────────────────────────────────────────────
function renderSeriesView(host, cumulative) {
  const buckets = buildBuckets();
  if (!buckets.length) { host.innerHTML = '<div class="an-empty">No data in this range.</div>'; return; }

  // Range averages per period (per day / week / month): everything in the range
  // divided by how many periods the range actually spans. Quiet periods count;
  // a period the range only partly covers (the first week/month it clips, and
  // the one still in progress) counts for the fraction covered, so a range that
  // starts on a Sunday is not averaged as if it held a whole extra week.
  // Computed from the raw counts, so Cumulative shows the same figures.
  const sumV = buckets.reduce((a, b) => a + b.visits, 0);
  const sumL = buckets.reduce((a, b) => a + b.leads, 0);
  const nowMs = Date.now();
  const since = ctx.rangeStart();
  const firstData = DATA.visits.concat(DATA.leads).reduce((m, d) => Math.min(m, d.getTime()), Infinity);
  const startMs = since ? since.getTime() : Math.min(firstData, buckets[0].start.getTime());
  let nB = 0;
  buckets.forEach((bk) => {
    const s0 = bk.start.getTime(), s1 = stepBucket(bk.start, GRAIN).getTime();
    const covered = Math.min(s1, nowMs) - Math.max(s0, startMs);
    if (covered > 0) nB += covered / (s1 - s0);
  });
  if (!(nB > 0)) nB = 1;
  const spanDays = Math.max(0, nowMs - startMs) / 864e5;
  const avgV = sumV / nB;
  const avgL = sumL / nB;

  let rows = buckets;
  if (cumulative) {
    let cv = 0, cl = 0;
    rows = buckets.map((b) => {
      cv += b.visits; cl += b.leads;
      return { start: b.start, key: b.key, label: b.label, visits: cv, leads: cl };
    });
  }

  // Past ~120 buckets a column is thinner than its own 2px gap, so the mark
  // becomes an area+line rather than a picket fence of hairlines.
  const dense = rows.length > 120;
  const mode = cumulative ? 'step' : (dense ? 'line' : 'bars');

  const topH = 118, botH = 62, gap = 34;
  const y0 = 14;
  const y1 = y0 + topH + gap;
  const H = y1 + botH + 26;

  const maxV = niceMax(Math.max.apply(null, [1].concat(rows.map((r) => r.visits))));
  const maxL = niceMax(Math.max.apply(null, [1].concat(rows.map((r) => r.leads))));

  const plotW = VB_W - GUTTER - PAD_R;
  const band = plotW / rows.length;
  // The 24px mark cap is a RENDERED-pixel spec, and the viewBox scales to the
  // card, so convert it through the current scale instead of hard-coding units.
  const hostW = host.clientWidth || VB_W;
  const capUnits = 24 * (VB_W / hostW);

  let svg = '<svg class="tl-svg" viewBox="0 0 ' + VB_W + ' ' + H + '" role="img" ' +
    'aria-label="Visits and leads per ' + GRAIN + ', ' + esc(ctx.rangeLabel()) + '">';
  svg += '<rect class="tl-hl" x="0" y="' + y0 + '" width="0" height="' + (y1 + botH - y0) + '" fill="#262220" fill-opacity="0.05" rx="3"/>';

  svg += '<text x="' + GUTTER + '" y="' + (y0 - 3) + '" font-size="11" font-weight="700" letter-spacing="0.06em" fill="' + MUTED + '">VISITS' + (cumulative ? '' : '<tspan font-weight="400" letter-spacing="0"> · avg ' + fmtRate(avgV) + ' per ' + GRAIN + '</tspan>') + '</text>';
  svg += panelSvg({
    buckets: rows, field: 'visits', color: C_VISITS, y0: y0, h: topH, mode: mode, max: maxV, capUnits: capUnits,
    endLabel: cumulative ? rows[rows.length - 1].visits.toLocaleString() : null,
    ref: cumulative ? null : avgV,
  });

  svg += '<text x="' + GUTTER + '" y="' + (y1 - 3) + '" font-size="11" font-weight="700" letter-spacing="0.06em" fill="' + MUTED + '">LEADS' + (cumulative ? '' : '<tspan font-weight="400" letter-spacing="0"> · avg ' + fmtRate(avgL) + ' per ' + GRAIN + '</tspan>') + '</text>';
  svg += panelSvg({
    buckets: rows, field: 'leads', color: C_LEADS, y0: y1, h: botH, mode: mode, max: maxL, capUnits: capUnits,
    endLabel: cumulative ? rows[rows.length - 1].leads.toLocaleString() : null,
    ref: cumulative ? null : avgL,
  });

  svg += xAxisSvg(rows, y1 + botH + 18);

  // Hit bands span BOTH panels, so the reader aims at a date, not at a 2px mark.
  rows.forEach((b, i) => {
    svg += '<rect class="tl-hit" data-i="' + i + '" x="' + (GUTTER + i * band) + '" y="' + y0 +
      '" width="' + band + '" height="' + (y1 + botH - y0) + '" fill="transparent"/>';
  });
  svg += '</svg>';

  const unit = GRAIN;
  const units = GRAIN + 's';
  const avgs = '<div class="tl-avgs" aria-label="Averages for the selected range">' +
    '<div class="tl-avg"><span class="tl-swatch" style="background:' + C_VISITS + '"></span>' +
      '<b>' + fmtRate(avgV) + '</b><span>visits / ' + unit + '</span></div>' +
    '<div class="tl-avg"><span class="tl-swatch" style="background:' + C_LEADS + '"></span>' +
      '<b>' + fmtRate(avgL) + '</b><span>leads / ' + unit + '</span></div>' +
    '<div class="tl-avg-note">' + sumV.toLocaleString() + ' visits and ' + sumL.toLocaleString() + ' leads over ' +
      (GRAIN === 'day' ? fmtRate(spanDays) + ' days'
        : fmtRate(spanDays) + ' days (' + (Math.round(nB * 10) / 10).toFixed(1) + ' ' + units + ')') +
      ', quiet ' + units + ' included' +
      (GRAIN !== 'day' ? '. Partial ' + units + ' at either end sit below the line' : '') + '.</div>' +
    '</div>';

  host.innerHTML =
    avgs +
    legendHtml([{ label: 'Visits', color: C_VISITS }, { label: 'Leads', color: C_LEADS }]
      .concat(cumulative ? [] : [{ label: 'Range average', dashed: true }])) +
    '<div class="tl-plot">' + svg + '<div class="tl-tip" hidden></div></div>' +
    tableHtml(rows, cumulative, cumulative ? null : { visits: avgV, leads: avgL });

  wireHover(host, rows, cumulative, { visits: avgV, leads: avgL });
}

function wireHover(host, rows, cumulative, avg) {
  const svg = host.querySelector('.tl-svg');
  const tip = host.querySelector('.tl-tip');
  const hl = host.querySelector('.tl-hl');
  const plot = host.querySelector('.tl-plot');
  if (!svg || !tip) return;

  const show = (i, evt) => {
    const r = rows[i];
    if (!r) return;
    const hit = svg.querySelector('.tl-hit[data-i="' + i + '"]');
    if (hit && hl) { hl.setAttribute('x', hit.getAttribute('x')); hl.setAttribute('width', hit.getAttribute('width')); }
    const suffix = cumulative ? ' to date' : '';
    const vsAvg = (n, a) => (cumulative || !avg ? '' : ' · avg ' + fmtRate(a));
    tip.innerHTML =
      '<div class="tl-tip-when">' + esc(r.label) + '</div>' +
      '<div class="tl-tip-row"><span class="tl-line" style="background:' + C_VISITS + '"></span>' +
        '<b>' + r.visits.toLocaleString() + '</b> <span>visit' + (r.visits === 1 ? '' : 's') + suffix + vsAvg(r.visits, avg && avg.visits) + '</span></div>' +
      '<div class="tl-tip-row"><span class="tl-line" style="background:' + C_LEADS + '"></span>' +
        '<b>' + r.leads.toLocaleString() + '</b> <span>lead' + (r.leads === 1 ? '' : 's') + suffix + vsAvg(r.leads, avg && avg.leads) + '</span></div>';
    tip.hidden = false;
    const box = plot.getBoundingClientRect();
    tip.style.left = Math.max(4, Math.min(box.width - tip.offsetWidth - 4, evt.clientX - box.left - tip.offsetWidth / 2)) + 'px';
  };
  const hide = () => { tip.hidden = true; if (hl) hl.setAttribute('width', '0'); };

  svg.querySelectorAll('.tl-hit').forEach((el) => {
    const i = Number(el.getAttribute('data-i'));
    el.addEventListener('pointerenter', (e) => show(i, e));
    el.addEventListener('pointermove', (e) => show(i, e));
  });
  svg.addEventListener('pointerleave', hide);
}

function hourName(h) { return h === 0 ? '12a' : h === 12 ? '12p' : h < 12 ? h + 'a' : (h - 12) + 'p'; }

function renderHeatmap(host) {
  const visits = DATA.visits.filter(inRange);
  if (!visits.length) { host.innerHTML = '<div class="an-empty">No visits in this range.</div>'; return; }

  const grid = [];
  for (let i = 0; i < 7; i++) grid.push(new Array(24).fill(0));
  visits.forEach((d) => { grid[(d.getDay() + 6) % 7][d.getHours()]++; });

  let max = 0;
  grid.forEach((row) => row.forEach((v) => { if (v > max) max = v; }));

  const W = 1000, gutter = 44, topPad = 22, bottomPad = 12;
  const cw = (W - gutter - 8) / 24;
  const ch = 28;
  const H = topPad + ch * 7 + bottomPad;

  const colorOf = (v) => (v === 0 ? RAMP[0]
    : RAMP[Math.max(1, Math.min(RAMP.length - 1, Math.ceil((v / max) * (RAMP.length - 1))))]);

  let svg = '<svg class="tl-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Visits by weekday and hour of day">';
  for (let h = 0; h < 24; h += 3) {
    svg += '<text x="' + (gutter + h * cw + cw / 2) + '" y="' + (topPad - 8) + '" text-anchor="middle" font-size="11" fill="' + MUTED + '">' + hourName(h) + '</text>';
  }
  for (let r = 0; r < 7; r++) {
    svg += '<text x="' + (gutter - 8) + '" y="' + (topPad + r * ch + ch / 2 + 4) + '" text-anchor="end" font-size="11" fill="' + MUTED + '">' + DAY_NAMES[r] + '</text>';
    for (let c = 0; c < 24; c++) {
      const v = grid[r][c];
      // 2px of surface between cells — the gap does the separating, not a stroke.
      svg += '<rect class="tl-cell" data-r="' + r + '" data-c="' + c + '" data-v="' + v +
        '" x="' + (gutter + c * cw + 1) + '" y="' + (topPad + r * ch + 1) +
        '" width="' + (cw - 2) + '" height="' + (ch - 2) + '" rx="3" fill="' + colorOf(v) + '"/>';
    }
  }
  svg += '</svg>';

  const swatches = RAMP.map((c) => '<span class="tl-ramp-step" style="background:' + c + '"></span>').join('');
  const legend = '<div class="tl-legend tl-legend-ramp"><span>Fewer</span>' + swatches +
    '<span>More · peak ' + max + ' visit' + (max === 1 ? '' : 's') + ' in one hour</span></div>';

  const dayTotals = grid.map((row) => row.reduce((a, b) => a + b, 0));
  const hourTotals = [];
  for (let h = 0; h < 24; h++) hourTotals.push(grid.reduce((a, row) => a + row[h], 0));
  const busiestHour = hourTotals.indexOf(Math.max.apply(null, hourTotals));
  const busiestDay = dayTotals.indexOf(Math.max.apply(null, dayTotals));

  let tableRows = '';
  for (let i = 0; i < 24; i++) {
    tableRows += '<tr><td>' + (i < 7 ? DAY_NAMES[i] : '') + '</td><td>' + (i < 7 ? dayTotals[i] : '') + '</td>' +
      '<td>' + hourName(i) + '</td><td>' + hourTotals[i] + '</td></tr>';
  }

  host.innerHTML = legend +
    '<div class="tl-plot">' + svg + '<div class="tl-tip" hidden></div></div>' +
    '<p class="fn-note">Busiest: <strong>' + DAY_NAMES[busiestDay] + '</strong>, around <strong>' + hourName(busiestHour) +
    '</strong>. Times are your browser’s local time. Use this to set Google Ads ad scheduling, and to decide when a callback has to be answered live.</p>' +
    '<details class="tl-table"><summary>Show the numbers</summary>' +
    '<table><thead><tr><th>Day</th><th>Visits</th><th>Hour</th><th>Visits</th></tr></thead><tbody>' +
    tableRows + '</tbody></table></details>';

  const svgEl = host.querySelector('.tl-svg');
  const tip = host.querySelector('.tl-tip');
  const plot = host.querySelector('.tl-plot');
  svgEl.querySelectorAll('.tl-cell').forEach((cell) => {
    const move = (e) => {
      const r = Number(cell.getAttribute('data-r'));
      const c = Number(cell.getAttribute('data-c'));
      const v = Number(cell.getAttribute('data-v'));
      tip.innerHTML = '<div class="tl-tip-when">' + DAY_NAMES[r] + ', ' + hourName(c) + '–' + hourName((c + 1) % 24) + '</div>' +
        '<div class="tl-tip-row"><b>' + v + '</b> <span>visit' + (v === 1 ? '' : 's') + '</span></div>';
      tip.hidden = false;
      const box = plot.getBoundingClientRect();
      tip.style.left = Math.max(4, Math.min(box.width - tip.offsetWidth - 4, e.clientX - box.left - tip.offsetWidth / 2)) + 'px';
      const wantY = e.clientY - box.top + 18;
      const maxY = box.height - tip.offsetHeight - 4;
      tip.style.top = Math.max(4, Math.min(maxY, wantY > maxY ? e.clientY - box.top - tip.offsetHeight - 14 : wantY)) + 'px';
      cell.setAttribute('stroke', '#262220');
      cell.setAttribute('stroke-width', '1.5');
    };
    cell.addEventListener('pointerenter', move);
    cell.addEventListener('pointermove', move);
    cell.addEventListener('pointerleave', () => { cell.removeAttribute('stroke'); cell.removeAttribute('stroke-width'); });
  });
  svgEl.addEventListener('pointerleave', () => { tip.hidden = true; });
}

// ── navigation view ──────────────────────────────────────────────────────────
function depthOf(p) { return p <= 1 ? 'one' : p <= 3 ? 'few' : 'deep'; }
function fmtAvg(v) { return v == null ? '—' : (Math.round(v * 10) / 10).toFixed(1); }
function pct(n, d) { return d ? Math.round((n / d) * 100) : 0; }

function renderNavigation(host) {
  const all = DATA.navigation.filter((n) => inRange(n.t));
  // A visit with no recorded page view can't say how far it went; leave it out
  // rather than count it as a one-page visit.
  const nav = all.filter((n) => n.pages >= 1);
  const unknown = all.length - nav.length;
  if (!nav.length) { host.innerHTML = '<div class="an-empty">No visits with page data in this range.</div>'; return; }

  const rows = buildBuckets().map((b) => ({ start: b.start, key: b.key, label: b.label, visits: 0, pages: 0, one: 0, few: 0, deep: 0, avg: null }));
  const idx = new Map(rows.map((r, i) => [r.key, i]));
  nav.forEach((n) => {
    const i = idx.get(bucketStart(n.t, GRAIN).getTime());
    if (i == null) return;
    const r = rows[i];
    r.visits++; r.pages += n.pages; r[depthOf(n.pages)]++;
  });
  rows.forEach((r) => { r.avg = r.visits ? r.pages / r.visits : null; });

  const totVisits = nav.length;
  const totPages = nav.reduce((a, n) => a + n.pages, 0);
  const overall = totPages / totVisits;
  const totOne = nav.filter((n) => n.pages <= 1).length;
  const totDeep = nav.filter((n) => n.pages >= 4).length;

  const topH = 118, botH = 84, gap = 34;
  const y0 = 14;
  const y1 = y0 + topH + gap;
  const H = y1 + botH + 26;
  const plotW = VB_W - GUTTER - PAD_R;
  const band = plotW / rows.length;
  const hostW = host.clientWidth || VB_W;
  const capUnits = 24 * (VB_W / hostW);
  const w = Math.max(1.5, Math.min(capUnits, band - 2));

  // Average panel: ~20% headroom rounded up to a whole page (floor of 2) keeps
  // the line and the range-average label off the top frame.
  const maxAvg = Math.max(2, Math.ceil(Math.max.apply(null, rows.map((r) => r.avg || 0)) * 1.2));
  const baseA = y0 + topH;
  const yA = (v) => baseA - (v / maxAvg) * topH;
  const xOf = (i) => GUTTER + i * band + band / 2;

  let svg = '<svg class="tl-svg" viewBox="0 0 ' + VB_W + ' ' + H + '" role="img" ' +
    'aria-label="Average pages per visit and visit depth per ' + GRAIN + ', ' + esc(ctx.rangeLabel()) + '">';
  svg += '<rect class="tl-hl" x="0" y="' + y0 + '" width="0" height="' + (y1 + botH - y0) + '" fill="#262220" fill-opacity="0.05" rx="3"/>';

  // ── top: average pages per visit ──
  svg += '<text x="' + GUTTER + '" y="' + (y0 - 3) + '" font-size="11" font-weight="700" letter-spacing="0.06em" fill="' + MUTED + '">AVG PAGES PER VISIT</text>';
  svg += '<line x1="' + GUTTER + '" y1="' + baseA + '" x2="' + (VB_W - PAD_R) + '" y2="' + baseA + '" stroke="' + GRID + '" stroke-width="1"/>';
  svg += '<line x1="' + GUTTER + '" y1="' + y0 + '" x2="' + (VB_W - PAD_R) + '" y2="' + y0 + '" stroke="' + GRID + '" stroke-width="1"/>';
  svg += '<text x="' + (GUTTER - 6) + '" y="' + (baseA + 4) + '" text-anchor="end" font-size="11" fill="' + MUTED + '">0</text>';
  svg += '<text x="' + (GUTTER - 6) + '" y="' + (y0 + 4) + '" text-anchor="end" font-size="11" fill="' + MUTED + '">' + maxAvg + '</text>';
  // Range average as a quiet reference line, labelled once at the right edge.
  const yRef = yA(overall);
  svg += '<line x1="' + GUTTER + '" y1="' + yRef + '" x2="' + (VB_W - PAD_R) + '" y2="' + yRef + '" stroke="' + MUTED + '" stroke-width="1" stroke-dasharray="4 4" opacity="0.7"/>';
  svg += '<text x="' + (VB_W - PAD_R) + '" y="' + (yRef - 5) + '" text-anchor="end" font-size="11" fill="' + MUTED + '">range avg ' + fmtAvg(overall) + '</text>';

  // The line breaks across periods with no visits: there is no average there,
  // and drawing a zero would invent a collapse.
  let d = '';
  let pen = false;
  rows.forEach((r, i) => {
    if (r.avg == null) { pen = false; return; }
    d += (pen ? 'L' : 'M') + xOf(i) + ' ' + yA(r.avg);
    pen = true;
  });
  if (d) svg += '<path d="' + d + '" fill="none" stroke="' + C_VISITS + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
  const showDots = rows.length <= 62;
  rows.forEach((r, i) => {
    if (r.avg == null) return;
    const isLast = i === rows.length - 1 || rows.slice(i + 1).every((x) => x.avg == null);
    // A lone point between gaps has no line, so it always gets a marker.
    const lone = (i === 0 || rows[i - 1].avg == null) && (i === rows.length - 1 || rows[i + 1].avg == null);
    if (showDots || isLast || lone) {
      svg += '<circle cx="' + xOf(i) + '" cy="' + yA(r.avg) + '" r="4" fill="' + C_VISITS + '" stroke="' + SURFACE + '" stroke-width="2"/>';
    }
  });

  // ── bottom: depth mix, 100% stacked ──
  const baseB = y1 + botH;
  svg += '<text x="' + GUTTER + '" y="' + (y1 - 3) + '" font-size="11" font-weight="700" letter-spacing="0.06em" fill="' + MUTED + '">DEPTH MIX · SHARE OF VISITS</text>';
  svg += '<line x1="' + GUTTER + '" y1="' + baseB + '" x2="' + (VB_W - PAD_R) + '" y2="' + baseB + '" stroke="' + GRID + '" stroke-width="1"/>';
  svg += '<text x="' + (GUTTER - 6) + '" y="' + (baseB + 4) + '" text-anchor="end" font-size="11" fill="' + MUTED + '">0%</text>';
  svg += '<text x="' + (GUTTER - 6) + '" y="' + (y1 + 4) + '" text-anchor="end" font-size="11" fill="' + MUTED + '">100%</text>';
  rows.forEach((r, i) => {
    if (!r.visits) return;
    const x = GUTTER + i * band + (band - w) / 2;
    const parts = DEPTH.filter((k) => r[k.key] > 0);
    let y = baseB;
    parts.forEach((k, j) => {
      const h = (r[k.key] / r.visits) * botH;
      const isTop = j === parts.length - 1;
      // 2px of surface between stacked segments; the top segment gets the
      // 4px rounded cap, the rest stay square.
      const hh = Math.max(0.5, isTop ? h : h - 2);
      const yy = y - h;
      svg += isTop
        ? '<path d="' + barPath(x, yy, w, hh, 4) + '" fill="' + k.color + '"/>'
        : '<rect x="' + x + '" y="' + (yy + 2) + '" width="' + w + '" height="' + hh + '" fill="' + k.color + '"/>';
      y = yy;
    });
  });

  svg += xAxisSvg(rows, baseB + 18);
  rows.forEach((r, i) => {
    svg += '<rect class="tl-hit" data-i="' + i + '" x="' + (GUTTER + i * band) + '" y="' + y0 +
      '" width="' + band + '" height="' + (y1 + botH - y0) + '" fill="transparent"/>';
  });
  svg += '</svg>';

  const legend = '<div class="tl-legend">' +
    '<span class="tl-key"><span class="tl-line" style="background:' + C_VISITS + '"></span>Avg pages per visit</span>' +
    DEPTH.map((k) => '<span class="tl-key"><span class="tl-swatch" style="background:' + k.color + '"></span>' + esc(k.label) + '</span>').join('') +
    '</div>';

  const note = '<p class="fn-note">Across this range: <strong>' + fmtAvg(overall) + ' pages</strong> per visit on average; <strong>' +
    pct(totOne, totVisits) + '%</strong> of visits viewed only one page and <strong>' + pct(totDeep, totVisits) + '%</strong> viewed four or more. ' +
    'Every page view counts, including going back to a page already seen.' +
    (unknown ? ' ' + unknown + ' visit' + (unknown === 1 ? '' : 's') + ' with no recorded page view ' + (unknown === 1 ? 'is' : 'are') + ' left out.' : '') + '</p>';

  const head = GRAIN === 'month' ? 'Month' : GRAIN === 'week' ? 'Week' : 'Day';
  const table = '<details class="tl-table"><summary>Show the numbers</summary><table>' +
    '<thead><tr><th>' + head + '</th><th>Visits</th><th>Avg pages</th><th>1 page</th><th>2–3</th><th>4+</th></tr></thead><tbody>' +
    rows.slice().reverse().map((r) => '<tr><td>' + esc(r.label) + '</td><td>' + r.visits + '</td><td>' + fmtAvg(r.avg) + '</td><td>' +
      r.one + '</td><td>' + r.few + '</td><td>' + r.deep + '</td></tr>').join('') +
    '</tbody></table></details>';

  host.innerHTML = legend + '<div class="tl-plot">' + svg + '<div class="tl-tip" hidden></div></div>' + note + table;

  // Hover: one band per period across both panels, one tooltip.
  const svgEl = host.querySelector('.tl-svg');
  const tip = host.querySelector('.tl-tip');
  const hl = host.querySelector('.tl-hl');
  const plot = host.querySelector('.tl-plot');
  const show = (i, evt) => {
    const r = rows[i];
    if (!r) return;
    const hit = svgEl.querySelector('.tl-hit[data-i="' + i + '"]');
    if (hit && hl) { hl.setAttribute('x', hit.getAttribute('x')); hl.setAttribute('width', hit.getAttribute('width')); }
    tip.innerHTML = '<div class="tl-tip-when">' + esc(r.label) + '</div>' + (r.visits
      ? '<div class="tl-tip-row"><span class="tl-line" style="background:' + C_VISITS + '"></span><b>' + fmtAvg(r.avg) + '</b> <span>pages per visit · ' + r.visits + ' visit' + (r.visits === 1 ? '' : 's') + '</span></div>' +
        DEPTH.map((k) => '<div class="tl-tip-row"><span class="tl-swatch" style="background:' + k.color + '"></span><b>' + pct(r[k.key], r.visits) + '%</b> <span>' + esc(k.label) + ' (' + r[k.key] + ')</span></div>').join('')
      : '<div class="tl-tip-row"><span>No visits</span></div>');
    tip.hidden = false;
    const box = plot.getBoundingClientRect();
    tip.style.left = Math.max(4, Math.min(box.width - tip.offsetWidth - 4, evt.clientX - box.left - tip.offsetWidth / 2)) + 'px';
  };
  svgEl.querySelectorAll('.tl-hit').forEach((el) => {
    const i = Number(el.getAttribute('data-i'));
    el.addEventListener('pointerenter', (e) => show(i, e));
    el.addEventListener('pointermove', (e) => show(i, e));
  });
  svgEl.addEventListener('pointerleave', () => { tip.hidden = true; if (hl) hl.setAttribute('width', '0'); });
}

function tableHtml(rows, cumulative, avg) {
  const suffix = cumulative ? ' to date' : '';
  const head = GRAIN === 'month' ? 'Month' : GRAIN === 'week' ? 'Week' : 'Day';
  return '<details class="tl-table"><summary>Show the numbers</summary><table>' +
    '<thead><tr><th>' + head + '</th><th>Visits' + suffix + '</th><th>Leads' + suffix + '</th></tr></thead><tbody>' +
    (avg ? '<tr class="tl-avg-row"><td>Average per ' + GRAIN + '</td><td>' + fmtRate(avg.visits) + '</td><td>' + fmtRate(avg.leads) + '</td></tr>' : '') +
    rows.slice().reverse().map((r) =>
      '<tr><td>' + esc(r.label) + '</td><td>' + r.visits + '</td><td>' + r.leads + '</td></tr>').join('') +
    '</tbody></table></details>';
}

// ── toggles + public API ─────────────────────────────────────────────────────
function segment(host, items, activeKey, onPick) {
  host.innerHTML = '';
  items.forEach((it) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sg-btn' + (it.key === activeKey ? ' active' : '');
    b.textContent = it.label;
    b.setAttribute('aria-pressed', String(it.key === activeKey));
    b.addEventListener('click', () => { if (it.key !== activeKey) onPick(it.key); });
    host.appendChild(b);
  });
}

function drawControls() {
  const vHost = document.getElementById('tl-view');
  const gHost = document.getElementById('tl-grain');
  if (vHost) segment(vHost, VIEWS, VIEW, (k) => { VIEW = k; renderTimeline(); });
  if (gHost) {
    // Granularity is meaningless on the weekday × hour grid.
    gHost.hidden = VIEW === 'heatmap';
    segment(gHost, GRAINS, GRAIN, (k) => { GRAIN = k; renderTimeline(); });
  }
  const sub = document.getElementById('tl-sub');
  if (sub) {
    const v = VIEWS.find((x) => x.key === VIEW);
    sub.textContent = (v ? v.sub : '').replace('{grain}', GRAIN) + ' · ' + ctx.rangeLabel();
  }
}

export function initTimeline(context) {
  ctx = Object.assign(ctx, context || {});
  drawControls();
}

/** @param {{visits: Date[], leads: Date[], navigation?: {t: Date, pages: number}[]}} data */
export function setTimelineData(data) {
  DATA = { visits: (data && data.visits) || [], leads: (data && data.leads) || [], navigation: (data && data.navigation) || [] };
  renderTimeline();
}

export function renderTimeline() {
  const host = document.getElementById('chart-timeseries');
  if (!host) return;
  drawControls();
  if (!DATA.visits.length && !DATA.leads.length) {
    host.innerHTML = '<div class="an-empty">Loading…</div>';
    return;
  }
  if (VIEW === 'heatmap') renderHeatmap(host);
  else if (VIEW === 'navigation') renderNavigation(host);
  else renderSeriesView(host, VIEW === 'cumulative');
}

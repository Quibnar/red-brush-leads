// pin-composer.js — draws a finished 1000×1500 Pinterest pin onto a canvas.
//
// Two templates (see the Post Generator pitch "template" field):
//   'palette'  — photo on top, cream panel with kicker, headline and named
//                paint swatches below (Millie Hart style)
//   'headline' — full-bleed photo, rounded headline card at the top and a
//                swatch strip at the bottom (MightyPaint style)
//
// Text and swatches are drawn here, never by the image model, so paint names,
// codes and colors are always exactly what the pitch says.

export const PIN_W = 1000;
export const PIN_H = 1500;

const INK = '#2E2A26';
const MUTED = '#8A7E6E';
const CREAM = '#F6F2EA';
const LINE = '#DDD5C8';

/** Make sure the web fonts are ready before we draw with them. */
export async function loadPinFonts() {
  if (!document.fonts || !document.fonts.load) return;
  await Promise.all([
    document.fonts.load('500 64px Lora'), document.fonts.load('600 64px Lora'),
    document.fonts.load('300 20px Poppins'), document.fonts.load('400 20px Poppins'),
    document.fonts.load('500 20px Poppins'), document.fonts.load('600 20px Poppins'),
  ]).catch(() => {});
}

/** Draw img to cover (x,y,w,h); focusY 0..1 picks the vertical crop. */
function drawCover(ctx, img, x, y, w, h, focusY = 0.5, focusX = 0.5) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const s = Math.max(w / iw, h / ih);
  const dw = iw * s, dh = ih * s;
  const dx = x + (w - dw) * focusX;
  const dy = y + (h - dh) * focusY;
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.drawImage(img, dx, dy, dw, dh);
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Word-wrap text to maxWidth; returns lines. */
export function wrap(ctx, text, maxWidth) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (ctx.measureText(t).width <= maxWidth || !cur) cur = t;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines;
}

/** Largest font size (<= max) at which text fits in maxLines lines. */
function fitText(ctx, text, fontFn, maxWidth, maxLines, max, min) {
  for (let size = max; size >= min; size -= 2) {
    ctx.font = fontFn(size);
    const lines = wrap(ctx, text, maxWidth);
    if (lines.length <= maxLines && lines.every((l) => ctx.measureText(l).width <= maxWidth)) return { size, lines };
  }
  ctx.font = fontFn(min);
  return { size: min, lines: wrap(ctx, text, maxWidth).slice(0, maxLines) };
}

function spaced(ctx, text, x, y, spacing, align = 'center') {
  // Letter-spaced uppercase line (canvas letterSpacing isn't everywhere yet).
  const chars = String(text || '').toUpperCase().split('');
  const width = chars.reduce((a, c) => a + ctx.measureText(c).width, 0) + spacing * Math.max(0, chars.length - 1);
  let cx = align === 'center' ? x - width / 2 : x;
  ctx.textAlign = 'left';
  for (const c of chars) { ctx.fillText(c, cx, y); cx += ctx.measureText(c).width + spacing; }
}

function centerText(ctx, text, y) {
  ctx.textAlign = 'center';
  ctx.fillText(text, PIN_W / 2, y);
}

function isDark(hex) {
  const h = String(hex || '').replace('#', '');
  if (h.length !== 6) return false;
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) < 110;
}

/** Split a paint name into at most 2 lines that fit width. */
function nameLines(ctx, name, width) {
  const lines = wrap(ctx, name, width);
  if (lines.length <= 2) return lines;
  return [lines[0], lines.slice(1).join(' ')];
}

function drawSwatchRow(ctx, palette, top, opts) {
  const colors = (palette || []).slice(0, 5);
  if (!colors.length) return;
  const n = colors.length;
  const side = opts.side;
  const gap = opts.gap;
  const size = Math.min(opts.maxSize, (PIN_W - side * 2 - gap * (n - 1)) / n);
  const total = size * n + gap * (n - 1);
  let x = (PIN_W - total) / 2;
  for (const c of colors) {
    ctx.fillStyle = c.hex;
    roundRect(ctx, x, top, size, opts.swatchH || size, opts.radius);
    ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = LINE; ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = INK;
    ctx.font = `500 ${opts.nameSize}px Poppins`;
    let ty = top + (opts.swatchH || size) + opts.nameSize + 10;
    for (const l of nameLines(ctx, c.name, size + gap - 6)) { ctx.fillText(l, x + size / 2, ty); ty += opts.nameSize + 4; }
    if (c.code) {
      ctx.fillStyle = MUTED;
      ctx.font = `400 ${opts.codeSize}px Poppins`;
      ctx.fillText(c.code, x + size / 2, ty + 2);
    }
    x += size + gap;
  }
}

/**
 * Render a pin.
 * @param {HTMLCanvasElement} canvas
 * @param {object} d  { template, image (HTMLImageElement|null), kicker, headline, palette[], footer, focusY }
 */
export function renderPin(canvas, d) {
  canvas.width = PIN_W; canvas.height = PIN_H;
  const ctx = canvas.getContext('2d');
  ctx.textBaseline = 'alphabetic';
  const focusY = typeof d.focusY === 'number' ? d.focusY : 0.5;
  const footer = d.footer || 'redbrushpainting.com';

  if (d.template === 'headline') {
    ctx.fillStyle = '#d9d4cc'; ctx.fillRect(0, 0, PIN_W, PIN_H);
    if (d.image) drawCover(ctx, d.image, 0, 0, PIN_W, PIN_H, focusY);
    // headline card
    const cardX = 70, cardW = PIN_W - 140, pad = 36;
    ctx.font = '500 28px Poppins';
    const head = fitText(ctx, d.headline, (s) => `600 ${s}px Lora`, cardW - pad * 2, 3, 92, 48);
    const kickerH = d.kicker ? 50 : 0;
    const cardH = pad + kickerH + head.lines.length * head.size * 1.12 + pad - 6;
    ctx.fillStyle = 'rgba(250,247,241,0.94)';
    roundRect(ctx, cardX, 90, cardW, cardH, 26); ctx.fill();
    let y = 90 + pad;
    if (d.kicker) {
      ctx.fillStyle = '#8A6A4A'; ctx.font = '500 26px Poppins';
      spaced(ctx, d.kicker, PIN_W / 2, y + 24, 3);
      y += kickerH;
    }
    ctx.fillStyle = INK; ctx.font = `600 ${head.size}px Lora`;
    for (const l of head.lines) { y += head.size; centerText(ctx, l, y - head.size * 0.12); y += head.size * 0.12; }
    // swatch strip
    const stripTop = 1200;
    ctx.fillStyle = 'rgba(250,247,241,0.95)';
    roundRect(ctx, 60, stripTop, PIN_W - 120, 230, 24); ctx.fill();
    drawSwatchRow(ctx, d.palette, stripTop + 28, { side: 90, gap: 14, maxSize: 150, swatchH: 90, radius: 10, nameSize: 19, codeSize: 16 });
    // footer url on a soft shadow
    ctx.font = '500 20px Poppins'; ctx.fillStyle = '#FFFFFF';
    ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 8;
    centerText(ctx, footer, 1470);
    ctx.shadowBlur = 0;
    return canvas;
  }

  // 'palette' (default)
  ctx.fillStyle = CREAM; ctx.fillRect(0, 0, PIN_W, PIN_H);
  const photoH = 880;
  ctx.fillStyle = '#d9d4cc'; ctx.fillRect(0, 0, PIN_W, photoH);
  if (d.image) drawCover(ctx, d.image, 0, 0, PIN_W, photoH, focusY);
  let y = photoH + 58;
  if (d.kicker) {
    ctx.fillStyle = MUTED; ctx.font = '500 22px Poppins';
    spaced(ctx, d.kicker, PIN_W / 2, y, 3.5);
    y += 20;
  }
  const head = fitText(ctx, d.headline, (s) => `500 ${s}px Lora`, PIN_W - 120, 2, 66, 40);
  ctx.fillStyle = INK; ctx.font = `500 ${head.size}px Lora`;
  for (const l of head.lines) { y += head.size + 4; centerText(ctx, l, y); }
  const swTop = Math.max(y + 36, 1080);
  drawSwatchRow(ctx, d.palette, swTop, { side: 40, gap: 36, maxSize: 150, radius: 10, nameSize: 19, codeSize: 17 });
  ctx.strokeStyle = '#D8CFC1'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(380, 1440); ctx.lineTo(620, 1440); ctx.stroke();
  ctx.fillStyle = '#A09482'; ctx.font = '400 18px Poppins';
  centerText(ctx, footer, 1472);
  return canvas;
}

/** Palette text colour helper exported for the UI's swatch chips. */
export function chipTextColor(hex) { return isDark(hex) ? '#fff' : INK; }

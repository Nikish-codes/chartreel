// Deterministic canvas renderer: draw(frame at time t) is a pure function of its inputs,
// so the live preview and exported video are frame-identical.

import type { ChartType, Dataset } from './data';
import type { Theme } from './themes';

export type EasingId = 'smooth' | 'linear' | 'snappy' | 'bouncy';

export interface RenderOptions {
  type: ChartType;
  width: number;
  height: number;
  title: string;
  subtitle: string;
  source: string;
  watermark: string;
  theme: Theme;
  duration: number;
  easing: EasingId;
  topN: number;
  prefix: string;
  suffix: string;
  showSafeZone?: boolean;
}

export const EASINGS: Record<EasingId, { label: string; fn: (x: number) => number }> = {
  smooth: { label: 'Smooth (ease in-out)', fn: (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2) },
  linear: { label: 'Linear', fn: (x) => x },
  snappy: { label: 'Snappy (ease out)', fn: (x) => 1 - Math.pow(1 - x, 3) },
  bouncy: {
    label: 'Bouncy (overshoot)',
    fn: (x) => {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
    },
  },
};

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

const DISPLAY = "'Space Grotesk', 'Inter', system-ui, sans-serif";
const BODY = "'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif";

export function formatValue(v: number, prefix: string, suffix: string, integers: boolean, compact = true): string {
  const neg = v < 0;
  const a = Math.abs(v);
  let s: string;
  if (compact && a >= 1e9) s = trim((a / 1e9).toFixed(a >= 1e10 ? 1 : 2)) + 'B';
  else if (compact && a >= 1e6) s = trim((a / 1e6).toFixed(a >= 1e7 ? 1 : 2)) + 'M';
  else if (compact && a >= 1e4) s = trim((a / 1e3).toFixed(a >= 1e5 ? 0 : 1)) + 'K';
  else if (integers || a >= 100) s = Math.round(a).toLocaleString('en-US');
  else s = trim(a.toFixed(a >= 10 ? 1 : 2));
  return (neg ? '−' : '') + prefix + s + suffix;
}
function trim(s: string) {
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}

function niceStep(range: number, target: number): number {
  if (range <= 0) return 1;
  const raw = range / target;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / mag;
  const step = n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10;
  return step * mag;
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(text.slice(0, mid) + '…').width <= maxW) lo = mid;
    else hi = mid - 1;
  }
  return text.slice(0, lo).trimEnd() + '…';
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (let i = 0; i < words.length; i++) {
    const test = cur ? cur + ' ' + words[i] : words[i];
    if (ctx.measureText(test).width <= maxW || !cur) cur = test;
    else {
      lines.push(cur);
      cur = words[i];
      if (lines.length === maxLines - 1) {
        cur = words.slice(i).join(' ');
        break;
      }
    }
  }
  if (cur) lines.push(cur);
  return lines.slice(0, maxLines).map((l) => fitText(ctx, l, maxW));
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

function withAlpha(hex: string, a: number): string {
  const m = hex.match(/^#([0-9a-f]{6})$/i);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/** Precomputed per-dataset info (ranks etc.), cached by object identity. */
interface Prepared {
  ranks: number[][]; // ranks[step][entity]
  integers: boolean;
}
const prepCache = new WeakMap<Dataset, Prepared>();
function prepare(d: Dataset): Prepared {
  let p = prepCache.get(d);
  if (p) return p;
  const ranks: number[][] = [];
  for (let s = 0; s < d.steps.length; s++) {
    const order = d.entities.map((_, i) => i).sort((a, b) => d.values[b][s] - d.values[a][s] || a - b);
    const r = new Array(d.entities.length);
    order.forEach((ent, k) => (r[ent] = k));
    ranks.push(r);
  }
  const integers = d.values.every((row) => row.every((v) => Number.isInteger(v)));
  p = { ranks, integers };
  prepCache.set(d, p);
  return p;
}

export interface Layout {
  u: number;
  /** text scale: square formats get larger text so labels stay readable on phones */
  t: number;
  portrait: boolean;
  landscape: boolean;
  chart: { x: number; y: number; w: number; h: number };
}

/** Timeline: short intro, animation, then a hold on the final frame. */
export function timeline(duration: number, t: number) {
  const intro = Math.min(0.6, duration * 0.06);
  const outro = Math.min(1.6, duration * 0.14);
  const anim = clamp((t - intro) / Math.max(0.001, duration - intro - outro));
  return { intro, outro, anim, introP: clamp(t / Math.max(0.001, intro + 0.25)) };
}

export function drawFrame(ctx: CanvasRenderingContext2D, data: Dataset, o: RenderOptions, t: number) {
  const W = o.width;
  const H = o.height;
  const th = o.theme;
  const u = Math.min(W, H) / 1080;
  const portrait = H > W;
  const landscape = W > H;
  const ease = EASINGS[o.easing].fn;
  const tl = timeline(o.duration, t);

  // Background
  const g = ctx.createLinearGradient(0, 0, W * 0.35, H);
  g.addColorStop(0, th.bg[0]);
  g.addColorStop(1, th.bg[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // Soft accent glow
  const rg = ctx.createRadialGradient(W * 0.9, H * 0.08, 0, W * 0.9, H * 0.08, Math.max(W, H) * 0.6);
  rg.addColorStop(0, withAlpha(th.accent, 0.16));
  rg.addColorStop(1, withAlpha(th.accent, 0));
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, W, H);

  const padX = (portrait ? 72 : 80) * u;
  const top = (portrait ? 190 : 70) * u;
  const bottomSafe = (portrait ? 300 : 56) * u;

  // Header (fades/slides in)
  const ip = EASINGS.snappy.fn(tl.introP);
  ctx.save();
  ctx.globalAlpha = ip;
  ctx.translate(0, (1 - ip) * 24 * u);
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  const titleSize = (portrait ? 70 : landscape ? 58 : 60) * u;
  ctx.font = `700 ${titleSize}px ${DISPLAY}`;
  ctx.fillStyle = th.text;
  const titleLines = o.title ? wrapText(ctx, o.title, W - padX * 2, 2) : [];
  let y = top;
  for (const line of titleLines) {
    ctx.fillText(line, padX, y);
    y += titleSize * 1.12;
  }
  if (o.subtitle) {
    const subSize = (portrait ? 36 : landscape ? 30 : 34) * u;
    ctx.font = `500 ${subSize}px ${BODY}`;
    ctx.fillStyle = th.muted;
    y += 8 * u;
    for (const line of wrapText(ctx, o.subtitle, W - padX * 2, 2)) {
      ctx.fillText(line, padX, y);
      y += subSize * 1.3;
    }
  }
  // accent rule
  ctx.fillStyle = th.accent;
  roundRect(ctx, padX, y + 18 * u, 88 * u * ip, 7 * u, 4 * u);
  ctx.fill();
  ctx.restore();
  const headerBottom = y + 25 * u;

  // Footer
  const footerY = H - bottomSafe;
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.font = `500 ${(portrait ? 26 : landscape ? 22 : 26) * u}px ${BODY}`;
  ctx.fillStyle = th.muted;
  ctx.globalAlpha = ip;
  const wmW = o.watermark ? Math.min(W * 0.4, ctx.measureText(o.watermark).width + 4 * u) : 0;
  if (o.source) {
    ctx.textAlign = 'left';
    ctx.fillText(fitText(ctx, o.source, W - padX * 2 - wmW - 30 * u), padX, footerY);
  }
  if (o.watermark) {
    ctx.font = `700 ${(portrait ? 26 : landscape ? 22 : 26) * u}px ${BODY}`;
    ctx.textAlign = 'right';
    ctx.fillStyle = th.text;
    ctx.globalAlpha = 0.72 * ip;
    ctx.fillText(fitText(ctx, o.watermark, W * 0.4), W - padX, footerY);
  }
  ctx.restore();

  const chart = {
    x: padX,
    y: headerBottom + (portrait ? 70 : 44) * u,
    w: W - padX * 2,
    h: footerY - 50 * u - (headerBottom + (portrait ? 70 : 44) * u),
  };
  const L: Layout = { u, t: !portrait && !landscape ? 1.2 : 1, portrait, landscape, chart };

  ctx.save();
  if (o.type === 'race') drawRace(ctx, data, o, L, tl.anim, ease);
  else if (o.type === 'line') drawLine(ctx, data, o, L, tl.anim, ease);
  else drawBars(ctx, data, o, L, tl.anim, ease);
  ctx.restore();

  if (o.showSafeZone && portrait) drawSafeZone(ctx, W, H, u);
}

function drawSafeZone(ctx: CanvasRenderingContext2D, W: number, H: number, u: number) {
  ctx.save();
  ctx.fillStyle = 'rgba(255,60,60,0.16)';
  ctx.strokeStyle = 'rgba(255,90,90,0.8)';
  ctx.lineWidth = 3 * u;
  ctx.setLineDash([14 * u, 10 * u]);
  const bottom = 270 * u;
  const right = 130 * u;
  const topBand = 120 * u;
  ctx.fillRect(0, H - bottom, W, bottom);
  ctx.fillRect(W - right, topBand, right, H - bottom - topBand);
  ctx.fillRect(0, 0, W, topBand);
  ctx.strokeRect(0, topBand, W - right, H - bottom - topBand);
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.font = `600 ${24 * u}px ${BODY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('Shorts / Reels / TikTok UI covers this area (preview only)', W / 2, H - bottom / 2);
  ctx.restore();
}

function drawStepLabel(ctx: CanvasRenderingContext2D, text: string, o: RenderOptions, L: Layout, x: number, yBottom: number) {
  const size = (L.portrait ? 150 : L.landscape ? 120 : 120) * L.u;
  ctx.save();
  ctx.font = `700 ${size}px ${DISPLAY}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = o.theme.text;
  ctx.globalAlpha = 0.2;
  ctx.fillText(fitText(ctx, text, L.chart.w * 0.8), x, yBottom);
  ctx.restore();
}

function drawProgress(ctx: CanvasRenderingContext2D, o: RenderOptions, L: Layout, p: number, first: string, last: string) {
  const { x, y, w, h } = L.chart;
  const u = L.u;
  const py = y + h - 34 * u;
  ctx.save();
  ctx.fillStyle = o.theme.track;
  roundRect(ctx, x, py, w, 6 * u, 3 * u);
  ctx.fill();
  ctx.fillStyle = o.theme.accent;
  roundRect(ctx, x, py, Math.max(6 * u, w * p), 6 * u, 3 * u);
  ctx.fill();
  ctx.font = `500 ${20 * u * L.t}px ${BODY}`;
  ctx.fillStyle = o.theme.muted;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillText(first, x, py + 14 * u);
  ctx.textAlign = 'right';
  ctx.fillText(last, x + w, py + 14 * u);
  ctx.restore();
}

function drawRace(ctx: CanvasRenderingContext2D, d: Dataset, o: RenderOptions, L: Layout, anim: number, ease: (x: number) => number) {
  const prep = prepare(d);
  const S = d.steps.length;
  const u = L.u;
  const N = Math.max(1, Math.min(o.topN, d.entities.length));
  const { x, w } = L.chart;
  const chartTop = L.chart.y + 36 * u; // room for tick labels
  const chartH = L.chart.h - 36 * u - 64 * u; // room for progress bar
  const pos = anim * (S - 1);
  let i = Math.floor(pos);
  let f = pos - i;
  if (i >= S - 1) {
    i = Math.max(0, S - 2);
    f = S > 1 ? 1 : 0;
  }
  const j = Math.min(S - 1, i + 1);
  const e = ease(f);
  const ec = clamp(e, -0.2, 1.2); // allow mild overshoot for 'bouncy'

  // Overtakes happen in a quick, tidy swap mid-segment so bars spend less time overlapping.
  const rankE = EASINGS.smooth.fn(clamp((f - 0.2) / 0.6));
  const items = d.entities.map((name, k) => ({
    name,
    k,
    v: lerp(d.values[k][i], d.values[k][j], ec),
    r: lerp(prep.ranks[i][k], prep.ranks[j][k], rankE),
  }));
  const visible = items.filter((it) => it.r < N + 0.999);
  const maxV = Math.max(1e-9, ...visible.map((it) => it.v));

  const rowH = chartH / N;
  const barH = rowH * 0.74;
  const labelW = w * (L.portrait ? 0.3 : 0.22);
  const x0 = x + labelW + 18 * u;
  const valueSpace = 170 * u;
  const barMax = x + w - x0 - valueSpace;
  const fontSize = Math.min((L.portrait ? 34 : 30) * u * L.t, barH * 0.5);

  // Grid & ticks
  const step = niceStep(maxV, L.portrait ? 3 : 4);
  ctx.save();
  ctx.font = `500 ${20 * u * L.t}px ${BODY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  for (let tv = 0; tv <= maxV * 1.0001; tv += step) {
    const gx = x0 + (tv / maxV) * barMax;
    ctx.fillStyle = o.theme.grid;
    ctx.fillRect(gx - u, chartTop, 2 * u, chartH);
    ctx.fillStyle = o.theme.muted;
    ctx.fillText(formatValue(tv, o.prefix, o.suffix, true), gx, chartTop - 8 * u);
  }
  ctx.restore();

  // Step label
  drawStepLabel(ctx, d.steps[Math.round(pos)] ?? '', o, L, x + w, chartTop + chartH - 10 * u);

  // Bars (draw lower ranks first so climbing bars pass on top)
  visible.sort((a, b) => b.r - a.r);
  for (const it of visible) {
    const alpha = clamp(N - it.r);
    if (alpha <= 0) continue;
    const by = chartTop + it.r * rowH + (rowH - barH) / 2;
    const bw = Math.max(4 * u, (Math.max(0, it.v) / maxV) * barMax);
    const color = o.theme.palette[it.k % o.theme.palette.length];
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    roundRect(ctx, x0, by, bw, barH, barH * 0.22);
    ctx.fill();
    // label
    ctx.font = `600 ${fontSize}px ${BODY}`;
    ctx.fillStyle = o.theme.text;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(fitText(ctx, it.name, labelW), x0 - 18 * u, by + barH / 2);
    // value
    ctx.font = `700 ${fontSize}px ${BODY}`;
    ctx.textAlign = 'left';
    ctx.fillText(formatValue(it.v, o.prefix, o.suffix, prep.integers), x0 + bw + 14 * u, by + barH / 2);
    ctx.restore();
  }

  drawProgress(ctx, o, L, anim, d.steps[0], d.steps[S - 1]);
}

function drawBars(ctx: CanvasRenderingContext2D, d: Dataset, o: RenderOptions, L: Layout, anim: number, ease: (x: number) => number) {
  const prep = prepare(d);
  const u = L.u;
  let items: { name: string; v: number; k: number }[];
  let keepOrder = false;
  if (d.entities.length === 1 && d.steps.length > 1) {
    items = d.steps.map((s, k) => ({ name: s, v: d.values[0][k], k: 0 }));
    keepOrder = true;
  } else {
    const last = d.steps.length - 1;
    items = d.entities.map((name, k) => ({ name, v: d.values[k][last], k }));
  }
  if (!keepOrder) items.sort((a, b) => b.v - a.v);
  const maxItems = keepOrder ? 24 : Math.max(1, o.topN);
  items = items.slice(keepOrder ? -maxItems : 0, keepOrder ? undefined : maxItems);
  const n = items.length;
  const maxV = Math.max(1e-9, ...items.map((it) => it.v));
  const window = 0.55;
  const prog = (idx: number) => {
    const start = n > 1 ? (idx / (n - 1)) * (1 - window) : 0;
    return ease(clamp((anim - start) / window));
  };
  const { x, y, w, h } = L.chart;

  if (L.landscape) {
    // Vertical columns
    const baseY = y + h - 50 * u;
    const topY = y + 50 * u;
    const colW = w / n;
    const barW = colW * 0.68;
    const labelSize = Math.min(26 * u * L.t, colW * 0.2);
    for (let idx = 0; idx < n; idx++) {
      const it = items[idx];
      const p = prog(idx);
      const bh = Math.max(0, it.v / maxV) * (baseY - topY) * p;
      const bx = x + idx * colW + (colW - barW) / 2;
      const color = keepOrder ? o.theme.palette[0] : o.theme.palette[idx % o.theme.palette.length];
      ctx.fillStyle = color;
      roundRect(ctx, bx, baseY - bh, barW, Math.max(bh, 2 * u), Math.min(barW * 0.18, 14 * u));
      ctx.fill();
      ctx.fillStyle = o.theme.text;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.globalAlpha = clamp(p * 3);
      ctx.font = `700 ${Math.min(30 * u * L.t, colW * 0.24)}px ${BODY}`;
      ctx.fillText(formatValue(it.v * clamp(p), o.prefix, o.suffix, prep.integers), bx + barW / 2, baseY - bh - 10 * u);
      ctx.globalAlpha = 1;
      ctx.font = `600 ${labelSize}px ${BODY}`;
      ctx.textBaseline = 'top';
      ctx.fillStyle = o.theme.muted;
      const lines = wrapText(ctx, it.name, colW * 0.95, 2);
      lines.forEach((ln, li) => ctx.fillText(ln, bx + barW / 2, baseY + 12 * u + li * labelSize * 1.2));
    }
    ctx.fillStyle = o.theme.grid;
    ctx.fillRect(x, baseY, w, 2 * u);
    return;
  }

  // Horizontal bars
  const rowH = Math.min(h / n, 130 * u);
  const barH = rowH * 0.72;
  const labelW = w * (L.portrait ? 0.3 : 0.24);
  const x0 = x + labelW + 18 * u;
  const barMax = x + w - x0 - 170 * u;
  const fontSize = Math.min((L.portrait ? 34 : 30) * u * L.t, barH * 0.5);
  const offsetY = y + (h - rowH * n) / 2;
  for (let idx = 0; idx < n; idx++) {
    const it = items[idx];
    const p = prog(idx);
    const by = offsetY + idx * rowH + (rowH - barH) / 2;
    const bw = Math.max(0, it.v / maxV) * barMax * p;
    // track
    ctx.fillStyle = o.theme.track;
    roundRect(ctx, x0, by, barMax, barH, barH * 0.22);
    ctx.fill();
    ctx.fillStyle = keepOrder ? o.theme.palette[0] : o.theme.palette[idx % o.theme.palette.length];
    if (bw > 0.5) {
      roundRect(ctx, x0, by, Math.max(bw, barH * 0.44), barH, barH * 0.22);
      ctx.fill();
    }
    ctx.font = `600 ${fontSize}px ${BODY}`;
    ctx.fillStyle = o.theme.text;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(fitText(ctx, it.name, labelW), x0 - 18 * u, by + barH / 2);
    ctx.font = `700 ${fontSize}px ${BODY}`;
    ctx.textAlign = 'left';
    ctx.globalAlpha = clamp(p * 3);
    ctx.fillText(formatValue(it.v * clamp(p), o.prefix, o.suffix, prep.integers), x0 + Math.max(bw, barH * 0.44) + 14 * u, by + barH / 2);
    ctx.globalAlpha = 1;
  }
}

function drawLine(ctx: CanvasRenderingContext2D, d: Dataset, o: RenderOptions, L: Layout, anim: number, ease: (x: number) => number) {
  const prep = prepare(d);
  const u = L.u;
  const S = d.steps.length;
  // Up to 6 series: the biggest by final value
  const last = S - 1;
  const series = d.entities
    .map((name, k) => ({ name, k, vals: d.values[k] }))
    .sort((a, b) => b.vals[last] - a.vals[last])
    .slice(0, 6);
  const { x, y, w, h } = L.chart;
  const axisW = 96 * u;
  const endLabelW = (L.portrait ? 230 : 280) * u;
  const px0 = x + axisW;
  const px1 = x + w - endLabelW;
  const stepSize = (L.portrait ? 84 : 72) * u * L.t;
  const py0 = y + stepSize + 30 * u;
  const py1 = y + h - 90 * u;

  const pos = clamp(ease(anim), 0, 1) * (S - 1);
  const pi = Math.min(S - 1, Math.floor(pos));
  const pf = pos - pi;

  // Dynamic y-range: grows with the data revealed so far (continuous, deterministic)
  let visMax = -Infinity;
  let visMin = Infinity;
  let allMax = -Infinity;
  for (const s of series) {
    for (let k = 0; k <= pi; k++) {
      visMax = Math.max(visMax, s.vals[k]);
      visMin = Math.min(visMin, s.vals[k]);
    }
    if (pi < S - 1) {
      const v = lerp(s.vals[pi], s.vals[pi + 1], pf);
      visMax = Math.max(visMax, v);
      visMin = Math.min(visMin, v);
    }
    allMax = Math.max(allMax, ...s.vals);
  }
  const yMax = Math.max(visMax * 1.08, allMax * 0.35, 1e-9);
  const yMin = Math.min(0, visMin * 1.08);
  const yOf = (v: number) => py1 - ((v - yMin) / (yMax - yMin)) * (py1 - py0);
  const xOf = (k: number) => (S > 1 ? px0 + (k / (S - 1)) * (px1 - px0) : px0);

  // Grid
  const step = niceStep(yMax - yMin, 4);
  ctx.save();
  ctx.font = `500 ${22 * u * L.t}px ${BODY}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let tv = Math.ceil(yMin / step) * step; tv <= yMax; tv += step) {
    const gy = yOf(tv);
    ctx.fillStyle = o.theme.grid;
    ctx.fillRect(px0, gy - u, px1 - px0 + 40 * u, 2 * u);
    ctx.fillStyle = o.theme.muted;
    ctx.fillText(formatValue(tv, o.prefix, o.suffix, true), px0 - 14 * u, gy);
  }
  // X labels (revealed as the line passes)
  const maxLabels = L.portrait ? 4 : 6;
  const every = Math.max(1, Math.ceil(S / maxLabels));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let k = 0; k < S; k += every) {
    ctx.globalAlpha = clamp((pos - k) * 2 + 1);
    ctx.fillText(d.steps[k], xOf(k), py1 + 18 * u);
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  // Current x value as a badge above the plot
  ctx.save();
  ctx.font = `700 ${stepSize}px ${DISPLAY}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.fillStyle = o.theme.text;
  ctx.globalAlpha = 0.22;
  ctx.fillText(fitText(ctx, d.steps[Math.round(pos)] ?? '', w * 0.7), x + w, y - 10 * u);
  ctx.restore();

  const heads: { y: number; ty: number; name: string; v: number; color: string; hx: number }[] = [];
  series.forEach((s, si) => {
    const color = o.theme.palette[si % o.theme.palette.length];
    const pts: [number, number][] = [];
    for (let k = 0; k <= pi; k++) pts.push([xOf(k), yOf(s.vals[k])]);
    let hv = s.vals[pi];
    if (pi < S - 1 && pf > 0) {
      hv = lerp(s.vals[pi], s.vals[pi + 1], pf);
      pts.push([lerp(xOf(pi), xOf(pi + 1), pf), yOf(hv)]);
    }
    if (series.length <= 2 && pts.length > 1) {
      const area = ctx.createLinearGradient(0, py0, 0, py1);
      area.addColorStop(0, withAlpha(color, 0.22));
      area.addColorStop(1, withAlpha(color, 0));
      ctx.fillStyle = area;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], py1);
      pts.forEach(([a, b]) => ctx.lineTo(a, b));
      ctx.lineTo(pts[pts.length - 1][0], py1);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 7 * u;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    pts.forEach(([a, b], idx) => (idx ? ctx.lineTo(a, b) : ctx.moveTo(a, b)));
    ctx.stroke();
    const [hx, hy] = pts[pts.length - 1];
    ctx.fillStyle = withAlpha(color, 0.28);
    ctx.beginPath();
    ctx.arc(hx, hy, 20 * u, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(hx, hy, 10 * u, 0, Math.PI * 2);
    ctx.fill();
    heads.push({ y: hy, ty: hy, name: s.name, v: hv, color, hx });
  });

  // End labels with simple collision avoidance
  const gap = 72 * u;
  heads.sort((a, b) => a.y - b.y);
  for (let k = 1; k < heads.length; k++) heads[k].ty = Math.max(heads[k].ty, heads[k - 1].ty + gap);
  const overflow = heads.length ? heads[heads.length - 1].ty - (py1 + 10 * u) : 0;
  if (overflow > 0) for (const hd of heads) hd.ty -= overflow;
  for (let k = heads.length - 2; k >= 0; k--) heads[k].ty = Math.min(heads[k].ty, heads[k + 1].ty - gap);
  for (const hd of heads) {
    const lx = hd.hx + 30 * u;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = hd.color;
    ctx.font = `600 ${24 * u * L.t}px ${BODY}`;
    ctx.fillText(fitText(ctx, hd.name, endLabelW - 40 * u), lx, hd.ty - 4 * u);
    ctx.fillStyle = o.theme.text;
    ctx.font = `700 ${30 * u * L.t}px ${BODY}`;
    ctx.fillText(formatValue(hd.v, o.prefix, o.suffix, prep.integers), lx, hd.ty + 28 * u);
  }
}

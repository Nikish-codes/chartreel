import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/space-grotesk/700.css';
import './style.css';

import { availableTypes, buildDataset, type ChartType, type Dataset } from './data';
import { drawFrame, EASINGS, type EasingId, type RenderOptions } from './render';
import { SAMPLES, type Sample } from './samples';
import { THEMES } from './themes';
import { download, exportMp4, exportWebm, findMp4Codec, webmMimeType } from './export';

const VERSION = '1.2.0';

const ASPECTS = {
  '9:16': { w: 1080, h: 1920, label: '9:16', hint: 'Shorts · Reels · TikTok' },
  '1:1': { w: 1080, h: 1080, label: '1:1', hint: 'Feed · LinkedIn' },
  '16:9': { w: 1920, h: 1080, label: '16:9', hint: 'YouTube · slides' },
} as const;
type AspectId = keyof typeof ASPECTS;

const TYPE_LABELS: Record<ChartType, string> = { race: 'Bar race', bar: 'Bar', line: 'Line' };

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

interface State {
  data: Dataset | null;
  suggested: ChartType;
  typeChoice: 'auto' | ChartType;
  aspect: AspectId;
  themeId: string;
  duration: number;
  easing: EasingId;
  topN: number;
  fps: number;
  sampleId: string | null;
  showSafe: boolean;
}

const state: State = {
  data: null,
  suggested: 'race',
  typeChoice: 'auto',
  aspect: '9:16',
  themeId: 'midnight',
  duration: 12,
  easing: 'smooth',
  topN: 10,
  fps: 30,
  sampleId: null,
  showSafe: false,
};

// ---------- elements
const canvas = $<HTMLCanvasElement>('preview');
const ctx = canvas.getContext('2d', { alpha: false })!;
const stage = $('stage');
const scrub = $<HTMLInputElement>('scrub');
const timeOut = $<HTMLOutputElement>('time');
const csvInput = $<HTMLTextAreaElement>('csv');
const csvStatus = $('csv-status');
const fields = {
  title: $<HTMLInputElement>('title'),
  subtitle: $<HTMLInputElement>('subtitle'),
  source: $<HTMLInputElement>('source'),
  watermark: $<HTMLInputElement>('watermark'),
  prefix: $<HTMLInputElement>('prefix'),
  suffix: $<HTMLInputElement>('suffix'),
};
const formatSelect = $<HTMLSelectElement>('format');
formatSelect.addEventListener('change', () => scheduleEstimate());
const exportBtn = $<HTMLButtonElement>('export');
const pngBtn = $<HTMLButtonElement>('png');
const statusEl = $('export-status');
$('version').textContent = VERSION;

// ---------- playback
let playing = true;
let t = 0;
let lastTs = 0;
let exporting = false;

function currentType(): ChartType {
  if (!state.data) return 'race';
  const avail = availableTypes(state.data);
  const want = state.typeChoice === 'auto' ? state.suggested : state.typeChoice;
  return avail.includes(want) ? want : avail[0];
}

function renderOptions(width: number, height: number, preview: boolean): RenderOptions {
  return {
    type: currentType(),
    width,
    height,
    title: fields.title.value.trim(),
    subtitle: fields.subtitle.value.trim(),
    source: fields.source.value.trim(),
    watermark: fields.watermark.value.trim(),
    prefix: fields.prefix.value,
    suffix: fields.suffix.value,
    theme: THEMES.find((x) => x.id === state.themeId) ?? THEMES[0],
    duration: state.duration,
    easing: state.easing,
    topN: state.topN,
    showSafeZone: preview && state.showSafe,
  };
}

function fitCanvas() {
  const a = ASPECTS[state.aspect];
  const box = stage.getBoundingClientRect();
  const pad = 0;
  const maxW = Math.max(100, box.width - pad);
  const maxH = Math.max(100, box.height - pad);
  const scale = Math.min(maxW / a.w, maxH / a.h);
  const cssW = Math.floor(a.w * scale);
  const cssH = Math.floor(a.h * scale);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.style.width = cssW + 'px';
  canvas.style.height = cssH + 'px';
  const pw = Math.min(a.w, Math.round(cssW * dpr));
  const ph = Math.round((pw * a.h) / a.w);
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }
  draw();
}

function draw() {
  if (!state.data) return;
  const a = ASPECTS[state.aspect];
  ctx.setTransform(canvas.width / a.w, 0, 0, canvas.height / a.h, 0, 0);
  const tt = Math.min(t, state.duration);
  drawFrame(ctx, state.data, renderOptions(a.w, a.h, true), tt);
  scrub.value = String(Math.round((tt / state.duration) * 1000));
  timeOut.value = `${tt.toFixed(1)} / ${state.duration} s`;
}

function loop(ts: number) {
  const dt = lastTs ? (ts - lastTs) / 1000 : 0;
  lastTs = ts;
  if (playing && !exporting) {
    t += Math.min(dt, 0.1);
    if (t > state.duration + 0.8) t = 0; // brief hold, then loop
    draw();
  }
  requestAnimationFrame(loop);
}

function setPlaying(p: boolean) {
  playing = p;
  $('icon-pause').toggleAttribute('hidden', !p);
  $('icon-play').toggleAttribute('hidden', p);
  $('play').setAttribute('aria-label', p ? 'Pause preview' : 'Play preview');
  if (p && t >= state.duration) t = 0;
}

$('play').addEventListener('click', () => setPlaying(!playing));
$('restart').addEventListener('click', () => {
  t = 0;
  setPlaying(true);
  draw();
});
scrub.addEventListener('input', () => {
  setPlaying(false);
  t = (Number(scrub.value) / 1000) * state.duration;
  draw();
});
document.addEventListener('keydown', (e) => {
  const tag = (e.target as HTMLElement).tagName;
  if (e.code === 'Space' && !['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(tag)) {
    e.preventDefault();
    setPlaying(!playing);
  }
});

// ---------- data
let parseTimer = 0;
function applyCsv(text: string, fromSample: Sample | null) {
  const res = buildDataset(text);
  if (!res.ok || !res.data) {
    csvStatus.textContent = '⚠ ' + (res.error ?? 'Could not read that CSV.');
    csvStatus.className = 'hint error';
    return;
  }
  const wasSample = state.sampleId ? SAMPLES.find((s) => s.id === state.sampleId) : null;
  state.data = res.data;
  state.suggested = res.suggested ?? 'race';
  state.sampleId = fromSample?.id ?? null;
  if (fromSample) {
    fields.title.value = fromSample.title;
    fields.subtitle.value = fromSample.subtitle;
    fields.source.value = fromSample.source;
    fields.prefix.value = fromSample.prefix ?? '';
    fields.suffix.value = fromSample.suffix ?? '';
  } else if (wasSample) {
    // User replaced sample data: clear every label that still holds the sample's wording,
    // field by field, so made-up sample text never ends up in their export (v1.1, tester feedback).
    if (fields.title.value === wasSample.title) fields.title.value = 'Your chart title';
    if (fields.subtitle.value === wasSample.subtitle) fields.subtitle.value = '';
    if (fields.source.value === wasSample.source) fields.source.value = '';
    if (fields.prefix.value === (wasSample.prefix ?? '')) fields.prefix.value = '';
    if (fields.suffix.value === (wasSample.suffix ?? '')) fields.suffix.value = '';
  }
  csvStatus.className = 'hint ok';
  csvStatus.textContent = `✓ ${res.summary} · auto: ${TYPE_LABELS[state.suggested]}`;
  if (res.mapping) {
    const m = document.createElement('span');
    m.className = 'mapping';
    m.textContent = res.mapping + '. Looks wrong? See “CSV format help” below.';
    csvStatus.append(document.createElement('br'), m);
  }
  scheduleEstimate();
  renderChips();
  renderTypeSeg();
  t = 0;
  setPlaying(true);
  draw();
}

function loadSample(s: Sample) {
  csvInput.value = s.csv;
  applyCsv(s.csv, s);
}

function renderChips() {
  const wrap = $('sample-buttons');
  wrap.innerHTML = '';
  for (const s of SAMPLES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (state.sampleId === s.id ? ' active' : '');
    b.setAttribute('aria-pressed', String(state.sampleId === s.id));
    b.innerHTML = `<span class="chip-badge">Sample</span><span class="chip-name"></span><span class="chip-note"></span>`;
    b.querySelector('.chip-name')!.textContent = s.name;
    b.querySelector('.chip-note')!.textContent = s.note;
    b.addEventListener('click', () => loadSample(s));
    wrap.appendChild(b);
  }
}

csvInput.addEventListener('input', () => {
  clearTimeout(parseTimer);
  parseTimer = window.setTimeout(() => applyCsv(csvInput.value, null), 300);
});

async function readFile(file: File) {
  if (file.size > 5_000_000) {
    csvStatus.textContent = '⚠ That file is over 5 MB. Try trimming it to the rows you want to show.';
    csvStatus.className = 'hint error';
    return;
  }
  const text = await file.text();
  csvInput.value = text;
  applyCsv(text, null);
}
$<HTMLInputElement>('file').addEventListener('change', (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (f) readFile(f);
});
const drop = $('drop');
['dragenter', 'dragover'].forEach((ev) =>
  drop.addEventListener(ev, (e) => {
    e.preventDefault();
    drop.classList.add('dragging');
  }),
);
['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove('dragging')));
drop.addEventListener('drop', (e) => {
  e.preventDefault();
  const f = (e as DragEvent).dataTransfer?.files?.[0];
  if (f) readFile(f);
});

// ---------- segmented controls
function segButton(label: string, sub: string | null, active: boolean, disabled: boolean, onClick: () => void) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'seg-btn' + (active ? ' active' : '');
  b.setAttribute('aria-pressed', String(active));
  b.disabled = disabled;
  b.innerHTML = `<span></span>${sub ? '<small></small>' : ''}`;
  b.querySelector('span')!.textContent = label;
  if (sub) b.querySelector('small')!.textContent = sub;
  b.addEventListener('click', onClick);
  return b;
}

function renderTypeSeg() {
  const wrap = $('type-seg');
  wrap.innerHTML = '';
  const avail = state.data ? availableTypes(state.data) : (['race', 'bar', 'line'] as ChartType[]);
  wrap.appendChild(
    segButton('Auto', TYPE_LABELS[state.suggested], state.typeChoice === 'auto', false, () => {
      state.typeChoice = 'auto';
      onTypeChange();
    }),
  );
  (['race', 'bar', 'line'] as ChartType[]).forEach((ty) =>
    wrap.appendChild(
      segButton(TYPE_LABELS[ty], null, state.typeChoice === ty, !avail.includes(ty), () => {
        state.typeChoice = ty;
        onTypeChange();
      }),
    ),
  );
  $('topn-field').classList.toggle('dim', currentType() === 'line');
}
function onTypeChange() {
  renderTypeSeg();
  t = 0;
  setPlaying(true);
  draw();
}

function renderAspectSeg() {
  const wrap = $('aspect-seg');
  wrap.innerHTML = '';
  (Object.keys(ASPECTS) as AspectId[]).forEach((id) =>
    wrap.appendChild(
      segButton(ASPECTS[id].label, ASPECTS[id].hint, state.aspect === id, false, () => {
        state.aspect = id;
        stage.dataset.aspect = id;
        renderAspectSeg();
        fitCanvas();
        refreshFormats();
      }),
    ),
  );
  $('safe').parentElement!.hidden = state.aspect !== '9:16';
}

function renderThemes() {
  const wrap = $('themes');
  wrap.innerHTML = '';
  for (const th of THEMES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'theme' + (state.themeId === th.id ? ' active' : '');
    b.setAttribute('aria-pressed', String(state.themeId === th.id));
    b.setAttribute('aria-label', `${th.name} theme`);
    b.style.background = `linear-gradient(135deg, ${th.bg[0]}, ${th.bg[1]})`;
    b.style.color = th.text;
    b.innerHTML = `<span class="dots">${th.palette
      .slice(0, 4)
      .map((c) => `<i style="background:${c}"></i>`)
      .join('')}</span><span class="theme-name">${th.name}</span>`;
    b.addEventListener('click', () => {
      state.themeId = th.id;
      renderThemes();
      draw();
    });
    wrap.appendChild(b);
  }
}

// ---------- inputs
Object.values(fields).forEach((el) => el.addEventListener('input', () => draw()));
const topN = $<HTMLInputElement>('topn');
topN.addEventListener('input', () => {
  state.topN = Number(topN.value);
  $('topn-out').textContent = topN.value;
  draw();
});
const duration = $<HTMLInputElement>('duration');
duration.addEventListener('input', () => {
  const frac = t / state.duration;
  state.duration = Number(duration.value);
  t = frac * state.duration;
  $('duration-out').textContent = `${duration.value} s`;
  draw();
  scheduleEstimate();
});
const easing = $<HTMLSelectElement>('easing');
for (const [id, e] of Object.entries(EASINGS)) easing.add(new Option(e.label, id, id === state.easing, id === state.easing));
easing.addEventListener('change', () => {
  state.easing = easing.value as EasingId;
  draw();
});
$<HTMLSelectElement>('fps').addEventListener('change', (e) => {
  state.fps = Number((e.target as HTMLSelectElement).value);
  refreshFormats();
});
$<HTMLInputElement>('safe').addEventListener('change', (e) => {
  state.showSafe = (e.target as HTMLInputElement).checked;
  draw();
});

// ---------- export
let mp4Codec: string | null = null;
const webmType = webmMimeType();
// ---------- export time estimate (v1.2, tester feedback): benchmark a few full-size frames
let estTimer = 0;
function scheduleEstimate() {
  clearTimeout(estTimer);
  estTimer = window.setTimeout(estimateExport, 400);
}
function estimateExport() {
  const el = document.getElementById('estimate');
  if (!el || !state.data || exporting) return;
  const a = ASPECTS[state.aspect];
  const frames = Math.round(state.duration * state.fps);
  const c = document.createElement('canvas');
  c.width = a.w;
  c.height = a.h;
  const cx = c.getContext('2d');
  if (!cx) return;
  const opts = renderOptions(a.w, a.h, false);
  const t0 = performance.now();
  const N = 4;
  for (let i = 0; i < N; i++) drawFrame(cx, state.data, opts, ((i + 0.5) / N) * state.duration);
  const msPerFrame = (performance.now() - t0) / N;
  // Encoding + readback roughly doubles the per-frame cost on typical laptops.
  const mp4Secs = Math.max(1, Math.round((frames * (msPerFrame * 2 + 4)) / 1000));
  const fmt = formatSelect.value;
  el.textContent =
    fmt === 'webm'
      ? `Estimated export: about ${Math.ceil(state.duration + 1)} s (${frames} frames, WebM records in real time).`
      : `Estimated export: about ${mp4Secs} s for ${frames} frames on this device (estimate; you can cancel any time).`;
}

async function refreshFormats() {
  const a = ASPECTS[state.aspect];
  mp4Codec = await findMp4Codec(a.w, a.h, state.fps);
  const prev = formatSelect.value;
  formatSelect.innerHTML = '';
  formatSelect.add(new Option(mp4Codec ? 'MP4 (H.264), best for uploads' : 'MP4: not supported in this browser', 'mp4', false, false));
  formatSelect.options[0].disabled = !mp4Codec;
  const webmLabel = webmType ? `WebM (${webmType.includes('vp9') ? 'VP9' : 'VP8'}), records in real time` : 'WebM: not supported in this browser';
  formatSelect.add(new Option(webmLabel, 'webm'));
  formatSelect.options[1].disabled = !webmType;
  if (prev && !formatSelect.querySelector<HTMLOptionElement>(`option[value="${prev}"]`)!.disabled) formatSelect.value = prev;
  else formatSelect.value = mp4Codec ? 'mp4' : 'webm';
  exportBtn.disabled = !mp4Codec && !webmType;
  if (exportBtn.disabled) statusEl.textContent = 'Video export needs a recent Chrome, Edge, Firefox or Safari. PNG still export still works.';
  scheduleEstimate();
}

function slug(s: string) {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'chart'
  );
}

let abort: AbortController | null = null;
function setExporting(on: boolean) {
  exporting = on;
  document.body.classList.toggle('exporting', on);
  $('progress').hidden = !on;
  exportBtn.disabled = on;
  pngBtn.disabled = on;
  formatSelect.disabled = on;
}

exportBtn.addEventListener('click', async () => {
  if (!state.data || exporting) return;
  const a = ASPECTS[state.aspect];
  const data = state.data;
  const opts = renderOptions(a.w, a.h, false);
  const fmt = formatSelect.value as 'mp4' | 'webm';
  const fps = state.fps;
  abort = new AbortController();
  setExporting(true);
  statusEl.textContent = '';
  const fill = $('progress-fill');
  const bar = fill.parentElement!;
  const ptext = $('progress-text');
  const started = performance.now();
  const total = Math.round(state.duration * fps);
  const onProgress = (p: number) => {
    fill.style.width = `${(p * 100).toFixed(1)}%`;
    bar.setAttribute('aria-valuenow', String(Math.round(p * 100)));
    const elapsed = (performance.now() - started) / 1000;
    const eta = p > 0.03 ? Math.max(0, elapsed / p - elapsed) : NaN;
    ptext.textContent =
      `${fmt === 'webm' ? 'Recording' : 'Encoding'} frame ${Math.min(total, Math.round(p * total))} / ${total}` +
      (Number.isFinite(eta) ? ` · about ${Math.ceil(eta)} s left` : '') +
      (fmt === 'webm' ? ' · keep this tab visible' : '');
  };
  onProgress(0);
  const job = {
    width: a.w,
    height: a.h,
    duration: state.duration,
    fps,
    draw: (c: CanvasRenderingContext2D, time: number) => drawFrame(c, data, opts, time),
    onProgress,
    signal: abort.signal,
  };
  try {
    const blob = fmt === 'mp4' && mp4Codec ? await exportMp4(job, mp4Codec) : await exportWebm(job, webmType!);
    const name = `chartreel-${slug(opts.title)}-${state.aspect.replace(':', 'x')}.${fmt}`;
    download(blob, name);
    const secs = ((performance.now() - started) / 1000).toFixed(1);
    statusEl.innerHTML = '';
    statusEl.append(`✓ Saved ${name} (${(blob.size / 1e6).toFixed(1)} MB, ${a.w}×${a.h}, ${fps} fps) in ${secs} s. `);
    const again = document.createElement('a');
    again.href = '#';
    again.textContent = 'Download again';
    again.addEventListener('click', (e) => {
      e.preventDefault();
      download(blob, name);
    });
    statusEl.append(again);
    statusEl.className = 'hint status ok';
    (window as unknown as { __lastExport?: { name: string; size: number } }).__lastExport = { name, size: blob.size };
  } catch (err) {
    const msg = (err as Error)?.name === 'AbortError' ? 'Export cancelled.' : `Export failed: ${(err as Error)?.message ?? err}`;
    statusEl.textContent = msg;
    statusEl.className = 'hint status error';
    console.error(err);
  } finally {
    setExporting(false);
    abort = null;
  }
});
$('cancel').addEventListener('click', () => abort?.abort());

pngBtn.addEventListener('click', () => {
  if (!state.data) return;
  const a = ASPECTS[state.aspect];
  const c = document.createElement('canvas');
  c.width = a.w;
  c.height = a.h;
  const time = t < 0.05 ? state.duration : Math.min(t, state.duration);
  drawFrame(c.getContext('2d')!, state.data, renderOptions(a.w, a.h, false), time);
  c.toBlob((b) => {
    if (b) download(b, `chartreel-${slug(fields.title.value)}-${state.aspect.replace(':', 'x')}.png`);
  }, 'image/png');
});

// ---------- init
async function init() {
  renderAspectSeg();
  stage.dataset.aspect = state.aspect;
  renderThemes();
  loadSample(SAMPLES[0]);
  new ResizeObserver(() => fitCanvas()).observe(stage);
  fitCanvas();
  document.getElementById('boot')?.remove();
  requestAnimationFrame(loop);
  refreshFormats();
  // Redraw once web fonts are ready (canvas text needs them loaded).
  await Promise.all(
    ['400 20px Inter', '500 20px Inter', '600 20px Inter', '700 20px Inter', "700 20px 'Space Grotesk'"].map((f) =>
      document.fonts.load(f).catch(() => null),
    ),
  );
  draw();
  document.getElementById('boot')?.remove();
  scheduleEstimate();
}
init();

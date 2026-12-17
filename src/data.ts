// CSV parsing + normalisation into a single "entities x steps" matrix.

export type ChartType = 'race' | 'bar' | 'line';

export interface Dataset {
  /** Things being compared (bars / lines). */
  entities: string[];
  /** Time steps / x positions. Length 1 = a single snapshot. */
  steps: string[];
  /** values[entity][step] */
  values: number[][];
  /** Header of the value column for single-snapshot data. */
  valueLabel: string;
  /** True when the CSV had time in the first column (one series per column). */
  timeInRows: boolean;
}

export interface ParseResult {
  ok: boolean;
  error?: string;
  data?: Dataset;
  suggested?: ChartType;
  summary?: string;
  /** Plain-language column mapping, so users can check how their CSV was read. */
  mapping?: string;
}

function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/).find((l) => l.trim().length > 0) ?? '';
  const candidates = [',', '\t', ';', '|'];
  let best = ',';
  let bestCount = 0;
  for (const c of candidates) {
    // Count delimiters outside quotes.
    let count = 0;
    let inQ = false;
    for (const ch of firstLine) {
      if (ch === '"') inQ = !inQ;
      else if (ch === c && !inQ) count++;
    }
    if (count > bestCount) {
      best = c;
      bestCount = count;
    }
  }
  return best;
}

export function parseCSV(text: string): string[][] {
  const delim = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows
    .map((r) => r.map((c) => c.trim()))
    .filter((r) => r.some((c) => c.length > 0));
}

export function parseNumber(raw: string): number {
  if (raw == null) return NaN;
  let s = raw.trim();
  if (!s || s === '-' || /^n\/?a$/i.test(s)) return NaN;
  let mult = 1;
  const neg = /^\(.*\)$/.test(s);
  s = s.replace(/[()]/g, '');
  const suffix = s.match(/([kmb])$/i);
  if (suffix) {
    mult = { k: 1e3, m: 1e6, b: 1e9 }[suffix[1].toLowerCase() as 'k' | 'm' | 'b'];
    s = s.slice(0, -1);
  }
  s = s.replace(/[\s$€£¥₹%]/g, '');
  // European style "1.234,5" -> "1234.5"
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d+,\d+$/.test(s) && !/^-?\d{1,3}(,\d{3})+$/.test(s)) s = s.replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = Number(s);
  if (!Number.isFinite(n)) return NaN;
  return (neg ? -n : n) * mult;
}

const MONTHS = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?([\s'-]*\d{2,4})?$/i;

export function looksLikeTime(s: string): boolean {
  const t = s.trim();
  if (!t) return false;
  if (/^(1[5-9]|2[01])\d{2}$/.test(t)) return true; // year
  if (/^\d{4}[-/.]\d{1,2}([-/.]\d{1,2})?$/.test(t)) return true; // ISO-ish
  if (/^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}$/.test(t)) return true; // d/m/y
  if (/^q[1-4][\s-]*'?\d{2,4}$/i.test(t) || /^\d{4}[\s-]*q[1-4]$/i.test(t)) return true;
  if (MONTHS.test(t)) return true;
  if (/^(week|wk|w|day|month|year|round|ep|episode|season)\s*\d+$/i.test(t)) return true;
  return false;
}

function fraction<T>(arr: T[], pred: (x: T) => boolean): number {
  if (!arr.length) return 0;
  return arr.filter(pred).length / arr.length;
}

/** Fill gaps: 0 before first known value, linear between, hold after last. */
function fillGaps(series: number[]): number[] {
  const out = series.slice();
  let lastIdx = -1;
  for (let i = 0; i < out.length; i++) {
    if (Number.isFinite(out[i])) {
      if (lastIdx >= 0 && i - lastIdx > 1) {
        const a = out[lastIdx];
        const b = out[i];
        for (let j = lastIdx + 1; j < i; j++) out[j] = a + ((b - a) * (j - lastIdx)) / (i - lastIdx);
      } else if (lastIdx < 0) {
        for (let j = 0; j < i; j++) out[j] = 0;
      }
      lastIdx = i;
    }
  }
  if (lastIdx < 0) return out.map(() => 0);
  for (let j = lastIdx + 1; j < out.length; j++) out[j] = out[lastIdx];
  return out;
}

export function buildDataset(text: string): ParseResult {
  const rows = parseCSV(text);
  if (rows.length < 2) return { ok: false, error: 'Need a header row plus at least one data row.' };
  const width = Math.max(...rows.map((r) => r.length));
  if (width < 2) return { ok: false, error: 'Need at least two columns (a label and a number). Check the separator: comma, semicolon or tab.' };
  const header = rows[0].slice();
  while (header.length < width) header.push(`Column ${header.length + 1}`);
  const body = rows.slice(1).map((r) => {
    const c = r.slice();
    while (c.length < width) c.push('');
    return c;
  });

  // Keep numeric columns only (beyond the first label column).
  const numericCols: number[] = [];
  for (let c = 1; c < width; c++) {
    const vals = body.map((r) => r[c]).filter((v) => v !== '');
    if (vals.length && fraction(vals, (v) => Number.isFinite(parseNumber(v))) >= 0.6) numericCols.push(c);
  }
  if (!numericCols.length) return { ok: false, error: 'No numeric columns found. The first column should be labels; the others numbers.' };

  const firstColLabels = body.map((r) => r[0] || '(blank)');
  const firstColTime = fraction(firstColLabels, looksLikeTime) >= 0.7;
  const headerTime = fraction(numericCols.map((c) => header[c]), looksLikeTime) >= 0.7;

  const q = (h: string | undefined, fb: string) => `"${(h || fb).slice(0, 24)}"`;
  const list = (cols: number[]) => {
    const names = cols.map((c) => q(header[c], `column ${c + 1}`));
    return names.length > 3 ? `${names.slice(0, 2).join(', ')} … ${names[names.length - 1]} (${names.length} columns)` : names.join(', ');
  };
  let mapping: string;
  let data: Dataset;
  if (numericCols.length === 1 && !firstColTime) {
    mapping = `Read as: labels from ${q(header[0], 'column 1')} · values from ${q(header[numericCols[0]], 'column 2')} (one snapshot)`;
    // label,value snapshot
    data = {
      entities: firstColLabels,
      steps: [header[numericCols[0]] || 'Value'],
      values: body.map((r) => [parseNumber(r[numericCols[0]])]),
      valueLabel: header[numericCols[0]] || 'Value',
      timeInRows: false,
    };
  } else if (firstColTime && !headerTime) {
    // time in rows, one series per column -> transpose
    mapping = `Read as: time steps down ${q(header[0], 'column 1')} (rows) · one line/bar per column: ${list(numericCols)}`;
    data = {
      entities: numericCols.map((c) => header[c] || `Series ${c}`),
      steps: firstColLabels,
      values: numericCols.map((c) => body.map((r) => parseNumber(r[c]))),
      valueLabel: numericCols.length === 1 ? header[numericCols[0]] : 'Value',
      timeInRows: true,
    };
  } else {
    // wide: rows are entities, columns are time steps
    mapping = `Read as: one bar per row of ${q(header[0], 'column 1')} · time steps across the header: ${list(numericCols)}`;
    data = {
      entities: firstColLabels,
      steps: numericCols.map((c) => header[c]),
      values: body.map((r) => numericCols.map((c) => parseNumber(r[c]))),
      valueLabel: 'Value',
      timeInRows: false,
    };
  }

  // Merge duplicate entity names (sum) and fill gaps.
  const merged = new Map<string, number[]>();
  data.entities.forEach((name, i) => {
    const filled = fillGaps(data.values[i]);
    const prev = merged.get(name);
    if (prev) merged.set(name, prev.map((v, j) => v + filled[j]));
    else merged.set(name, filled);
  });
  data.entities = [...merged.keys()];
  data.values = [...merged.values()];

  if (data.entities.length > 400) return { ok: false, error: `That is ${data.entities.length} rows; ChartReel handles up to 400 entities.` };

  const E = data.entities.length;
  const S = data.steps.length;
  let suggested: ChartType;
  if (S === 1) suggested = 'bar';
  else if (E === 1 || (data.timeInRows && E <= 6) || (E <= 3)) suggested = 'line';
  else suggested = 'race';

  const summary = `${E} ${E === 1 ? 'series' : 'items'} × ${S} ${S === 1 ? 'value' : 'time steps'}`;
  return { ok: true, data, suggested, summary, mapping };
}

/** Pick which chart types make sense for this data. */
export function availableTypes(d: Dataset): ChartType[] {
  const out: ChartType[] = [];
  if (d.steps.length >= 2 && d.entities.length >= 2) out.push('race');
  out.push('bar');
  if (d.steps.length >= 2) out.push('line');
  return out;
}

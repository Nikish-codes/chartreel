export interface Theme {
  id: string;
  name: string;
  bg: [string, string];
  text: string;
  muted: string;
  grid: string;
  track: string;
  accent: string;
  palette: string[];
  /** Colour used for text drawn on top of bars. */
  onBar: string;
}

export const THEMES: Theme[] = [
  {
    id: 'midnight',
    name: 'Midnight',
    bg: ['#0b1020', '#171a3a'],
    text: '#f5f6ff',
    muted: 'rgba(225,228,255,0.62)',
    grid: 'rgba(255,255,255,0.08)',
    track: 'rgba(255,255,255,0.10)',
    accent: '#7c8cff',
    onBar: '#0b1020',
    palette: ['#ff6b6b', '#ffd166', '#4cc9f0', '#80ed99', '#c77dff', '#ff9f68', '#5eead4', '#f472b6', '#a3e635', '#93c5fd', '#fca5a5', '#fde68a'],
  },
  {
    id: 'paper',
    name: 'Paper',
    bg: ['#f7f3ea', '#efe8d8'],
    text: '#1f1d1a',
    muted: 'rgba(31,29,26,0.6)',
    grid: 'rgba(31,29,26,0.09)',
    track: 'rgba(31,29,26,0.08)',
    accent: '#c2410c',
    onBar: '#ffffff',
    palette: ['#264653', '#2a9d8f', '#e9c46a', '#f4a261', '#e76f51', '#6d597a', '#457b9d', '#b5838d', '#588157', '#bc6c25', '#8d99ae', '#9c6644'],
  },
  {
    id: 'neon',
    name: 'Neon',
    bg: ['#050505', '#111111'],
    text: '#ffffff',
    muted: 'rgba(255,255,255,0.6)',
    grid: 'rgba(255,255,255,0.07)',
    track: 'rgba(255,255,255,0.08)',
    accent: '#39ff14',
    onBar: '#050505',
    palette: ['#39ff14', '#ff2bd6', '#00e5ff', '#ffe600', '#ff6a00', '#a855f7', '#00ffa3', '#ff3b3b', '#7dd3fc', '#facc15', '#f0abfc', '#86efac'],
  },
  {
    id: 'sunset',
    name: 'Sunset',
    bg: ['#2b1055', '#7a1f4f'],
    text: '#fff7ef',
    muted: 'rgba(255,240,230,0.68)',
    grid: 'rgba(255,255,255,0.09)',
    track: 'rgba(255,255,255,0.12)',
    accent: '#ffb86b',
    onBar: '#2b1055',
    palette: ['#ffb86b', '#ff7b9c', '#ffe08a', '#9be7ff', '#c3a6ff', '#ff9e6d', '#a7f3d0', '#fda4af', '#fcd34d', '#bae6fd', '#f9a8d4', '#d9f99d'],
  },
  {
    id: 'mint',
    name: 'Mint',
    bg: ['#ecfdf5', '#d9f3ea'],
    text: '#0f2e2a',
    muted: 'rgba(15,46,42,0.6)',
    grid: 'rgba(15,46,42,0.09)',
    track: 'rgba(15,46,42,0.07)',
    accent: '#0d9488',
    onBar: '#ffffff',
    palette: ['#0d9488', '#2563eb', '#f59e0b', '#db2777', '#7c3aed', '#16a34a', '#ea580c', '#0891b2', '#be123c', '#4f46e5', '#65a30d', '#c2410c'],
  },
];

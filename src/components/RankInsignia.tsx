// A rank's insignia, drawn here as plain shapes (not copied from any game): the US Marine Corps
// enlisted chevrons, rockers, crossed rifles and bursting bomb, then the US Army officers' bars, oak
// leaves and eagle, and the generals' stars. Which one each level wears is in shared/rank.ts.
import type { ReactNode } from 'react';
import { RANKS, type Insignia } from '../../shared/rank';

const GOLD = '#d9b04a';
const SILVER = '#d4d8dc';
const EDGE = '#1a1c14';
const CHEVRON = '#e8c36a';

/** Enlisted grades: chevrons, rockers under them, and what sits between. */
const ENLISTED: Partial<Record<Insignia, { chevrons: number; rockers: number; device: 'rifles' | 'bomb' | null }>> = {
  E1: { chevrons: 1, rockers: 0, device: null },
  E2: { chevrons: 1, rockers: 0, device: 'rifles' },
  E3: { chevrons: 2, rockers: 0, device: 'rifles' },
  E4: { chevrons: 3, rockers: 0, device: 'rifles' },
  E5: { chevrons: 3, rockers: 1, device: 'rifles' },
  E6: { chevrons: 3, rockers: 2, device: 'rifles' },
  E7: { chevrons: 3, rockers: 3, device: 'rifles' },
  E9: { chevrons: 3, rockers: 3, device: 'bomb' },
};

/** A five-pointed star at (cx, cy), `r` to its points. */
function star(cx: number, cy: number, r: number) {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const d = i % 2 ? r * 0.42 : r;
    pts.push(`${(cx + d * Math.cos(a)).toFixed(2)},${(cy + d * Math.sin(a)).toFixed(2)}`);
  }
  return <polygon key={`${cx},${cy}`} points={pts.join(' ')} fill={SILVER} stroke={EDGE} strokeWidth={0.6} strokeLinejoin="round" />;
}

function enlisted(e: NonNullable<(typeof ENLISTED)[Insignia]>) {
  const parts: ReactNode[] = [];
  // Chevrons point up, 7 apart; the device sits under them, then the rockers curve down
  for (let i = 0; i < e.chevrons; i++) {
    const y = 4 + i * 7;
    parts.push(<path key={`c${i}`} d={`M4 ${y + 10} L20 ${y} L36 ${y + 10} L36 ${y + 15} L20 ${y + 5} L4 ${y + 15} Z`} fill={CHEVRON} stroke={EDGE} strokeWidth={0.8} strokeLinejoin="round" />);
  }
  const low = 4 + (e.chevrons - 1) * 7 + 15; // the bottom chevron's ends
  let y = low;
  if (e.device === 'rifles') {
    const c = low + 1;
    parts.push(
      <g key="rifles" stroke={EDGE} strokeWidth={2.6} strokeLinecap="round">
        <line x1={14} y1={c - 6} x2={26} y2={c + 6} />
        <line x1={26} y1={c - 6} x2={14} y2={c + 6} />
      </g>,
      <g key="rifles-fill" stroke={CHEVRON} strokeWidth={1.4} strokeLinecap="round">
        <line x1={14} y1={c - 6} x2={26} y2={c + 6} />
        <line x1={26} y1={c - 6} x2={14} y2={c + 6} />
      </g>,
    );
    y = c + 6;
  } else if (e.device === 'bomb') {
    const c = low + 2;
    parts.push(
      <g key="bomb" fill={CHEVRON} stroke={EDGE} strokeWidth={0.8}>
        <path d={`M17 ${c - 3} Q20 ${c - 12} 23 ${c - 3} Z`} />
        <circle cx={20} cy={c + 1} r={4.2} />
      </g>,
    );
    y = c + 5;
  }
  for (let i = 0; i < e.rockers; i++) {
    const t = y + 1 + i * 7;
    parts.push(<path key={`r${i}`} d={`M4 ${t} Q20 ${t + 12} 36 ${t} L36 ${t + 5} Q20 ${t + 17} 4 ${t + 5} Z`} fill={CHEVRON} stroke={EDGE} strokeWidth={0.8} strokeLinejoin="round" />);
  }
  const bottom = e.rockers ? y + 1 + (e.rockers - 1) * 7 + 12 : y + 1;
  return { parts, box: `0 0 40 ${Math.max(40, Math.ceil(bottom))}` };
}

function officer(id: Insignia): { parts: ReactNode[]; box: string } {
  const bar = (x: number, colour: string) => <rect key={x} x={x} y={5} width={8} height={30} rx={1.5} fill={colour} stroke={EDGE} strokeWidth={0.8} />;
  const leaf = (colour: string) => [
    <path key="leaf" d="M20 3 C31 9 33 22 23 33 L21 38 L19 38 L17 33 C7 22 9 9 20 3 Z" fill={colour} stroke={EDGE} strokeWidth={0.8} strokeLinejoin="round" />,
    <path key="veins" d="M20 8 L20 34 M20 15 L14 12 M20 15 L26 12 M20 22 L13 19 M20 22 L27 19 M20 28 L15 26 M20 28 L25 26" stroke={EDGE} strokeWidth={0.7} fill="none" opacity={0.55} />,
  ];
  switch (id) {
    case 'OF1':
      return { parts: [bar(16, GOLD)], box: '0 0 40 40' };
    case 'OF2':
      return { parts: [bar(16, SILVER)], box: '0 0 40 40' };
    case 'OF3':
      return { parts: [bar(10, SILVER), bar(22, SILVER)], box: '0 0 40 40' };
    case 'OF4':
      return { parts: leaf(GOLD), box: '0 0 40 40' };
    case 'OF5':
      return { parts: leaf(SILVER), box: '0 0 40 40' };
    case 'OF6':
      return {
        parts: [
          <path
            key="eagle"
            d="M20 9 L23 13 L37 7 L33 15 L37 15 L29 21 L26 21 L27 31 L20 27 L13 31 L14 21 L11 21 L3 15 L7 15 L3 7 L17 13 Z"
            fill={SILVER}
            stroke={EDGE}
            strokeWidth={0.8}
            strokeLinejoin="round"
          />,
          <circle key="head" cx={20} cy={8} r={2.6} fill={SILVER} stroke={EDGE} strokeWidth={0.8} />,
        ],
        box: '0 0 40 40',
      };
    case 'OF11': {
      // Five stars in a ring
      const s = [];
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
        s.push(star(20 + 11.5 * Math.cos(a), 20 + 11.5 * Math.sin(a), 6.5));
      }
      return { parts: s, box: '0 0 40 40' };
    }
    default: {
      // One to four stars in a row
      const n = { OF7: 1, OF8: 2, OF9: 3, OF10: 4 }[id as 'OF7' | 'OF8' | 'OF9' | 'OF10'];
      const w = Math.max(40, n * 18 + 4);
      return { parts: Array.from({ length: n }, (_, i) => star(w / 2 + (i - (n - 1) / 2) * 18, 20, 9)), box: `0 0 ${w} 40` };
    }
  }
}

/** The insignia of `level` (1 .. 55), `size` pixels tall. */
export function RankInsignia({ level, size = 28, className }: { level: number; size?: number; className?: string }) {
  const r = RANKS[Math.min(RANKS.length, Math.max(1, Math.round(level))) - 1];
  const e = ENLISTED[r.insignia];
  const { parts, box } = e ? enlisted(e) : officer(r.insignia);
  const [, , w, h] = box.split(' ').map(Number);
  return (
    <svg className={className} viewBox={box} width={(size * w) / h} height={size} role="img" aria-label={r.name}>
      {parts}
    </svg>
  );
}

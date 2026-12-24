import type { TableInfo } from '../types/pos';

type DiagramProps = Pick<TableInfo, 'capacity' | 'code'> & {
  status?: TableInfo['status'];
  label?: string;
};

export function seatCount(n: number) {
  return `${n} ${n === 1 ? 'seat' : 'seats'}`;
}

// Leave room at the corners. Long edges take the extra chairs on banquet tables.
function chairPositions(count: number, width: number, height: number) {
  const pairCount = Math.floor(count / 2);
  const ends = count === 1 || count === 5 ? 0 : Math.max(1, Math.round(pairCount * .36));
  const sides = pairCount - ends;
  const extraEnd = count === 5 ? 1 : 0;
  const edges = [
    { n: sides + count % 2 - extraEnd, length: width, distance: height / 2, turn: 0 },
    { n: ends + extraEnd, length: height, distance: width / 2, turn: 90 },
    { n: sides, length: width, distance: height / 2, turn: 180 },
    { n: ends, length: height, distance: width / 2, turn: 270 },
  ];
  const scale = Math.min(1, ...edges.filter(e => e.n).map(e => (e.length - 10) / e.n / 30));
  return edges.flatMap(({ n, length, distance, turn }) =>
    Array.from({ length: n }, (_, i) => {
      const x = (i + .5 - n / 2) * (length - 10) / n;
      return `rotate(${turn}) translate(${x} ${-distance - 2}) scale(${scale})`;
    }),
  );
}

export function TableDiagram({ capacity, code, status = 'free', label }: DiagramProps) {
  const width = capacity <= 4 ? 76 : capacity <= 6 ? 96 : 114;
  const height = capacity <= 4 ? 70 : 66;
  const radius = capacity <= 2 ? height / 2 : 15;
  const state = label ?? (status === 'running' ? 'Occupied' : status);
  return (
    <div className="dining-table" data-busy={status !== 'free'} role="img"
      aria-label={[code, seatCount(capacity), state !== seatCount(capacity) ? state : null].filter(Boolean).join(', ')}>
      <svg viewBox="-82 -58 164 116" aria-hidden="true">
        {chairPositions(capacity, width, height).map((transform, i) => (
          <g data-seat={i + 1} transform={transform} key={i} stroke="var(--chair-line)" strokeWidth="1.2">
            <rect x="-12" y="-14" width="24" height="18" rx="6" fill="var(--chair)" />
            <path d="M-12 -5v-4q0-6 6-6H6q6 0 6 6v4l-3 -1v-2q0-3-3-3H-6q-3 0-3 3v2Z"
              fill="var(--back)" strokeLinejoin="round" />
          </g>
        ))}
        <g transform={`translate(${-width/2} ${-height/2})`}>
          <rect width={width} height={height} y="3" rx={radius} fill="var(--chair-line)" opacity=".55" />
          <rect width={width} height={height} rx={radius} fill="var(--top)" stroke="var(--chair-line)" strokeWidth="1.5" />
          <rect x="4" y="4" width={width-8} height={height-8} rx={radius-4} fill="none" stroke="white" />
        </g>
      </svg>
      <div style={{ width: (width - 12) / 1.64 + '%' }}>
        <strong title={code}>{code}</strong>
        <span>{state}</span>
      </div>
    </div>
  );
}

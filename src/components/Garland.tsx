const bulbs = [
  { x: 26, y: 8.7, tilt: 10, tone: 1, twinkle: 1 },
  { x: 78, y: 14.9, tilt: 5, tone: 2, twinkle: 2 },
  { x: 130, y: 17, tilt: 0, tone: 3, twinkle: 3 },
  { x: 182, y: 14.9, tilt: -5, tone: 4, twinkle: 4 },
  { x: 234, y: 8.7, tilt: -10, tone: 1, twinkle: 2 },
] as const;

const swags = [0, 1, 2, 3, 4, 5, 6, 7, 8];

export function Garland() {
  return <div className="garland" aria-hidden="true">
    {swags.map((swagIndex) => <svg key={swagIndex} className="garland-swag" viewBox="0 0 260 58" width={260} height={58}>
      <path className="garland-wire" d="M0,4 Q130,30 260,4" fill="none" />
      {bulbs.map((bulb, bulbIndex) => {
        const tone = ((bulb.tone + swagIndex - 1) % 4) + 1;
        const twinkle = ((bulb.twinkle + swagIndex - 1) % 4) + 1;
        return <g key={bulbIndex} className={`garland-bulb tone-${tone} twinkle-${twinkle}`} transform={`translate(${bulb.x} ${bulb.y}) rotate(${bulb.tilt})`}>
          <circle className="garland-halo" cx={0} cy={12} r={14} />
          <rect className="garland-cap" x={-2.2} y={0} width={4.4} height={4.2} rx={1.2} />
          <path className="garland-glass" d="M-2.2,4 C-4.4,7 -4.2,13.5 0,16 C4.2,13.5 4.4,7 2.2,4 Z" />
          <ellipse className="garland-shine" cx={-1.1} cy={8.5} rx={0.9} ry={2.2} />
        </g>;
      })}
    </svg>)}
  </div>;
}

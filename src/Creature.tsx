import type { Genome } from './genome'

// Deterministic SVG creature rendered purely from the genome.
export default function Creature({ g, size = 280, animate = true }: { g: Genome; size?: number; animate?: boolean }) {
  const c1 = `hsl(${g.hue} 75% 62%)`
  const c1d = `hsl(${g.hue} 60% 42%)`
  const c2 = `hsl(${g.hue2} 80% 60%)`
  const rx = 70
  const ry = 70 * (0.72 + g.bodyRoundness * 0.28)
  const cx = 100
  const cy = 105
  const eyeR = 5 + g.eyeSize * 7
  const eyeXs = g.eyeCount === 1 ? [0] : g.eyeCount === 2 ? [-22, 22] : [-26, 0, 26]

  return (
    <svg width={size} height={size} viewBox="0 0 200 200" className={animate ? 'pet-float' : undefined}>
      {/* aura */}
      <circle cx={cx} cy={cy} r={88} fill={c2} opacity={0.08 + g.aura * 0.12} />
      <circle cx={cx} cy={cy} r={78} fill="none" stroke={c2} strokeOpacity={0.25} strokeDasharray="2 6" />

      {/* ears */}
      {g.earType === 1 && (
        <g fill={c1d}>
          <path d={`M ${cx - 38} ${cy - ry + 18} L ${cx - 52} ${cy - ry - 18} L ${cx - 22} ${cy - ry + 6} Z`} />
          <path d={`M ${cx + 38} ${cy - ry + 18} L ${cx + 52} ${cy - ry - 18} L ${cx + 22} ${cy - ry + 6} Z`} />
        </g>
      )}
      {g.earType === 2 && (
        <g fill={c1}>
          <ellipse cx={cx - 28} cy={cy - ry - 8} rx={11} ry={30} transform={`rotate(-12 ${cx - 28} ${cy - ry - 8})`} />
          <ellipse cx={cx + 28} cy={cy - ry - 8} rx={11} ry={30} transform={`rotate(12 ${cx + 28} ${cy - ry - 8})`} />
        </g>
      )}
      {g.earType === 3 && (
        <g stroke={c1d} strokeWidth={4} strokeLinecap="round">
          <line x1={cx} y1={cy - ry + 4} x2={cx} y2={cy - ry - 22} />
          <circle cx={cx} cy={cy - ry - 26} r={6} fill={c2} stroke="none" />
        </g>
      )}

      {/* body */}
      <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill={c1} />
      <ellipse cx={cx} cy={cy + ry * 0.35} rx={rx * 0.72} ry={ry * 0.5} fill={c1d} opacity={0.35} />

      {/* pattern */}
      {g.pattern === 1 && (
        <g fill={c2} opacity={0.5}>
          <circle cx={cx - 30} cy={cy + 20} r={7} />
          <circle cx={cx + 34} cy={cy + 8} r={5} />
          <circle cx={cx + 14} cy={cy + 34} r={6} />
        </g>
      )}
      {g.pattern === 2 && (
        <path
          d={`M ${cx - rx} ${cy - 6} Q ${cx} ${cy - 26} ${cx + rx} ${cy - 6} L ${cx + rx} ${cy + 10} Q ${cx} ${cy - 10} ${cx - rx} ${cy + 10} Z`}
          fill={c2}
          opacity={0.4}
        />
      )}

      {/* eyes */}
      <g className={animate ? 'pet-eyes' : undefined}>
        {eyeXs.map((dx) => (
          <g key={dx}>
            <circle cx={cx + dx} cy={cy - 12} r={eyeR} fill="#0a0a0c" />
            <circle cx={cx + dx + eyeR * 0.3} cy={cy - 12 - eyeR * 0.3} r={eyeR * 0.3} fill="#fff" />
          </g>
        ))}
      </g>

      {/* mouth */}
      {g.mouth === 0 && (
        <path d={`M ${cx - 10} ${cy + 14} Q ${cx} ${cy + 22} ${cx + 10} ${cy + 14}`} stroke="#0a0a0c" strokeWidth={3} fill="none" strokeLinecap="round" />
      )}
      {g.mouth === 1 && <ellipse cx={cx} cy={cy + 17} rx={6} ry={8} fill="#0a0a0c" />}
      {g.mouth === 2 && (
        <path
          d={`M ${cx - 12} ${cy + 14} Q ${cx - 6} ${cy + 21} ${cx} ${cy + 14} Q ${cx + 6} ${cy + 21} ${cx + 12} ${cy + 14}`}
          stroke="#0a0a0c"
          strokeWidth={3}
          fill="none"
          strokeLinecap="round"
        />
      )}
    </svg>
  )
}

interface Axis {
  label: string
  /** 0~100. null이면 측정되지 않은 축 */
  value: number | null
}

// 좌우 축 이름이 잘리지 않도록 가로를 넉넉히 잡는다.
const WIDTH = 440
const HEIGHT = 310
const CX = WIDTH / 2
const CY = 148
const RADIUS = 96

function point(index: number, count: number, ratio: number): [number, number] {
  const angle = (Math.PI * 2 * index) / count - Math.PI / 2
  return [CX + Math.cos(angle) * RADIUS * ratio, CY + Math.sin(angle) * RADIUS * ratio]
}

const path = (points: [number, number][]) =>
  points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ') + 'Z'

export default function RadarChart({ axes }: { axes: Axis[] }) {
  const n = axes.length
  const shape = axes.map((a, i) => point(i, n, (a.value ?? 0) / 100))

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className="mx-auto w-full max-w-md"
      role="img"
      aria-label={axes.map((a) => `${a.label} ${a.value ?? '측정 안 됨'}`).join(', ')}
    >
      {[0.25, 0.5, 0.75, 1].map((ring) => (
        <path
          key={ring}
          d={path(axes.map((_, i) => point(i, n, ring)))}
          fill="none"
          stroke="var(--color-line)"
          strokeWidth={ring === 1 ? 2 : 1}
        />
      ))}
      {axes.map((_, i) => {
        const [x, y] = point(i, n, 1)
        return <line key={i} x1={CX} y1={CY} x2={x} y2={y} stroke="var(--color-line)" />
      })}

      <path d={path(shape)} fill="rgba(224,169,109,0.22)" stroke="var(--color-amber)" strokeWidth={2.5} strokeLinejoin="round" />
      {shape.map(([x, y], i) => (
        <circle
          key={i}
          cx={x}
          cy={y}
          r={4.5}
          fill={axes[i].value === null ? 'var(--color-obsidian)' : 'var(--color-amber)'}
          stroke="var(--color-amber)"
          strokeWidth={2}
        />
      ))}

      {axes.map((a, i) => {
        // 위아래 축은 가깝게, 좌우 축은 글자 폭만큼 더 바깥에 둔다.
        const [px, py] = point(i, n, 1)
        const side = Math.abs(px - CX) > 1
        const [x, y] = side ? [px + Math.sign(px - CX) * 58, py - 8] : [px, py + (py < CY ? -34 : 22)]
        return (
          <text key={a.label} x={x} y={y} textAnchor="middle" dominantBaseline="middle" fontSize={13}>
            <tspan x={x} fill="#fff" fontWeight={700}>
              {a.label}
            </tspan>
            <tspan x={x} dy={17} fill="var(--color-amber)" fontWeight={800}>
              {a.value ?? '—'}
            </tspan>
          </text>
        )
      })}
    </svg>
  )
}

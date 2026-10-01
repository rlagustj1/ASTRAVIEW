import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationNodeDatum } from 'd3-force'
import { useMemo, useState } from 'react'
import type { BookLink, StarCard } from '../lib/types'

const WIDTH = 640
const TOP = 54
const NODE_R = 17
const COLUMN_X: Record<number, number> = { 1: 110, 2: 320, 3: 530, 0: 320 }
const GRADE_COLOR: Record<number, string> = {
  1: 'var(--color-sage)',
  2: 'var(--color-sage-light)',
  3: 'var(--color-amber)',
  0: 'var(--color-mist)',
}

interface Node extends SimulationNodeDatum {
  id: string
  card: StarCard
  x: number
  y: number
}

/** 제목을 두 줄 이내로 나눈다. */
function wrap(title: string, perLine = 9): string[] {
  const words = title.split(' ')
  const lines: string[] = ['']
  for (const word of words) {
    const last = lines[lines.length - 1]
    if (!last) lines[lines.length - 1] = word
    else if ((last + ' ' + word).length <= perLine) lines[lines.length - 1] = `${last} ${word}`
    else lines.push(word)
  }
  if (lines.length <= 2) return lines.map((l) => (l.length > perLine + 2 ? `${l.slice(0, perLine + 1)}…` : l))
  return [lines[0], `${lines[1].slice(0, perLine - 1)}…`]
}

function layout(cards: StarCard[], links: BookLink[]) {
  const perColumn = Math.max(1, ...[0, 1, 2, 3].map((g) => cards.filter((c) => c.grade === g).length))
  const height = TOP + Math.max(260, perColumn * 80)

  const nodes: Node[] = cards.map((card, i) => ({
    id: card.id,
    card,
    x: COLUMN_X[card.grade],
    y: TOP + 50 + (i % perColumn) * 80,
  }))
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const edges = links
    .filter((l) => byId.has(l.source) && byId.has(l.target))
    .map((l) => ({ ...l, source: byId.get(l.source)!, target: byId.get(l.target)! }))

  // 학년별 열에 강하게 붙이고, 연결된 활동끼리는 비슷한 높이에 오도록 당긴다.
  forceSimulation(nodes)
    .force('x', forceX<Node>((n) => COLUMN_X[n.card.grade]).strength(1))
    .force('y', forceY<Node>(TOP + (height - TOP) / 2).strength(0.04))
    .force('link', forceLink(edges).strength(0.25).distance(210))
    .force('charge', forceManyBody().strength(-160))
    .force('collide', forceCollide(40))
    .stop()
    .tick(300)

  for (const n of nodes) {
    n.x = COLUMN_X[n.card.grade]
    n.y = Math.max(TOP + 34, Math.min(height - 52, n.y))
  }
  return { nodes, edges, height }
}

export default function NodeGraph({
  cards,
  links,
  selected,
  onSelect,
}: {
  cards: StarCard[]
  links: BookLink[]
  selected: string | null
  onSelect: (id: string) => void
}) {
  const { nodes, edges, height } = useMemo(() => layout(cards, links), [cards, links])
  const [hovered, setHovered] = useState<string | null>(null)
  const focus = hovered ?? selected

  const related = new Set<string>()
  if (focus) {
    related.add(focus)
    for (const e of edges) {
      if (e.source.id === focus) related.add(e.target.id)
      if (e.target.id === focus) related.add(e.source.id)
    }
  }
  const grades = [1, 2, 3]

  return (
    <svg viewBox={`0 0 ${WIDTH} ${height}`} className="w-full" role="group" aria-label="3년 활동 연계 그래프">
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="var(--color-mist)" />
        </marker>
        <marker id="arrow-focus" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="var(--color-amber)" />
        </marker>
      </defs>

      {grades.map((g) => (
        <g key={g}>
          <line x1={COLUMN_X[g]} y1={TOP - 8} x2={COLUMN_X[g]} y2={height - 8} stroke="var(--color-line)" strokeDasharray="3 7" />
          <text x={COLUMN_X[g]} y={26} textAnchor="middle" fill="#fff" fontSize={15} fontWeight={800}>
            {g}학년
          </text>
        </g>
      ))}

      {edges.map((e, i) => {
        const active = !!focus && (e.source.id === focus || e.target.id === focus)
        const dx = e.target.x - e.source.x
        const dy = e.target.y - e.source.y
        const dist = Math.hypot(dx, dy) || 1
        const [ux, uy] = [dx / dist, dy / dist]
        // 같은 열 안의 연결은 노드 오른쪽에서 나와 옆으로 휘어, 노드 아래에 놓인 라벨을 피한다.
        const sameColumn = dx === 0
        const [x1, y1] = sameColumn
          ? [e.source.x + NODE_R, e.source.y]
          : [e.source.x + ux * NODE_R, e.source.y + uy * NODE_R]
        const [x2, y2] = sameColumn
          ? [e.target.x + NODE_R + 5, e.target.y]
          : [e.target.x - ux * (NODE_R + 5), e.target.y - uy * (NODE_R + 5)]
        const [cx, cy] = sameColumn ? [x1 + 120, (y1 + y2) / 2] : [(x1 + x2) / 2, (y1 + y2) / 2 - 22]
        return (
          <g key={i} opacity={focus && !active ? 0.18 : 1}>
            <path
              d={`M${x1},${y1} Q${cx},${cy} ${x2},${y2}`}
              fill="none"
              stroke={active ? 'var(--color-amber)' : 'var(--color-mist)'}
              strokeWidth={active ? 2.5 : 1.5}
              markerEnd={`url(#${active ? 'arrow-focus' : 'arrow'})`}
            />
            {active && (
              <text
                x={(x1 + 2 * cx + x2) / 4}
                y={(y1 + 2 * cy + y2) / 4 - 6}
                textAnchor="middle"
                fontSize={12}
                fontWeight={700}
                fill="var(--color-amber)"
                stroke="var(--color-pine)"
                strokeWidth={4}
                paintOrder="stroke"
              >
                {e.label}
              </text>
            )}
          </g>
        )
      })}

      {nodes.map((n) => {
        const isSelected = n.id === selected
        const dim = !!focus && !related.has(n.id)
        return (
          <g
            key={n.id}
            transform={`translate(${n.x},${n.y})`}
            opacity={dim ? 0.35 : 1}
            className="cursor-pointer outline-none"
            role="button"
            tabIndex={0}
            aria-label={`${n.card.grade ? `${n.card.grade}학년 ` : ''}${n.card.title}`}
            aria-pressed={isSelected}
            onClick={() => onSelect(n.id)}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onSelect(n.id))}
            onMouseEnter={() => setHovered(n.id)}
            onMouseLeave={() => setHovered(null)}
            onFocus={() => setHovered(n.id)}
            onBlur={() => setHovered(null)}
          >
            {/* 터치하기 쉽도록 보이는 원보다 넓은 영역을 잡는다 */}
            <circle r={30} fill="transparent" />
            <circle
              r={NODE_R}
              fill={GRADE_COLOR[n.card.grade]}
              stroke={isSelected || hovered === n.id ? '#fff' : 'var(--color-obsidian)'}
              strokeWidth={isSelected ? 4 : 2.5}
            />
            <text
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={11}
              fontWeight={900}
              fill={n.card.grade === 1 ? '#fff' : 'var(--color-obsidian)'}
            >
              {n.card.category.slice(0, 2)}
            </text>
            {wrap(n.card.title).map((line, i) => (
              <text
                key={i}
                y={NODE_R + 15 + i * 14}
                textAnchor="middle"
                fontSize={12}
                fontWeight={isSelected ? 800 : 600}
                fill={isSelected ? '#fff' : 'var(--color-mist)'}
                stroke="var(--color-pine)"
                strokeWidth={4}
                paintOrder="stroke"
              >
                {line}
              </text>
            ))}
          </g>
        )
      })}
    </svg>
  )
}

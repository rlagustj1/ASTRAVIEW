import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationNodeDatum } from 'd3-force'
import { useMemo, useState } from 'react'
import type { GraphLink, GraphNode } from '../lib/types'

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
const SECTION_SHORT: Record<string, string> = {
  '창의적 체험활동': '창체',
  '교과 세특': '세특',
  '행동특성 및 종합의견': '행특',
}

interface Node extends SimulationNodeDatum {
  id: string
  data: GraphNode
  x: number
  y: number
}

function layout(graphNodes: GraphNode[], links: GraphLink[]) {
  const perColumn = Math.max(1, ...[0, 1, 2, 3].map((g) => graphNodes.filter((n) => n.grade === g).length))
  const height = TOP + Math.max(260, perColumn * 80)

  const nodes: Node[] = graphNodes.map((data, i) => ({
    id: data.id,
    data,
    x: COLUMN_X[data.grade] ?? COLUMN_X[0],
    y: TOP + 50 + (i % perColumn) * 80,
  }))
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const edges = links
    .filter((l) => byId.has(l.source) && byId.has(l.target))
    .map((l) => ({ ...l, source: byId.get(l.source)!, target: byId.get(l.target)! }))

  // 학년별 열에 강하게 붙이고, 같은 개념을 다룬 항목끼리는 비슷한 높이에 오도록 당긴다.
  forceSimulation(nodes)
    .force('x', forceX<Node>((n) => COLUMN_X[n.data.grade] ?? COLUMN_X[0]).strength(1))
    .force('y', forceY<Node>(TOP + (height - TOP) / 2).strength(0.04))
    .force('link', forceLink(edges).strength(0.25).distance(210))
    .force('charge', forceManyBody().strength(-160))
    .force('collide', forceCollide(40))
    .stop()
    .tick(300)

  for (const n of nodes) {
    n.x = COLUMN_X[n.data.grade] ?? COLUMN_X[0]
    n.y = Math.max(TOP + 34, Math.min(height - 52, n.y))
  }
  return { nodes, edges, height }
}

/**
 * 공부한 만큼 자라는 그래프. 분석한 항목이 노드가 되고,
 * 같은 개념을 다룬 항목끼리 선으로 이어지며 선에는 그 개념 이름이 붙는다.
 */
export default function NodeGraph({
  nodes: graphNodes,
  links,
  onSelect,
}: {
  nodes: GraphNode[]
  links: GraphLink[]
  onSelect: (id: string) => void
}) {
  const { nodes, edges, height } = useMemo(() => layout(graphNodes, links), [graphNodes, links])
  const [focus, setFocus] = useState<string | null>(null)

  const related = new Set<string>()
  if (focus) {
    related.add(focus)
    for (const e of edges) {
      if (e.source.id === focus) related.add(e.target.id)
      if (e.target.id === focus) related.add(e.source.id)
    }
  }

  return (
    <svg viewBox={`0 0 ${WIDTH} ${height}`} className="w-full" role="group" aria-label="공부한 항목과 개념 연결 그래프">
      {[1, 2, 3].map((g) => (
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
        const [x1, y1] = sameColumn ? [e.source.x + NODE_R, e.source.y] : [e.source.x + ux * NODE_R, e.source.y + uy * NODE_R]
        const [x2, y2] = sameColumn ? [e.target.x + NODE_R, e.target.y] : [e.target.x - ux * NODE_R, e.target.y - uy * NODE_R]
        const [cx, cy] = sameColumn ? [x1 + 120, (y1 + y2) / 2] : [(x1 + x2) / 2, (y1 + y2) / 2 - 22]
        const label = e.concepts.length > 2 ? `${e.concepts.slice(0, 2).join(' · ')} 외 ${e.concepts.length - 2}` : e.concepts.join(' · ')
        return (
          <g key={i} opacity={focus && !active ? 0.18 : 1}>
            <path
              d={`M${x1},${y1} Q${cx},${cy} ${x2},${y2}`}
              fill="none"
              stroke={active ? 'var(--color-amber)' : 'var(--color-mist)'}
              strokeWidth={active ? 2.5 : 1.5}
            />
            {/* 선이 적을 때는 항상, 많아지면 가리킨 항목의 선에만 개념 이름을 보인다. */}
            {(active || (!focus && edges.length <= 6)) && (
              <text
                x={(x1 + 2 * cx + x2) / 4}
                y={(y1 + 2 * cy + y2) / 4 - 6}
                textAnchor="middle"
                fontSize={12}
                fontWeight={700}
                fill={active ? 'var(--color-amber)' : 'var(--color-mist)'}
                stroke="var(--color-pine)"
                strokeWidth={4}
                paintOrder="stroke"
              >
                {label}
              </text>
            )}
          </g>
        )
      })}

      {nodes.map((n) => (
        <g
          key={n.id}
          transform={`translate(${n.x},${n.y})`}
          opacity={focus && !related.has(n.id) ? 0.35 : 1}
          className="cursor-pointer outline-none"
          role="link"
          tabIndex={0}
          aria-label={`${n.data.grade ? `${n.data.grade}학년 ` : ''}${n.data.title} 대시보드 열기`}
          onClick={() => onSelect(n.id)}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onSelect(n.id))}
          onMouseEnter={() => setFocus(n.id)}
          onMouseLeave={() => setFocus(null)}
          onFocus={() => setFocus(n.id)}
          onBlur={() => setFocus(null)}
        >
          {/* 터치하기 쉽도록 보이는 원보다 넓은 영역을 잡는다 */}
          <circle r={30} fill="transparent" />
          <circle
            r={NODE_R}
            fill={GRADE_COLOR[n.data.grade] ?? GRADE_COLOR[0]}
            stroke={focus === n.id ? '#fff' : 'var(--color-obsidian)'}
            strokeWidth={2.5}
          />
          <text
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={11}
            fontWeight={900}
            fill={n.data.grade === 1 ? '#fff' : 'var(--color-obsidian)'}
          >
            {SECTION_SHORT[n.data.section] ?? '기타'}
          </text>
          <text
            y={NODE_R + 15}
            textAnchor="middle"
            fontSize={12}
            fontWeight={700}
            fill="var(--color-mist)"
            stroke="var(--color-pine)"
            strokeWidth={4}
            paintOrder="stroke"
          >
            {n.data.title.length > 10 ? `${n.data.title.slice(0, 9)}…` : n.data.title}
          </text>
        </g>
      ))}
    </svg>
  )
}

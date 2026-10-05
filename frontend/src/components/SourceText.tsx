import type { Concept, Topic } from '../lib/types'

interface Piece {
  text: string
  concept: Concept | null
  topic: Topic | null
  /** 이 조각이 개념 표시의 첫머리인지. 번호는 첫머리에만 붙인다. */
  conceptStart: boolean
}

/** 원문을 표시 경계에서 잘라, 조각마다 어떤 개념·주제에 속하는지 붙인다. */
function slice(text: string, concepts: Concept[], topics: Topic[]): Piece[] {
  const cuts = new Set([0, text.length])
  for (const mark of [...concepts, ...topics]) for (const [start, end] of mark.spans) cuts.add(start).add(end)
  const points = [...cuts].filter((p) => p >= 0 && p <= text.length).sort((a, b) => a - b)

  const pieces: Piece[] = []
  for (let i = 0; i < points.length - 1; i++) {
    const [from, to] = [points[i], points[i + 1]]
    const covers = (spans: [number, number][]) => spans.some(([s, e]) => s <= from && to <= e)
    const concept = concepts.find((c) => covers(c.spans)) ?? null
    pieces.push({
      text: text.slice(from, to),
      concept,
      topic: topics.find((t) => covers(t.spans)) ?? null,
      conceptStart: !!concept && concept.spans.some(([s]) => s === from),
    })
  }
  return pieces
}

/**
 * 생기부 원문. 개념은 세이지, 탐구·보고서 주제는 앰버로 표시한다.
 * 개념 표시를 누르면 아래 설명으로 이동한다.
 */
export default function SourceText({
  text,
  concepts,
  topics,
  onConcept,
}: {
  text: string
  concepts: Concept[]
  topics: Topic[]
  onConcept: (n: number) => void
}) {
  return (
    <p className="text-lg leading-loose text-foreground">
      {slice(text, concepts, topics).map((piece, i) => {
        if (piece.concept) {
          const { n, name } = piece.concept
          return (
            <button
              key={i}
              onClick={() => onConcept(n)}
              title={`개념 ${n}. ${name}`}
              className="rounded-sm bg-accent px-1 font-bold text-foreground hover:bg-accent-hover"
            >
              {piece.conceptStart && <sup className="mr-1 text-xs font-black text-amber">{n}</sup>}
              {piece.text}
            </button>
          )
        }
        if (piece.topic)
          return (
            <mark key={i} title={piece.topic.title} className="bg-warning-soft font-semibold text-amber">
              {piece.text}
            </mark>
          )
        return <span key={i}>{piece.text}</span>
      })}
    </p>
  )
}

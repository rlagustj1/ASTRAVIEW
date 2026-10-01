import { ChevronDown, LoaderCircle, MessageCircle, Pin, RotateCcw, Star, TriangleAlert } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Navigate } from 'react-router-dom'
import NodeGraph from '../components/NodeGraph'
import TopBar from '../components/TopBar'
import TutorChat from '../components/TutorChat'
import { api } from '../lib/api'
import { useApp } from '../lib/store'
import type { Book as BookData, StarCard } from '../lib/types'

const ROWS: { key: 'situation' | 'task' | 'action' | 'result' | 'learning'; letter: string; name: string }[] = [
  { key: 'situation', letter: 'S', name: 'Situation' },
  { key: 'task', letter: 'T', name: 'Task' },
  { key: 'action', letter: 'A', name: 'Action' },
  { key: 'result', letter: 'R', name: 'Result' },
  { key: 'learning', letter: 'L', name: 'Learning' },
]

function Card({
  card,
  recordId,
  selected,
  chatOpen,
  onSelect,
  onToggleChat,
}: {
  card: StarCard
  recordId: string
  selected: boolean
  chatOpen: boolean
  onSelect: () => void
  onToggleChat: () => void
}) {
  return (
    <article
      id={`card-${card.id}`}
      className={`card scroll-mt-24 overflow-hidden transition-colors ${selected ? 'border-amber' : ''}`}
      onClick={onSelect}
    >
      <header className="flex items-start gap-3 border-b-2 border-line p-4 sm:px-5">
        <Pin className="mt-1 size-5 shrink-0 text-amber" aria-hidden />
        <div className="min-w-0">
          <h3 className="text-lg leading-snug font-black">{card.title}</h3>
          <p className="mt-1.5 flex flex-wrap gap-1.5 text-xs">
            {card.grade > 0 && <span className="chip border-sage-light text-sage-light">{card.grade}학년</span>}
            <span className="chip text-white">{card.category}</span>
            {card.subject && <span className="chip">{card.subject}</span>}
          </p>
        </div>
      </header>

      <dl>
        {ROWS.map((row) => {
          const core = row.key === 'learning'
          return (
            <div
              key={row.key}
              className={`grid grid-cols-[2.25rem_1fr] gap-x-3 border-b-2 border-line px-4 py-3 sm:grid-cols-[7.5rem_1fr] sm:px-5 ${
                core ? 'bg-amber/10' : ''
              }`}
            >
              <dt className={`flex items-baseline gap-1.5 font-bold ${core ? 'text-amber' : 'text-sage-light'}`}>
                <span className="font-display text-lg font-black">[{row.letter}]</span>
                <span className="hidden text-sm sm:inline">{row.name}</span>
              </dt>
              <dd className={`leading-relaxed ${core ? 'font-semibold text-white' : ''}`}>
                {core && (
                  <span className="mr-1.5 inline-flex items-center gap-1 align-middle text-xs font-black text-amber">
                    <Star className="size-3.5 fill-amber" aria-hidden />
                    핵심
                  </span>
                )}
                {card[row.key]}
              </dd>
            </div>
          )
        })}
      </dl>

      {(card.keywords.length > 0 || card.expected_questions.length > 0) && (
        <div className="space-y-3 border-b-2 border-line px-4 py-3 sm:px-5">
          {card.keywords.length > 0 && (
            <p className="flex flex-wrap gap-1.5">
              {card.keywords.map((k) => (
                <span key={k} className="chip text-white">
                  #{k}
                </span>
              ))}
            </p>
          )}
          {card.expected_questions.length > 0 && (
            <div>
              <p className="text-xs font-bold text-sage-light">예상 질문</p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-sm leading-relaxed marker:text-sage-light">
                {card.expected_questions.map((q) => (
                  <li key={q}>{q}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <button
        className="flex min-h-12 w-full items-center gap-2 px-4 py-3 text-left font-bold text-white transition-colors hover:bg-pine-light sm:px-5"
        onClick={(e) => {
          e.stopPropagation()
          onToggleChat()
        }}
        aria-expanded={chatOpen}
      >
        <MessageCircle className="size-5 text-sage-light" aria-hidden />
        이 개념/활동에 대해 AI에게 바로 물어보기
        <ChevronDown className={`ml-auto size-5 transition-transform ${chatOpen ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {chatOpen && (
        <div onClick={(e) => e.stopPropagation()}>
          <TutorChat recordId={recordId} cardId={card.id} />
        </div>
      )}
    </article>
  )
}

export default function Book() {
  const { record } = useApp()
  const [book, setBook] = useState<BookData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [grade, setGrade] = useState<number | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [openChats, setOpenChats] = useState<Set<string>>(new Set())
  const requested = useRef<string | null>(null)

  const recordId = record?.id
  useEffect(() => {
    // 카드 생성은 수십 초가 걸리는 LLM 호출이라, StrictMode의 이중 실행으로 두 번 요청하지 않게 한다.
    if (!recordId || requested.current === recordId) return
    requested.current = recordId
    setLoading(true)
    api
      .getBook(recordId)
      .then(setBook)
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false))
  }, [recordId])

  if (!record) return <Navigate to="/setup?next=book" replace />

  const regenerate = async () => {
    if (!window.confirm('카드를 다시 만들면 지금의 카드와 튜터 대화가 모두 지워집니다. 계속할까요?')) return
    setLoading(true)
    setError(null)
    setBook(null)
    setOpenChats(new Set())
    setSelected(null)
    try {
      setBook(await api.regenerateBook(record.id))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  const selectFromGraph = (id: string) => {
    setSelected(id)
    const card = book?.cards.find((c) => c.id === id)
    if (card && grade !== null && card.grade !== grade) setGrade(null)
    // 학년 필터가 풀려 카드가 그려진 뒤에 스크롤한다.
    requestAnimationFrame(() =>
      document.getElementById(`card-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    )
  }

  const toggleChat = (id: string) =>
    setOpenChats((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const cards = book?.cards.filter((c) => grade === null || c.grade === grade) ?? []
  const grades = [1, 2, 3].filter((g) => book?.cards.some((c) => c.grade === g))

  return (
    <div className="min-h-dvh">
      <TopBar title="AstraBook" />
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">STAR-L 생기부 분해</p>
            <h1 className="mt-2 text-3xl font-black sm:text-4xl">내 3년을 한 줄기로 꿰기</h1>
            <p className="mt-2 leading-relaxed">
              {record.university} {record.department} · 활동마다 상황·과제·행동·결과·배움으로 나누고, 활동 사이의 연결을
              찾았습니다.
            </p>
          </div>
          {book && (
            <button className="btn btn-ghost text-sm" onClick={regenerate}>
              <RotateCcw className="size-4" aria-hidden />
              카드 다시 만들기
            </button>
          )}
        </div>

        {loading && (
          <div className="card mt-8 grid min-h-72 place-items-center p-8 text-center">
            <div>
              <LoaderCircle className="mx-auto size-10 animate-spin text-amber" aria-hidden />
              <p className="mt-4 text-lg font-bold text-white">생기부를 STAR-L 카드로 분해하는 중…</p>
              <p className="mt-1 text-sm">생기부 분량에 따라 1~2분 걸릴 수 있습니다.</p>
            </div>
          </div>
        )}

        {error && (
          <div role="alert" className="mt-8 rounded-xl border-2 border-danger p-5 text-danger">
            <p className="font-bold">{error}</p>
            <button className="btn btn-danger mt-3" onClick={() => window.location.reload()}>
              다시 시도
            </button>
          </div>
        )}

        {book && (
          <>
            {book.engine === 'mock' && (
              <p className="mt-6 flex gap-2 rounded-xl border-2 border-amber/60 px-4 py-3 text-sm text-amber">
                <TriangleAlert className="size-5 shrink-0" aria-hidden />
                {record.sample
                  ? '데모 모드입니다. 샘플 생기부에 맞춰 미리 작성된 카드를 보여 주며, 튜터는 고정 문형으로 답합니다.'
                  : '데모 모드입니다. 카드는 문장을 기계적으로 나눈 것이고 튜터는 고정 문형으로 답합니다. API 키를 연결하면 실제 분석이 제공됩니다.'}
              </p>
            )}

            {book.cards.length === 0 ? (
              <p className="card mt-8 p-8 text-center">
                생기부에서 카드로 만들 활동을 찾지 못했습니다. 텍스트가 제대로 추출된 PDF인지 확인해 주세요.
              </p>
            ) : (
              <div className="mt-6 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)]">
                <section className="order-2 space-y-4 lg:order-1">
                  <div role="radiogroup" aria-label="학년 필터" className="flex flex-wrap gap-2">
                    {[null, ...grades].map((g) => (
                      <button
                        key={g ?? 'all'}
                        role="radio"
                        aria-checked={grade === g}
                        onClick={() => setGrade(g)}
                        className={`min-h-11 rounded-xl border-2 px-4 font-bold transition-colors ${
                          grade === g ? 'border-amber bg-amber text-obsidian' : 'border-line text-white hover:border-sage-light'
                        }`}
                      >
                        {g === null ? `전체 ${book.cards.length}` : `${g}학년`}
                      </button>
                    ))}
                  </div>
                  {cards.map((card) => (
                    <Card
                      key={card.id}
                      card={card}
                      recordId={record.id}
                      selected={selected === card.id}
                      chatOpen={openChats.has(card.id)}
                      onSelect={() => setSelected(card.id)}
                      onToggleChat={() => toggleChat(card.id)}
                    />
                  ))}
                </section>

                <aside className="card order-1 p-4 lg:sticky lg:top-20 lg:order-2">
                  <p className="eyebrow">3년 지식 노드 그래프</p>
                  <p className="mt-1 text-sm">노드를 누르면 해당 카드로 이동하고, 이어진 활동과 연결 이유가 표시됩니다.</p>
                  <div className="mt-2">
                    <NodeGraph cards={book.cards} links={book.links} selected={selected} onSelect={selectFromGraph} />
                  </div>
                  {book.links.length === 0 && (
                    <p className="text-center text-sm">활동 사이의 연결을 찾지 못했습니다.</p>
                  )}
                </aside>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  )
}

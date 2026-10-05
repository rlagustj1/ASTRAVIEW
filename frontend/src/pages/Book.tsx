import { Button, Card, Chip, Disclosure, Spinner, ToggleButton, ToggleButtonGroup } from '@heroui/react'
import { MessageCircle, Pin, RotateCcw, Star } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Navigate } from 'react-router-dom'
import NodeGraph from '../components/NodeGraph'
import TopBar from '../components/TopBar'
import TutorChat from '../components/TutorChat'
import { ConfirmDialog, Notice } from '../components/ui'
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

function StarLCard({
  card,
  recordId,
  selected,
  chatOpen,
  onSelect,
  onChatChange,
}: {
  card: StarCard
  recordId: string
  selected: boolean
  chatOpen: boolean
  onSelect: () => void
  onChatChange: (open: boolean) => void
}) {
  return (
    <Card
      id={`card-${card.id}`}
      className={`scroll-mt-24 gap-0 overflow-hidden p-0 transition-colors ${selected ? 'border-amber' : ''}`}
      onClick={onSelect}
    >
      <Card.Header className="flex-row items-start gap-3 border-b-2 border-border p-4 sm:px-6">
        <Pin className="mt-1 size-5 shrink-0 text-amber" aria-hidden />
        <div className="min-w-0">
          <Card.Title className="font-display text-lg leading-snug font-black">{card.title}</Card.Title>
          <div className="mt-2 flex flex-wrap gap-2">
            {card.grade > 0 && (
              <Chip size="sm" color="success" variant="soft">
                {card.grade}학년
              </Chip>
            )}
            <Chip size="sm" variant="secondary">
              {card.category}
            </Chip>
            {card.subject && (
              <Chip size="sm" variant="tertiary">
                {card.subject}
              </Chip>
            )}
          </div>
        </div>
      </Card.Header>

      <dl>
        {ROWS.map((row) => {
          const core = row.key === 'learning'
          return (
            <div
              key={row.key}
              className={`grid grid-cols-[2.5rem_1fr] gap-x-3 border-b-2 border-border px-4 py-3 sm:grid-cols-[7rem_1fr] sm:px-6 ${
                core ? 'bg-warning-soft' : ''
              }`}
            >
              <dt className={`flex items-baseline gap-2 font-bold ${core ? 'text-amber' : 'text-sage-light'}`}>
                <span className="font-display text-lg font-black">[{row.letter}]</span>
                <span className="hidden text-sm sm:inline">{row.name}</span>
              </dt>
              <dd className={`leading-relaxed ${core ? 'font-semibold text-foreground' : 'text-muted'}`}>
                {core && (
                  <span className="mr-2 inline-flex items-center gap-1 align-middle text-xs font-black text-amber">
                    <Star className="size-4 fill-amber" aria-hidden />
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
        <div className="space-y-3 border-b-2 border-border px-4 py-3 sm:px-6">
          {card.keywords.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {card.keywords.map((k) => (
                <Chip key={k} size="sm" variant="secondary">
                  #{k}
                </Chip>
              ))}
            </div>
          )}
          {card.expected_questions.length > 0 && (
            <div>
              <p className="text-xs font-bold text-sage-light">예상 질문</p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-sm leading-relaxed text-muted marker:text-sage-light">
                {card.expected_questions.map((q) => (
                  <li key={q}>{q}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* 카드 선택(onSelect)과 겹치지 않게 튜터 영역의 클릭은 여기서 멈춘다. */}
      <div onClick={(e) => e.stopPropagation()}>
        <Disclosure isExpanded={chatOpen} onExpandedChange={onChatChange}>
          <Disclosure.Heading>
            <Button slot="trigger" variant="ghost" fullWidth className="h-12 justify-start rounded-none px-4 sm:px-6">
              <MessageCircle className="size-5 text-sage-light" aria-hidden />
              이 개념/활동에 대해 AI에게 바로 물어보기
              <Disclosure.Indicator className="ml-auto" />
            </Button>
          </Disclosure.Heading>
          <Disclosure.Content>
            <Disclosure.Body className="border-t-2 border-border bg-surface-secondary p-4">
              {/* 펼친 카드만 대화를 불러온다. */}
              {chatOpen && <TutorChat recordId={recordId} cardId={card.id} />}
            </Disclosure.Body>
          </Disclosure.Content>
        </Disclosure>
      </div>
    </Card>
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
  const [confirmRegenerate, setConfirmRegenerate] = useState(false)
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

  const setChat = (id: string, open: boolean) =>
    setOpenChats((prev) => {
      const next = new Set(prev)
      if (open) next.add(id)
      else next.delete(id)
      return next
    })

  const cards = book?.cards.filter((c) => grade === null || c.grade === grade) ?? []
  const grades = [1, 2, 3].filter((g) => book?.cards.some((c) => c.grade === g))

  return (
    <div className="min-h-dvh">
      <TopBar title="AstraBook" />
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-12">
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
            <Button variant="outline" size="sm" onPress={() => setConfirmRegenerate(true)}>
              <RotateCcw className="size-4" aria-hidden />
              카드 다시 만들기
            </Button>
          )}
        </div>

        {loading && (
          <Card className="mt-8 min-h-72 items-center justify-center p-8 text-center">
            <Spinner size="xl" color="warning" />
            <p className="mt-4 text-lg font-bold text-foreground">생기부를 STAR-L 카드로 분해하는 중…</p>
            <p className="text-sm text-muted">생기부 분량에 따라 1~2분 걸릴 수 있습니다.</p>
          </Card>
        )}

        {error && (
          <div className="mt-8 flex flex-col items-start gap-3">
            <Notice status="danger" title={error} />
            <Button variant="outline" onPress={() => window.location.reload()}>
              다시 시도
            </Button>
          </div>
        )}

        {book && (
          <>
            {book.engine === 'mock' && (
              <Notice status="warning" title="데모 모드입니다" className="mt-6">
                {record.sample
                  ? '샘플 생기부에 맞춰 미리 작성된 카드를 보여 주며, 튜터는 고정 문형으로 답합니다.'
                  : '카드는 문장을 기계적으로 나눈 것이고 튜터는 고정 문형으로 답합니다. API 키를 연결하면 실제 분석이 제공됩니다.'}
              </Notice>
            )}

            {book.cards.length === 0 ? (
              <Card className="mt-8 p-8 text-center text-muted">
                생기부에서 카드로 만들 활동을 찾지 못했습니다. 텍스트가 제대로 추출된 PDF인지 확인해 주세요.
              </Card>
            ) : (
              <div className="mt-6 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)]">
                <section className="order-2 flex flex-col gap-4 lg:order-1">
                  <ToggleButtonGroup
                    aria-label="학년 필터"
                    selectionMode="single"
                    disallowEmptySelection
                    selectedKeys={[grade === null ? 'all' : String(grade)]}
                    onSelectionChange={(keys) => {
                      const [key] = keys
                      if (key !== undefined) setGrade(key === 'all' ? null : Number(key))
                    }}
                  >
                    <ToggleButton id="all">전체 {book.cards.length}</ToggleButton>
                    {grades.map((g) => (
                      <ToggleButton key={g} id={String(g)}>
                        <ToggleButtonGroup.Separator />
                        {g}학년
                      </ToggleButton>
                    ))}
                  </ToggleButtonGroup>
                  {cards.map((card) => (
                    <StarLCard
                      key={card.id}
                      card={card}
                      recordId={record.id}
                      selected={selected === card.id}
                      chatOpen={openChats.has(card.id)}
                      onSelect={() => setSelected(card.id)}
                      onChatChange={(open) => setChat(card.id, open)}
                    />
                  ))}
                </section>

                <Card className="order-1 gap-2 p-4 lg:sticky lg:top-20 lg:order-2">
                  <p className="eyebrow">3년 지식 노드 그래프</p>
                  <p className="text-sm text-muted">노드를 누르면 해당 카드로 이동하고, 이어진 활동과 연결 이유가 표시됩니다.</p>
                  <NodeGraph cards={book.cards} links={book.links} selected={selected} onSelect={selectFromGraph} />
                  {book.links.length === 0 && (
                    <p className="text-center text-sm text-muted">활동 사이의 연결을 찾지 못했습니다.</p>
                  )}
                </Card>
              </div>
            )}
          </>
        )}
      </main>

      <ConfirmDialog
        isOpen={confirmRegenerate}
        onOpenChange={setConfirmRegenerate}
        title="카드를 다시 만들까요?"
        confirmLabel="다시 만들기"
        onConfirm={regenerate}
        danger
      >
        지금의 카드와 튜터 대화가 모두 지워지고, 생기부를 처음부터 다시 분석합니다.
      </ConfirmDialog>
    </div>
  )
}

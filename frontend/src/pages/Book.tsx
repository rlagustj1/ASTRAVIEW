import { Card, Chip, Spinner } from '@heroui/react'
import { ArrowRight, ChevronRight } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import NodeGraph from '../components/NodeGraph'
import TopBar from '../components/TopBar'
import { ButtonLink, Notice } from '../components/ui'
import { api } from '../lib/api'
import { useApp } from '../lib/store'
import type { BookOverview, EntrySummary } from '../lib/types'

const SECTION_SHORT: Record<string, string> = {
  '창의적 체험활동': '창체',
  '교과 세특': '세특',
  '행동특성 및 종합의견': '행특',
}

const POLL_MS = 4000

function Risk({ entry }: { entry: EntrySummary }) {
  if (!entry.risk) return null
  return (
    <Chip size="sm" variant="soft" color={entry.risk === 'high' ? 'danger' : 'warning'} title={entry.risk_reason}>
      {entry.risk === 'high' ? '먼저 볼 것' : '질문 예상'}
    </Chip>
  )
}

function Status({ entry }: { entry: EntrySummary }) {
  if (entry.status === 'running')
    return (
      <Chip size="sm" variant="soft" color="accent">
        <Spinner size="sm" color="current" />
        분석 중
      </Chip>
    )
  if (entry.status === 'new')
    return (
      <Chip size="sm" variant="tertiary">
        미분석
      </Chip>
    )
  return (
    <>
      <Chip size="sm" variant="soft" color="success">
        개념 {entry.concepts}
      </Chip>
      {entry.faults > 0 && (
        <Chip size="sm" variant="soft" color="warning">
          오개념 {entry.faults}건
        </Chip>
      )}
    </>
  )
}

/** AstraBook 입구. 생기부처럼 학년·과목별로 항목을 늘어놓고, 누르면 그 항목의 대시보드로 간다. */
export default function Book() {
  const { record } = useApp()
  const navigate = useNavigate()
  const [book, setBook] = useState<BookOverview | null>(null)
  const [error, setError] = useState<string | null>(null)

  const scanStarted = useRef<string | null>(null)

  const recordId = record?.id
  const anyRunning =
    (book?.entries.some((e) => e.status === 'running') ?? false) || book?.scan.status === 'running'

  useEffect(() => {
    if (!recordId) return
    let alive = true
    const load = () =>
      api
        .getBook(recordId)
        .then((b) => alive && setBook(b))
        .catch((e: Error) => alive && setError(e.message))
    void load()
    // 분석이 돌고 있는 항목이 있으면 끝날 때까지 목록을 새로 받아 온다.
    const timer = anyRunning ? window.setInterval(load, POLL_MS) : 0
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [recordId, anyRunning])

  // 처음 들어온 생기부는 전체를 한 번 훑어, 어디부터 볼지와 과목 사이의 모순을 찾아 둔다.
  const scanStatus = book?.scan.status
  useEffect(() => {
    if (!recordId || scanStatus !== 'new' || scanStarted.current === recordId) return
    scanStarted.current = recordId
    setBook((b) => (b ? { ...b, scan: { ...b.scan, status: 'running' } } : b))
    // 결과는 목록을 다시 받아 올 때 함께 온다. 실패하면 목록은 그대로 쓸 수 있으므로 조용히 넘어간다.
    api.scanBook(recordId).catch(() => {})
  }, [recordId, scanStatus])

  if (!record) return <Navigate to="/setup?next=book" replace />

  const urgent = book?.entries.filter((e) => e.risk === 'high') ?? []
  const grades = [1, 2, 3, 0].filter((g) => book?.entries.some((e) => e.grade === g))
  const done = book?.entries.filter((e) => e.status === 'ready').length ?? 0

  return (
    <div className="min-h-dvh">
      <TopBar title="AstraBook" />
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-12">
        <p className="eyebrow">생기부 파헤치기</p>
        <h1 className="mt-2 text-3xl font-bold sm:text-4xl">과목 하나씩, 내 기록을 내 것으로</h1>
        <p className="mt-2 leading-relaxed">
          {record.university} {record.department} · 과목을 누르면 원문 속 개념과 탐구, 면접관의 시선, 오개념을 한 화면에서
          공부할 수 있습니다.
        </p>

        {error && <Notice status="danger" title={error} className="mt-6" />}
        {book?.engine === 'mock' && (
          <Notice status="warning" title="데모 모드입니다" className="mt-6">
            분석 내용은 화면 확인용 예시입니다. API 키를 연결하면 실제 분석이 제공됩니다.
          </Notice>
        )}

        {!book && !error && (
          <div className="mt-12 grid place-items-center">
            <Spinner size="xl" color="warning" aria-label="생기부 목록 불러오는 중" />
          </div>
        )}

        {book && book.entries.length === 0 && (
          <Card className="mt-8 p-8 text-center text-muted">
            생기부에서 과목별 기록을 찾지 못했습니다. 텍스트가 들어 있는 PDF인지 확인해 주세요.
          </Card>
        )}

        {book?.scan.status === 'running' && (
          <Card className="mt-6 flex-row items-center gap-3 p-4">
            <Spinner size="sm" color="warning" />
            <p className="text-sm text-muted">
              생기부 전체를 훑어 먼저 볼 과목과 과목 사이에 어긋나는 기록을 찾는 중입니다. 1분쯤 걸리며, 그동안 과목을 열어 봐도 됩니다.
            </p>
          </Card>
        )}

        {book && (urgent.length > 0 || book.scan.conflicts.length > 0) && (
          <div className={`mt-6 grid gap-4 ${urgent.length > 0 && book.scan.conflicts.length > 0 ? 'lg:grid-cols-2' : ''}`}>
            {urgent.length > 0 && (
              <Card className="gap-3 p-6">
                <p className="eyebrow">먼저 볼 과목 {urgent.length}개</p>
                <ul className="flex flex-col gap-3">
                  {urgent.map((entry) => (
                    <li key={entry.id}>
                      <Link to={`/book/${entry.id}`} className="group block">
                        <span className="flex items-center gap-2 font-semibold text-foreground group-hover:text-amber">
                          {entry.grade ? `${entry.grade}학년 ` : ''}
                          {entry.title}
                          <ArrowRight className="size-4" aria-hidden />
                        </span>
                        <span className="mt-1 block text-sm leading-relaxed text-muted">{entry.risk_reason}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
            {book.scan.conflicts.length > 0 && (
              <Card className="gap-3 p-6">
                <p className="eyebrow">과목 사이에 어긋나는 기록 {book.scan.conflicts.length}곳</p>
                <ul className="flex flex-col gap-4">
                  {book.scan.conflicts.map((c, i) => (
                    <li key={i}>
                      <p className="font-semibold text-foreground">{c.title}</p>
                      <p className="mt-1 text-sm leading-relaxed text-muted">{c.explanation}</p>
                      <p className="mt-2 flex flex-wrap gap-2">
                        <ButtonLink to={`/book/${c.a_entry}`} variant="outline" size="sm">
                          {c.a_label}
                        </ButtonLink>
                        <ButtonLink to={`/book/${c.b_entry}`} variant="outline" size="sm">
                          {c.b_label}
                        </ButtonLink>
                      </p>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>
        )}

        {book && book.entries.length > 0 && (
          <div className="mt-8 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
            <section className="order-2 flex flex-col gap-8 lg:order-1">
              {grades.map((grade) => (
                <div key={grade}>
                  <h2 className="text-xl font-bold">{grade ? `${grade}학년` : '학년 미상'}</h2>
                  <ul className="mt-3 flex flex-col gap-2">
                    {book.entries
                      .filter((e) => e.grade === grade)
                      .map((entry) => (
                        <li key={entry.id}>
                          <Link to={`/book/${entry.id}`} className="group block rounded-2xl">
                            <Card className="flex-row items-center gap-3 p-4 transition-colors group-hover:border-sage-light">
                              <Chip size="sm" variant="secondary" className="shrink-0">
                                {SECTION_SHORT[entry.section] ?? entry.section}
                              </Chip>
                              <span className="min-w-0 flex-1 truncate font-medium text-foreground">{entry.title}</span>
                              <span className="flex shrink-0 items-center gap-2">
                                <Risk entry={entry} />
                                <Status entry={entry} />
                              </span>
                              <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />
                            </Card>
                          </Link>
                        </li>
                      ))}
                  </ul>
                </div>
              ))}
            </section>

            <Card className="order-1 gap-2 p-4 lg:sticky lg:top-20 lg:order-2">
              <div className="flex items-baseline justify-between gap-3">
                <p className="eyebrow">공부한 만큼 자라는 그래프</p>
                <p className="text-sm text-muted tabular-nums">
                  {done} / {book.entries.length} 항목
                </p>
              </div>
              <p className="text-sm text-muted">
                {done === 0
                  ? '아직 학년만 있습니다. 과목을 하나 열어 공부하면 여기에 노드가 생기고, 같은 개념을 다룬 과목끼리 이어집니다.'
                  : '같은 개념을 다룬 과목끼리 이어집니다. 노드를 누르면 그 대시보드로 갑니다.'}
              </p>
              <NodeGraph nodes={book.graph.nodes} links={book.graph.links} onSelect={(id) => navigate(`/book/${id}`)} />
            </Card>
          </div>
        )}
      </main>
    </div>
  )
}

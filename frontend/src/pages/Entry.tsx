import { Button, Card, Chip, Spinner, Tabs, ToggleButton, ToggleButtonGroup, type Key } from '@heroui/react'
import { ArrowLeft, MessageCircle, RotateCcw, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import Critique from '../components/Critique'
import { math } from '../components/Rich'
import SourceText from '../components/SourceText'
import TopBar from '../components/TopBar'
import TutorChat from '../components/TutorChat'
import { ButtonLink, Notice } from '../components/ui'
import { api } from '../lib/api'
import { useApp } from '../lib/store'
import type { EntryDetail, StarItem, Track } from '../lib/types'

const POLL_MS = 3000

/** 받침 유무에 맞는 조사를 고른다. 한글로 끝나지 않으면 받침 없는 쪽을 쓴다. */
function josa(word: string, withFinal: string, withoutFinal: string) {
  const code = word.charCodeAt(word.length - 1)
  const hasFinal = code >= 0xac00 && code <= 0xd7a3 && (code - 0xac00) % 28 !== 0
  return hasFinal ? withFinal : withoutFinal
}

const STAR_ROWS: { key: keyof Omit<StarItem, 'title'>; letter: string; name: string }[] = [
  { key: 'situation', letter: 'S', name: 'Situation' },
  { key: 'task', letter: 'T', name: 'Task' },
  { key: 'action', letter: 'A', name: 'Action' },
  { key: 'result', letter: 'R', name: 'Result' },
  { key: 'learning', letter: 'L', name: 'Learning' },
]

function StarPanel({
  star,
  busy,
  onGenerate,
}: {
  star: EntryDetail['star']
  busy: boolean
  onGenerate: () => void
}) {
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm leading-relaxed text-muted">
        이 기록을 면접에서 이야기로 풀어 말할 수 있도록 상황·과제·행동·결과·배움 순서의 답변 뼈대로 정리합니다.
      </p>
      {star?.items.map((item) => (
        <div key={item.title} className="overflow-hidden rounded-xl border-2 border-border bg-background">
          <p className="border-b-2 border-border px-4 py-3 font-semibold text-foreground">{item.title}</p>
          <dl>
            {STAR_ROWS.map((row) => {
              const core = row.key === 'learning'
              return (
                <div
                  key={row.key}
                  className={`grid grid-cols-[2.5rem_1fr] gap-x-3 border-b-2 border-border px-4 py-3 last:border-b-0 ${core ? 'bg-warning-soft' : ''}`}
                >
                  <dt className={`font-display text-lg font-semibold ${core ? 'text-amber' : 'text-sage-light'}`} title={row.name}>
                    [{row.letter}]
                  </dt>
                  <dd className={`leading-relaxed ${core ? 'text-foreground' : 'text-muted'}`}>{math(item[row.key])}</dd>
                </div>
              )
            })}
          </dl>
        </div>
      ))}
      <Button variant={star ? 'outline' : 'primary'} size="sm" className="self-start" onPress={onGenerate} isDisabled={busy}>
        {busy ? <Spinner size="sm" color="current" /> : star ? <RotateCcw className="size-4" aria-hidden /> : <Sparkles className="size-4" aria-hidden />}
        {busy ? '정리하는 중…' : star ? '다시 만들기' : 'STAR-L 뼈대 만들기'}
      </Button>
    </div>
  )
}

/** 과목(또는 창체 영역) 하나의 학습 대시보드. 처음 열 때 분석하고 서버에 저장한다. */
export default function Entry() {
  const { record } = useApp()
  const { entryId = '' } = useParams()
  const recordId = record?.id

  const [detail, setDetail] = useState<EntryDetail | null>(null)
  const [analyzing, setAnalyzing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Key>('chat')
  const [track, setTrack] = useState<Track>('stem')
  const [practice, setPractice] = useState<{ nonce: number; text: string } | null>(null)
  const [activeConcept, setActiveConcept] = useState<number | null>(null)
  const [starBusy, setStarBusy] = useState(false)
  const started = useRef<string | null>(null)
  const alive = useRef(true)

  const analyze = async (chosen: Track | null) => {
    if (!recordId) return
    setAnalyzing(true)
    setError(null)
    try {
      const dashboard = await api.analyzeEntry(recordId, entryId, chosen)
      if (!alive.current) return
      setDetail((d) => (d ? { ...d, status: 'ready', dashboard } : d))
      setTrack(dashboard.track)
    } catch (e) {
      if (!alive.current) return
      // 다른 탭이나 이전 방문에서 이미 분석을 시작했을 수 있다. 서버 상태를 다시 본다.
      const fresh = await api.getEntry(recordId, entryId).catch(() => null)
      if (!alive.current) return
      if (fresh) setDetail(fresh)
      if (!fresh || (fresh.status !== 'running' && !fresh.dashboard)) setError((e as Error).message)
    } finally {
      if (alive.current) setAnalyzing(false)
    }
  }

  useEffect(() => {
    alive.current = true
    if (!recordId) return
    setDetail(null)
    setError(null)
    setTab('chat')
    api
      .getEntry(recordId, entryId)
      .then((d) => {
        if (!alive.current) return
        setDetail(d)
        if (d.dashboard) setTrack(d.dashboard.track)
        // 처음 여는 항목은 바로 분석을 시작한다. StrictMode의 이중 실행으로 두 번 요청하지 않게 한다.
        const key = `${recordId}:${entryId}`
        if (d.status === 'new' && started.current !== key) {
          started.current = key
          void analyze(null)
        }
      })
      .catch((e: Error) => alive.current && setError(e.message))
    return () => {
      alive.current = false
    }
    // analyze는 렌더마다 새로 만들어지므로 의존성에 넣지 않는다.
  }, [recordId, entryId])

  // 이전 방문에서 시작한 분석이 아직 돌고 있으면 끝날 때까지 기다린다.
  const waiting = detail?.status === 'running' && !analyzing
  useEffect(() => {
    if (!waiting || !recordId) return
    const timer = window.setInterval(() => {
      api
        .getEntry(recordId, entryId)
        .then((d) => alive.current && setDetail(d))
        .catch(() => {})
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [waiting, recordId, entryId])

  if (!record) return <Navigate to="/setup?next=book" replace />

  const entry = detail?.entry
  const dashboard = detail?.dashboard ?? null
  const working = analyzing || waiting

  const ask = (text: string) => {
    setPractice({ nonce: Date.now(), text })
    setTab('chat')
  }

  const jumpToConcept = (n: number) => {
    setActiveConcept(n)
    document.getElementById(`concept-${n}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  const makeStar = async () => {
    setStarBusy(true)
    try {
      const star = await api.starEntry(record.id, entryId)
      if (alive.current) setDetail((d) => (d ? { ...d, star } : d))
    } catch (e) {
      if (alive.current) setError((e as Error).message)
    } finally {
      if (alive.current) setStarBusy(false)
    }
  }

  return (
    <div className="min-h-dvh">
      <TopBar title="AstraBook" />
      <main className="mx-auto max-w-screen-2xl px-4 py-8 sm:px-6">
        <ButtonLink to="/book" variant="ghost" size="sm">
          <ArrowLeft className="size-4" aria-hidden />
          과목 목록
        </ButtonLink>

        {!entry && !error && (
          <div className="mt-12 grid place-items-center">
            <Spinner size="xl" color="warning" aria-label="기록 불러오는 중" />
          </div>
        )}
        {error && <Notice status="danger" title={error} className="mt-4" />}

        {entry && (
          <>
            <p className="eyebrow mt-4">
              {entry.grade ? `${entry.grade}학년 · ` : ''}
              {entry.section}
            </p>
            <h1 className="mt-2 text-3xl font-bold sm:text-4xl">{entry.title}</h1>

            {dashboard?.engine === 'mock' && (
              <Notice status="warning" title="데모 엔진으로 만든 예시입니다" className="mt-4">
                표시된 개념과 비평은 화면 확인용입니다. API 키를 연결하면 실제 분석이 제공됩니다.
              </Notice>
            )}

            <div className="mt-6 grid items-start gap-4 lg:grid-cols-2">
              {/* 왼쪽: 원문 → 개념 → 내가 한 활동 */}
              <div className="flex min-w-0 flex-col gap-4">
                <Card className="gap-4 p-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="eyebrow">생기부 원문</p>
                    {dashboard && (
                      <ul className="flex items-center gap-4 text-xs text-muted">
                        <li className="flex items-center gap-2">
                          <span className="size-3 rounded-sm bg-accent" aria-hidden />
                          개념
                        </li>
                        <li className="flex items-center gap-2">
                          <span className="size-3 rounded-sm bg-amber" aria-hidden />
                          탐구·보고서 주제
                        </li>
                      </ul>
                    )}
                  </div>
                  <SourceText
                    text={entry.text}
                    concepts={dashboard?.concepts ?? []}
                    topics={dashboard?.topics ?? []}
                    onConcept={jumpToConcept}
                  />
                </Card>

                {working && !dashboard && (
                  <Card className="items-center gap-2 p-8 text-center">
                    <Spinner size="xl" color="warning" />
                    <p className="mt-2 text-lg font-medium text-foreground">이 기록을 전공 교수의 눈으로 읽는 중…</p>
                    <p className="text-sm text-muted">1분쯤 걸립니다. 다른 화면으로 나가도 계속 진행되고 저장됩니다.</p>
                  </Card>
                )}

                {dashboard && (
                  <>
                    <Card className="gap-4 p-6">
                      <p className="eyebrow">개념 {dashboard.concepts.length}개</p>
                      {dashboard.concepts.length === 0 && (
                        <p className="text-sm text-muted">이 기록에서 따로 짚을 학문적 개념을 찾지 못했습니다.</p>
                      )}
                      <ol className="flex flex-col gap-3">
                        {dashboard.concepts.map((c) => (
                          <li
                            key={c.n}
                            id={`concept-${c.n}`}
                            className={`scroll-mt-24 rounded-xl border-2 bg-background p-4 transition-colors ${
                              activeConcept === c.n ? 'border-amber' : 'border-border'
                            }`}
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-accent font-medium text-foreground">
                                {c.n}
                              </span>
                              <span className="font-semibold text-foreground">{c.name}</span>
                              <Chip size="sm" variant={c.level === 'out' ? 'soft' : 'tertiary'} color={c.level === 'out' ? 'warning' : 'default'}>
                                {c.level === 'out' ? '교육과정 밖' : '교육과정 안'}
                              </Chip>
                            </div>
                            <p className="mt-3 leading-relaxed text-muted">{math(c.explanation)}</p>
                            <p className={`mt-2 text-sm leading-relaxed ${c.level === 'out' ? 'text-amber' : 'text-muted'}`}>{math(c.level_note)}</p>
                            <Button
                              variant="outline"
                              size="sm"
                              className="mt-3"
                              onPress={() => ask(`개념 ${c.n}번 ‘${c.name}’${josa(c.name, '을', '를')} 제가 이해했는지 확인하고 싶어요. 먼저 쉽게 설명해 주시고, 제가 다시 설명해 보게 질문해 주세요.`)}
                            >
                              <MessageCircle className="size-4" aria-hidden />
                              이 개념 물어보기
                            </Button>
                          </li>
                        ))}
                      </ol>
                    </Card>

                    <Card className="gap-4 p-6">
                      <p className="eyebrow">내가 한 활동</p>
                      {dashboard.topics.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {dashboard.topics.map((t) => (
                            <Chip key={t.n} size="sm" variant="soft" color="warning">
                              {t.title}
                            </Chip>
                          ))}
                        </div>
                      )}
                      <p className="leading-loose text-foreground">{math(dashboard.activity)}</p>
                    </Card>
                  </>
                )}
              </div>

              {/* 오른쪽: 튜터 · 비평과 면접 · STAR-L */}
              <Card className="min-w-0 gap-4 p-4 sm:p-6 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto">
                {!dashboard ? (
                  <p className="p-4 text-center text-sm text-muted">분석이 끝나면 AI 튜터와 비평, 면접 대비가 여기에 열립니다.</p>
                ) : (
                  <Tabs selectedKey={tab} onSelectionChange={setTab}>
                    <Tabs.ListContainer>
                      <Tabs.List aria-label="대시보드 보기">
                        <Tabs.Tab id="chat">
                          AI 튜터
                          <Tabs.Indicator />
                        </Tabs.Tab>
                        <Tabs.Tab id="critique">
                          비평·면접
                          {dashboard.faults.length > 0 && (
                            <Chip size="sm" variant="soft" color="warning" className="ml-2">
                              {dashboard.faults.length}
                            </Chip>
                          )}
                          <Tabs.Indicator />
                        </Tabs.Tab>
                        <Tabs.Tab id="star">
                          STAR-L
                          <Tabs.Indicator />
                        </Tabs.Tab>
                      </Tabs.List>
                    </Tabs.ListContainer>

                  </Tabs>
                )}

                {dashboard && (
                  <>
                    {/* 탭을 바꿔도 대화와 진행 중인 응답이 끊기지 않도록, 패널은 지우지 않고 숨기기만 한다. */}
                    <div className={tab === 'chat' ? '' : 'hidden'}>
                      <TutorChat recordId={record.id} entryId={entry.id} practice={practice} />
                    </div>

                    <div className={tab === 'critique' ? 'flex flex-col gap-8' : 'hidden'}>
                      <Critique
                        dashboard={dashboard}
                        conflicts={detail?.conflicts ?? []}
                        onPractice={(question) =>
                          ask(`면접관의 말로 연습하고 싶어요. “${question}” 면접관처럼 이 말을 던져 주시고, 제가 답하면 평가해 주세요.`)
                        }
                      />
                      <div className="flex flex-wrap items-center gap-3 border-t-2 border-border pt-4">
                        <span className="text-sm text-muted">분석 기준</span>
                        <ToggleButtonGroup
                          aria-label="분석 계열"
                          size="sm"
                          selectionMode="single"
                          disallowEmptySelection
                          isDisabled={working}
                          selectedKeys={[track]}
                          onSelectionChange={(keys) => {
                            const [key] = keys
                            if (key !== undefined) setTrack(key as Track)
                          }}
                        >
                          <ToggleButton id="stem">이과</ToggleButton>
                          <ToggleButton id="humanities">
                            <ToggleButtonGroup.Separator />
                            문과
                          </ToggleButton>
                        </ToggleButtonGroup>
                        <Button variant="outline" size="sm" onPress={() => analyze(track)} isDisabled={working}>
                          {working ? <Spinner size="sm" color="current" /> : <RotateCcw className="size-4" aria-hidden />}
                          {working ? '다시 분석하는 중…' : '다시 분석'}
                        </Button>
                      </div>
                    </div>

                    <div className={tab === 'star' ? '' : 'hidden'}>
                      <StarPanel star={detail?.star ?? null} busy={starBusy} onGenerate={makeStar} />
                    </div>
                  </>
                )}
              </Card>
            </div>
          </>
        )}
      </main>
    </div>
  )
}

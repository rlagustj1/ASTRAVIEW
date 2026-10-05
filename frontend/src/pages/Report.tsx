import { Accordion, Button, Card, Chip, Spinner, type Key } from '@heroui/react'
import { ArrowRight, BookOpen, Download, Printer, RotateCcw } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useParams } from 'react-router-dom'
import RadarChart from '../components/RadarChart'
import TopBar from '../components/TopBar'
import { ButtonLink, Notice } from '../components/ui'
import { api } from '../lib/api'
import { getRecording } from '../lib/store'
import type { Report as ReportData, TimelineEvent } from '../lib/types'
import { useMeta } from '../lib/useMeta'

const EVENT_STYLE: Record<TimelineEvent['type'], { label: string; color: string }> = {
  question: { label: '질문', color: 'var(--color-sage-light)' },
  gaze: { label: '시선 이탈', color: 'var(--color-amber)' },
  filler: { label: '추임새', color: '#ffffff' },
}

const TYPE_LABEL = { basic: '기본', deep: '심층', major: '전공' }

function clock(seconds: number) {
  const s = Math.max(0, Math.floor(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function download(filename: string, href: string) {
  const a = document.createElement('a')
  a.href = href
  a.download = filename
  a.click()
}

function toMarkdown(r: ReportData, professorName: (id: number) => string): string {
  const s = r.scores
  const lines = [
    `# AstraView 면접 리포트`,
    ``,
    `- 지원: ${r.record.university} ${r.record.department} (${r.record.admission_type})`,
    `- 난이도: ${r.difficulty.name} (${r.difficulty.ko}) — ${r.difficulty.concept}`,
    `- 일시: ${new Date(r.created_at * 1000).toLocaleString('ko-KR')}`,
    r.engine === 'mock' ? `- ⚠ 데모 엔진으로 생성된 참고용 리포트입니다.` : '',
    ``,
    `## 종합 ${r.overall}점`,
    ``,
    `| 논리성 | 생기부 정합성 | 비언어적 자세 | 학술적 깊이 |`,
    `| :-: | :-: | :-: | :-: |`,
    `| ${s.logic} | ${s.consistency} | ${s.nonverbal ?? '측정 안 됨'} | ${s.depth} |`,
    ``,
    r.summary,
    ``,
    `### 잘한 점`,
    ...r.strengths.map((x) => `- ${x}`),
    ``,
    `### 보완할 점`,
    ...r.improvements.map((x) => `- ${x}`),
    ``,
  ]
  if (r.contradictions.length) {
    lines.push(`### 생기부와 어긋난 지점`)
    for (const c of r.contradictions)
      lines.push(`- **Q${c.answer_index + 1}** 답변: “${c.said}” ↔ 기록: “${c.record}” — ${c.comment}`)
    lines.push('')
  }
  lines.push(
    `### 비언어적 지표`,
    `- 시선 이탈: ${r.nonverbal.camera ? `${r.nonverbal.gaze_away}회` : '측정 안 됨'}`,
    `- 추임새: ${r.nonverbal.fillers}회`,
    `- 답변 속도: ${r.nonverbal.pace ? `${r.nonverbal.pace}음절/분 (${r.nonverbal.pace_label})` : '측정 안 됨'}`,
    ``,
    `## 문항별 피드백`,
    ``,
  )
  for (const t of r.turns) {
    lines.push(
      `### Q${t.index + 1}. [${TYPE_LABEL[t.type]}${t.is_followup ? '·꼬리질문' : ''}] ${professorName(t.professor)} — ${t.score}점`,
      ``,
      `> ${t.question}`,
      ``,
      `**내 답변**: ${t.answer || '(무응답)'}`,
      ``,
      `**질문 의도**: ${t.intent}`,
      t.evidence ? `\n**생기부 근거**: ${t.evidence}` : '',
      ``,
      `**피드백**: ${t.feedback}`,
      ``,
      `**더 나은 답변의 뼈대**: ${t.better_answer}`,
      ``,
    )
  }
  return lines.join('\n')
}

function Player({ report }: { report: ReportData }) {
  const recording = getRecording(report.session_id)
  const video = useRef<HTMLVideoElement>(null)
  const [time, setTime] = useState(0)
  const duration = Math.max(report.duration_sec, 1)

  const seek = (t: number) => {
    if (!video.current) return
    video.current.currentTime = Math.max(0, t - 1)
    void video.current.play().catch(() => {})
  }

  return (
    <Card className="gap-0 overflow-hidden p-0">
      {recording ? (
        <video
          ref={video}
          src={recording.url}
          controls
          playsInline
          className="aspect-video w-full bg-background"
          onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => {
            // MediaRecorder로 만든 webm은 길이 정보가 없어 탐색이 안 된다. 끝까지 한 번 보내 길이를 확정시킨다.
            const el = e.currentTarget
            if (el.duration === Infinity) {
              el.currentTime = 1e101
              el.addEventListener('timeupdate', () => (el.currentTime = 0), { once: true })
            }
          }}
        />
      ) : (
        <div className="grid min-h-32 place-items-center bg-background p-6 text-center text-sm text-muted">
          <p>
            녹화 영상은 이 기기의 탭 메모리에만 보관되어, 새로고침하거나 카메라 없이 진행한 경우에는 재생할 수 없습니다.
            <br />
            아래 타임라인에서 발생 지점은 계속 확인할 수 있습니다.
          </p>
        </div>
      )}

      <div className="p-4">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-foreground">타임라인</span>
          <span className="text-muted tabular-nums">
            {clock(time)} / {clock(duration)}
          </span>
        </div>
        <div className="relative mt-8 h-2 rounded-full bg-default">
          <div className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: `${Math.min(100, (time / duration) * 100)}%` }} />
          {report.events.map((e, i) => {
            const style = EVENT_STYLE[e.type]
            const question = e.type === 'question'
            return (
              <button
                key={i}
                onClick={() => seek(e.t)}
                disabled={!recording}
                title={`${clock(e.t)} ${e.label}`}
                aria-label={`${clock(e.t)} ${e.label}${recording ? '로 이동' : ''}`}
                className={`absolute -translate-x-1/2 disabled:cursor-default ${question ? '-top-5' : '-top-1'}`}
                style={{ left: `${Math.min(100, (e.t / duration) * 100)}%` }}
              >
                {question ? (
                  <span className="block text-xs leading-none font-semibold" style={{ color: style.color }}>
                    {e.label}
                    <span className="mx-auto mt-1 block h-4 w-0.5" style={{ background: style.color }} />
                  </span>
                ) : (
                  <span className="block size-4 rounded-full border-2 border-background" style={{ background: style.color }} />
                )}
              </button>
            )
          })}
        </div>
        <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
          {(['gaze', 'filler'] as const).map((type) => (
            <li key={type} className="flex items-center gap-2">
              <span className="size-2 rounded-full" style={{ background: EVENT_STYLE[type].color }} />
              {EVENT_STYLE[type].label} {report.events.filter((e) => e.type === type).length}곳
            </li>
          ))}
        </ul>
      </div>
    </Card>
  )
}

function Panel({ title, className = '', children }: { title: string; className?: string; children: ReactNode }) {
  return (
    <Card className={`gap-2 p-6 ${className}`}>
      <p className="eyebrow">{title}</p>
      <Card.Content className="text-muted">{children}</Card.Content>
    </Card>
  )
}

export default function Report() {
  const { sessionId = '' } = useParams()
  const { meta } = useMeta()
  const [report, setReport] = useState<ReportData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<Set<Key>>(new Set(['0']))

  useEffect(() => {
    let alive = true
    api
      .getReport(sessionId)
      .then((r) => alive && setReport(r))
      .catch((e: Error) => alive && setError(e.message))
    return () => {
      alive = false
    }
  }, [sessionId])

  // 인쇄할 때는 접힌 문항까지 모두 펼쳐서 내보낸다.
  useEffect(() => {
    if (!report) return
    const expandAll = () => setExpanded(new Set(report.turns.map((t) => String(t.index))))
    window.addEventListener('beforeprint', expandAll)
    return () => window.removeEventListener('beforeprint', expandAll)
  }, [report])

  const professorName = (id: number) => meta?.professors[id]?.name ?? `면접관 ${id + 1}`

  if (error)
    return (
      <div className="min-h-dvh">
        <TopBar title="피드백 리포트" />
        <main className="mx-auto flex max-w-3xl flex-col items-center gap-6 px-4 py-16">
          <Notice status="danger" title={error} />
          <ButtonLink to="/view" variant="primary">
            새 면접 시작하기
          </ButtonLink>
        </main>
      </div>
    )

  if (!report)
    return (
      <div className="grid min-h-dvh place-items-center">
        <Spinner size="xl" color="warning" aria-label="리포트 불러오는 중" />
      </div>
    )

  const recording = getRecording(report.session_id)
  const nv = report.nonverbal
  const exportMarkdown = () => {
    const blob = new Blob([toMarkdown(report, professorName)], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    download(`AstraView_리포트_${report.session_id}.md`, url)
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <div className="min-h-dvh">
      <div className="print:hidden">
        <TopBar title="피드백 리포트" />
      </div>
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-12">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">
              {report.difficulty.name} · {report.difficulty.concept}
            </p>
            <h1 className="mt-2 text-3xl font-bold sm:text-4xl">
              {report.record.university} {report.record.department}
            </h1>
            <p className="mt-1">
              {report.record.admission_type} · {report.turns.length}문항 · {clock(report.duration_sec)}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 print:hidden">
            <Button variant="primary" onPress={exportMarkdown}>
              <Download className="size-5" aria-hidden />
              리포트 추출하기
            </Button>
            {recording && (
              <Button
                variant="outline"
                onPress={() =>
                  download(`AstraView_면접_${report.session_id}.${recording.mime.includes('mp4') ? 'mp4' : 'webm'}`, recording.url)
                }
              >
                <Download className="size-5" aria-hidden />
                영상 저장
              </Button>
            )}
            <Button variant="outline" isIconOnly onPress={() => window.print()} aria-label="인쇄 또는 PDF로 저장">
              <Printer className="size-5" aria-hidden />
            </Button>
          </div>
        </div>

        {report.engine === 'mock' && (
          <Notice status="warning" title="데모 엔진으로 만든 리포트입니다" className="mt-6">
            점수는 답변 길이와 생기부 표현 겹침으로 계산한 참고값이며 실제 평가가 아닙니다.
          </Notice>
        )}

        <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <div className="print:hidden">
            <Player report={report} />
          </div>

          <Card className="gap-4 p-6">
            <div className="flex items-baseline justify-between">
              <p className="eyebrow">지표 리포트</p>
              <p className="text-sm text-muted">
                종합 <span className="font-display text-4xl font-bold text-foreground tabular-nums">{report.overall}</span>
                <span className="text-foreground"> / 100</span>
              </p>
            </div>
            <RadarChart
              axes={[
                { label: '논리성', value: report.scores.logic },
                { label: '생기부 정합성', value: report.scores.consistency },
                { label: '학술적 깊이', value: report.scores.depth },
                { label: '비언어적 자세', value: report.scores.nonverbal },
              ]}
            />
            <dl className="grid grid-cols-3 gap-2 text-center text-sm">
              {[
                { name: '시선 이탈', value: nv.camera ? `${nv.gaze_away}회` : '측정 안 됨' },
                { name: '추임새', value: nv.mic ? `${nv.fillers}회` : '측정 안 됨' },
                { name: '답변 속도', value: nv.pace ? `${nv.pace_label} · ${nv.pace}` : '측정 안 됨' },
              ].map((item) => (
                <div key={item.name} className="rounded-xl border-2 border-border p-2">
                  <dt className="text-muted">{item.name}</dt>
                  <dd className="font-semibold text-foreground tabular-nums">{item.value}</dd>
                </div>
              ))}
            </dl>
            <p className="text-xs leading-relaxed text-muted">
              추임새는 브라우저 음성 인식이 받아 적은 것만 셉니다. 인식기가 군말을 걸러 내는 경우가 많아 실제보다 적게 나올 수 있습니다.
            </p>
          </Card>
        </div>

        <section className="mt-4 grid gap-4 lg:grid-cols-3">
          <Panel title="총평" className="lg:col-span-3">
            <p className="text-lg leading-relaxed text-foreground">{report.summary}</p>
          </Panel>
          <Panel title="잘한 점">
            <ul className="list-disc space-y-2 pl-5 leading-relaxed marker:text-sage-light">
              {report.strengths.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          </Panel>
          <Panel title="보완할 점">
            <ul className="list-disc space-y-2 pl-5 leading-relaxed marker:text-amber">
              {report.improvements.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          </Panel>
          <Panel title="생기부와 어긋난 지점">
            {report.contradictions.length ? (
              <ul className="space-y-3 text-sm leading-relaxed">
                {report.contradictions.map((c, i) => (
                  <li key={i}>
                    <p className="font-semibold text-foreground">
                      Q{c.answer_index + 1} · “{c.said}”
                    </p>
                    <p>기록: “{c.record}”</p>
                    <p className="text-amber">{c.comment}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="leading-relaxed">답변과 생기부 기록 사이에서 뚜렷한 불일치가 발견되지 않았습니다.</p>
            )}
          </Panel>
        </section>

        <section className="mt-8">
          <h2 className="text-2xl font-bold">문항별 피드백</h2>
          <Card className="mt-4 gap-0 overflow-hidden p-0">
            <Accordion allowsMultipleExpanded expandedKeys={expanded} onExpandedChange={setExpanded}>
              {report.turns.map((t) => (
                <Accordion.Item key={t.index} id={String(t.index)}>
                  <Accordion.Heading>
                    <Accordion.Trigger className="items-start gap-3">
                      <span className="font-display text-xl font-bold text-amber tabular-nums">Q{t.index + 1}</span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2 text-xs text-muted">
                          <Chip size="sm" variant="secondary">
                            {TYPE_LABEL[t.type]}
                          </Chip>
                          {t.is_followup && (
                            <Chip size="sm" color="warning" variant="soft">
                              꼬리질문
                            </Chip>
                          )}
                          {professorName(t.professor)}
                        </span>
                        <span className="mt-1 block text-base leading-relaxed font-medium text-foreground">{t.question}</span>
                      </span>
                      <span className="font-display text-xl font-bold text-foreground tabular-nums">{t.score}</span>
                      <Accordion.Indicator className="mt-2 print:hidden" />
                    </Accordion.Trigger>
                  </Accordion.Heading>
                  <Accordion.Panel>
                    <Accordion.Body className="space-y-4 text-base leading-relaxed">
                      <div>
                        <p className="text-sm font-medium text-sage-light">내 답변</p>
                        <p className="mt-1 text-foreground">{t.answer || '(무응답)'}</p>
                      </div>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div>
                          <p className="text-sm font-medium text-sage-light">질문 의도</p>
                          <p className="mt-1">{t.intent}</p>
                        </div>
                        {t.evidence && (
                          <div>
                            <p className="text-sm font-medium text-sage-light">생기부 근거</p>
                            <p className="mt-1">“{t.evidence}”</p>
                          </div>
                        )}
                      </div>
                      <div>
                        <p className="text-sm font-medium text-sage-light">피드백</p>
                        <p className="mt-1">{t.feedback}</p>
                      </div>
                      <div className="rounded-xl border-2 border-amber p-3">
                        <p className="text-sm font-medium text-amber">더 나은 답변의 뼈대</p>
                        <p className="mt-1 text-foreground">{t.better_answer}</p>
                      </div>
                    </Accordion.Body>
                  </Accordion.Panel>
                </Accordion.Item>
              ))}
            </Accordion>
          </Card>
        </section>

        <div className="mt-8 flex flex-wrap gap-3 print:hidden">
          <ButtonLink to="/view" variant="primary">
            <RotateCcw className="size-5" aria-hidden />
            다시 도전하기
          </ButtonLink>
          <ButtonLink to="/book" variant="outline">
            <BookOpen className="size-5" aria-hidden />
            AstraBook에서 약점 보완하기
            <ArrowRight className="size-5" aria-hidden />
          </ButtonLink>
        </div>
      </main>
    </div>
  )
}

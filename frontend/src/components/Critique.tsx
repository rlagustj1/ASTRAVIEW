import { Accordion, Button, Chip } from '@heroui/react'
import { MessageCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Conflict, Dashboard, Fault } from '../lib/types'
import { math } from './Rich'

const CONFIDENCE: Record<Fault['confidence'], { label: string; color: 'danger' | 'warning' | 'default' }> = {
  high: { label: '원리상 성립 안 함', color: 'danger' },
  medium: { label: '빠진 고리 있음', color: 'warning' },
  low: { label: '표현이 모호함', color: 'default' },
}

/** 답변 스크립트에서 학생이 직접 채워야 하는 빈칸을 눈에 띄게 한다. */
function renderScript(script: string) {
  return script.split(/(\[직접 채우기:[^\]]*\])/g).map((part, i) =>
    part.startsWith('[직접 채우기:') ? (
      <mark key={i} className="rounded-sm bg-warning-soft px-1 text-amber">
        {part}
      </mark>
    ) : (
      math(part, (plain) => plain)
    ),
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-sm font-medium text-sage-light">{label}</p>
      <div className="mt-1 leading-relaxed">{children}</div>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <p className="eyebrow">{title}</p>
      {children}
    </section>
  )
}

/** 전체 비평, 면접관이 할 만한 말, 오개념과 압박 질문 대비. onPractice 로 질문을 튜터에 넘긴다. */
export default function Critique({
  dashboard,
  conflicts,
  onPractice,
}: {
  dashboard: Dashboard
  /** 생기부 전체 훑기에서 이 항목이 다른 항목과 어긋난다고 짚인 곳 */
  conflicts: Conflict[]
  onPractice: (question: string) => void
}) {
  return (
    <div className="flex flex-col gap-8">
      {dashboard.identity?.name && (
        <Section title="이 탐구의 정체">
          <div className="rounded-xl border-2 border-amber bg-background p-4">
            <p className="font-display text-lg font-semibold text-amber">{dashboard.identity.name}</p>
            <p className="mt-2 leading-relaxed text-foreground">{math(dashboard.identity.view)}</p>
          </div>
        </Section>
      )}

      <Section title="AI 전체 비평">
        <p className="leading-relaxed text-foreground">{math(dashboard.critique)}</p>
      </Section>

      <Section title="면접관이 할 만한 말">
        <ul className="flex flex-col gap-2">
          {dashboard.remarks.map((remark) => (
            <li key={remark} className="flex items-start gap-3 rounded-xl border-2 border-border bg-background p-3">
              <p className="min-w-0 flex-1 leading-relaxed text-foreground">“{math(remark)}”</p>
              <Button variant="outline" size="sm" className="shrink-0" onPress={() => onPractice(remark)}>
                답해 보기
              </Button>
            </li>
          ))}
        </ul>
      </Section>

      {conflicts.length > 0 && (
        <Section title="다른 과목과 어긋나는 기록">
          <ul className="flex flex-col gap-3">
            {conflicts.map((c, i) => (
              <li key={i} className="rounded-xl border-2 border-amber bg-background p-4">
                <p className="font-semibold text-foreground">{c.title}</p>
                <p className="mt-2 text-sm font-medium text-sage-light">{c.a_label}</p>
                <blockquote className="mt-1 border-l-2 border-sage-light pl-3 text-sm leading-relaxed text-muted">“{c.a_quote}”</blockquote>
                <p className="mt-2 text-sm font-medium text-sage-light">{c.b_label}</p>
                <blockquote className="mt-1 border-l-2 border-sage-light pl-3 text-sm leading-relaxed text-muted">“{c.b_quote}”</blockquote>
                <p className="mt-2 leading-relaxed text-foreground">{math(c.explanation)}</p>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="오개념·허점">
        {dashboard.faults.length > 0 ? (
          <ol className="flex flex-col gap-3">
            {dashboard.faults.map((fault, i) => (
              <li key={i} className="rounded-xl border-2 border-border bg-background p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display font-semibold text-amber">허점 {i + 1}</span>
                  <Chip size="sm" variant="soft" color={CONFIDENCE[fault.confidence].color}>
                    {CONFIDENCE[fault.confidence].label}
                  </Chip>
                  {fault.lens && (
                    <Chip size="sm" variant="tertiary">
                      {fault.lens} 관점
                    </Chip>
                  )}
                </div>
                <p className="mt-2 font-semibold text-foreground">{math(fault.title)}</p>
                <blockquote className="mt-2 border-l-2 border-sage-light pl-3 text-sm leading-relaxed text-muted">
                  “{fault.quote}”
                </blockquote>
                <p className="mt-2 leading-relaxed text-muted">{math(fault.explanation)}</p>
                {fault.correct && (
                  <div className="mt-3">
                    <p className="text-sm font-medium text-sage-light">올바른 그림</p>
                    <p className="mt-1 leading-relaxed text-foreground">{math(fault.correct)}</p>
                  </div>
                )}
                {fault.salvage && (
                  <div className="mt-3 rounded-xl bg-accent-soft p-3">
                    <p className="text-sm font-medium text-sage-light">실제로 이렇게 했다면 방어됩니다</p>
                    <p className="mt-1 leading-relaxed text-foreground">{math(fault.salvage)}</p>
                  </div>
                )}
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm leading-relaxed text-muted">
            기록만으로 틀렸다고 짚을 허점은 찾지 못했습니다. 아래 질문은 이 기록의 원리와 한계를 확인하는 질문입니다.
          </p>
        )}
        {dashboard.dropped > 0 && (
          <p className="text-xs text-muted">
            원문에서 근거 구절을 확인할 수 없는 지적 {dashboard.dropped}건은 제외했습니다.
          </p>
        )}

        {dashboard.questions.length > 0 && (
          <div className="overflow-hidden rounded-xl border-2 border-border bg-background">
            <Accordion allowsMultipleExpanded>
              {dashboard.questions.map((q, i) => (
                <Accordion.Item key={i} id={String(i)}>
                  <Accordion.Heading>
                    <Accordion.Trigger className="items-start gap-3">
                      <span className="font-display font-semibold text-amber">압박 {i + 1}</span>
                      <span className="min-w-0 flex-1">
                        {q.fault_index >= 0 && (
                          <span className="block text-xs text-muted">허점 {q.fault_index + 1}을 겨냥</span>
                        )}
                        <span className="block text-base leading-relaxed font-medium text-foreground">{math(q.question)}</span>
                      </span>
                      <Accordion.Indicator className="mt-2" />
                    </Accordion.Trigger>
                  </Accordion.Heading>
                  <Accordion.Panel>
                    <Accordion.Body className="flex flex-col gap-4 text-base">
                      {q.followups.length > 0 && (
                        <Field label="이어질 꼬리질문">
                          <ul className="list-disc space-y-1 pl-5 marker:text-sage-light">
                            {q.followups.map((f) => (
                              <li key={f}>{math(f)}</li>
                            ))}
                          </ul>
                        </Field>
                      )}
                      <Field label="질문 의도">{math(q.intent)}</Field>
                      <Field label="인정할 부분">{math(q.concede)}</Field>
                      <Field label="돌파 논리">{math(q.strategy)}</Field>
                      <div className="rounded-xl border-2 border-amber p-3">
                        <p className="text-sm font-medium text-amber">답변 스크립트 (1분)</p>
                        <p className="mt-1 leading-relaxed whitespace-pre-wrap text-foreground">{renderScript(q.script)}</p>
                      </div>
                      {q.to_fill.length > 0 && (
                        <Field label="면접 전에 직접 확인·준비할 것">
                          <ul className="list-disc space-y-1 pl-5 marker:text-amber">
                            {q.to_fill.map((item) => (
                              <li key={item}>{math(item)}</li>
                            ))}
                          </ul>
                        </Field>
                      )}
                      <Button variant="primary" size="sm" className="self-start" onPress={() => onPractice(q.question)}>
                        <MessageCircle className="size-4" aria-hidden />
                        이 질문으로 연습
                      </Button>
                    </Accordion.Body>
                  </Accordion.Panel>
                </Accordion.Item>
              ))}
            </Accordion>
          </div>
        )}
      </Section>
    </div>
  )
}

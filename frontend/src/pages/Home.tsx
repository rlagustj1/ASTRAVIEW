import { buttonVariants, Card, Chip, Separator } from '@heroui/react'
import { ArrowRight, BookOpen, Video } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import TopBar from '../components/TopBar'
import { Notice } from '../components/ui'
import { VIEW_ENABLED } from '../lib/flags'
import { useApp } from '../lib/store'
import { useMeta } from '../lib/useMeta'
import { useSlots } from '../lib/useSlots'

function EntryCard(props: {
  to: string
  icon: ReactNode
  name: string
  lines: [string, string]
  cta: string
  disabled?: boolean
}) {
  if (props.disabled)
    return (
      <Card className="h-full min-h-72 gap-0 p-6 sm:p-8" aria-disabled>
        <Card.Header className="flex-row items-center gap-3">
          <span className="grid size-12 place-items-center rounded-xl border-2 border-border text-muted">
            {props.icon}
          </span>
          <Card.Title className="font-display text-2xl font-bold text-muted sm:text-3xl">{props.name}</Card.Title>
          <Chip size="sm" variant="soft" color="warning" className="ml-auto">
            개발 중
          </Chip>
        </Card.Header>
        <Separator className="my-6" />
        <Card.Content>
          <p className="text-lg leading-relaxed font-medium text-muted">
            {props.lines[0]}
            <br />
            {props.lines[1]}
          </p>
        </Card.Content>
        <Card.Footer className="mt-6">
          <p className="flex h-10 items-center font-medium text-amber">개발 중입니다</p>
        </Card.Footer>
      </Card>
    )

  return (
    <Link to={props.to} className="group block rounded-2xl">
      <Card className="h-full min-h-72 gap-0 p-6 transition-colors group-hover:border-sage-light sm:p-8">
        <Card.Header className="flex-row items-center gap-3">
          <span className="grid size-12 place-items-center rounded-xl border-2 border-sage-light text-sage-light">
            {props.icon}
          </span>
          <Card.Title className="font-display text-2xl font-bold sm:text-3xl">{props.name}</Card.Title>
        </Card.Header>
        <Separator className="my-6" />
        <Card.Content>
          <p className="text-lg leading-relaxed font-medium text-foreground">
            {props.lines[0]}
            <br />
            {props.lines[1]}
          </p>
        </Card.Content>
        <Card.Footer className="mt-6">
          <span className={buttonVariants({ variant: 'primary' })}>
            {props.cta}
            <ArrowRight className="size-5 transition-transform group-hover:translate-x-1" aria-hidden />
          </span>
        </Card.Footer>
      </Card>
    </Link>
  )
}

export default function Home() {
  const { record, lastReportId } = useApp()
  const { meta, error } = useMeta()
  const slots = useSlots()

  return (
    <div className="min-h-dvh">
      <TopBar />
      <main className="mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-16">
        <p className="eyebrow">Per aspera ad astra</p>
        <h1 className="mt-3 max-w-3xl text-3xl leading-tight font-bold sm:text-5xl">
          혼돈을 뚫고 마침내 빛나는 너의 별
        </h1>
        <p className="mt-4 max-w-2xl text-lg leading-relaxed">
          흩어진 생기부 기록을 꿰어 스스로를 증명하고, 면접관의 질문을 이끄는 사람이 되는 연습.
        </p>

        {error && <Notice status="danger" title={error} className="mt-6" />}
        {meta?.engine === 'mock' && (
          <Notice status="warning" title="데모 모드로 실행 중입니다" className="mt-6">
            화면 흐름은 모두 동작하지만 질문과 평가는 고정 문형으로 만들어집니다.
          </Notice>
        )}

        {slots && slots.limit > 0 && (
          <p className="mt-8 flex flex-wrap items-center gap-2">
            <Chip variant="soft" color={slots.left === 0 ? 'danger' : 'warning'}>
              선착순 {slots.limit}명
            </Chip>
            <span className="font-medium text-foreground">
              {slots.left === 0 ? '마감되었습니다' : `남은 자리 ${slots.left}`}
            </span>
            {slots.left === 0 && record && <span className="text-sm text-muted">이미 등록한 생기부는 계속 쓸 수 있습니다.</span>}
          </p>
        )}

        <div className={`${slots && slots.limit > 0 ? 'mt-4' : 'mt-12'} grid gap-4 md:grid-cols-2`}>
          <EntryCard
            to={record ? '/view' : '/setup?next=view'}
            icon={<Video className="size-6" aria-hidden />}
            name="AstraView"
            lines={['AI 실전 모의면접 &', '실시간 비전/습관 모니터링']}
            cta="실전 면접 진입하기"
            disabled={!VIEW_ENABLED}
          />
          <EntryCard
            to={record ? '/book' : '/setup?next=book'}
            icon={<BookOpen className="size-6" aria-hidden />}
            name="AstraBook"
            lines={['STAR-L 생기부 분해 &', '3년 지식 노드 그래프 학습']}
            cta="생기부 파헤치기"
          />
        </div>

        {VIEW_ENABLED && lastReportId && (
          <Link
            to={`/view/report/${lastReportId}`}
            className="mt-6 inline-flex items-center gap-2 font-medium text-sage-light hover:text-foreground"
          >
            지난 면접 리포트 다시 보기
            <ArrowRight className="size-4" aria-hidden />
          </Link>
        )}
      </main>
    </div>
  )
}

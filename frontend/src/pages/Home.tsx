import { ArrowRight, BookOpen, Video } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import TopBar from '../components/TopBar'
import { useApp } from '../lib/store'
import { useMeta } from '../lib/useMeta'

function EntryCard(props: {
  to: string
  icon: ReactNode
  name: string
  lines: [string, string]
  cta: string
  accent: 'sage' | 'amber'
}) {
  const amber = props.accent === 'amber'
  return (
    <Link
      to={props.to}
      className={`card group flex min-h-72 flex-col p-6 transition-colors sm:p-8 ${
        amber ? 'hover:border-amber' : 'hover:border-sage-light'
      }`}
    >
      <div className="flex items-center gap-3">
        <span
          className={`grid size-12 place-items-center rounded-xl border-2 ${
            amber ? 'border-amber text-amber' : 'border-sage-light text-sage-light'
          }`}
        >
          {props.icon}
        </span>
        <h2 className="text-2xl font-black sm:text-3xl">{props.name}</h2>
      </div>
      <div className="my-5 border-t-2 border-line" />
      <p className="text-lg leading-relaxed font-semibold text-white">
        {props.lines[0]}
        <br />
        {props.lines[1]}
      </p>
      <span className={`btn mt-auto self-start ${amber ? 'btn-amber' : 'btn-primary'}`}>
        {props.cta}
        <ArrowRight className="size-5 transition-transform group-hover:translate-x-1" aria-hidden />
      </span>
    </Link>
  )
}

export default function Home() {
  const { record, lastReportId } = useApp()
  const { meta, error } = useMeta()

  return (
    <div className="min-h-dvh">
      <TopBar />
      <main className="mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-16">
        <p className="eyebrow">Per aspera ad astra</p>
        <h1 className="mt-3 max-w-3xl text-3xl leading-tight font-black sm:text-5xl">
          혼돈을 뚫고 마침내 빛나는 너의 별
        </h1>
        <p className="mt-4 max-w-2xl text-lg leading-relaxed">
          흩어진 생기부 기록을 꿰어 스스로를 증명하고, 면접관의 질문을 이끄는 사람이 되는 연습.
        </p>

        {error && (
          <p className="mt-6 rounded-xl border-2 border-danger px-4 py-3 text-sm text-danger">{error}</p>
        )}
        {meta?.engine === 'mock' && (
          <p className="mt-6 rounded-xl border-2 border-amber/60 px-4 py-3 text-sm text-amber">
            데모 모드로 실행 중입니다. 화면 흐름은 모두 동작하지만 질문과 평가는 고정 문형으로 만들어집니다.
          </p>
        )}

        <div className="mt-10 grid gap-5 md:grid-cols-2">
          <EntryCard
            to={record ? '/view' : '/setup?next=view'}
            icon={<Video className="size-6" aria-hidden />}
            name="AstraView"
            lines={['AI 실전 모의면접 &', '실시간 비전/습관 모니터링']}
            cta="실전 면접 진입하기"
            accent="sage"
          />
          <EntryCard
            to={record ? '/book' : '/setup?next=book'}
            icon={<BookOpen className="size-6" aria-hidden />}
            name="AstraBook"
            lines={['STAR-L 생기부 분해 &', '3년 지식 노드 그래프 학습']}
            cta="생기부 파헤치기"
            accent="amber"
          />
        </div>

        {lastReportId && (
          <Link
            to={`/view/report/${lastReportId}`}
            className="mt-6 inline-flex items-center gap-2 font-bold text-sage-light hover:text-white"
          >
            지난 면접 리포트 다시 보기
            <ArrowRight className="size-4" aria-hidden />
          </Link>
        )}
      </main>
    </div>
  )
}

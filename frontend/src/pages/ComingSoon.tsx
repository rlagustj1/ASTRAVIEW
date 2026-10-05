import { Card } from '@heroui/react'
import { ArrowRight, Video } from 'lucide-react'
import TopBar from '../components/TopBar'
import { ButtonLink } from '../components/ui'

/** 아직 공개하지 않은 AstraView 경로로 들어왔을 때 보여 주는 화면. */
export default function ComingSoon() {
  return (
    <div className="min-h-dvh">
      <TopBar title="AstraView" />
      <main className="mx-auto max-w-2xl px-4 py-12 sm:px-6 sm:py-16">
        <Card className="items-center gap-4 p-8 text-center">
          <span className="grid size-12 place-items-center rounded-xl border-2 border-sage-light text-sage-light">
            <Video className="size-6" aria-hidden />
          </span>
          <p className="eyebrow">AstraView</p>
          <h1 className="text-3xl font-bold">개발 중입니다</h1>
          <p className="leading-relaxed text-muted">
            AI 실전 모의면접은 아직 준비하고 있습니다. 지금은 AstraBook에서 생기부를 과목별로 공부할 수 있습니다.
          </p>
          <ButtonLink to="/book" variant="primary" className="mt-4">
            AstraBook으로 가기
            <ArrowRight className="size-5" aria-hidden />
          </ButtonLink>
        </Card>
      </main>
    </div>
  )
}

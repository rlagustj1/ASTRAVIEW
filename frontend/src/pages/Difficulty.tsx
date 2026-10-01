import { ArrowRight, Check } from 'lucide-react'
import { Navigate, useNavigate } from 'react-router-dom'
import TopBar from '../components/TopBar'
import { useApp } from '../lib/store'
import type { Difficulty as DifficultyInfo, QType } from '../lib/types'
import { useMeta } from '../lib/useMeta'

const TYPES: { key: QType; label: string; bar: string; text: string }[] = [
  { key: 'basic', label: '기본', bar: 'bg-sage', text: 'text-white' },
  { key: 'deep', label: '심층', bar: 'bg-amber', text: 'text-obsidian' },
  { key: 'major', label: '전공', bar: 'bg-white', text: 'text-obsidian' },
]

const TOTALS = [4, 6, 8, 10]

/** 백엔드 build_plan 과 같은 최대잉여법. 화면 표시용. */
function split(ratio: Record<QType, number>, total: number): Record<QType, number> {
  const exact = TYPES.map((t) => (total * ratio[t.key]) / 100)
  const counts = exact.map(Math.floor)
  const order = exact.map((v, i) => ({ i, frac: v - counts[i] })).sort((a, b) => b.frac - a.frac)
  const remainder = total - counts.reduce((a, b) => a + b, 0)
  for (const { i } of order.slice(0, remainder)) counts[i]++
  return { basic: counts[0], deep: counts[1], major: counts[2] }
}

function ratioText(d: DifficultyInfo) {
  return `${d.ratio.basic} : ${d.ratio.deep} : ${d.ratio.major}`
}

export default function Difficulty() {
  const { record, difficulty, total, setDifficulty, setTotal } = useApp()
  const { meta, error } = useMeta()
  const navigate = useNavigate()

  if (!record) return <Navigate to="/setup?next=view" replace />

  const selected = meta?.difficulties.find((d) => d.id === difficulty) ?? meta?.difficulties[0]
  const counts = selected ? split(selected.ratio, total) : null

  return (
    <div className="min-h-dvh">
      <TopBar title="AstraView" />
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-12">
        <p className="eyebrow">Step 2</p>
        <h1 className="mt-2 text-3xl font-black sm:text-4xl">어디까지 올라가 볼까요</h1>
        <p className="mt-3 leading-relaxed">
          {record.university} {record.department} · {record.admission_type} — 난이도에 따라 질문의 종류와 피드백의
          깊이가 달라집니다.
        </p>

        {error && <p className="mt-6 text-danger">{error}</p>}

        <div role="radiogroup" aria-label="난이도" className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {meta?.difficulties.map((d, i) => {
            const active = d.id === selected?.id
            return (
              <button
                key={d.id}
                role="radio"
                aria-checked={active}
                onClick={() => setDifficulty(d.id)}
                className={`card relative flex flex-col p-5 text-left transition-colors ${
                  active ? 'border-amber bg-pine-light' : 'hover:border-sage-light'
                }`}
              >
                <span className="eyebrow">Level {i + 1}</span>
                <span className="mt-2 font-display text-2xl font-black text-white">{d.name}</span>
                <span className="text-sm font-bold text-sage-light">{d.ko}</span>
                <span className="mt-4 text-lg font-bold text-white">{d.concept}</span>
                <span className="mt-1 text-sm">{d.description}</span>
                {active && (
                  <span className="absolute top-4 right-4 grid size-7 place-items-center rounded-full bg-amber text-obsidian">
                    <Check className="size-4" strokeWidth={3} aria-hidden />
                  </span>
                )}
              </button>
            )
          })}
        </div>

        {selected && counts && (
          <section className="card mt-6 animate-rise p-5 sm:p-7" key={selected.id}>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="eyebrow">질문 구성 매트릭스</p>
                <h2 className="mt-1 text-xl font-black">
                  {selected.name} <span className="text-mist">— 기본 : 심층 : 전공 = {ratioText(selected)}</span>
                </h2>
              </div>
              <div role="radiogroup" aria-label="질문 수" className="flex items-center gap-2">
                <span className="text-sm font-bold text-white">질문 수</span>
                {TOTALS.map((n) => (
                  <button
                    key={n}
                    role="radio"
                    aria-checked={n === total}
                    onClick={() => setTotal(n)}
                    className={`size-11 rounded-xl border-2 font-bold tabular-nums transition-colors ${
                      n === total ? 'border-amber bg-amber text-obsidian' : 'border-line text-white hover:border-sage-light'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-5 flex h-12 overflow-hidden rounded-xl border-2 border-line">
              {TYPES.filter((t) => selected.ratio[t.key] > 0).map((t) => (
                <div
                  key={t.key}
                  className={`${t.bar} ${t.text} flex items-center justify-center text-sm font-black transition-all duration-300`}
                  style={{ width: `${selected.ratio[t.key]}%` }}
                >
                  {t.label} {selected.ratio[t.key]}%
                </div>
              ))}
            </div>

            <dl className="mt-5 grid gap-4 sm:grid-cols-4">
              {TYPES.map((t) => (
                <div key={t.key} className="rounded-xl border-2 border-line p-4">
                  <dt className="flex items-center gap-2 text-sm font-bold text-white">
                    <span className={`size-3 rounded-sm ${t.bar}`} aria-hidden />
                    {t.label} 질문
                  </dt>
                  <dd className="mt-1 font-display text-3xl font-black text-white tabular-nums">
                    {counts[t.key]}
                    <span className="ml-1 text-base font-bold text-mist">문항</span>
                  </dd>
                </div>
              ))}
              <div className="rounded-xl border-2 border-amber/60 p-4">
                <dt className="text-sm font-bold text-amber">피드백 깊이</dt>
                <dd className="mt-1 font-bold text-white">{selected.feedback}</dd>
              </div>
            </dl>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm">다음 화면에서 카메라와 마이크를 확인한 뒤 면접이 시작됩니다.</p>
              <button className="btn btn-amber" onClick={() => navigate('/view/interview')}>
                면접장 입장
                <ArrowRight className="size-5" aria-hidden />
              </button>
            </div>
          </section>
        )}
      </main>
    </div>
  )
}

import { useEffect, useState } from 'react'
import type { Professor } from '../lib/types'

interface Look {
  skin: string
  hair: string
  /** 머리 모양: 짧은 머리 / 단발 / 긴 머리 / 숱 적음 / 가르마 */
  style: 'short' | 'bob' | 'long' | 'thin' | 'parted'
  glasses: boolean
  suit: string
  /** 눈썹 기울기. 양수면 안쪽이 내려가 단호한 인상 */
  brow: number
  backdrop: string
}

// 면접관 id 순서(3x3 격자). 분위기가 서로 다르게 보이도록 구성한다.
const LOOKS: Look[] = [
  { skin: '#E8C4A0', hair: '#2B2420', style: 'bob', glasses: false, suit: '#3B6E58', brow: -2, backdrop: '#1F2E27' },
  { skin: '#D9B08C', hair: '#3A3A3A', style: 'short', glasses: true, suit: '#2A3B33', brow: 2, backdrop: '#18231E' },
  { skin: '#EBCDB0', hair: '#1E1A18', style: 'long', glasses: false, suit: '#4A4038', brow: 4, backdrop: '#22201C' },
  { skin: '#D2A67E', hair: '#8A8A86', style: 'thin', glasses: true, suit: '#33383A', brow: 3, backdrop: '#1B2422' },
  { skin: '#E3BD98', hair: '#55504A', style: 'parted', glasses: false, suit: '#3B6E58', brow: 0, backdrop: '#24332B' },
  { skin: '#EFD3B8', hair: '#2E2622', style: 'bob', glasses: true, suit: '#5A4632', brow: 3, backdrop: '#1F2420' },
  { skin: '#DDB490', hair: '#4A342A', style: 'long', glasses: false, suit: '#2F4A40', brow: -3, backdrop: '#1A2A24' },
  { skin: '#CFA47C', hair: '#22201E', style: 'short', glasses: false, suit: '#3A3230', brow: 5, backdrop: '#201E1C' },
  { skin: '#E6C2A2', hair: '#9A948C', style: 'parted', glasses: true, suit: '#3B6E58', brow: -2, backdrop: '#1C2A25' },
]

function Hair({ look }: { look: Look }) {
  const fill = look.hair
  switch (look.style) {
    case 'short':
      return <path d="M27 44c-2-20 9-30 23-30s25 10 23 30c-3-9-8-14-23-14s-20 5-23 14z" fill={fill} />
    case 'bob':
      return (
        <path d="M24 62c-5-28 6-48 26-48s31 20 26 48l-5 1c2-17-2-31-21-31s-23 14-21 31z" fill={fill} />
      )
    case 'long':
      return (
        <path d="M22 80c-6-36 4-66 28-66s34 30 28 66h-8c4-24 1-46-20-46S26 56 30 80z" fill={fill} />
      )
    case 'thin':
      return (
        <path d="M27 46c-1-8 1-14 5-18 0 6-1 12-5 18zm46 0c1-8-1-14-5-18 0 6 1 12 5 18z" fill={fill} />
      )
    case 'parted':
      return <path d="M26 46c-3-22 8-32 24-32 15 0 27 9 24 32-2-8-6-13-12-15-9 4-24 3-32-2-2 4-4 9-4 17z" fill={fill} />
  }
}

/** 단순한 도형으로 그린 면접관 얼굴. mouth(0~1)로 입이 열린다. */
function Face({ look, mouth, speaking }: { look: Look; mouth: number; speaking: boolean }) {
  const browL = `M33 ${40 - look.brow * 0.4} L45 ${40 + look.brow * 0.4}`
  const browR = `M55 ${40 + look.brow * 0.4} L67 ${40 - look.brow * 0.4}`
  return (
    <svg viewBox="0 0 100 100" className="size-full" aria-hidden>
      <rect width="100" height="100" fill={look.backdrop} />
      {/* 어깨 */}
      <path d="M12 100c0-18 16-26 38-26s38 8 38 26z" fill={look.suit} />
      <path d="M44 74l6 10 6-10z" fill="#F4F1EA" />
      <rect x="44" y="64" width="12" height="14" rx="4" fill={look.skin} />
      {look.style === 'long' && <Hair look={look} />}
      {/* 얼굴 */}
      <ellipse cx="50" cy="46" rx="21" ry="25" fill={look.skin} />
      {look.style !== 'long' && <Hair look={look} />}
      {look.style === 'long' && (
        <path d="M29 44c-1-16 8-26 21-26s22 10 21 26c-3-8-9-12-21-12s-18 4-21 12z" fill={look.hair} />
      )}
      {/* 눈 */}
      <g className="origin-center animate-blink" style={{ transformBox: 'fill-box' }}>
        <ellipse cx="40" cy="47" rx="2.6" ry="3" fill="#1B1B1B" />
        <ellipse cx="60" cy="47" rx="2.6" ry="3" fill="#1B1B1B" />
      </g>
      <path d={browL} stroke={look.hair} strokeWidth="2.4" strokeLinecap="round" />
      <path d={browR} stroke={look.hair} strokeWidth="2.4" strokeLinecap="round" />
      {look.glasses && (
        <g fill="none" stroke="#0D1512" strokeWidth="1.8">
          <rect x="32" y="41.5" width="15" height="11" rx="4" />
          <rect x="53" y="41.5" width="15" height="11" rx="4" />
          <path d="M47 46h6" />
        </g>
      )}
      <path d="M50 50v6" stroke="#00000022" strokeWidth="2" strokeLinecap="round" />
      {/* 입 */}
      {speaking ? (
        <ellipse cx="50" cy="62" rx={5 - mouth * 1.2} ry={0.8 + mouth * 4} fill="#5A2A2A" />
      ) : (
        <path d="M44 62q6 2.5 12 0" fill="none" stroke="#7A4A40" strokeWidth="2" strokeLinecap="round" />
      )}
    </svg>
  )
}

/**
 * 3x3 AI 교수진 격자. 질문하는 면접관에 초점이 맞춰지고, 음성이 나오는 동안 입이 움직인다.
 * status: speaking = 질문 낭독 중, thinking = 다음 질문 준비 중, idle = 답변을 듣는 중
 */
export default function ProfessorGrid({
  professors,
  active,
  status,
}: {
  professors: Professor[]
  active: number | null
  status: 'speaking' | 'thinking' | 'idle'
}) {
  const [mouth, setMouth] = useState(0)

  useEffect(() => {
    if (status !== 'speaking') {
      setMouth(0)
      return
    }
    const timer = window.setInterval(() => setMouth(Math.random()), 110)
    return () => clearInterval(timer)
  }, [status])

  return (
    // 가로 화면에서는 질문과 답변창이 한 화면에 들어오도록 격자 높이를 화면 높이에 맞춰 제한한다.
    <div className="mx-auto grid w-full grid-cols-3 gap-2 sm:gap-3 lg:max-w-[80dvh]">
      {professors.map((p) => {
        const focused = p.id === active
        const speaking = focused && status === 'speaking'
        return (
          <figure
            key={p.id}
            style={{ background: LOOKS[p.id % LOOKS.length].backdrop }}
            className={`relative aspect-[4/3] overflow-hidden rounded-xl border-2 transition-all duration-300 lg:aspect-video ${
              focused
                ? 'z-10 scale-[1.03] border-amber shadow-lg shadow-amber/20'
                : active === null
                  ? 'border-line'
                  : 'border-line opacity-55 saturate-50'
            }`}
          >
            <Face look={LOOKS[p.id % LOOKS.length]} mouth={speaking ? mouth : 0} speaking={speaking} />
            <figcaption className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 bg-obsidian/85 px-2 py-1 text-[11px] leading-tight font-bold sm:text-xs">
              <span className={`truncate ${focused ? 'text-white' : 'text-mist'}`}>{p.name}</span>
              <span className="hidden truncate text-mist sm:inline">{p.role}</span>
            </figcaption>
            {focused && status === 'thinking' && (
              <div className="absolute top-2 right-2 flex gap-1" aria-hidden>
                {[0, 1, 2].map((i) => (
                  <span
                    key={i}
                    className="size-1.5 animate-pulse-dot rounded-full bg-amber"
                    style={{ animationDelay: `${i * 0.2}s` }}
                  />
                ))}
              </div>
            )}
          </figure>
        )
      })}
    </div>
  )
}

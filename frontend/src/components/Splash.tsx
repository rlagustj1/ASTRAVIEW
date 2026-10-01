import { useEffect, useState } from 'react'

const HOLD_MS = 1000
const FADE_MS = 600

/** 접속 직후 1초간 브랜드 타이틀을 띄우고 페이드아웃한다. */
export default function Splash({ onDone }: { onDone: () => void }) {
  const [leaving, setLeaving] = useState(false)

  useEffect(() => {
    const hold = window.setTimeout(() => setLeaving(true), HOLD_MS)
    const done = window.setTimeout(onDone, HOLD_MS + FADE_MS)
    return () => {
      clearTimeout(hold)
      clearTimeout(done)
    }
  }, [onDone])

  return (
    <div
      aria-hidden
      className="fixed inset-0 z-50 grid place-items-center bg-obsidian transition-opacity ease-out"
      style={{ opacity: leaving ? 0 : 1, transitionDuration: `${FADE_MS}ms` }}
    >
      {/* 어두운 숲 속에서 번지는 빛 */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 50% 40% at 50% 50%, rgba(224,169,109,0.16), transparent 70%), radial-gradient(ellipse 80% 60% at 50% 60%, rgba(59,110,88,0.22), transparent 75%)',
        }}
      />
      <div className="relative px-6 text-center">
        <p
          className="animate-fade-in font-display text-4xl font-black tracking-tight text-white sm:text-6xl"
          style={{ textShadow: '0 0 28px rgba(224,169,109,0.55), 0 0 2px rgba(255,255,255,0.6)' }}
        >
          Per aspera ad astra
        </p>
        <p className="mt-4 animate-fade-in text-base font-semibold text-amber sm:text-xl">
          혼돈을 뚫고 마침내 빛나는 너의 별
        </p>
      </div>
    </div>
  )
}

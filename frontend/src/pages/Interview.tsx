import {
  ArrowRight,
  Camera,
  CameraOff,
  Eye,
  Gauge,
  LoaderCircle,
  LogOut,
  MessageCircle,
  Mic,
  MicOff,
  Square,
  Volume2,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import ProfessorGrid from '../components/ProfessorGrid'
import { api } from '../lib/api'
import { GazeTracker, type GazeState } from '../lib/gaze'
import {
  Recognizer,
  countFillers,
  countSyllables,
  paceLabel,
  speak,
  sttSupported,
  ttsSupported,
} from '../lib/speech'
import { saveRecording, useApp } from '../lib/store'
import type { AnswerMetrics, Question, TimelineEvent } from '../lib/types'
import { useMeta } from '../lib/useMeta'

type Phase = 'lobby' | 'starting' | 'asking' | 'listening' | 'thinking' | 'finishing' | 'failed'

// 면접관마다 말하는 속도와 높낮이를 조금씩 다르게 한다. (id 순)
const VOICES = [
  { rate: 1.0, pitch: 1.15 },
  { rate: 0.95, pitch: 0.85 },
  { rate: 1.08, pitch: 1.05 },
  { rate: 0.92, pitch: 0.8 },
  { rate: 0.98, pitch: 0.95 },
  { rate: 1.05, pitch: 1.1 },
  { rate: 1.0, pitch: 1.2 },
  { rate: 1.06, pitch: 0.9 },
  { rate: 0.96, pitch: 1.0 },
]

const RECORDER_TYPES = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']

const GAZE_LABEL: Record<GazeState, string> = {
  loading: '추적 준비 중',
  ok: '시선 추적 중',
  away: '화면 밖을 보고 있어요',
  noface: '얼굴이 보이지 않아요',
  unavailable: '시선 추적 사용 불가',
}

async function openMedia(): Promise<MediaStream | null> {
  const video = { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' }
  for (const constraints of [{ video, audio: true }, { video: false, audio: true }, { video, audio: false }]) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints)
    } catch {
      // 다음 조합으로 다시 시도
    }
  }
  return null
}

function clock(seconds: number) {
  const s = Math.floor(seconds)
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

export default function Interview() {
  const { record, difficulty, total, setLastReportId } = useApp()
  const { meta } = useMeta()
  const navigate = useNavigate()

  const [phase, setPhaseState] = useState<Phase>('lobby')
  const phaseRef = useRef<Phase>('lobby')
  // await 뒤에는 그사이 단계가 바뀌었을 수 있어, 좁혀진 타입이 아닌 현재 값을 다시 읽는다.
  const phaseIs = (p: Phase) => phaseRef.current === p
  const setPhase = (p: Phase) => {
    phaseRef.current = p
    setPhaseState(p)
  }

  const [question, setQuestion] = useState<Question | null>(null)
  const [answer, setAnswer] = useState('')
  const [interim, setInterim] = useState('')
  const [counts, setCounts] = useState({ gaze: 0, fillers: 0 })
  const [pace, setPace] = useState<number | null>(null)
  const [gazeState, setGazeState] = useState<GazeState>('loading')
  const [devices, setDevices] = useState({ camera: false, mic: false })
  const [sttBlocked, setSttBlocked] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [elapsed, setElapsed] = useState(0)

  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const blobRef = useRef<Blob | null>(null)
  const gazeRef = useRef<GazeTracker | null>(null)
  const recognizerRef = useRef<Recognizer | null>(null)
  const cancelSpeakRef = useRef<(() => void) | null>(null)
  const sessionRef = useRef<string | null>(null)
  const startedAtRef = useRef(0)
  const eventsRef = useRef<TimelineEvent[]>([])
  const answeredRef = useRef(0)
  // 현재 문항에 대한 측정값
  const turnRef = useRef({ gaze: 0, fillers: 0, syllables: 0, speechStart: 0, speechEnd: 0 })

  const now = () => (performance.now() - startedAtRef.current) / 1000

  const turnMetrics = (): AnswerMetrics => {
    const t = turnRef.current
    return {
      duration_sec: t.speechStart ? Math.max(0, (t.speechEnd - t.speechStart) / 1000) : 0,
      syllables: t.syllables,
      fillers: t.fillers,
      gaze_away: t.gaze,
      spoken: t.syllables > 0,
    }
  }

  const stopLive = useCallback(() => {
    cancelSpeakRef.current?.()
    cancelSpeakRef.current = null
    recognizerRef.current?.stop()
    gazeRef.current?.stop()
    gazeRef.current = null
  }, [])

  const releaseMedia = useCallback(() => {
    const recorder = recorderRef.current
    if (recorder && recorder.state !== 'inactive') recorder.stop()
    recorderRef.current = null
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
  }, [])

  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      stopLive()
      releaseMedia()
    }
  }, [stopLive, releaseMedia])

  useEffect(() => {
    if (phase === 'lobby' || phase === 'starting' || phase === 'finishing' || phase === 'failed') return
    const timer = window.setInterval(() => setElapsed(now()), 1000)
    return () => clearInterval(timer)
  }, [phase])

  const listen = () => {
    if (phaseRef.current !== 'asking') return
    cancelSpeakRef.current?.()
    cancelSpeakRef.current = null
    setPhase('listening')
    recognizerRef.current?.start()
  }

  const ask = (q: Question) => {
    turnRef.current = { gaze: 0, fillers: 0, syllables: 0, speechStart: 0, speechEnd: 0 }
    setQuestion(q)
    setAnswer('')
    setInterim('')
    setPace(null)
    setPhase('asking')
    eventsRef.current.push({ t: now(), type: 'question', label: `Q${q.index + 1}` })
    cancelSpeakRef.current = speak(q.text, { ...VOICES[q.professor % VOICES.length], onEnd: listen })
  }

  const begin = async () => {
    if (!record) return
    setPhase('starting')
    setError(null)

    const stream = await openMedia()
    streamRef.current = stream
    const camera = !!stream?.getVideoTracks().length
    const mic = !!stream?.getAudioTracks().length
    setDevices({ camera, mic })

    if (stream && camera && videoRef.current) {
      videoRef.current.srcObject = stream
      void videoRef.current.play().catch(() => {})
    }

    let session: Awaited<ReturnType<typeof api.startInterview>>
    try {
      session = await api.startInterview({ record_id: record.id, difficulty, total })
    } catch (e) {
      releaseMedia()
      setError((e as Error).message)
      setPhase('lobby')
      return
    }
    // 준비하는 동안 사용자가 화면을 떠났다면 여기서 멈춘다.
    if (!mountedRef.current || phaseRef.current !== 'starting') {
      releaseMedia()
      return
    }
    sessionRef.current = session.session_id
    startedAtRef.current = performance.now()
    eventsRef.current = []
    answeredRef.current = 0

    if (stream && typeof MediaRecorder !== 'undefined') {
      const mimeType = RECORDER_TYPES.find((t) => MediaRecorder.isTypeSupported(t))
      try {
        const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
        chunksRef.current = []
        recorder.ondataavailable = (e) => e.data.size && chunksRef.current.push(e.data)
        recorder.start(1000)
        recorderRef.current = recorder
      } catch {
        // 녹화 없이 진행
      }
    }

    if (camera && videoRef.current) {
      gazeRef.current = new GazeTracker(videoRef.current, {
        onState: setGazeState,
        onAway: () => {
          if (phaseRef.current !== 'asking' && phaseRef.current !== 'listening') return
          turnRef.current.gaze++
          setCounts((c) => ({ ...c, gaze: c.gaze + 1 }))
          eventsRef.current.push({ t: now(), type: 'gaze', label: '시선 이탈' })
        },
      })
      void gazeRef.current.start()
    } else {
      setGazeState('unavailable')
    }

    recognizerRef.current = new Recognizer({
      onInterim: (text) => {
        setInterim(text)
        if (!text) return
        const t = turnRef.current
        if (!t.speechStart) t.speechStart = performance.now()
        t.speechEnd = performance.now()
      },
      onFinal: (text) => {
        const t = turnRef.current
        if (!t.speechStart) t.speechStart = performance.now() - 1500
        t.speechEnd = performance.now()
        t.syllables += countSyllables(text)
        const fillers = countFillers(text)
        if (fillers) {
          t.fillers += fillers
          setCounts((c) => ({ ...c, fillers: c.fillers + fillers }))
          eventsRef.current.push({ t: now(), type: 'filler', label: `추임새 ${fillers}회` })
        }
        const seconds = (t.speechEnd - t.speechStart) / 1000
        setPace(seconds >= 4 ? Math.round((t.syllables / seconds) * 60) : null)
        setAnswer((prev) => (prev ? `${prev} ${text}` : text))
      },
      onBlocked: () => setSttBlocked(true),
    })

    ask(session.question)
  }

  const stopRecording = () =>
    new Promise<Blob | null>((resolve) => {
      const recorder = recorderRef.current
      if (!recorder || recorder.state === 'inactive') {
        resolve(blobRef.current)
        return
      }
      recorder.onstop = () => {
        blobRef.current = chunksRef.current.length
          ? new Blob(chunksRef.current, { type: recorder.mimeType || 'video/webm' })
          : null
        resolve(blobRef.current)
      }
      recorder.stop()
    })

  const finishRef = useRef<{ duration: number; last: { answer: string; metrics: AnswerMetrics } | null } | null>(null)

  const finish = async (last: { answer: string; metrics: AnswerMetrics } | null) => {
    const sessionId = sessionRef.current
    if (!sessionId) return
    // 재시도할 때는 처음 종료한 시점의 값을 그대로 쓴다.
    finishRef.current ??= { duration: now(), last }
    setPhase('finishing')
    setError(null)
    stopLive()
    const blob = await stopRecording()
    streamRef.current?.getTracks().forEach((t) => t.stop())

    try {
      await api.finishInterview({
        session_id: sessionId,
        camera: devices.camera,
        mic: devices.mic && sttSupported && !sttBlocked,
        duration_sec: finishRef.current.duration,
        events: eventsRef.current,
        last_answer: finishRef.current.last,
      })
    } catch (e) {
      setError((e as Error).message)
      setPhase('failed')
      return
    }
    if (blob) saveRecording(sessionId, blob)
    setLastReportId(sessionId)
    if (mountedRef.current) navigate(`/view/report/${sessionId}`, { replace: true })
  }

  const submit = async () => {
    const sessionId = sessionRef.current
    if (phaseRef.current !== 'listening' || !sessionId) return
    recognizerRef.current?.stop()
    setPhase('thinking')
    setError(null)
    try {
      const res = await api.answer({ session_id: sessionId, answer: answer.trim(), metrics: turnMetrics() })
      if (!phaseIs('thinking')) return
      answeredRef.current++
      if (res.done || !res.question) await finish(null)
      else ask(res.question)
    } catch (e) {
      if (!phaseIs('thinking')) return
      setError(`${(e as Error).message} 다시 시도해 주세요.`)
      setPhase('listening')
    }
  }

  const leave = () => {
    setPhase('lobby')
    stopLive()
    releaseMedia()
    navigate('/view')
  }

  const end = () => {
    const pending =
      phaseRef.current === 'listening' && answer.trim() ? { answer: answer.trim(), metrics: turnMetrics() } : null
    const answered = answeredRef.current > 0 || phaseRef.current === 'thinking'
    if (!answered && !pending) {
      if (window.confirm('아직 답변한 문항이 없어 리포트를 만들 수 없습니다. 면접장을 나갈까요?')) leave()
      return
    }
    void finish(pending)
  }

  if (!record) return <Navigate to="/setup?next=view" replace />

  const level = meta?.difficulties.find((d) => d.id === difficulty)
  const live = phase === 'asking' || phase === 'listening' || phase === 'thinking'
  const gridStatus = phase === 'asking' ? 'speaking' : phase === 'thinking' ? 'thinking' : 'idle'

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b-2 border-line px-3 sm:px-5">
        <button className="btn btn-ghost min-h-10 px-3 text-sm" onClick={leave}>
          <LogOut className="size-4" aria-hidden />
          Exit
        </button>
        <p className="truncate font-bold text-white">
          AstraView 실전 면접{live ? ' 진행 중' : ''}
          {live && <span className="ml-1 animate-pulse-dot text-amber">●</span>}
        </p>
        <div className="ml-auto flex items-center gap-2">
          {question && live && (
            <span className="chip text-white tabular-nums">
              Q {question.index + 1} / {question.total}
            </span>
          )}
          {live && <span className="chip hidden text-white tabular-nums sm:inline-flex">{clock(elapsed)}</span>}
          {level && <span className="chip border-amber text-amber">난이도: {level.name}</span>}
        </div>
      </header>

      <main className="grid flex-1 gap-4 p-3 sm:p-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className="flex min-w-0 flex-col gap-4">
          {meta && (
            <ProfessorGrid professors={meta.professors} active={live ? (question?.professor ?? null) : null} status={gridStatus} />
          )}

          {phase === 'lobby' || phase === 'starting' ? (
            <div className="card p-5 sm:p-7">
              <p className="eyebrow">면접 대기실</p>
              <h1 className="mt-2 text-2xl font-black">
                {record.university} {record.department}
              </h1>
              <p className="mt-1">
                {record.admission_type} · {level?.name} ({level?.concept}) · {total}문항
              </p>
              <ul className="mt-5 space-y-2 text-sm">
                <li className="flex gap-2">
                  <Camera className="size-5 shrink-0 text-sage-light" aria-hidden />
                  시작을 누르면 카메라와 마이크 권한을 요청합니다. 영상은 이 기기에서만 분석·녹화되고 서버로 전송되지 않습니다.
                </li>
                <li className="flex gap-2">
                  <Volume2 className="size-5 shrink-0 text-sage-light" aria-hidden />
                  {ttsSupported ? '면접관이 질문을 음성으로 읽어 줍니다. 소리를 켜 주세요.' : '이 브라우저는 음성 합성을 지원하지 않아 질문이 글로만 표시됩니다.'}
                </li>
                <li className="flex gap-2">
                  <Mic className="size-5 shrink-0 text-sage-light" aria-hidden />
                  {sttSupported
                    ? '답변은 음성으로 인식되어 글로 옮겨집니다. 인식된 글은 제출 전에 고칠 수 있습니다.'
                    : '이 브라우저는 음성 인식을 지원하지 않습니다. 답변을 직접 입력해 주세요. (Chrome·Edge 권장)'}
                </li>
              </ul>
              {error && (
                <p role="alert" className="mt-4 rounded-xl border-2 border-danger px-3 py-2 text-sm text-danger">
                  {error}
                </p>
              )}
              <button className="btn btn-amber mt-6" onClick={begin} disabled={phase === 'starting' || !meta}>
                {phase === 'starting' ? (
                  <>
                    <LoaderCircle className="size-5 animate-spin" aria-hidden />
                    면접관이 생기부를 읽는 중…
                  </>
                ) : (
                  <>
                    면접 시작
                    <ArrowRight className="size-5" aria-hidden />
                  </>
                )}
              </button>
            </div>
          ) : phase === 'finishing' || phase === 'failed' ? (
            <div className="card grid flex-1 place-items-center p-8 text-center">
              {phase === 'finishing' ? (
                <div>
                  <LoaderCircle className="mx-auto size-10 animate-spin text-amber" aria-hidden />
                  <p className="mt-4 text-lg font-bold text-white">답변을 생기부와 대조해 리포트를 쓰는 중…</p>
                  <p className="mt-1 text-sm">1분 정도 걸릴 수 있습니다.</p>
                </div>
              ) : (
                <div>
                  <p role="alert" className="font-bold text-danger">
                    {error}
                  </p>
                  <div className="mt-4 flex justify-center gap-2">
                    <button className="btn btn-primary" onClick={() => finish(null)}>
                      리포트 다시 만들기
                    </button>
                    <button className="btn btn-ghost" onClick={leave}>
                      나가기
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="card border-sage p-4 sm:p-5" aria-live="polite">
                <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-sage-light">
                  {question && meta && (
                    <>
                      {meta.professors[question.professor]?.name}
                      <span className="chip">{meta.question_types[question.type]} 질문</span>
                      {question.is_followup && <span className="chip border-amber text-amber">꼬리질문</span>}
                    </>
                  )}
                </p>
                <p className="mt-2 text-lg leading-relaxed font-semibold text-white sm:text-xl">
                  {phase === 'thinking' ? (
                    <span className="text-mist">면접관이 답변을 검토하고 있습니다…</span>
                  ) : (
                    <>“{question?.text}”</>
                  )}
                </p>
                {phase === 'asking' && (
                  <button className="mt-3 text-sm font-bold text-amber hover:underline" onClick={listen}>
                    질문 낭독 건너뛰고 바로 답변하기
                  </button>
                )}
              </div>

              <div className="card flex flex-1 flex-col p-4 sm:p-5">
                <label htmlFor="answer" className="flex items-center gap-2 text-sm font-bold text-white">
                  {phase === 'listening' && sttSupported && !sttBlocked ? (
                    <>
                      <Mic className="size-4 animate-pulse-dot text-amber" aria-hidden />
                      STT 음성 인식 중…
                    </>
                  ) : (
                    <>
                      <MicOff className="size-4 text-mist" aria-hidden />
                      {phase === 'listening' ? '답변을 입력해 주세요' : '질문이 끝나면 답변을 시작하세요'}
                    </>
                  )}
                </label>
                <textarea
                  id="answer"
                  className="field mt-2 min-h-28 flex-1 resize-none leading-relaxed"
                  value={answer}
                  onChange={(e) => setAnswer(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void submit()
                  }}
                  disabled={phase !== 'listening'}
                  placeholder={sttSupported && !sttBlocked ? '말하는 내용이 여기에 옮겨집니다. 직접 고쳐 쓸 수도 있습니다.' : '답변을 입력하세요.'}
                />
                {interim && <p className="mt-2 text-sm text-mist italic">{interim}</p>}
                {sttBlocked && (
                  <p className="mt-2 text-sm text-amber">마이크 권한이 없어 음성 인식을 쓸 수 없습니다. 직접 입력해 주세요.</p>
                )}
                {error && (
                  <p role="alert" className="mt-2 text-sm text-danger">
                    {error}
                  </p>
                )}
                <div className="mt-3 flex items-center justify-between gap-3">
                  <p className="hidden text-xs sm:block">Ctrl + Enter로 제출</p>
                  <button className="btn btn-primary ml-auto" onClick={submit} disabled={phase !== 'listening'}>
                    {phase === 'thinking' ? (
                      <LoaderCircle className="size-5 animate-spin" aria-hidden />
                    ) : (
                      <ArrowRight className="size-5" aria-hidden />
                    )}
                    답변 완료
                  </button>
                </div>
              </div>
            </>
          )}
        </section>

        <aside className="grid content-start gap-4 sm:grid-cols-2 lg:grid-cols-1">
          <div className="card overflow-hidden">
            <p className="flex items-center justify-between px-4 py-2 text-sm font-bold text-white">
              내 캠 화면
              {recorderRef.current && live && (
                <span className="flex items-center gap-1.5 text-xs text-danger">
                  <span className="size-2 animate-pulse-dot rounded-full bg-danger" />
                  실시간 녹화 중
                </span>
              )}
            </p>
            <div className="relative aspect-video bg-obsidian">
              <video ref={videoRef} muted playsInline className="size-full -scale-x-100 object-cover" />
              {!devices.camera && (
                <div className="absolute inset-0 grid place-items-center text-center text-sm">
                  <div>
                    <CameraOff className="mx-auto size-8" aria-hidden />
                    <p className="mt-2">{phase === 'lobby' ? '면접을 시작하면 카메라가 켜집니다' : '카메라 없이 진행 중'}</p>
                  </div>
                </div>
              )}
              {devices.camera && live && (
                <span
                  className={`chip absolute bottom-2 left-2 bg-obsidian/85 ${
                    gazeState === 'ok' ? 'border-sage-light text-sage-light' : gazeState === 'loading' ? 'text-mist' : 'border-amber text-amber'
                  }`}
                >
                  <Eye className="size-3.5" aria-hidden />
                  {GAZE_LABEL[gazeState]}
                </span>
              )}
            </div>
          </div>

          <div className="card flex flex-col p-4">
            <p className="eyebrow">실시간 모니터링</p>
            <dl className="mt-3 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <dt className="flex items-center gap-2 text-sm">
                  <Eye className="size-4 text-sage-light" aria-hidden />
                  시선 이탈
                </dt>
                <dd className="font-display text-xl font-black text-white tabular-nums">
                  {devices.camera && gazeState !== 'unavailable' ? `${counts.gaze}회` : '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="flex items-center gap-2 text-sm">
                  <MessageCircle className="size-4 text-sage-light" aria-hidden />
                  추임새 (“어…”, “음…”)
                </dt>
                <dd className="font-display text-xl font-black text-white tabular-nums">{counts.fillers}회</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="flex items-center gap-2 text-sm">
                  <Gauge className="size-4 text-sage-light" aria-hidden />
                  답변 속도
                </dt>
                <dd className="text-right font-bold text-white">
                  {sttSupported && !sttBlocked && devices.mic ? paceLabel(pace) : '—'}
                  {pace !== null && <span className="ml-1 text-xs font-normal text-mist tabular-nums">{pace}음절/분</span>}
                </dd>
              </div>
            </dl>
            <button className="btn btn-danger mt-5" onClick={end} disabled={!live}>
              <Square className="size-4" aria-hidden />
              면접 종료
            </button>
          </div>
        </aside>
      </main>
    </div>
  )
}

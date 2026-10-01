import { LoaderCircle, RotateCcw, Send, Zap } from 'lucide-react'
import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react'
import { api, streamChat } from '../lib/api'
import type { ChatMessage, Compression } from '../lib/types'

const QUICK_CHIPS = [
  { label: '💡 고등학생 비유로 설명해줘', prompt: '이 활동의 핵심 개념을 고등학생도 이해할 수 있는 비유로 설명해줘.' },
  { label: '⚔️ 교수 압박 방어 논리', prompt: '교수가 이 활동을 압박 질문으로 파고들 때 어떻게 방어하면 좋을지 논리를 알려줘.' },
  { label: '🎯 예상 꼬리질문', prompt: '이 활동에서 나올 만한 꼬리질문 세 가지와 답변 방향을 알려줘.' },
]

/** 튜터가 쓰는 **굵게**·*기울임* 강조만 풀어서 보여 준다. 그 밖의 마크다운은 글자 그대로 둔다. */
function renderEmphasis(text: string) {
  return text.split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g).map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4)
      return (
        <strong key={i} className="font-bold text-amber">
          {part.slice(2, -2)}
        </strong>
      )
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) return <em key={i}>{part.slice(1, -1)}</em>
    return part
  })
}

function Bubble({ message, pending }: { message: Pick<ChatMessage, 'role' | 'content'>; pending?: boolean }) {
  const mine = message.role === 'user'
  return (
    <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
      <div
        className={`max-w-[88%] rounded-2xl border-2 px-3.5 py-2.5 leading-relaxed whitespace-pre-wrap ${
          mine ? 'border-sage bg-sage/25 text-white' : 'border-line bg-obsidian text-white'
        }`}
      >
        <span className={`mr-1.5 text-xs font-black ${mine ? 'text-sage-light' : 'text-amber'}`}>{mine ? '나' : 'AI'}</span>
        {mine ? message.content : renderEmphasis(message.content)}
        {pending && !message.content && <LoaderCircle className="inline size-4 animate-spin text-amber" aria-label="응답 생성 중" />}
      </div>
    </div>
  )
}

/** 카드 아래에 펼쳐지는 인라인 AI 튜터. 대화가 길어지면 서버가 앞부분을 요약 메모리로 접는다. */
export default function TutorChat({ recordId, cardId }: { recordId: string; cardId: string }) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [compression, setCompression] = useState<Compression | null>(null)
  const [showCompressed, setShowCompressed] = useState(false)
  const [draft, setDraft] = useState('')
  const [streaming, setStreaming] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const abort = useRef<AbortController | null>(null)

  useEffect(() => {
    let alive = true
    setLoading(true)
    api
      .chatHistory(recordId, cardId)
      .then((h) => {
        if (!alive) return
        setMessages(h.messages)
        setCompression(h.compression)
      })
      .catch((e: Error) => alive && setError(e.message))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
      abort.current?.abort()
    }
  }, [recordId, cardId])

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight })
  }, [messages, streaming])

  const send = async (text: string) => {
    const content = text.trim()
    if (!content || streaming !== null) return
    setDraft('')
    setError(null)
    setStreaming('')
    // 서버 id를 받기 전까지 쓰는 임시 id
    const tempId = -Date.now()
    setMessages((m) => [...m, { id: tempId, role: 'user', content, compressed: false }])

    let reply = ''
    abort.current = new AbortController()
    try {
      await streamChat(
        recordId,
        cardId,
        content,
        (event) => {
          if (event.type === 'start') {
            setMessages((m) => m.map((x) => (x.id === tempId ? { ...x, id: event.user_message_id } : x)))
          } else if (event.type === 'delta') {
            reply += event.text
            setStreaming(reply)
          } else if (event.type === 'done') {
            const folded = new Set(event.compression?.compressed_ids ?? [])
            setMessages((m) => [
              ...m.map((x) => (folded.has(x.id) ? { ...x, compressed: true } : x)),
              { id: event.message_id, role: 'assistant', content: reply, compressed: false },
            ])
            if (event.compression) setCompression(event.compression)
          } else {
            setError(event.message)
          }
        },
        abort.current.signal,
      )
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message)
    } finally {
      setStreaming(null)
    }
  }

  const reset = async () => {
    if (!window.confirm('이 카드의 대화를 모두 지우고 처음부터 시작할까요?')) return
    try {
      const h = await api.resetChat(recordId, cardId)
      setMessages(h.messages)
      setCompression(h.compression)
      setShowCompressed(false)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    void send(draft)
  }

  const visible = messages.filter((m) => showCompressed || !m.compressed)
  const markerAfter = compression?.after_message_id
  const marker = compression && (
    <button
      className="mx-auto flex items-center gap-1.5 rounded-full border-2 border-amber/60 px-3 py-1 text-xs font-bold text-amber hover:bg-amber/10"
      onClick={() => setShowCompressed((v) => !v)}
      aria-expanded={showCompressed}
    >
      <Zap className="size-3.5" aria-hidden />
      Context Compressed: 이전 {compression.count}개 대화 핵심 요약됨
      <span className="font-normal text-mist">{showCompressed ? '접기' : '펼쳐 보기'}</span>
    </button>
  )

  return (
    <div className="border-t-2 border-line bg-pine-light/40 p-3 sm:p-4">
      <div ref={scroller} className="max-h-96 space-y-2.5 overflow-y-auto pr-1" aria-live="polite">
        {loading && <LoaderCircle className="mx-auto size-5 animate-spin text-amber" aria-label="대화 불러오는 중" />}
        {/* 접힌 메시지를 숨긴 상태에서는 표식이 맨 위에 온다 */}
        {!showCompressed && marker}
        {visible.map((m) => (
          <Fragment key={m.id}>
            <div className={m.compressed ? 'opacity-50' : ''}>
              <Bubble message={m} />
            </div>
            {showCompressed && m.id === markerAfter && marker}
          </Fragment>
        ))}
        {streaming !== null && <Bubble message={{ role: 'assistant', content: streaming }} pending />}
      </div>

      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {QUICK_CHIPS.map((chip) => (
          <button
            key={chip.label}
            className="rounded-full border-2 border-line px-3 py-1.5 text-sm font-bold text-white transition-colors hover:border-sage-light disabled:opacity-45"
            onClick={() => send(chip.prompt)}
            disabled={streaming !== null || loading}
          >
            {chip.label}
          </button>
        ))}
        {messages.length > 1 && (
          <button
            className="ml-auto flex items-center gap-1 px-2 text-xs font-bold text-mist hover:text-white disabled:opacity-45"
            onClick={reset}
            disabled={streaming !== null}
          >
            <RotateCcw className="size-3.5" aria-hidden />
            대화 초기화
          </button>
        )}
      </div>

      <form onSubmit={onSubmit} className="mt-2 flex gap-2">
        <input
          className="field"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="텍스트를 입력하세요..."
          maxLength={4000}
          aria-label="튜터에게 보낼 메시지"
        />
        <button className="btn btn-primary shrink-0" disabled={!draft.trim() || streaming !== null}>
          <Send className="size-4" aria-hidden />
          전송
        </button>
      </form>
    </div>
  )
}

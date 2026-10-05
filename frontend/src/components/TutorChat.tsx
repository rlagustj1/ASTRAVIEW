import { Button, Input, Spinner } from '@heroui/react'
import { RotateCcw, Send, Zap } from 'lucide-react'
import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react'
import { api, streamChat } from '../lib/api'
import type { ChatMessage, Compression } from '../lib/types'
import { ConfirmDialog, Notice } from './ui'

const QUICK_CHIPS = [
  { label: '💡 고등학생 비유로 설명해줘', prompt: '이 기록의 핵심 개념을 고등학생도 이해할 수 있는 비유로 설명해줘.' },
  { label: '⚔️ 교수 압박 방어 논리', prompt: '교수가 이 기록을 압박 질문으로 파고들 때 어떻게 방어하면 좋을지 논리를 알려줘.' },
  { label: '🎯 예상 꼬리질문', prompt: '이 기록에서 나올 만한 꼬리질문 세 가지와 답변 방향을 알려줘.' },
]

/** 튜터가 쓰는 **굵게**·*기울임* 강조만 풀어서 보여 준다. 그 밖의 마크다운은 글자 그대로 둔다. */
function renderEmphasis(text: string) {
  return text.split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g).map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4)
      return (
        <strong key={i} className="font-semibold text-amber">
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
        className={`max-w-[90%] rounded-2xl border-2 px-4 py-3 leading-relaxed whitespace-pre-wrap text-foreground ${
          mine ? 'border-accent bg-accent-soft' : 'border-border bg-background'
        }`}
      >
        <span className={`mr-2 text-xs font-semibold ${mine ? 'text-sage-light' : 'text-amber'}`}>{mine ? '나' : 'AI'}</span>
        {mine ? message.content : renderEmphasis(message.content)}
        {pending && !message.content && <Spinner size="sm" color="warning" aria-label="응답 생성 중" />}
      </div>
    </div>
  )
}

/** 대시보드 옆의 학습용 AI 튜터. 대화가 길어지면 서버가 앞부분을 요약 메모리로 접는다. */
export default function TutorChat({
  recordId,
  entryId,
  practice,
}: {
  recordId: string
  entryId: string
  /** 대시보드에서 넘어온 질문·연습 요청. nonce가 바뀔 때마다 한 번 보낸다. */
  practice?: { nonce: number; text: string } | null
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [compression, setCompression] = useState<Compression | null>(null)
  const [showCompressed, setShowCompressed] = useState(false)
  const [draft, setDraft] = useState('')
  const [streaming, setStreaming] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  const scroller = useRef<HTMLDivElement>(null)
  const abort = useRef<AbortController | null>(null)
  const practiced = useRef(0)

  useEffect(() => {
    let alive = true
    setLoading(true)
    api
      .chatHistory(recordId, entryId)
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
  }, [recordId, entryId])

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
        entryId,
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

  // 대화 기록을 불러온 뒤에 보내야 서버의 첫 메시지(오프너)와 순서가 맞는다.
  useEffect(() => {
    if (loading || !practice || practice.nonce === practiced.current) return
    practiced.current = practice.nonce
    void send(practice.text)
  }, [loading, practice])

  const reset = async () => {
    try {
      const h = await api.resetChat(recordId, entryId)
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

  const busy = streaming !== null
  const visible = messages.filter((m) => showCompressed || !m.compressed)
  const markerAfter = compression?.after_message_id
  const marker = compression && (
    <div className="flex justify-center">
      <Button variant="outline" size="sm" className="border-amber text-amber" onPress={() => setShowCompressed((v) => !v)}>
        <Zap className="size-4" aria-hidden />
        Context Compressed: 이전 {compression.count}개 대화 핵심 요약됨
        <span className="font-normal text-muted">{showCompressed ? '접기' : '펼쳐 보기'}</span>
      </Button>
    </div>
  )

  return (
    <div className="flex flex-col gap-3">
      <div ref={scroller} className="flex h-[52dvh] min-h-64 flex-col gap-3 overflow-y-auto pr-1" aria-live="polite">
        {loading && <Spinner size="sm" color="warning" className="mx-auto" aria-label="대화 불러오는 중" />}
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
        {busy && <Bubble message={{ role: 'assistant', content: streaming }} pending />}
      </div>

      {error && <Notice status="danger" title={error} />}

      <div className="flex flex-wrap items-center gap-2">
        {QUICK_CHIPS.map((chip) => (
          <Button key={chip.label} variant="outline" size="sm" onPress={() => send(chip.prompt)} isDisabled={busy || loading}>
            {chip.label}
          </Button>
        ))}
        {messages.length > 1 && (
          <Button variant="ghost" size="sm" className="ml-auto" onPress={() => setConfirmReset(true)} isDisabled={busy}>
            <RotateCcw className="size-4" aria-hidden />
            대화 초기화
          </Button>
        )}
      </div>

      <form onSubmit={onSubmit} className="flex gap-2">
        <Input
          fullWidth
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="텍스트를 입력하세요..."
          maxLength={4000}
          aria-label="튜터에게 보낼 메시지"
        />
        <Button type="submit" variant="primary" className="shrink-0" isDisabled={!draft.trim() || busy}>
          <Send className="size-4" aria-hidden />
          전송
        </Button>
      </form>

      <ConfirmDialog
        isOpen={confirmReset}
        onOpenChange={setConfirmReset}
        title="대화를 초기화할까요?"
        confirmLabel="초기화"
        onConfirm={reset}
        danger
      >
        이 기록의 대화와 요약 메모리를 모두 지우고 처음부터 시작합니다.
      </ConfirmDialog>
    </div>
  )
}

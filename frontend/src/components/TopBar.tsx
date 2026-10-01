import { FileText, Settings, Sparkles, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../lib/api'
import { useApp } from '../lib/store'
import { useMeta } from '../lib/useMeta'

export default function TopBar({ title }: { title?: string }) {
  const { record, setRecord, setLastReportId } = useApp()
  const { meta } = useMeta()
  const [open, setOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !panel.current?.contains(e.target as Node))
        setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])

  const remove = async () => {
    if (!record) return
    setDeleting(true)
    try {
      await api.deleteRecord(record.id)
    } catch {
      // 서버에 이미 없더라도 로컬 상태는 비운다.
    }
    setRecord(null)
    setLastReportId(null)
    setDeleting(false)
    setOpen(false)
    navigate('/')
  }

  return (
    <header className="sticky top-0 z-30 border-b-2 border-line bg-obsidian/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:px-6">
        <Link to="/" className="flex shrink-0 items-center gap-2 font-display text-lg font-black text-white">
          <Sparkles className="size-5 text-amber" aria-hidden />
          <span className="hidden sm:inline">AstraView & AstraBook</span>
          <span className="sm:hidden">Astra</span>
        </Link>
        {title && (
          <>
            <span className="text-line" aria-hidden>
              /
            </span>
            <span className="truncate font-bold text-white">{title}</span>
          </>
        )}

        <div className="relative ml-auto" ref={panel}>
          <button
            className="btn btn-ghost px-3"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-label="프로필 및 설정"
          >
            <Settings className="size-5" aria-hidden />
            <span className="hidden md:inline">설정</span>
          </button>

          {open && (
            <div className="card absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] animate-rise p-4 shadow-2xl shadow-black/50">
              <p className="eyebrow">AI 엔진</p>
              <p className="mt-1 text-sm text-white">
                {meta ? (
                  meta.engine === 'mock' ? (
                    <>데모 모드 — API 키 미연결</>
                  ) : (
                    <>OpenAI · {meta.model}</>
                  )
                ) : (
                  '확인 중…'
                )}
              </p>
              {meta?.engine === 'mock' && (
                <p className="mt-1 text-xs leading-relaxed">
                  <code className="text-amber">backend/.env</code>에 <code className="text-amber">OPENAI_API_KEY</code>를
                  넣고 백엔드를 다시 시작하면 실제 질문·평가가 생성됩니다.
                </p>
              )}

              <div className="my-4 border-t-2 border-line" />

              <p className="eyebrow">내 생기부</p>
              {record ? (
                <>
                  <p className="mt-1 flex items-start gap-2 text-sm text-white">
                    <FileText className="mt-0.5 size-4 shrink-0 text-sage-light" aria-hidden />
                    <span className="break-all">{record.filename}</span>
                  </p>
                  <p className="mt-1 text-xs">
                    {record.university} {record.department} · {record.admission_type}
                  </p>
                  <div className="mt-3 flex gap-2">
                    <Link to="/setup" className="btn btn-ghost flex-1 text-sm" onClick={() => setOpen(false)}>
                      다시 올리기
                    </Link>
                    <button className="btn btn-danger flex-1 text-sm" onClick={remove} disabled={deleting}>
                      <Trash2 className="size-4" aria-hidden />
                      삭제
                    </button>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed">
                    삭제하면 서버에 저장된 생기부 원문, 검색 인덱스, 카드, 튜터 대화가 모두 지워집니다.
                  </p>
                </>
              ) : (
                <p className="mt-1 text-sm">아직 올린 생기부가 없습니다.</p>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  )
}

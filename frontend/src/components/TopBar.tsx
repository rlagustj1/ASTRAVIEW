import { Button, Popover, Separator } from '@heroui/react'
import { FileText, Settings, Sparkles, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../lib/api'
import { useApp } from '../lib/store'
import { useMeta } from '../lib/useMeta'
import { ButtonLink } from './ui'

export default function TopBar({ title }: { title?: string }) {
  const { record, setRecord, setLastReportId } = useApp()
  const { meta } = useMeta()
  const [deleting, setDeleting] = useState(false)
  const navigate = useNavigate()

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
    navigate('/')
  }

  return (
    <header className="sticky top-0 z-30 border-b-2 border-border bg-background">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:px-6">
        <Link to="/" className="flex shrink-0 items-center gap-2 font-display text-lg font-semibold text-foreground">
          <Sparkles className="size-5 text-amber" aria-hidden />
          <span className="hidden sm:inline">AstraView & AstraBook</span>
          <span className="sm:hidden">Astra</span>
        </Link>
        {title && (
          <>
            <span className="text-border" aria-hidden>
              /
            </span>
            <span className="truncate font-medium text-foreground">{title}</span>
          </>
        )}

        <div className="ml-auto">
          <Popover>
            <Button variant="outline" aria-label="프로필 및 설정">
              <Settings className="size-5" aria-hidden />
              <span className="hidden md:inline">설정</span>
            </Button>
            <Popover.Content placement="bottom end" className="w-80 max-w-[calc(100vw-2rem)]">
              <Popover.Dialog>
                <p className="eyebrow">AI 엔진</p>
                <p className="mt-1 text-sm text-foreground">
                  {meta ? (meta.engine === 'mock' ? '데모 모드 — API 키 미연결' : `OpenAI · ${meta.model}`) : '확인 중…'}
                </p>
                {meta?.engine === 'mock' && (
                  <p className="mt-1 text-xs leading-relaxed text-muted">
                    <code className="text-amber">backend/.env</code>에 <code className="text-amber">OPENAI_API_KEY</code>를
                    넣고 백엔드를 다시 시작하면 실제 질문·평가가 생성됩니다.
                  </p>
                )}

                <Separator className="my-4" />

                <p className="eyebrow">내 생기부</p>
                {record ? (
                  <>
                    <p className="mt-1 flex items-start gap-2 text-sm text-foreground">
                      <FileText className="mt-1 size-4 shrink-0 text-sage-light" aria-hidden />
                      <span className="break-all">{record.filename}</span>
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      {record.university} {record.department} · {record.admission_type}
                    </p>
                    <div className="mt-3 flex gap-2">
                      <ButtonLink to="/setup" variant="outline" size="sm" className="flex-1">
                        다시 올리기
                      </ButtonLink>
                      <Button variant="danger-soft" size="sm" className="flex-1" onPress={remove} isDisabled={deleting}>
                        <Trash2 className="size-4" aria-hidden />
                        삭제
                      </Button>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-muted">
                      삭제하면 서버에 저장된 생기부 원문, 검색 인덱스, 카드, 튜터 대화가 모두 지워집니다.
                    </p>
                  </>
                ) : (
                  <p className="mt-1 text-sm text-muted">아직 올린 생기부가 없습니다.</p>
                )}
              </Popover.Dialog>
            </Popover.Content>
          </Popover>
        </div>
      </div>
    </header>
  )
}

import { Button, Card, ComboBox, Input, Label, ListBox, Select, Spinner } from '@heroui/react'
import { ArrowRight, FileText, ShieldCheck, Upload, X } from 'lucide-react'
import { useRef, useState, type DragEvent, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import TopBar from '../components/TopBar'
import { Notice } from '../components/ui'
import { api } from '../lib/api'
import { VIEW_ENABLED } from '../lib/flags'
import { looksScanned, ocrPdf, parsePdf, type ParsedPdf } from '../lib/pdf'
import { useApp } from '../lib/store'
import { useMeta } from '../lib/useMeta'
import { useSlots } from '../lib/useSlots'

const UNIVERSITIES = ['서울대학교', '연세대학교', '고려대학교', '한국과학기술원', '포항공과대학교', '성균관대학교', '한양대학교', '서강대학교', '중앙대학교', '경희대학교', '이화여자대학교', '부산대학교', '경북대학교']
const DEPARTMENTS = ['기계공학과', '전기전자공학부', '컴퓨터공학과', '화학생물공학부', '신소재공학과', '수학과', '물리학과', '생명과학과', '의예과', '간호학과', '경영학과', '경제학과', '심리학과', '교육학과', '국어국문학과', '미디어커뮤니케이션학과']

/** 목록에서 고르거나 직접 입력할 수 있는 입력란. */
function SuggestField(props: {
  label: string
  placeholder: string
  options: string[]
  value: string
  onChange: (value: string) => void
}) {
  return (
    <ComboBox allowsCustomValue fullWidth inputValue={props.value} onInputChange={props.onChange}>
      <Label>{props.label}</Label>
      <ComboBox.InputGroup>
        <Input placeholder={props.placeholder} maxLength={60} />
        <ComboBox.Trigger />
      </ComboBox.InputGroup>
      <ComboBox.Popover>
        <ListBox>
          {props.options.map((option) => (
            <ListBox.Item key={option} id={option} textValue={option}>
              {option}
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </ComboBox.Popover>
    </ComboBox>
  )
}

export default function Setup() {
  const [params] = useSearchParams()
  const next = params.get('next') === 'book' || !VIEW_ENABLED ? '/book' : '/view'
  const navigate = useNavigate()
  const { record, setRecord } = useApp()
  const { meta } = useMeta()
  const slots = useSlots()
  // 정원이 찼고 이미 올려 둔 생기부도 없는 사람은 등록할 수 없다.
  const closed = slots ? !slots.open : false

  const input = useRef<HTMLInputElement>(null)
  const ocrStarted = useRef(false)
  const [file, setFile] = useState<{ name: string; parsed: ParsedPdf } | null>(null)
  const [parsing, setParsing] = useState(false)
  // 스캔본을 쪽마다 읽는 동안의 진행 상황
  const [ocr, setOcr] = useState<{ done: number; total: number } | null>(null)
  const [dragging, setDragging] = useState(false)
  const [university, setUniversity] = useState(record?.university ?? '')
  const [department, setDepartment] = useState(record?.department ?? '')
  const [admission, setAdmission] = useState(record?.admission_type ?? '학생부종합')
  const [submitting, setSubmitting] = useState<'upload' | 'sample' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = async (picked: File | undefined) => {
    if (!picked || closed) return
    setError(null)
    if (picked.type !== 'application/pdf' && !picked.name.toLowerCase().endsWith('.pdf')) {
      setError('PDF 파일만 올릴 수 있습니다.')
      return
    }
    setParsing(true)
    try {
      let parsed = await parsePdf(picked)
      // 글자 층이 없는 스캔본은 쪽 이미지를 서버로 보내 읽는다.
      if (looksScanned(parsed)) {
        ocrStarted.current = true
        parsed = await ocrPdf(picked, (image) => api.ocrPage(image, record?.id), (done, total) => setOcr({ done, total }))
      }
      if (parsed.text.replace(/\s/g, '').length < 200) {
        setError('PDF에서 생기부 내용을 읽지 못했습니다. 생기부 PDF가 맞는지, 스캔이 흐리지 않은지 확인해 주세요.')
        setFile(null)
      } else {
        setFile({ name: picked.name, parsed })
      }
    } catch (e) {
      // 스캔본을 읽다가 난 서버 오류는 원인을 그대로 보여 준다.
      setError(ocrStarted.current ? (e as Error).message : 'PDF를 여는 데 실패했습니다. 암호가 걸려 있거나 손상된 파일일 수 있습니다.')
      setFile(null)
    } finally {
      setParsing(false)
      setOcr(null)
      ocrStarted.current = false
    }
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDragging(false)
    void load(e.dataTransfer.files[0])
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!file || !university.trim() || !department.trim()) return
    setSubmitting('upload')
    setError(null)
    try {
      const created = await api.createRecord({
        text: file.parsed.text,
        filename: file.name,
        university: university.trim(),
        department: department.trim(),
        admission_type: admission,
        replaces: record?.id,
      })
      setRecord(created)
      navigate(next)
    } catch (err) {
      setError((err as Error).message)
      setSubmitting(null)
    }
  }

  const useSample = async () => {
    setSubmitting('sample')
    setError(null)
    try {
      const created = await api.createSample({
        university: university.trim() || undefined,
        department: department.trim() || undefined,
        admission_type: admission,
        replaces: record?.id,
      })
      setRecord(created)
      navigate(next)
    } catch (err) {
      setError((err as Error).message)
      setSubmitting(null)
    }
  }

  const ready = !closed && !!file && !!university.trim() && !!department.trim() && !submitting

  return (
    <div className="min-h-dvh">
      <TopBar title="초기 데이터 세팅" />
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
        <p className="eyebrow">Step 1</p>
        <h1 className="mt-2 text-3xl font-bold sm:text-4xl">생기부와 지원 정보를 알려 주세요</h1>
        <p className="mt-3 max-w-2xl leading-relaxed">
          생기부에 적힌 활동을 근거로 질문을 만들고, 지원 학과에 맞춰 세특과 동아리 활동을 중점적으로 살펴봅니다.
        </p>

        {slots && slots.limit > 0 && closed && (
          <Notice status="danger" title={`선착순 ${slots.limit}명이 모두 찼습니다`} className="mt-6">
            지금은 새로 등록할 수 없습니다. 자리가 나면 다시 열립니다.
          </Notice>
        )}
        {slots && slots.limit > 0 && !closed && (
          <p className="mt-4 font-medium text-amber">
            선착순 {slots.limit}명 · 남은 자리 {slots.left}
            {slots.left === 0 && ' (이미 등록한 분은 다시 올릴 수 있습니다)'}
          </p>
        )}

        {record && (
          <Notice status="warning" title="새로 올리면 지금 생기부가 지워집니다" className="mt-6">
            {record.filename}과 그 분석(대시보드·튜터 대화)이 새 생기부로 바뀌고 되돌릴 수 없습니다. 다른 사람의 생기부를
            따로 돌려 보려면 시크릿 창에서 여세요.
          </Notice>
        )}

        <form onSubmit={submit} className="mt-8 grid gap-4 lg:grid-cols-[1.2fr_1fr]">
          <section className="flex flex-col gap-4">
            <div
              role="button"
              tabIndex={0}
              aria-disabled={closed}
              onClick={() => !parsing && !closed && input.current?.click()}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && !closed && input.current?.click()}
              onDragOver={(e) => {
                e.preventDefault()
                setDragging(true)
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={`flex min-h-64 flex-col items-center justify-center rounded-2xl border-2 border-dashed p-6 text-center transition-colors ${
                closed
                  ? 'cursor-not-allowed border-border bg-surface opacity-50'
                  : dragging
                    ? 'cursor-pointer border-amber bg-surface-secondary'
                    : file
                      ? 'cursor-pointer border-sage-light bg-surface'
                      : 'cursor-pointer border-accent bg-surface hover:border-sage-light'
              }`}
            >
              <input
                ref={input}
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={(e) => {
                  void load(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
              {parsing ? (
                <>
                  <Spinner size="lg" color="warning" />
                  <p className="mt-4 font-medium text-foreground">
                    {ocr ? `스캔본을 읽는 중… ${ocr.done} / ${ocr.total}쪽` : 'PDF를 읽는 중…'}
                  </p>
                  {ocr && (
                    <p className="mt-1 text-sm">
                      글자가 없는 스캔본이라 쪽 이미지를 OpenAI로 보내 옮겨 적고 있습니다. 몇 분 걸릴 수 있습니다.
                    </p>
                  )}
                </>
              ) : file ? (
                <>
                  <FileText className="size-10 text-sage-light" aria-hidden />
                  <p className="mt-4 font-medium break-all text-foreground">{file.name}</p>
                  <p className="mt-1 text-sm">
                    {file.parsed.pages}쪽 · {file.parsed.text.length.toLocaleString()}자 {file.parsed.scanned ? '옮겨 적음 (스캔본)' : '추출'}
                    {file.parsed.redacted > 0 && ` · 개인정보 ${file.parsed.redacted}건 제거`}
                  </p>
                  <Button
                    variant="tertiary"
                    size="sm"
                    className="mt-4"
                    onPress={() => setFile(null)}
                    // 드롭존의 파일 선택 창이 함께 열리지 않게 한다.
                    onClick={(e) => e.stopPropagation()}
                  >
                    <X className="size-4" aria-hidden />
                    다른 파일 선택
                  </Button>
                </>
              ) : (
                <>
                  <Upload className="size-10 text-sage-light" aria-hidden />
                  <p className="mt-4 text-lg font-medium text-foreground">생기부 PDF를 여기에 끌어다 놓으세요</p>
                  <p className="mt-1 text-sm">또는 눌러서 파일 선택</p>
                </>
              )}
            </div>

            <div className="flex gap-3 rounded-xl border-2 border-border p-4 text-sm leading-relaxed">
              <ShieldCheck className="mt-1 size-5 shrink-0 text-sage-light" aria-hidden />
              <p>
                글자가 들어 있는 PDF는 이 기기에서 텍스트로 변환되며 파일 자체는 전송되지 않습니다. 스캔본은 글자를 읽기
                위해 각 쪽의 이미지가 OpenAI로 전송되고, 이름·주민번호 같은 인적사항은 옮겨 적지 않습니다. 추출된 활동
                기록 텍스트는 서버에 저장되고{meta?.engine === 'mock' ? ' API 키를 연결하면 ' : ' '}
                OpenAI API로 전송됩니다. 설정 메뉴에서 언제든 삭제할 수 있습니다.
              </p>
            </div>
          </section>

          <Card className="gap-4 p-6">
            <SuggestField
              label="지원 대학"
              placeholder="예: 한국대학교"
              options={UNIVERSITIES}
              value={university}
              onChange={setUniversity}
            />
            <SuggestField
              label="지원 학과"
              placeholder="예: 기계공학과"
              options={DEPARTMENTS}
              value={department}
              onChange={setDepartment}
            />
            <Select fullWidth value={admission} onChange={(value) => value && setAdmission(String(value))}>
              <Label>전형 종류</Label>
              <Select.Trigger>
                <Select.Value />
                <Select.Indicator />
              </Select.Trigger>
              <Select.Popover>
                <ListBox>
                  {(meta?.admission_types ?? ['학생부종합']).map((type) => (
                    <ListBox.Item key={type} id={type} textValue={type}>
                      {type}
                      <ListBox.ItemIndicator />
                    </ListBox.Item>
                  ))}
                </ListBox>
              </Select.Popover>
            </Select>

            {error && <Notice status="danger" title={error} />}

            <div className="mt-auto flex flex-col gap-2">
              <Button type="submit" variant="primary" size="lg" fullWidth isDisabled={!ready}>
                {submitting === 'upload' ? (
                  <>
                    <Spinner size="sm" color="current" />
                    생기부 분석 중…
                  </>
                ) : (
                  <>
                    분석 시작
                    <ArrowRight className="size-5" aria-hidden />
                  </>
                )}
              </Button>
              <Button variant="outline" size="lg" fullWidth onPress={useSample} isDisabled={!!submitting || closed}>
                {submitting === 'sample' && <Spinner size="sm" color="current" />}
                샘플 생기부로 체험하기
              </Button>
              <p className="text-center text-xs">가상의 기계공학과 지원자 기록으로 바로 시작합니다.</p>
            </div>
          </Card>
        </form>
      </main>
    </div>
  )
}

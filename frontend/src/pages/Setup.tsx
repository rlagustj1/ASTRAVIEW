import { ArrowRight, Check, FileText, LoaderCircle, ShieldCheck, Upload, X } from 'lucide-react'
import { useRef, useState, type DragEvent, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import TopBar from '../components/TopBar'
import { api } from '../lib/api'
import { parsePdf, type ParsedPdf } from '../lib/pdf'
import { useApp } from '../lib/store'
import { useMeta } from '../lib/useMeta'

const UNIVERSITIES = ['서울대학교', '연세대학교', '고려대학교', '한국과학기술원', '포항공과대학교', '성균관대학교', '한양대학교', '서강대학교', '중앙대학교', '경희대학교', '이화여자대학교', '부산대학교', '경북대학교']
const DEPARTMENTS = ['기계공학과', '전기전자공학부', '컴퓨터공학과', '화학생물공학부', '신소재공학과', '수학과', '물리학과', '생명과학과', '의예과', '간호학과', '경영학과', '경제학과', '심리학과', '교육학과', '국어국문학과', '미디어커뮤니케이션학과']

export default function Setup() {
  const [params] = useSearchParams()
  const next = params.get('next') === 'book' ? '/book' : '/view'
  const navigate = useNavigate()
  const { record, setRecord } = useApp()
  const { meta } = useMeta()

  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<{ name: string; parsed: ParsedPdf } | null>(null)
  const [parsing, setParsing] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [university, setUniversity] = useState(record?.university ?? '')
  const [department, setDepartment] = useState(record?.department ?? '')
  const [admission, setAdmission] = useState(record?.admission_type ?? '학생부종합')
  const [submitting, setSubmitting] = useState<'upload' | 'sample' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = async (picked: File | undefined) => {
    if (!picked) return
    setError(null)
    if (picked.type !== 'application/pdf' && !picked.name.toLowerCase().endsWith('.pdf')) {
      setError('PDF 파일만 올릴 수 있습니다.')
      return
    }
    setParsing(true)
    try {
      const parsed = await parsePdf(picked)
      if (parsed.text.replace(/\s/g, '').length < 200) {
        setError('PDF에서 글자를 읽지 못했습니다. 스캔 이미지로 된 PDF는 지원하지 않습니다. 나이스·정부24에서 내려받은 원본 PDF를 올려 주세요.')
        setFile(null)
      } else {
        setFile({ name: picked.name, parsed })
      }
    } catch {
      setError('PDF를 여는 데 실패했습니다. 암호가 걸려 있거나 손상된 파일일 수 있습니다.')
      setFile(null)
    } finally {
      setParsing(false)
    }
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDragging(false)
    void load(e.dataTransfer.files[0])
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!file) return
    setSubmitting('upload')
    setError(null)
    try {
      const created = await api.createRecord({
        text: file.parsed.text,
        filename: file.name,
        university: university.trim(),
        department: department.trim(),
        admission_type: admission,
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
      })
      setRecord(created)
      navigate(next)
    } catch (err) {
      setError((err as Error).message)
      setSubmitting(null)
    }
  }

  const ready = !!file && university.trim() && department.trim() && !submitting

  return (
    <div className="min-h-dvh">
      <TopBar title="초기 데이터 세팅" />
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
        <p className="eyebrow">Step 1</p>
        <h1 className="mt-2 text-3xl font-black sm:text-4xl">생기부와 지원 정보를 알려 주세요</h1>
        <p className="mt-3 max-w-2xl leading-relaxed">
          생기부에 적힌 활동을 근거로 질문을 만들고, 지원 학과에 맞춰 세특과 동아리 활동을 중점적으로 살펴봅니다.
        </p>

        <form onSubmit={submit} className="mt-8 grid gap-5 lg:grid-cols-[1.2fr_1fr]">
          <section>
            <div
              role="button"
              tabIndex={0}
              onClick={() => input.current?.click()}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
              onDragOver={(e) => {
                e.preventDefault()
                setDragging(true)
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={`flex min-h-64 cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-6 text-center transition-colors ${
                dragging ? 'border-amber bg-pine-light' : file ? 'border-sage-light bg-pine' : 'border-sage bg-pine hover:border-sage-light'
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
                  <LoaderCircle className="size-10 animate-spin text-amber" aria-hidden />
                  <p className="mt-3 font-bold text-white">PDF를 읽는 중…</p>
                </>
              ) : file ? (
                <>
                  <FileText className="size-10 text-sage-light" aria-hidden />
                  <p className="mt-3 font-bold break-all text-white">{file.name}</p>
                  <p className="mt-1 text-sm">
                    {file.parsed.pages}쪽 · {file.parsed.text.length.toLocaleString()}자 추출
                    {file.parsed.redacted > 0 && ` · 개인정보 ${file.parsed.redacted}건 제거`}
                  </p>
                  <button
                    type="button"
                    className="mt-3 inline-flex items-center gap-1 text-sm font-bold text-mist hover:text-white"
                    onClick={(e) => {
                      e.stopPropagation()
                      setFile(null)
                    }}
                  >
                    <X className="size-4" aria-hidden />
                    다른 파일 선택
                  </button>
                </>
              ) : (
                <>
                  <Upload className="size-10 text-sage-light" aria-hidden />
                  <p className="mt-3 text-lg font-bold text-white">생기부 PDF를 여기에 끌어다 놓으세요</p>
                  <p className="mt-1 text-sm">또는 눌러서 파일 선택</p>
                </>
              )}
            </div>

            <div className="mt-4 flex gap-3 rounded-xl border-2 border-line p-4 text-sm leading-relaxed">
              <ShieldCheck className="mt-0.5 size-5 shrink-0 text-sage-light" aria-hidden />
              <p>
                PDF 파일은 이 기기에서 텍스트로 변환되며 파일 자체는 전송되지 않습니다. 인적사항·주민번호·전화번호는
                변환 과정에서 지웁니다. 추출된 활동 기록 텍스트는 질문 생성을 위해 서버에 저장되고
                {meta?.engine === 'mock' ? ' API 키를 연결하면 ' : ' '}
                OpenAI API로 전송됩니다. 설정 메뉴에서 언제든 삭제할 수 있습니다.
              </p>
            </div>
          </section>

          <section className="card flex flex-col gap-4 p-5 sm:p-6">
            <label className="block">
              <span className="mb-1.5 block text-sm font-bold text-white">지원 대학</span>
              <input
                className="field"
                list="universities"
                value={university}
                onChange={(e) => setUniversity(e.target.value)}
                placeholder="예: 한국대학교"
                maxLength={60}
              />
              <datalist id="universities">
                {UNIVERSITIES.map((u) => (
                  <option key={u} value={u} />
                ))}
              </datalist>
            </label>

            <label className="block">
              <span className="mb-1.5 block text-sm font-bold text-white">지원 학과</span>
              <input
                className="field"
                list="departments"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="예: 기계공학과"
                maxLength={60}
              />
              <datalist id="departments">
                {DEPARTMENTS.map((d) => (
                  <option key={d} value={d} />
                ))}
              </datalist>
            </label>

            <label className="block">
              <span className="mb-1.5 block text-sm font-bold text-white">전형 종류</span>
              <select className="field" value={admission} onChange={(e) => setAdmission(e.target.value)}>
                {(meta?.admission_types ?? ['학생부종합']).map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>

            {error && (
              <p role="alert" className="rounded-xl border-2 border-danger px-3 py-2 text-sm text-danger">
                {error}
              </p>
            )}

            <button type="submit" className="btn btn-primary mt-auto" disabled={!ready}>
              {submitting === 'upload' ? (
                <>
                  <LoaderCircle className="size-5 animate-spin" aria-hidden />
                  생기부 분석 중…
                </>
              ) : (
                <>
                  {file && university.trim() && department.trim() ? <Check className="size-5" aria-hidden /> : null}
                  분석 시작
                  <ArrowRight className="size-5" aria-hidden />
                </>
              )}
            </button>
            <button type="button" className="btn btn-ghost" onClick={useSample} disabled={!!submitting}>
              {submitting === 'sample' ? (
                <LoaderCircle className="size-5 animate-spin" aria-hidden />
              ) : null}
              샘플 생기부로 체험하기
            </button>
            <p className="-mt-2 text-center text-xs">가상의 기계공학과 지원자 기록으로 바로 시작합니다.</p>
          </section>
        </form>
      </main>
    </div>
  )
}

import type {
  AnswerMetrics,
  BookOverview,
  ChatEvent,
  ChatHistory,
  Dashboard,
  EntryDetail,
  Meta,
  Question,
  RecordInfo,
  Report,
  Slots,
  TimelineEvent,
  Track,
} from './types'

async function errorMessage(res: Response): Promise<string> {
  try {
    const body = await res.json()
    if (typeof body.detail === 'string') return body.detail
    if (Array.isArray(body.detail)) return '입력값을 확인해 주세요.'
  } catch {
    // JSON이 아닌 응답(프록시 오류 등)
  }
  return res.status >= 500
    ? '서버에 연결하지 못했습니다. 백엔드가 실행 중인지 확인해 주세요.'
    : `요청에 실패했습니다 (${res.status}).`
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      ...init,
      headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
    })
  } catch {
    throw new Error('서버에 연결하지 못했습니다. 백엔드가 실행 중인지 확인해 주세요.')
  }
  if (!res.ok) throw new Error(await errorMessage(res))
  return res.json()
}

const post = <T>(path: string, body: unknown) =>
  request<T>(path, { method: 'POST', body: JSON.stringify(body) })

export interface RecordMeta {
  university: string
  department: string
  admission_type: string
}

export const api = {
  meta: () => request<Meta>('/meta'),

  slots: (recordId?: string) => request<Slots>(`/slots${recordId ? `?record_id=${recordId}` : ''}`),

  // replaces: 다시 올릴 때 이전 생기부 id. 서버가 그 자리를 이어받게 하고 이전 것은 지운다.
  createRecord: (body: RecordMeta & { text: string; filename: string; replaces?: string }) =>
    post<RecordInfo>('/records', body),
  createSample: (body: Partial<RecordMeta> & { replaces?: string }) =>
    post<RecordInfo>('/records/sample', body),
  getRecord: (id: string) => request<RecordInfo>(`/records/${id}`),
  deleteRecord: (id: string) => request<{ ok: boolean }>(`/records/${id}`, { method: 'DELETE' }),

  /** 스캔본 한 쪽(data URL)을 글로 옮긴다. */
  ocrPage: (image: string, recordId?: string) =>
    post<{ text: string }>('/ocr', { image, record_id: recordId }).then((r) => r.text),

  startInterview: (body: { record_id: string; difficulty: string; total: number }) =>
    post<{ session_id: string; question: Question }>('/interview/start', body),
  answer: (body: { session_id: string; answer: string; metrics: AnswerMetrics }) =>
    post<{ done: boolean; question: Question | null }>('/interview/answer', body),
  finishInterview: (body: {
    session_id: string
    camera: boolean
    mic: boolean
    duration_sec: number
    events: TimelineEvent[]
    last_answer: { answer: string; metrics: AnswerMetrics } | null
  }) => post<Report>('/interview/finish', body),
  getReport: (sessionId: string) => request<Report>(`/interview/${sessionId}/report`),

  getBook: (recordId: string) => request<BookOverview>(`/book/${recordId}`),
  scanBook: (recordId: string) => post<unknown>(`/book/${recordId}/scan`, {}),
  getEntry: (recordId: string, entryId: string) =>
    request<EntryDetail>(`/book/${recordId}/entries/${entryId}`),
  analyzeEntry: (recordId: string, entryId: string, track: Track | null) =>
    post<Dashboard>(`/book/${recordId}/entries/${entryId}/analyze`, { track }),
  starEntry: (recordId: string, entryId: string) =>
    post<NonNullable<EntryDetail['star']>>(`/book/${recordId}/entries/${entryId}/star`, {}),
  chatHistory: (recordId: string, entryId: string) =>
    request<ChatHistory>(`/book/${recordId}/chat/${entryId}`),
  resetChat: (recordId: string, entryId: string) =>
    request<ChatHistory>(`/book/${recordId}/chat/${entryId}`, { method: 'DELETE' }),
}

/** 튜터 응답을 SSE로 받아 이벤트 단위로 넘긴다. */
export async function streamChat(
  recordId: string,
  entryId: string,
  message: string,
  onEvent: (event: ChatEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(`/api/book/${recordId}/chat/${entryId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message }),
    signal,
  })
  if (!res.ok || !res.body) throw new Error(await errorMessage(res))

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += value
    const frames = buffer.split('\n\n')
    buffer = frames.pop() ?? ''
    for (const frame of frames) {
      const line = frame.split('\n').find((l) => l.startsWith('data: '))
      if (line) onEvent(JSON.parse(line.slice(6)))
    }
  }
}

export type QType = 'basic' | 'deep' | 'major'
export type EngineName = 'openai' | 'mock'

export interface Difficulty {
  id: string
  name: string
  ko: string
  concept: string
  description: string
  ratio: Record<QType, number>
  feedback: string
}

export interface Professor {
  id: number
  name: string
  role: string
}

export interface Meta {
  engine: EngineName
  model: string
  difficulties: Difficulty[]
  professors: Professor[]
  admission_types: string[]
  question_types: Record<QType, string>
}

/** 선착순 정원. limit이 0이면 제한이 없고 left는 null이다. */
export interface Slots {
  limit: number
  left: number | null
  /** 이 사용자가 지금 생기부를 올릴 수 있는지 (자리가 남았거나 이미 자리를 가졌거나). */
  open: boolean
}

export interface RecordInfo {
  id: string
  filename: string
  university: string
  department: string
  admission_type: string
  sample: boolean
  chars: number
  chunks: number
  sections: Record<string, number>
}

export interface Question {
  index: number
  total: number
  type: QType
  professor: number
  text: string
  is_followup: boolean
}

export interface AnswerMetrics {
  duration_sec: number
  syllables: number
  fillers: number
  gaze_away: number
  spoken: boolean
}

export interface TimelineEvent {
  t: number
  type: 'question' | 'gaze' | 'filler'
  label: string
}

export interface ReportTurn {
  index: number
  type: QType
  professor: number
  question: string
  is_followup: boolean
  intent: string
  evidence: string
  answer: string
  score: number
  feedback: string
  better_answer: string
}

export interface Report {
  session_id: string
  engine: EngineName
  created_at: number
  record: Pick<RecordInfo, 'university' | 'department' | 'admission_type'>
  difficulty: Pick<Difficulty, 'id' | 'name' | 'ko' | 'concept' | 'feedback'>
  scores: { logic: number; consistency: number; nonverbal: number | null; depth: number }
  overall: number
  summary: string
  strengths: string[]
  improvements: string[]
  contradictions: { answer_index: number; said: string; record: string; comment: string }[]
  nonverbal: {
    score: number | null
    camera: boolean
    mic: boolean
    gaze_away: number
    fillers: number
    pace: number | null
    pace_label: string | null
    speaking_seconds: number
  }
  turns: ReportTurn[]
  events: TimelineEvent[]
  duration_sec: number
}

export type EntryStatus = 'new' | 'running' | 'ready'

/** 생기부의 학년·과목(또는 창체 영역) 하나 */
export interface EntrySummary {
  id: string
  grade: number
  section: string
  title: string
  chars: number
  status: EntryStatus
  concepts: number
  faults: number
  /** 전체 훑기에서 매긴 면접 위험도. 위험이 낮으면 null */
  risk: 'high' | 'medium' | null
  risk_reason: string
}

export interface GraphNode {
  id: string
  grade: number
  title: string
  section: string
  concepts: string[]
}

/** 두 항목이 함께 다룬 개념들 */
export interface GraphLink {
  source: string
  target: string
  concepts: string[]
}

export interface BookOverview {
  record_id: string
  engine: EngineName
  entries: EntrySummary[]
  graph: { nodes: GraphNode[]; links: GraphLink[] }
  /** 생기부 전체를 한 번에 읽은 결과 */
  scan: { status: EntryStatus; conflicts: Conflict[] }
}

/** 서로 다른 두 항목 사이에 어긋나는 기록 */
export interface Conflict {
  a_entry: string
  a_label: string
  a_quote: string
  b_entry: string
  b_label: string
  b_quote: string
  title: string
  explanation: string
}

export interface Entry {
  id: string
  grade: number
  section: string
  title: string
  text: string
}

/** 원문에서의 위치 [시작, 끝) */
export type Span = [number, number]

export interface Concept {
  n: number
  name: string
  explanation: string
  /** 고교 교육과정 안(in)·밖(out) */
  level: 'in' | 'out'
  level_note: string
  spans: Span[]
}

export interface Topic {
  n: number
  title: string
  spans: Span[]
}

export interface StarItem {
  title: string
  situation: string
  task: string
  action: string
  result: string
  learning: string
}

export interface ChatMessage {
  id: number
  role: 'user' | 'assistant'
  content: string
  compressed: boolean
}

export interface Compression {
  count: number
  after_message_id: number
  compressed_ids?: number[]
}

export interface ChatHistory {
  messages: ChatMessage[]
  compression: Compression | null
}

export type ChatEvent =
  | { type: 'start'; user_message_id: number }
  | { type: 'delta'; text: string }
  | { type: 'done'; message_id: number; compression: Compression | null }
  | { type: 'error'; message: string }

export type Track = 'stem' | 'humanities'

export interface Fault {
  quote: string
  title: string
  explanation: string
  /** 전공자가 아는 올바른 설명. 예전에 만든 분석에는 없다. */
  correct?: string
  /** 실제로 이렇게 했다면 방어되는 해석. 없으면 빈 문자열 */
  salvage?: string
  /** 이 허점을 짚은 검토 관점(이론, 실험·근거, 논리). 여러 관점이 함께 짚었으면 '·'로 잇는다. */
  lens?: string
  confidence: 'high' | 'medium' | 'low'
}

export interface FaultQuestion {
  /** 겨냥한 허점의 인덱스. 특정 허점과 무관하면 -1 */
  fault_index: number
  question: string
  followups: string[]
  intent: string
  concede: string
  strategy: string
  script: string
  to_fill: string[]
}

export interface Dashboard {
  entry_id: string
  title: string
  engine: EngineName
  track: Track
  concepts: Concept[]
  topics: Topic[]
  /** "~하셨습니다" 줄글 */
  activity: string
  /** 이 탐구가 학문적으로 무엇인지. 예전에 만든 분석에는 없다. */
  identity?: { name: string; view: string }
  critique: string
  /** 면접관이 할 만한 말 */
  remarks: string[]
  faults: Fault[]
  questions: FaultQuestion[]
  /** 원문에서 인용을 확인할 수 없어 제외한 지적 수 */
  dropped: number
}

export interface EntryDetail {
  entry: Entry
  status: EntryStatus
  dashboard: Dashboard | null
  star: { engine: EngineName; items: StarItem[] } | null
  /** 이 항목이 다른 항목과 어긋난다고 짚인 곳 */
  conflicts: Conflict[]
}

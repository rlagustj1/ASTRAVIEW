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

export interface StarCard {
  id: string
  title: string
  grade: 0 | 1 | 2 | 3
  category: string
  subject: string
  situation: string
  task: string
  action: string
  result: string
  learning: string
  keywords: string[]
  expected_questions: string[]
}

export interface BookLink {
  source: string
  target: string
  label: string
}

export interface Book {
  record_id: string
  engine: EngineName
  cards: StarCard[]
  links: BookLink[]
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

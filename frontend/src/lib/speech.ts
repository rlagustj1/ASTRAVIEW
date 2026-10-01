/** 브라우저 내장 음성 합성(TTS)·음성 인식(STT) 래퍼. */

// --- 군말·발화 속도 -----------------------------------------------------------

// 음성 인식기는 군말을 지우고 돌려주는 경우가 많아 실제보다 적게 잡힌다.
const FILLER = /^(어+|음+|으+음+|에+|엄+|아+|흠+|저기|뭐랄까)[.,…~!?]*$/

export function countFillers(text: string): number {
  return text.split(/\s+/).filter((token) => FILLER.test(token)).length
}

export function countSyllables(text: string): number {
  return (text.match(/[가-힣]/g) ?? []).length
}

export const PACE_LOW = 220
export const PACE_HIGH = 400

export function paceLabel(syllablesPerMinute: number | null): string {
  if (syllablesPerMinute === null) return '측정 중'
  if (syllablesPerMinute < PACE_LOW) return '느림'
  if (syllablesPerMinute > PACE_HIGH) return '빠름'
  return '적정'
}

// --- TTS ---------------------------------------------------------------------

export const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window

function koreanVoice(): SpeechSynthesisVoice | undefined {
  const voices = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('ko'))
  return voices.find((v) => /natural|online|google/i.test(v.name)) ?? voices[0]
}

/**
 * 질문을 읽는다. 합성 음성이 없거나 재생이 막힌 환경에서는 글자 수에 비례한 시간만큼
 * 기다린 뒤 onEnd를 불러 면접 흐름이 멈추지 않게 한다. 반환값은 취소 함수.
 */
export function speak(
  text: string,
  opts: { rate?: number; pitch?: number; onEnd: () => void },
): () => void {
  let finished = false
  let timer = 0
  const finish = () => {
    if (finished) return
    finished = true
    clearTimeout(timer)
    opts.onEnd()
  }
  const readingTime = Math.min(20000, 1200 + text.length * 130)

  if (!ttsSupported) {
    timer = window.setTimeout(finish, readingTime)
  } else {
    speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = 'ko-KR'
    utterance.rate = opts.rate ?? 1
    utterance.pitch = opts.pitch ?? 1
    const voice = koreanVoice()
    if (voice) utterance.voice = voice
    utterance.onend = finish
    utterance.onerror = finish
    speechSynthesis.speak(utterance)
    // onend가 오지 않는 브라우저 버그에 대비한 안전장치
    timer = window.setTimeout(finish, readingTime * 2)
  }

  return () => {
    finished = true
    clearTimeout(timer)
    if (ttsSupported) speechSynthesis.cancel()
  }
}

// --- STT ---------------------------------------------------------------------

interface RecognitionResultEvent {
  resultIndex: number
  results: { length: number; [i: number]: { isFinal: boolean; 0: { transcript: string } } }
}

interface Recognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((event: RecognitionResultEvent) => void) | null
  onend: (() => void) | null
  onerror: ((event: { error: string }) => void) | null
  start(): void
  stop(): void
  abort(): void
}

type RecognitionCtor = new () => Recognition

function recognitionCtor(): RecognitionCtor | undefined {
  const w = window as unknown as {
    SpeechRecognition?: RecognitionCtor
    webkitSpeechRecognition?: RecognitionCtor
  }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition
}

export const sttSupported = typeof window !== 'undefined' && !!recognitionCtor()

export class Recognizer {
  private recognition: Recognition | null = null
  private active = false

  constructor(
    private handlers: {
      onFinal: (text: string) => void
      onInterim: (text: string) => void
      onBlocked: () => void
    },
  ) {}

  start() {
    const Ctor = recognitionCtor()
    if (!Ctor || this.active) return
    this.active = true

    const recognition = new Ctor()
    recognition.lang = 'ko-KR'
    recognition.continuous = true
    recognition.interimResults = true
    recognition.onresult = (event) => {
      let interim = ''
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i]
        const text = result[0].transcript.trim()
        if (result.isFinal) {
          if (text) this.handlers.onFinal(text)
        } else {
          interim += text + ' '
        }
      }
      this.handlers.onInterim(interim.trim())
    }
    recognition.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        this.active = false
        this.handlers.onBlocked()
      }
    }
    // 침묵이 길어지면 브라우저가 인식을 끊는다. 답변 중이면 다시 켠다.
    recognition.onend = () => {
      if (!this.active) return
      try {
        recognition.start()
      } catch {
        this.active = false
      }
    }
    this.recognition = recognition
    try {
      recognition.start()
    } catch {
      this.active = false
    }
  }

  stop() {
    this.active = false
    this.handlers.onInterim('')
    try {
      this.recognition?.stop()
    } catch {
      // 이미 멈춘 상태
    }
    this.recognition = null
  }
}

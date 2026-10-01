import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { RecordInfo } from './types'

interface AppState {
  record: RecordInfo | null
  difficulty: string
  total: number
  lastReportId: string | null
  setRecord: (record: RecordInfo | null) => void
  setDifficulty: (difficulty: string) => void
  setTotal: (total: number) => void
  setLastReportId: (id: string | null) => void
}

export const useApp = create<AppState>()(
  persist(
    (set) => ({
      record: null,
      difficulty: 'apollon',
      total: 6,
      lastReportId: null,
      setRecord: (record) => set({ record }),
      setDifficulty: (difficulty) => set({ difficulty }),
      setTotal: (total) => set({ total }),
      setLastReportId: (lastReportId) => set({ lastReportId }),
    }),
    { name: 'astra' },
  ),
)

/**
 * 면접 녹화본. 서버로 올리지 않고 탭 메모리에만 둔다.
 * 새로고침하면 사라진다.
 */
const recordings = new Map<string, { url: string; mime: string }>()

export function saveRecording(sessionId: string, blob: Blob) {
  recordings.set(sessionId, { url: URL.createObjectURL(blob), mime: blob.type })
}

export function getRecording(sessionId: string) {
  return recordings.get(sessionId) ?? null
}

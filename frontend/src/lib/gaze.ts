/** MediaPipe Face Landmarker로 화면 밖을 보는 순간을 센다. 영상은 기기 밖으로 나가지 않는다. */

import type { FaceLandmarker } from '@mediapipe/tasks-vision'

const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task'

export type GazeState = 'loading' | 'ok' | 'away' | 'noface' | 'unavailable'

const SAMPLE_MS = 120
/** 이 시간 이상 벗어나 있어야 한 번의 이탈로 센다. 순간적인 눈 깜빡임·흔들림을 걸러낸다. */
const AWAY_HOLD_MS = 800

// 카메라는 보통 화면 위에 있어 화면을 보면 시선이 약간 아래로 잡힌다. 아래쪽은 너그럽게 본다.
const LIMIT = { side: 0.5, up: 0.45, down: 0.7, yaw: 28, pitch: 28 }

export class GazeTracker {
  private landmarker: FaceLandmarker | null = null
  private timer = 0
  private awaySince = 0
  private counted = false
  private stopped = false

  constructor(
    private video: HTMLVideoElement,
    private handlers: { onState: (state: GazeState) => void; onAway: () => void },
  ) {}

  async start() {
    this.handlers.onState('loading')
    try {
      const [{ FaceLandmarker }, loader, binary] = await Promise.all([
        import('@mediapipe/tasks-vision'),
        import('@mediapipe/tasks-vision/vision_wasm_internal.js?url'),
        import('@mediapipe/tasks-vision/vision_wasm_internal.wasm?url'),
      ])
      this.landmarker = await FaceLandmarker.createFromOptions(
        { wasmLoaderPath: loader.default, wasmBinaryPath: binary.default },
        {
          baseOptions: { modelAssetPath: MODEL_URL, delegate: 'GPU' },
          runningMode: 'VIDEO',
          numFaces: 1,
          outputFaceBlendshapes: true,
          outputFacialTransformationMatrixes: true,
        },
      )
    } catch (error) {
      console.warn('시선 추적을 시작하지 못했습니다', error)
      this.handlers.onState('unavailable')
      return
    }
    if (this.stopped) {
      this.landmarker.close()
      return
    }
    this.timer = window.setInterval(() => this.sample(), SAMPLE_MS)
  }

  stop() {
    this.stopped = true
    clearInterval(this.timer)
    this.landmarker?.close()
    this.landmarker = null
  }

  private sample() {
    const { video, landmarker } = this
    if (!landmarker || video.readyState < 2 || video.videoWidth === 0) return

    let state: GazeState
    try {
      const result = landmarker.detectForVideo(video, performance.now())
      const shapes = result.faceBlendshapes?.[0]?.categories
      if (!shapes) {
        state = 'noface'
      } else {
        const s = Object.fromEntries(shapes.map((c) => [c.categoryName, c.score]))
        const side = Math.max(
          (s.eyeLookOutLeft + s.eyeLookInRight) / 2,
          (s.eyeLookInLeft + s.eyeLookOutRight) / 2,
        )
        const up = (s.eyeLookUpLeft + s.eyeLookUpRight) / 2
        const down = (s.eyeLookDownLeft + s.eyeLookDownRight) / 2

        // 열 우선 4x4 변환 행렬에서 고개의 좌우(yaw)·상하(pitch) 각도를 뽑는다.
        const m = result.facialTransformationMatrixes?.[0]?.data
        const yaw = m ? (Math.atan2(m[8], m[10]) * 180) / Math.PI : 0
        const pitch = m ? (Math.asin(Math.max(-1, Math.min(1, -m[9]))) * 180) / Math.PI : 0

        const away =
          side > LIMIT.side ||
          up > LIMIT.up ||
          down > LIMIT.down ||
          Math.abs(yaw) > LIMIT.yaw ||
          Math.abs(pitch) > LIMIT.pitch
        state = away ? 'away' : 'ok'
      }
    } catch {
      return
    }

    const now = performance.now()
    if (state === 'ok') {
      this.awaySince = 0
      this.counted = false
    } else {
      if (!this.awaySince) this.awaySince = now
      if (!this.counted && now - this.awaySince >= AWAY_HOLD_MS) {
        this.counted = true
        this.handlers.onAway()
      }
    }
    this.handlers.onState(state)
  }
}

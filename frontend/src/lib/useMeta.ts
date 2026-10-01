import { useEffect, useState } from 'react'
import { api } from './api'
import type { Meta } from './types'

let cached: Promise<Meta> | null = null

/** 난이도·면접관·엔진 정보. 한 번 받아 탭이 살아 있는 동안 재사용한다. */
export function useMeta() {
  const [meta, setMeta] = useState<Meta | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    cached ??= api.meta()
    cached
      .then((m) => alive && setMeta(m))
      .catch((e: Error) => {
        cached = null
        if (alive) setError(e.message)
      })
    return () => {
      alive = false
    }
  }, [])

  return { meta, error }
}

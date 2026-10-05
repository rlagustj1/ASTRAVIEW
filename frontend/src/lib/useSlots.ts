import { useEffect, useState } from 'react'
import { api } from './api'
import { useApp } from './store'
import type { Slots } from './types'

/** 선착순 정원과 남은 자리. 자리는 계속 바뀌므로 화면에 들어올 때마다 새로 받는다. */
export function useSlots() {
  const recordId = useApp((s) => s.record?.id)
  const [slots, setSlots] = useState<Slots | null>(null)

  useEffect(() => {
    let alive = true
    api
      .slots(recordId)
      .then((s) => alive && setSlots(s))
      // 받지 못해도 화면은 그대로 쓴다. 정원은 서버가 등록할 때 다시 확인한다.
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [recordId])

  return slots
}

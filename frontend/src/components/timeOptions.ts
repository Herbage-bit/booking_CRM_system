/** 開時段、改期共用的時間選項。營業時間 08:00–24:00，每 15 分鐘一格。 */

import type { FormRule } from 'antd'

export const OPEN_HOUR = 8
export const CLOSE_HOUR = 24

export const START_TIME_OPTIONS = Array.from({ length: (CLOSE_HOUR - OPEN_HOUR) * 4 }, (_, i) => {
  const minutes = OPEN_HOUR * 60 + i * 15
  const label = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
  return { value: label, label }
})

export const DURATION_OPTIONS = [30, 45, 60, 90, 120].map((m) => ({ value: m, label: `${m} 分鐘` }))

/** "HH:mm" → 當天的分鐘數 */
export function minutesOf(time: string): number {
  const [h, m] = time.split(':').map(Number)
  return h * 60 + m
}

/**
 * 時段要在當天 24:00 前結束（不跨日）。掛在「長度」欄位上，
 * startField 是開始時間的欄位名稱：單一時段 start_time，批次 start_times（看最晚的那個）。
 */
export function endsByCloseRule(startField: 'start_time' | 'start_times'): FormRule {
  return ({ getFieldValue }) => ({
    validator(_, duration?: number) {
      const value: string | string[] | undefined = getFieldValue(startField)
      const starts = Array.isArray(value) ? value : value ? [value] : []
      const latest = Math.max(...starts.map(minutesOf), -Infinity)
      if (!duration || latest + duration <= CLOSE_HOUR * 60) return Promise.resolve()
      return Promise.reject(new Error(`結束時間不能超過 ${CLOSE_HOUR}:00`))
    },
  })
}

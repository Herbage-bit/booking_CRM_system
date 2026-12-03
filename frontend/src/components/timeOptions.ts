/** 開時段、改期共用的時間選項。營業時間 08:00–19:00，每 15 分鐘一格。 */

export const OPEN_HOUR = 8
export const CLOSE_HOUR = 19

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

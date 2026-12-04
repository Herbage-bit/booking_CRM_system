import dayjs from 'dayjs'
import 'dayjs/locale/zh-tw'
import updateLocale from 'dayjs/plugin/updateLocale'

dayjs.extend(updateLocale)
dayjs.locale('zh-tw')
// 週一開始（dayjs 的 zh-tw 預設週日）；日曆的週檢視與「這週」都依此計算
dayjs.updateLocale('zh-tw', { weekStart: 1 })

/** 後端接受的本地時間格式（不帶時區） */
export const API_DATETIME = 'YYYY-MM-DDTHH:mm:ss'

export function toApi(d: dayjs.Dayjs | Date): string {
  return dayjs(d).format(API_DATETIME)
}

/** 結束時間；結束在隔天 00:00（營業到 24:00）時顯示 24:00 */
function formatEnd(start: string | Date, end: string | Date): string {
  const e = dayjs(end)
  return e.isAfter(start, 'day') && e.isSame(e.startOf('day')) ? '24:00' : e.format('HH:mm')
}

/** 09:00–10:00 */
export function formatTimeRange(start: string | Date, end: string | Date): string {
  return `${dayjs(start).format('HH:mm')}–${formatEnd(start, end)}`
}

/** 2026/12/04 (五) 09:00–10:00；dateFormat 可改成較短的日期格式 */
export function formatRange(start: string | Date, end: string | Date, dateFormat = 'YYYY/MM/DD (dd)'): string {
  return `${dayjs(start).format(dateFormat)} ${formatTimeRange(start, end)}`
}

export default dayjs
